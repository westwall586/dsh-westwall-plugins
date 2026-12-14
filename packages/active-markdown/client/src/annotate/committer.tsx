/**
 * The session-scoped committer that owns "sent, so clear". It renders nothing
 * and sits in `conversation.input.left`, so it exists wherever a composer
 * exists and outlives every document tab.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { HostBridge, UseConversation, UseInput } from '../context.ts'
import {
  initialCommitterState,
  observeCommitter,
  presentRoundIdsOfDraft,
  runCommitterEffects,
  sentRoundIdsOfNodes,
  settleCommitterState,
  type CommitterState,
  type PendingEntry,
  type PendingHub,
} from './committer.ts'
import type { DocumentStore } from '../store/index.ts'

const RETRY_MS = 2000

export interface CommitterInjected {
  /** The plugin-level document store; a send clears the entries' own crates. */
  documents: DocumentStore
  hub: PendingHub
  host(): Promise<HostBridge>
}

export interface CommitterProps extends CommitterInjected {
  sessionId: string
  useInput: UseInput
  useConversation: UseConversation
}

export function AnnotationCommitter({
  sessionId,
  useInput,
  useConversation,
  documents,
  hub,
  host,
}: CommitterProps): ReactNode {
  const phase = useInput(state => state.phase)
  const draft = useInput(state => state.draft)
  const sent = useTranscript(useConversation)
  const entries = usePendingEntries(hub, sessionId)
  const present = useMemo(
    () => presentRoundIdsOfDraft(draft, entries.map(entry => entry.pending.roundId)),
    [draft, entries],
  )
  const state = useRef<CommitterState>(initialCommitterState())
  const mounted = useRef(true)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Seed from the Host so a page reload still commits a quote already sent.
  useEffect(() => {
    let live = true
    void host().then(async (bridge) => {
      const drafts = await bridge.annotationPending(sessionId)
      if (!live) return
      for (const draft of drafts) {
        const pending = draft.pending
        if (pending === undefined || pending.annotations.length === 0) continue
        // A local attach may have won the race with this mount-time read.
        if (hub.list(sessionId).some(entry => entry.key.path === draft.path)) continue
        hub.set({ key: { session: sessionId, path: draft.path }, pending })
      }
    }).catch(() => {})
    return () => { live = false }
  }, [host, hub, sessionId])

  useEffect(() => {
    if (phase === 'submitting') return
    const base: CommitterState = { ...state.current, candidates: entries }
    const outcome = observeCommitter(base, { phase, present, sent })
    state.current = outcome.state
    if (outcome.effects.length === 0) return
    void runCommitterEffects(outcome.effects, {
      async commit(entry) {
        const key = entry.key
        // The entry's session is also the composer's: a pending record only
        // exists for the composer that attached it.
        const { notes, withLock } = documents.notesFor(key.session, key.path, key.session)
        const result = await withLock(() => notes.commit(entry.pending.roundId))
        if (result.status === 'committed') {
          hub.remove(key, entry.pending.roundId)
          return 'committed'
        }
        return result.status === 'refused' ? 'refused' : 'failed'
      },
      async detach(entry) {
        const key = entry.key
        const { notes, withLock } = documents.notesFor(key.session, key.path, key.session)
        const result = await withLock(() => notes.detach(entry.pending.roundId))
        if (result.status === 'saved') {
          hub.remove(key, entry.pending.roundId)
          return 'detached'
        }
        return result.status === 'refused' ? 'refused' : 'failed'
      },
    }).then((settlements) => {
      state.current = settleCommitterState(state.current, settlements)
      if (!mounted.current) return
      if (settlements.some(settlement => settlement.result === 'failed')) {
        setTimeout(() => { if (mounted.current) setRetry(value => value + 1) }, RETRY_MS)
      }
    })
  }, [phase, present, sent, entries, documents, hub, retry])

  return null
}

function useTranscript(useConversation: UseConversation): ReadonlySet<string> {
  const nodes = useConversation(state => state.views.get('chat')?.legacy?.nodes)
  return useMemo(() => (nodes === undefined ? new Set<string>() : sentRoundIdsOfNodes(nodes)), [nodes])
}

function usePendingEntries(hub: PendingHub, sessionId: string): readonly PendingEntry[] {
  const [entries, setEntries] = useState<readonly PendingEntry[]>(() => hub.list(sessionId))
  useEffect(() => {
    setEntries(hub.list(sessionId))
    return hub.subscribe(sessionId, () => setEntries(hub.list(sessionId)))
  }, [hub, sessionId])
  return entries
}
