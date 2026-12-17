import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import {
  mountAgentLoopTestDependencies, mountAgentLoopTestHarness, type AgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type StreamChunk } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { PtcRuntime, type PtcRunRequest, type PtcRunResult, type PtcRunSpec } from '@deepseek-ai/dsh-ptc-runtime'
import { applyWithDeps } from '../src/index.ts'
import { FakeOarPort, ScriptedAdapter, textResponse } from './harness.ts'

class FakePtcRuntime extends PtcRuntime {
  readonly language = 'typescript'
  readonly isolation = 'fake'
  readonly seenBindings: string[][] = []
  readonly scripts: string[] = []

  override resolve(request: PtcRunRequest): PtcRunSpec {
    return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 120_000 }
  }

  override async run(spec: PtcRunSpec): Promise<PtcRunResult> {
    const fns = spec.bindings[0]?.functions ?? {}
    this.seenBindings.push(Object.keys(fns))
    if (spec.program.includes('await tools.subagent_oar_codex')) {
      await fns.subagent_oar_codex!({ description: 'do work', prompt: 'solve it' })
    } else if (spec.program.includes('await tools.send_message')) {
      try { await fns.send_message!({ agent: 'codex-1', message: 'again' }) }
      catch (error) { return { ok: false, error: { kind: 'exception', message: String(error) }, output: [] } as never }
    }
    return { ok: true, output: [{ type: 'text', text: 'program done' }] } as never
  }
}

class TestSessionQuery extends (SessionQueryEngine as unknown as new (ctx: Context, config?: object) => SessionQueryEngine) {
  override async searchSessions(): Promise<never> { throw new Error('unused') }
  override async searchEvents(): Promise<never> { throw new Error('unused') }
}

function runCodeResponse(code: string): StreamChunk[] {
  const args = JSON.stringify({ code, description: 'ptc test' })
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: 'run1' as never, name: 'run_code', argumentsDelta: args },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'run1' as never, name: 'run_code', arguments: args } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 10 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

test('PTC root exposes only run_code, keeps control tools as program bindings, and lets a started external become usable next step', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-oar-ptc-'))
  const ctx = new Context()
  t.after(async () => { try { await ctx.fiber.dispose() } finally { await rm(dir, { recursive: true, force: true }) } })
  const adapter = new ScriptedAdapter([
    runCodeResponse('await tools.subagent_oar_codex({ description: "d", prompt: "p" })'),
    runCodeResponse('await tools.send_message({ agent: "codex-1", message: "again" })'),
    textResponse('done'),
  ])
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: 'ptc' } })
  await ctx.plugin(FakePtcRuntime)
  const ptc = ctx.ptcRuntime as unknown as FakePtcRuntime
  await ctx.plugin(JsonlSessionPersistence, { root: join(dir, 'sessions'), compression: 'none' })
  const harness: AgentLoopTestHarness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(TestSessionQuery)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(dir, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  const port = new FakeOarPort()
  const plugin = {
    name: 'oar-orchestrator-ptc-test',
    inject: ['tools', 'agents', 'subagents', 'systemPrompt', 'workingDirectory', 'storageDomain'],
    apply: (pluginCtx: Context, config: never) => applyWithDeps(pluginCtx, config, { port }),
  }
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(plugin as never, { codexEnabled: true, codexPermission: 'inherit', claudeEnabled: true, claudePermission: 'dontAsk' } as never)
  const root = await harness.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: dir })
  assert.deepEqual(ctx.tools.getAll(root).map(tool => tool.name), ['run_code'])
  root.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await root.whenIdle()
  // Step 1's bindings: start tools only, no control tools yet.
  assert.ok(ptc.seenBindings[0]!.includes('subagent_oar_codex'))
  assert.equal(ptc.seenBindings[0]!.includes('interrupt_agent'), false)
  // The start call published a handle; the next step's bindings include the three controls.
  assert.ok(ptc.seenBindings[1]!.includes('send_message'))
  assert.ok(ptc.seenBindings[1]!.includes('list_agents'))
  assert.ok(ptc.seenBindings[1]!.includes('interrupt_agent'))
  assert.deepEqual(port.opened[0]!.calls.map(call => call.kind), ['prompt', 'steer'])
  assert.deepEqual(ctx.tools.getAll(root).map(tool => tool.name), ['run_code'])
})
