/** Shared test harness: real DSH AgentLoop + SubagentRuntime, fake OAR sessions. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import {
  mountAgentLoopTestDependencies, mountAgentLoopTestHarness, type AgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  createUserMessage, LlmAdapter, type StreamChunk, type UserMessage,
} from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import * as ToolControl from '@deepseek-ai/dsh-tool-subagent-control'
import * as ToolSubagent from '@deepseek-ai/dsh-tool-subagent'
import { applyWithDeps, Config } from '../src/index.ts'
import { TranscriptLog } from '../src/transcript.ts'
import type { RawEvent } from '../src/oar/types.ts'
import type {
  OarAdmission, OarInputTerminal, OarInstallation, OarOpenRequest, OarPort, OarSession, OarTurnOutcome, OarWaitResult,
} from '../src/oar/types.ts'
import type { ExternalRecord, PolicySnapshot, RuntimeId } from '../src/types.ts'

export function textResponse(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

export function toolCallResponse(calls: readonly { id: string; name: string; args: object }[]): StreamChunk[] {
  const chunks: StreamChunk[] = []
  calls.forEach((call, index) => {
    const argumentsJson = JSON.stringify(call.args)
    chunks.push(
      { type: 'block-start', index, blockType: 'tool-call' },
      { type: 'tool-call-delta', index, id: call.id as never, name: call.name, argumentsDelta: argumentsJson },
      { type: 'block-end', index, block: { type: 'tool-call', id: call.id as never, name: call.name, arguments: argumentsJson } },
    )
  })
  chunks.push({ type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }, { type: 'finish', reason: { kind: 'tool-calls' } })
  return chunks
}

/** One scriptable adapter; each script entry is a chunk list or a function returning one. */
export class ScriptedAdapter extends LlmAdapter {
  readonly requests: Array<{ readonly tools: string[]; readonly messages: unknown }> = []
  private readonly script: Array<StreamChunk[] | (() => StreamChunk[])>

  constructor(script: Array<StreamChunk[] | (() => StreamChunk[])>) {
    super()
    this.script = [...script]
  }

  push(...entries: Array<StreamChunk[] | (() => StreamChunk[])>): void {
    this.script.push(...entries)
  }

  async *stream(options: Parameters<LlmAdapter['stream']>[0]): AsyncIterable<StreamChunk> {
    this.requests.push({ tools: (options.tools ?? []).map(tool => tool.name), messages: options.messages })
    const entry = this.script.shift()
    if (entry === undefined) throw new Error('ScriptedAdapter: script exhausted')
    const chunks = typeof entry === 'function' ? entry() : entry
    for (const chunk of chunks) yield chunk
  }
}

/** Send one user message and wait for the agent's current turn(s) to become idle. */
export async function send(agent: Agent, text: string): Promise<void> {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await agent.whenIdle()
}

export class FakeOarSession implements OarSession {
  readonly id: string
  readonly runtime: RuntimeId
  readonly canSteer = true
  readonly queueDurable = false
  readonly calls: Array<{ kind: 'prompt' | 'steer' | 'abort'; text?: string; inputId?: string }> = []
  readonly disposals = { count: 0 }
  private nextSeq = 1
  private readonly terminals: OarInputTerminal[] = []
  private readonly openInputs = new Set<string>()
  private pending: {
    afterSeq: number
    inputId: string
    resolve: (value: OarWaitResult) => void
  } | undefined
  private settledOutput: string | undefined
  /** Test fault injection: the next prompt call throws this. */
  failNextPrompt: Error | undefined
  private readonly recordSink: ((record: RawEvent) => void) | undefined

  constructor(id: string, runtime: RuntimeId, recordSink?: (record: RawEvent) => void) {
    this.id = id
    this.runtime = runtime
    this.recordSink = recordSink
  }

  /** Emit one raw OAR record as if the real adapter observed it. */
  emitRaw(record: RawEvent): void {
    this.recordSink?.(record)
  }

  async prompt(text: string, inputId: string): Promise<OarAdmission> {
    this.calls.push({ kind: 'prompt', text, inputId })
    if (this.failNextPrompt !== undefined) {
      const error = this.failNextPrompt
      this.failNextPrompt = undefined
      throw error
    }
    return this.accept('prompt', inputId)
  }

