/** Client-side live views of host handle summaries and OAR transcripts. */
import { initialSessionView, reduceSessionView, type SessionView } from '@botiverse/oar/observe'
import type { RawEvent } from '@botiverse/oar'
import type {
  HandleDetail, HandleSummary, HandleTreeEvent, LiveRuntimeApi, TranscriptEntry, TranscriptStreamEvent, WatchTranscriptStream,
  WatchTreeStream,
} from './api.ts'

export interface HandleSnapshot {
  readonly handles: readonly HandleSummary[]
  readonly loaded: boolean
  readonly error?: string
}

const EMPTY_HANDLES: HandleSnapshot = { handles: [], loaded: false }

/** One Session's live handle list. The remote stream exists only while someone listens. */
export class HandleWatch {
  private snapshot: HandleSnapshot = EMPTY_HANDLES
  private readonly listeners = new Set<() => void>()
  private stream: WatchTreeStream | undefined

  constructor(private readonly api: LiveRuntimeApi, readonly sessionId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.start()
    let open = true
    return () => {
      if (!open) return
      open = false
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.stop()
    }
  }

  readonly getSnapshot = (): HandleSnapshot => this.snapshot

  private set(next: HandleSnapshot): void {
    if (next === this.snapshot) return
    this.snapshot = next
    for (const listener of [...this.listeners]) listener()
  }

  private start(): void {
    if (this.stream !== undefined) return
    const stream = this.api.watchTree(this.sessionId)
    this.stream = stream
    void this.consume(stream)
  }

  private async consume(stream: WatchTreeStream): Promise<void> {
    try {
      for await (const event of stream) {
        if (this.stream !== stream) return
        const next = event as HandleTreeEvent
        this.set({ handles: next.handles, loaded: true })
      }
    } catch (error: unknown) {
      if (this.stream !== stream) return
      this.set({ handles: this.snapshot.handles, loaded: true, error: messageOf(error) })
    }
  }

  private stop(): void {
    const stream = this.stream
    this.stream = undefined
    stream?.dispose()
  }

  dispose(): void {
    this.listeners.clear()
    this.stop()
  }
}

export class HandleRegistry {
  private readonly stores = new Map<string, HandleWatch>()

  constructor(private readonly api: LiveRuntimeApi) {}

  watch(sessionId: string): HandleWatch {
    let store = this.stores.get(sessionId)
    if (store === undefined) {
      store = new HandleWatch(this.api, sessionId)
      this.stores.set(sessionId, store)
    }
    return store
  }

  dispose(): void {
    for (const store of this.stores.values()) store.dispose()
    this.stores.clear()
  }
}

export interface TranscriptSnapshot {
  readonly loaded: boolean
  readonly handle?: HandleDetail
  readonly view?: SessionView
  readonly error?: string
}

const EMPTY_TRANSCRIPT: TranscriptSnapshot = { loaded: false }

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** One handle's replayed OAR record stream folded with OAR's own SessionView reducer. */
export class TranscriptWatch {
  private snapshot: TranscriptSnapshot = EMPTY_TRANSCRIPT
  private readonly listeners = new Set<() => void>()
  private stream: WatchTranscriptStream | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private pendingNotify = false

  constructor(private readonly api: LiveRuntimeApi, readonly handleId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.start()
    let open = true
    return () => {
      if (!open) return
      open = false
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.stop()
    }
  }

  readonly getSnapshot = (): TranscriptSnapshot => this.snapshot

  private notify(): void {
    this.pendingNotify = false
    this.timer = undefined
    for (const listener of [...this.listeners]) listener()
  }

  private scheduleNotify(): void {
    if (this.pendingNotify) return
    this.pendingNotify = true
    // Text deltas arrive per token on some runtimes; repaint at most once per
    // short frame interval instead of once per record.
    this.timer = setTimeout(() => this.notify(), 40)
  }

  private apply(view: SessionView, entries: readonly TranscriptEntry[]): SessionView {
    let next = view
    for (const entry of entries) {
      next = reduceSessionView(next, entry.record as RawEvent, entry.segment)
    }
    return next
  }

  private start(): void {
    if (this.stream !== undefined) return
    this.snapshot = EMPTY_TRANSCRIPT
    const stream = this.api.watchTranscript(this.handleId)
    this.stream = stream
    void this.consume(stream)
  }

  private async consume(stream: WatchTranscriptStream): Promise<void> {
    try {
      for await (const raw of stream) {
        if (this.stream !== stream) return
        const event = raw as TranscriptStreamEvent
        if (event.kind === 'snapshot') {
          let view = initialSessionView(event.handle.nativeSessionId)
          view = this.apply(view, event.entries)
          this.snapshot = { loaded: true, handle: event.handle, view }
          this.notify()
          continue
        }
        if (event.kind === 'records') {
          if (this.snapshot.view === undefined) continue
          const view = this.apply(this.snapshot.view, event.entries)
          this.snapshot = { ...this.snapshot, view }
          this.scheduleNotify()
          continue
        }
        if (event.kind === 'handle') {
          this.snapshot = { ...this.snapshot, handle: event.handle }
          this.scheduleNotify()
        }
      }
    } catch (error: unknown) {
      if (this.stream !== stream) return
      this.snapshot = { ...this.snapshot, loaded: true, error: messageOf(error) }
      this.notify()
    }
  }

  private stop(): void {
    const stream = this.stream
    this.stream = undefined
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    this.pendingNotify = false
    stream?.dispose()
  }

  dispose(): void {
    this.listeners.clear()
    this.stop()
  }
}

export class TranscriptRegistry {
  private readonly stores = new Map<string, TranscriptWatch>()

  constructor(private readonly api: LiveRuntimeApi) {}

  watch(handleId: string): TranscriptWatch {
    let store = this.stores.get(handleId)
    if (store === undefined) {
      store = new TranscriptWatch(this.api, handleId)
      this.stores.set(handleId, store)
    }
    return store
  }

  dispose(): void {
    for (const store of this.stores.values()) store.dispose()
    this.stores.clear()
  }
}
