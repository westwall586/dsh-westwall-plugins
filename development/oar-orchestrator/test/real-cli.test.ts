/** Opt-in end-to-end through the real OAR runtime and the local Codex / Claude Code CLI. */
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness, type AgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { applyWithDeps } from '../src/index.ts'
import { ScriptedAdapter, send, textResponse, toolCallResponse, waitFor } from './harness.ts'

const RUN = process.env.OAR_REAL_CLI === '1'

class TestSessionQuery extends (SessionQueryEngine as unknown as new (ctx: Context, config?: object) => SessionQueryEngine) {
  override async searchSessions(): Promise<never> { throw new Error('unused') }
  override async searchEvents(): Promise<never> { throw new Error('unused') }
}

type RealRuntime = 'codex' | 'claude'

/**
 * Start an external agent through the plugin's real OAR port and local CLI,
 * wait for the completed notice, then continue the same native session.
 */
async function realCliRoundTrip(t: TestContext, runtime: RealRuntime): Promise<void> {
  const startToolName = runtime === 'codex' ? 'subagent_oar_codex' : 'subagent_oar_claude_code'
  const handleName = runtime === 'codex' ? 'codex-1' : 'claude-1'
  const config = runtime === 'codex'
    ? { codexEnabled: true, codexPermission: 'inherit', claudeEnabled: false, claudePermission: 'dontAsk' }
    : { codexEnabled: false, codexPermission: 'inherit', claudeEnabled: true, claudePermission: 'dontAsk' }

  const dir = await mkdtemp(join(tmpdir(), 'dsh-oar-real-'))
  const ctx = new Context()
  t.after(async () => { try { await ctx.fiber.dispose() } finally { await rm(dir, { recursive: true, force: true }) } })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlSessionPersistence, { root: join(dir, 'sessions'), compression: 'none' })
  const harness: AgentLoopTestHarness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(TestSessionQuery)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(dir, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  const adapter = new ScriptedAdapter([])
  ctx.llm.registerAdapter(['mock'], adapter)
  const plugin = {
    name: 'oar-orchestrator-real-test',
    inject: ['tools', 'agents', 'subagents', 'systemPrompt', 'workingDirectory', 'storageDomain'],
    apply: (pluginCtx: Context, config: never) => applyWithDeps(pluginCtx, config),
  }
  await ctx.plugin(plugin as never, config as never)
  const root: Agent = await harness.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: dir })

  adapter.push(
    toolCallResponse([{ id: 'c1', name: startToolName, args: { description: 'say pong', prompt: 'Reply with exactly the word: pong' } }]),
    textResponse('started'),
    textResponse('seen notice'),
  )
  await send(root, `start an external ${runtime} agent`)
  const engine = ctx.oarOrchestrator!
  await waitFor(() => engine.allRecords()[0]?.phase === 'idle', 170_000)
  const first = engine.allRecords()[0]!
  assert.equal(first.lastOutcome?.stopReason, 'completed')
  assert.match(first.lastOutcome?.text ?? '', /pong/i)
  assert.ok(first.publishedAt !== undefined)
  assert.ok(first.nativeSessionId)
  await waitFor(() => engine.allRecords()[0]?.notice?.state === 'delivered', 10_000)

  // The notice started a new parent turn; let it finish with the scripted reply.
  await waitFor(() => adapter.requests.length >= 3, 10_000)
  await root.whenIdle()

  adapter.push(textResponse('seen second notice'))
  const sendTool = ctx.tools.get('send_message', root)!
  const sent = await sendTool.execute({ agent: handleName, message: 'Reply with exactly the word: ping' }, {
    agent: root, signal: new AbortController().signal, callId: 'c2',
  } as never) as { messageId: string }
  assert.equal(typeof sent.messageId, 'string')
  await waitFor(() => engine.allRecords()[0]?.phase === 'idle' && engine.allRecords()[0]?.lastOutcome?.text !== first.lastOutcome?.text, 170_000)
  const second = engine.allRecords()[0]!
  assert.equal(second.lastOutcome?.stopReason, 'completed')
  assert.match(second.lastOutcome?.text ?? '', /ping/i)
  assert.equal(second.nativeSessionId, first.nativeSessionId)
}

test('real Codex CLI: start, settle notice, then continue the same native session', { skip: !RUN, timeout: 180_000 }, async (t) => {
  await realCliRoundTrip(t, 'codex')
})

test('real Claude Code CLI: start, settle notice, then continue the same native session', { skip: !RUN, timeout: 180_000 }, async (t) => {
  await realCliRoundTrip(t, 'claude')
})