  async steer(text: string, inputId: string): Promise<OarAdmission> {
    this.calls.push({ kind: 'steer', text, inputId })
    if (this.pending === undefined) return { kind: 'rejected', code: 'no_active_turn', reason: 'no active turn' }
    this.openInputs.add(inputId)
    return { kind: 'accepted', seq: this.nextSeq++ }
  }

  private accept(kind: 'prompt' | 'steer', inputId: string): OarAdmission {
    const seq = this.nextSeq++
    this.openInputs.add(inputId)
    this.pending = { afterSeq: seq, inputId, resolve: () => undefined }
    return { kind: 'accepted', seq }
  }

  async abort(): Promise<OarAdmission> {
    this.calls.push({ kind: 'abort' })
    if (this.pending === undefined) return { kind: 'rejected', code: 'no_active_turn', reason: 'no active turn' }
    const pending = this.pending
    this.pending = undefined
    for (const inputId of this.openInputs) this.terminals.push({ inputId, state: 'dropped' })
    this.openInputs.clear()
    pending.resolve({ kind: 'turn', outcome: { kind: 'aborted' } })
    return { kind: 'accepted', seq: pending.afterSeq }
  }

  waitForTurnEnd(afterSeq: number, inputId: string): Promise<OarWaitResult> {
    void afterSeq
    void inputId
    const pending = this.pending
    if (pending === undefined) return Promise.resolve({ kind: 'handled' })
    return new Promise((resolve) => {
      pending.resolve = resolve
    })
  }

  /** Complete the current turn with a controlled outcome and final text. */
  finish(outcome: OarTurnOutcome = { kind: 'completed' }, text = 'done'): void {
    this.settledOutput = text
    const pending = this.pending
    this.pending = undefined
    for (const inputId of this.openInputs) this.terminals.push({ inputId, state: 'consumed' })
    this.openInputs.clear()
    pending?.resolve({ kind: 'turn', outcome })
  }

  drainInputTerminals(): readonly OarInputTerminal[] {
    return this.terminals.splice(0)
  }

  resetOutput(): void {
    this.settledOutput = undefined
  }

  outputText(): string | undefined {
    return this.settledOutput
  }

  async dispose(): Promise<void> {
    this.disposals.count += 1
  }
}

export class FakeOarPort implements OarPort {
  readonly opened: FakeOarSession[] = []
  readonly probes: RuntimeId[] = []
  available: Record<RuntimeId, boolean> = { codex: true, claude: true }
  nextPromptError: Error | undefined
  private openCount = 0

  async probe(runtime: RuntimeId): Promise<OarInstallation> {
    this.probes.push(runtime)
    return this.available[runtime]
      ? { kind: 'available', version: `${runtime}-fake-1` }
      : { kind: 'not_found' }
  }

  async open(request: OarOpenRequest): Promise<OarSession> {
    void request
    this.openCount += 1
    const session = new FakeOarSession(request.resume ?? `native-${this.openCount}`, request.runtime, request.onRecord)
    if (this.nextPromptError !== undefined) {
      session.failNextPrompt = this.nextPromptError
      this.nextPromptError = undefined
    }
    this.opened.push(session)
    return session
  }

  last(): FakeOarSession {
    const session = this.opened.at(-1)
    if (session === undefined) throw new Error('no OAR session was opened')
    return session
  }
}

/** Search-only SessionQuery; point reads are enough for subagent listing. */
class TestSessionQuery extends (SessionQueryEngine as unknown as new (ctx: Context, config?: object) => SessionQueryEngine) {
  override async searchSessions(): Promise<never> {
    throw new Error('search is not configured in this test')
  }

  override async searchEvents(): Promise<never> {
    throw new Error('search is not configured in this test')
  }
}

export interface BootOptions {
  readonly port?: FakeOarPort
  readonly config?: Partial<Record<'codexEnabled' | 'claudeEnabled' | 'codexPermission' | 'claudePermission', unknown>>
  /** Runs after the root Agent exists and before the orchestrator plugin loads. */
  readonly beforePlugin?: (ctx: Context, root: Agent) => Promise<void>
}

