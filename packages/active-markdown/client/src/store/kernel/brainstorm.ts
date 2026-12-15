/** One document's Brainstorm draft, autosave, and conflict state, owned by the crate. */
import type { HostBridge } from '../../context.ts'
import type { WriteIntent, WriteTextResult } from '../../edit/model.ts'
import {
  createMapSession,
  mapEditable,
  mapReduce,
  type MapEvent,
  type MapInput,
  type MapSession,
  type MapSourceSnapshot,
  type MapWrite,
} from '../../brainstorm/model.ts'

export interface BrainstormSlot {
  session: MapSession | null
  nextRevision: number
  listeners: Set<() => void>
}

export interface BrainstormSaved {
  text: string
  result: Extract<WriteTextResult, { status: 'saved' }>
}

export type MapSaveOutcome = 'clean' | 'stale' | 'failed' | 'unwritable'

export interface BrainstormDeps {
  host(): Promise<HostBridge>
  /** Autosave debounce; tests pass a small value. */
  autosaveMs?: number
}

export interface Brainstorm {
  getState(): MapSession | null
  subscribe(listener: () => void): () => void
  /** Open or reconcile the map; an unresolved draft is never silently replaced. */
  open(input: MapInput, snapshot: MapSourceSnapshot): void
  edit(text: string): void
  retry(): Promise<MapSaveOutcome>
  overwrite(): Promise<MapSaveOutcome>
  flush(): Promise<MapSaveOutcome>
  discard(): void
  dispose(): void
  onSaved(listener: (saved: BrainstormSaved) => void): () => void
}

export function createBrainstormSlot(): BrainstormSlot {
  return { session: null, nextRevision: 0, listeners: new Set() }
}

function sameWrite(a: MapWrite | null, b: MapWrite | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  return a.sessionId === b.sessionId && a.path === b.path
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createBrainstorm(deps: BrainstormDeps, slot: BrainstormSlot): Brainstorm {
  const delay = deps.autosaveMs ?? 500
  const savedListeners = new Set<(saved: BrainstormSaved) => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<MapSaveOutcome> | null = null
  let generation = 0

  const notify = (): void => {
    for (const listener of [...slot.listeners]) listener()
  }

  const clearTimer = (): void => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }

  const apply = (event: MapEvent): void => {
    const current = slot.session
    if (current === null) return
    const next = mapReduce(current, event)
    if (next === current) return
    slot.session = next
    notify()
  }

  const notifySaved = (saved: BrainstormSaved): void => {
    for (const listener of [...savedListeners]) listener(saved)
  }

  const schedule = (): void => {
    if (timer !== undefined) return
    const session = slot.session
    if (session === null || session.save.status !== 'dirty' || !mapEditable(session.input)) return
    timer = setTimeout(() => {
      timer = undefined
      void runSave('replace')
    }, delay)
  }

  const runSave = (intent: 'replace' | 'overwrite'): Promise<MapSaveOutcome> => {
    if (inFlight !== null) return inFlight
    const session = slot.session
    if (session === null) return Promise.resolve('clean')
    if (!mapEditable(session.input)) return Promise.resolve('unwritable')
    if (intent === 'replace') {
      if (session.save.status === 'clean') return Promise.resolve('clean')
      if (session.save.status === 'stale') return Promise.resolve('stale')
    }
    const write = session.input.kind === 'plaintext' ? session.input.write : null
    if (write === null) return Promise.resolve('unwritable')
    const text = session.draft
    const token = generation
    const writeIntent: WriteIntent = intent === 'overwrite'
      ? { kind: 'overwrite' }
      : { kind: 'replace', version: session.base.version }
    clearTimer()
    apply({ type: 'save-start' })
    const promise = (async (): Promise<MapSaveOutcome> => {
      try {
        const bridge = await deps.host()
        const result = await bridge.writeText({
          sessionId: write.sessionId,
          path: write.path,
          text,
          intent: writeIntent,
        })
        if (token !== generation) return 'clean'
        if (result.status === 'saved') {
          apply({ type: 'saved', text, version: result.version })
          notifySaved({ text, result })
          return 'clean'
        }
        if (result.status === 'stale') {
          apply({ type: 'stale' })
          return 'stale'
        }
        apply({ type: 'failed', failure: result, overwrite: intent === 'overwrite' })
        return 'failed'
      } catch (error) {
        if (token !== generation) return 'clean'
        apply({
          type: 'failed',
          failure: { status: 'error', message: messageOf(error) },
          overwrite: intent === 'overwrite',
        })
        return 'failed'
      }
    })()
    const tracked = promise.finally(() => {
      if (inFlight === tracked) inFlight = null
      if (token === generation) schedule()
    })
    inFlight = tracked
    return tracked
  }

  const flush = async (): Promise<MapSaveOutcome> => {
    for (;;) {
      const session = slot.session
      if (session === null) return 'clean'
      if (session.save.status === 'clean') return 'clean'
      if (!mapEditable(session.input)) return 'unwritable'
      if (session.save.status === 'stale') return 'stale'
      if (session.save.status === 'saving') {
        if (inFlight === null) return 'clean'
        const outcome = await inFlight
        if (outcome !== 'clean') return outcome
        continue
      }
      const outcome = await runSave('replace')
      if (outcome !== 'clean') return outcome
    }
  }

  const open = (input: MapInput, snapshot: MapSourceSnapshot): void => {
    const existing = slot.session
    if (existing !== null
      && existing.input.kind === input.kind
      && existing.base.version === snapshot.version
      && existing.base.text === snapshot.text) {
      const existingWrite = existing.input.kind === 'plaintext' ? existing.input.write : null
      const nextWrite = input.kind === 'plaintext' ? input.write : null
      if (existing.save.status === 'clean' && !sameWrite(existingWrite, nextWrite)) {
        generation += 1
        clearTimer()
        inFlight = null
        slot.nextRevision += 1
        slot.session = createMapSession(input, snapshot, slot.nextRevision)
        notify()
      } else if (existing.save.status === 'dirty') {
        schedule()
      }
      return
    }
    // A draft or unresolved save owns the session; the caller must discard it explicitly.
    if (existing !== null && existing.save.status !== 'clean') {
      if (existing.save.status === 'dirty') schedule()
      return
    }
    generation += 1
    clearTimer()
    inFlight = null
    slot.nextRevision += 1
    slot.session = createMapSession(input, snapshot, slot.nextRevision)
    notify()
  }

  const edit = (text: string): void => {
    const before = slot.session
    if (before === null) return
    apply({ type: 'edit', text })
    const after = slot.session
    if (after === before) return
    if (after === null) return
    if (after.save.status === 'clean') clearTimer()
    else if (after.save.status === 'dirty') schedule()
  }

  const discard = (): void => {
    generation += 1
    clearTimer()
    inFlight = null
    const had = slot.session !== null
    slot.session = null
    if (had) notify()
  }

  return {
    getState: () => slot.session,
    subscribe(listener) {
      slot.listeners.add(listener)
      return () => {
        slot.listeners.delete(listener)
      }
    },
    open,
    edit,
    retry: () => {
      const session = slot.session
      if (session !== null && session.save.status === 'failed' && session.save.overwrite) {
        return runSave('overwrite')
      }
      return flush()
    },
    overwrite: () => runSave('overwrite'),
    flush,
    discard,
    dispose() {
      generation += 1
      clearTimer()
      inFlight = null
      slot.session = null
      slot.listeners.clear()
      savedListeners.clear()
    },
    onSaved(listener) {
      savedListeners.add(listener)
      return () => {
        savedListeners.delete(listener)
      }
    },
  }
}
