/** Remote surface for settings, external-handle summaries, and their recorded transcripts. */
import type { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { TranscriptEntry, TranscriptWatch } from './transcript.ts'
import { published } from './state.ts'
import type { ExternalRecord, RuntimeId } from './types.ts'

export interface RuntimeStatus {
  readonly runtime: RuntimeId
  readonly kind: 'available' | 'not_found' | 'unsupported'
  readonly version?: string
  readonly command?: string
  readonly reason?: string
}

export interface RuntimeStatusView {
  readonly runtimes: readonly RuntimeStatus[]
}

const RUNTIMES: readonly RuntimeId[] = ['codex', 'claude']

export interface HandleSummary {
  readonly handleId: string
  readonly runtime: RuntimeId
  readonly name: string
  readonly path: string
  readonly description: string
  readonly phase: ExternalRecord['phase']
  readonly cwd: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly publishedAt?: number
  readonly nativeSessionId?: string
  readonly active?: { readonly startedAt: number }
  readonly lastOutcome?: {
    readonly stopReason: NonNullable<ExternalRecord['lastOutcome']>['stopReason']
    readonly endedAt: number
    readonly diagnostic?: string
  }
}

export interface HandleDetail extends HandleSummary {
  readonly lastOutcomeText?: string
}

export interface HandleTreeEvent {
  readonly handles: readonly HandleSummary[]
}

export type TranscriptStreamEvent =
  | { readonly kind: 'snapshot'; readonly handle: HandleDetail; readonly entries: readonly TranscriptEntry[] }
  | { readonly kind: 'records'; readonly entries: readonly TranscriptEntry[] }
  | { readonly kind: 'handle'; readonly handle: HandleDetail }

function summaryOf(record: ExternalRecord): HandleSummary {
  return {
    handleId: record.handleId,
    runtime: record.runtime,
    name: record.name,
    path: record.path,
    description: record.description,
    phase: record.phase,
    cwd: record.cwd,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.publishedAt === undefined ? {} : { publishedAt: record.publishedAt }),
    ...(record.nativeSessionId === undefined ? {} : { nativeSessionId: record.nativeSessionId }),
    ...(record.active === undefined ? {} : { active: { startedAt: record.active.startedAt } }),
    ...(record.lastOutcome === undefined ? {} : {
      lastOutcome: {
        stopReason: record.lastOutcome.stopReason,
        endedAt: record.lastOutcome.endedAt,
        ...(record.lastOutcome.diagnostic === undefined ? {} : { diagnostic: record.lastOutcome.diagnostic }),
      },
    }),
  }
}

function detailOf(record: ExternalRecord): HandleDetail {
  return {
    ...summaryOf(record),
    ...(record.lastOutcome?.text === undefined ? {} : { lastOutcomeText: record.lastOutcome.text }),
  }
}

/** Make an OAR record lossless over the Gateway's JSON-only stream items. */
function wireValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function invocationSignal(ctx: Context): AbortSignal | undefined {
  return (ctx as unknown as { readonly invocation?: { readonly signal?: AbortSignal } }).invocation?.signal
}

export function handleSummaries(records: Iterable<ExternalRecord>): HandleSummary[] {
  return [...records].filter(published).map(summaryOf).sort((a, b) => a.createdAt - b.createdAt)
}

/** Host service exposed to the browser as the `oarRuntime` Remote namespace. */
export class OarRuntimeRemote extends TypertRemoteService {
  static inject = ['oarOrchestrator']

  constructor(ctx: Context) {
    super(ctx, 'oarRuntime')
  }

  status(): RuntimeStatusView {
    const engine = this.ctx.oarOrchestrator
    return {
      runtimes: RUNTIMES.map(runtime => {
        const info = engine?.installations.get(runtime)
        return {
          runtime,
          kind: info?.kind ?? 'not_found',
          ...(info?.version === undefined ? {} : { version: info.version }),
          ...(info?.command === undefined ? {} : { command: info.command }),
          ...(info?.reason === undefined ? {} : { reason: info.reason }),
        }
      }),
    }
  }

