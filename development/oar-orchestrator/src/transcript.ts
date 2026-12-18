/** Append-only per-handle OAR record journals and live watchers. */
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RawEvent } from '@botiverse/oar'

/** One OAR record and the fresh stream it belongs to. `seq` restarts at zero on every resume. */
export interface TranscriptEntry {
  readonly segment: string
  readonly record: RawEvent
}

export interface TranscriptWatch {
  readonly entries: readonly TranscriptEntry[]
  close(): void
}

type TranscriptListener = (entry: TranscriptEntry) => void

function isEntry(value: unknown): value is TranscriptEntry {
  if (value === null || typeof value !== 'object') return false
  const entry = value as { segment?: unknown; record?: unknown }
  return typeof entry.segment === 'string' && entry.segment.length > 0
    && entry.record !== null && typeof entry.record === 'object'
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/**
 * Records are grouped by the OAR session that produced them. A handle keeps
 * every segment across restarts; its file is JSON Lines so a partial last line
 * is ignored when the next process reads it.
 */
export class TranscriptLog {
  private readonly directory: string
  private readonly loaded = new Map<string, TranscriptEntry[]>()
  private readonly loading = new Map<string, Promise<TranscriptEntry[]>>()
  private readonly tails = new Map<string, Promise<void>>()
  private readonly listeners = new Map<string, Set<TranscriptListener>>()
  private readonly unterminated = new Set<string>()

  constructor(directory: string) {
    this.directory = directory
  }

  private pathFor(handleId: string): string {
    return join(this.directory, `${encodeURIComponent(handleId)}.jsonl`)
  }

  private async load(handleId: string): Promise<TranscriptEntry[]> {
    const cached = this.loaded.get(handleId)
    if (cached !== undefined) return cached
    const inFlight = this.loading.get(handleId)
    if (inFlight !== undefined) return inFlight
    const loading = (async () => {
      let text = ''
      try {
        text = await readFile(this.pathFor(handleId), 'utf8')
      } catch (error: unknown) {
        if (!isMissing(error)) console.warn('[oar-orchestrator] transcript read failed:', error)
      }
      // A crash can leave a complete record without its newline, or a partial
      // record without one. The next append starts on a fresh line so it can
      // never be glued onto that leftover.
      if (text.length > 0 && !text.endsWith('\n')) this.unterminated.add(handleId)
      const entries: TranscriptEntry[] = []
      for (const line of text.split('\n')) {
        if (line.trim().length === 0) continue
        try {
          const parsed: unknown = JSON.parse(line)
          if (isEntry(parsed)) entries.push(parsed)
        } catch {
          // A partially written last line is the usual cause; later lines are still independent.
        }
      }
      this.loaded.set(handleId, entries)
      this.loading.delete(handleId)
      return entries
    })()
    this.loading.set(handleId, loading)
    try {
      return await loading
    } catch (error: unknown) {
      this.loading.delete(handleId)
      throw error
    }
  }

  /** Serialize work per handle so a snapshot and a subscription never interleave with an append. */
  private enqueue<T>(handleId: string, task: (entries: TranscriptEntry[]) => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(handleId) ?? Promise.resolve()
    const result = previous.catch(() => undefined).then(async () => task(await this.load(handleId)))
    this.tails.set(handleId, result.then(() => undefined, () => undefined))
    return result
  }

  private notify(handleId: string, entry: TranscriptEntry): void {
    for (const listener of [...(this.listeners.get(handleId) ?? [])]) {
      try { listener(entry) } catch { /* A watcher never breaks journaling. */ }
    }
  }

  /** Append one record. Persistence failures are logged; the stream keeps running. */
  append(handleId: string, segment: string, record: RawEvent): void {
    const entry: TranscriptEntry = { segment, record }
    void this.enqueue(handleId, async entries => {
      entries.push(entry)
      this.notify(handleId, entry)
      try {
        await mkdir(this.directory, { recursive: true, mode: 0o700 })
        const prefix = this.unterminated.delete(handleId) ? '\n' : ''
        await appendFile(this.pathFor(handleId), `${prefix}${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 })
      } catch (error: unknown) {
        console.warn('[oar-orchestrator] transcript write failed:', error)
      }
    }).catch((error: unknown) => {
      console.warn('[oar-orchestrator] transcript append failed:', error)
    })
  }

  async entries(handleId: string): Promise<readonly TranscriptEntry[]> {
    return this.enqueue(handleId, entries => [...entries])
  }

  /** Let every queued append finish before the plugin hands the runtime back. */
  async flush(): Promise<void> {
    await Promise.all([...this.tails.values()].map(tail => tail.catch(() => undefined)))
  }

  /** Read everything already recorded, then receive every later entry in order. */
  openWatch(handleId: string, onEntry: TranscriptListener): Promise<TranscriptWatch> {
    return this.enqueue(handleId, entries => {
      let listeners = this.listeners.get(handleId)
      if (listeners === undefined) {
        listeners = new Set()
        this.listeners.set(handleId, listeners)
      }
      listeners.add(onEntry)
      let closed = false
      return {
        entries: [...entries],
        close: () => {
          if (closed) return
          closed = true
          listeners.delete(onEntry)
          if (listeners.size === 0) this.listeners.delete(handleId)
        },
      }
    })
  }
}