export interface Booted {
  readonly ctx: Context
  readonly harness: AgentLoopTestHarness
  readonly adapter: ScriptedAdapter
  readonly port: FakeOarPort
  readonly rootDir: string
  readonly transcripts: TranscriptLog
  root: Agent
  pluginFiber?: { dispose(): Promise<void> | void }
  dispose(): Promise<void>
}

/** Boot a real DSH test composition with the orchestrator plugin mounted via its test seam. */
export async function boot(options: BootOptions = {}): Promise<Booted> {
  const port = options.port ?? new FakeOarPort()
  const rootDir = await mkdtemp(join(tmpdir(), 'dsh-oar-orchestrator-'))
  const ctx = new Context()
  const adapter = new ScriptedAdapter([])
  const transcripts = new TranscriptLog(join(rootDir, 'transcripts'))
  const booted: Booted = {
    ctx,
    adapter,
    port,
    transcripts,
    rootDir,
    harness: undefined as unknown as AgentLoopTestHarness,
    root: undefined as unknown as Agent,
    async dispose() {
      try { await ctx.fiber.dispose() } finally { await rm(rootDir, { recursive: true, force: true }) }
    },
  }
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlSessionPersistence, { root: join(rootDir, 'sessions'), compression: 'none' })
  booted.harness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(TestSessionQuery)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(ToolSubagent, { provider: 'spawn', toolName: 'subagent' })
  await ctx.plugin(ToolControl, { interrupt: false })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(rootDir, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  ctx.llm.registerAdapter(['mock'], adapter)
  booted.root = await booted.harness.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: rootDir })

  if (options.beforePlugin !== undefined) await options.beforePlugin(ctx, booted.root)

  const merged: Record<string, unknown> = {
    codexEnabled: true,
    codexPermission: 'inherit',
    claudeEnabled: true,
    claudePermission: 'dontAsk',
    ...options.config,
  }
  const plugin = {
    name: 'oar-orchestrator-test',
    inject: ['tools', 'agents', 'subagents', 'systemPrompt', 'workingDirectory', 'storageDomain'],
    apply: (pluginCtx: Context, config: never) => applyWithDeps(pluginCtx, config, { port, transcripts }),
  }
  await ctx.plugin(plugin as never, merged as never)
  return booted
}

/** A root Agent only (no orchestrator), for comparing raw DSH tool surfaces. */
export async function bootPlain(rootDir?: string): Promise<{ ctx: Context; adapter: ScriptedAdapter; root: Agent; dispose(): Promise<void> }> {
  const dir = rootDir ?? await mkdtemp(join(tmpdir(), 'dsh-oar-plain-'))
  const ctx = new Context()
  const adapter = new ScriptedAdapter([])
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlSessionPersistence, { root: join(dir, 'sessions'), compression: 'none' })
  const harness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(TestSessionQuery)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(ToolSubagent, { provider: 'spawn', toolName: 'subagent' })
  await ctx.plugin(ToolControl, { interrupt: false })
  ctx.llm.registerAdapter(['mock'], adapter)
  const root = await harness.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: dir })
  return {
    ctx, adapter, root,
    async dispose() {
      try { await ctx.fiber.dispose() } finally { await rm(dir, { recursive: true, force: true }) }
    },
  }
}

export interface StoredRecordView extends ExternalRecord {}

export { randomUUID }

/** Poll an observable condition instead of relying on fixed sleeps. */
export async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

/** Register stub providers and official one-shot delegation tools (codex + claude-code). */
export async function seedOfficialSubagentProviders(ctx: Context): Promise<void> {
  const capabilities = { agentOptions: false, agentPreset: false, outputSchema: false, depthLimit: false }
  if (ctx.subagents === undefined) throw new Error('subagent service is not mounted')
  for (const [provider, toolName] of [['codex', 'subagent_codex'], ['claude-code', 'subagent_claude_code']] as const) {
    ctx.subagents.registerProvider({
      name: provider, capabilities, inheritsParentContext: false,
      start: async () => { throw new Error('stub provider must not start in this test') },
    })
    await ctx.plugin(ToolSubagent as never, { provider, toolName, maxDepth: 'provider-managed' } as never)
  }
}