  async refresh(): Promise<RuntimeStatusView> {
    await this.ctx.oarOrchestrator?.refreshAvailability()
    return this.status()
  }

  /** Snapshot first, then a fresh snapshot whenever this Session tree's handles change. */
  async *watchTree(sessionId: string): AsyncGenerator<HandleTreeEvent, void, void> {
    const engine = this.ctx.oarOrchestrator
    if (engine === undefined) {
      yield { handles: [] }
      return
    }
    const signal = invocationSignal(this.ctx)
    let dirty = true
    let wake: (() => void) | undefined
    const changed = (): void => {
      dirty = true
      wake?.()
      wake = undefined
    }
    const aborted = (): void => {
      wake?.()
      wake = undefined
    }
    const stopChanges = engine.onChanged(changed)
    signal?.addEventListener('abort', aborted, { once: true })
    let last = ''
    try {
      while (!signal?.aborted) {
        if (!dirty) {
          await new Promise<void>(resolve => { wake = resolve })
          continue
        }
        dirty = false
        const handles = handleSummaries(engine.recordsForView(sessionId))
        const encoded = JSON.stringify(handles)
        if (encoded === last) continue
        last = encoded
        yield wireValue({ handles })
      }
    } finally {
      stopChanges()
      signal?.removeEventListener('abort', aborted)
    }
  }

  /**
   * Replay one handle's journal (every OAR stream segment, in order), then
   * follow new records and handle-state changes until the view closes.
   */
  async *watchTranscript(handleId: string): AsyncGenerator<TranscriptStreamEvent, void, void> {
    const engine = this.ctx.oarOrchestrator
    if (engine === undefined) throw new Error('oarRuntime: the orchestrator is not available')
    const record = engine.getRecord(handleId)
    if (record === undefined || !published(record)) throw new Error(`oarRuntime: no external subagent ${handleId}`)
    const transcripts = engine.transcripts
    if (transcripts === undefined) throw new Error('oarRuntime: transcript recording is unavailable')
    const rootSessionId = record.rootSessionId
    const signal = invocationSignal(this.ctx)
    const queued: TranscriptEntry[] = []
    let handleDirty = true
    let wake: (() => void) | undefined
    const poke = (): void => {
      wake?.()
      wake = undefined
    }
    const offChanged = engine.onChanged(root => {
      if (root !== rootSessionId) return
      handleDirty = true
      poke()
    })
    const onAbort = (): void => poke()
    signal?.addEventListener('abort', onAbort, { once: true })
    let watch: TranscriptWatch
    try {
      watch = await transcripts.openWatch(handleId, entry => {
        queued.push(entry)
        poke()
      })
    } catch (error: unknown) {
      offChanged()
      signal?.removeEventListener('abort', onAbort)
      throw error
    }
    try {
      const initial = detailOf(engine.getRecord(handleId) ?? record)
      let sentHandle = JSON.stringify(initial)
      yield wireValue({ kind: 'snapshot' as const, handle: initial, entries: watch.entries })
      while (!signal?.aborted) {
        if (queued.length > 0) {
          const entries = queued.splice(0)
          yield wireValue({ kind: 'records' as const, entries })
          continue
        }
        if (handleDirty) {
          handleDirty = false
          const current = engine.getRecord(handleId)
          if (current !== undefined) {
            const detail = detailOf(current)
            const encoded = JSON.stringify(detail)
            if (encoded !== sentHandle) {
              sentHandle = encoded
              yield wireValue({ kind: 'handle' as const, handle: detail })
            }
          }
          continue
        }
        await new Promise<void>(resolve => { wake = resolve })
      }
    } finally {
      watch.close()
      offChanged()
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

Object.defineProperty(OarRuntimeRemote.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
  configurable: true,
  value: Object.freeze({
    version: 1,
    methods: [
      { method: 'status', invocation: { kind: 'direct' } },
      { method: 'refresh', invocation: { kind: 'direct' } },
      { method: 'watchTree', invocation: { kind: 'direct' }, mode: 'stream' },
      { method: 'watchTranscript', invocation: { kind: 'direct' }, mode: 'stream' },
    ],
  }),
})
