/**
 * The attach transaction for one document's annotation quote: record the
 * pending round through the store, then ask the composer to insert the quote.
 * If the composer refuses, the record is rolled back so the composer and the
 * pending record cannot disagree.
 *
 * There is no fallback channel: without `insertQuote` the attach refuses and
 * says so.
 */
import type { InputActionsView, InputPhase, QuoteSummaryView } from '../context.ts'
import { newRoundId, renderQuote } from './feedback.ts'
import type { Annotation, PendingReview } from './model.ts'
import type { Notes, PendingRefusal } from '../store/index.ts'

export interface QuoteDeps {
  /** 该文档在输入框会话里的批注面；与 `withLock` 必须来自同一个 handle。 */
  store: Notes
  withLock<T>(job: () => Promise<T>): Promise<T>
  /** The composer's session, which owns the draft. */
  composeSession(): string | undefined
  now?: () => Date
  random?: () => number
}

export interface QuoteRequest {
  /** The composer's session; the address session may differ. */
  composeSessionId: string | undefined
  /** Workspace-relative display path; falls back to the absolute path. */
  sourcePath: string
  annotations: readonly Annotation[]
  /** Annotation ids that no longer resolve in the current source. */
  unlocatable: ReadonlySet<string>
  editedSinceOpen?: boolean
  input: InputActionsView | undefined
  phase: InputPhase
  /** Localized chip label, the drawer title. */
  label: string
  /** Localized human title; the quote's first line. */
  title: string
  /** Localized chip body; the label already says 批注, so this repeats only the file and count. */
  body: string
  /** Localized count line for the chip detail. */
  detail: string
}

export type AttachFailure =
  | 'compose-session'
  | 'empty'
  | 'duplicate'
  | 'composer-busy'
  | 'unavailable'
  | 'save-failed'
  | 'insert-failed'

export type AttachResult =
  | { status: 'attached', pending: PendingReview }
  | { status: 'refused', reason: AttachFailure }
  | { status: 'failed', reason: AttachFailure, message: string }

export type DetachResult =
  | { status: 'detached' }
  | { status: 'refused', reason: PendingRefusal }
  | { status: 'failed', reason: 'save-failed', message: string }

export interface QuoteController {
  attach(request: QuoteRequest): Promise<AttachResult>
  /** Drop the pending record; removing the quote itself is the chip's own ×. */
  detach(roundId: string): Promise<DetachResult>
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function attachFailureOf(refusal: PendingRefusal): AttachFailure {
  if (refusal === 'already-pending') return 'duplicate'
  return 'unavailable'
}

export function createQuoteController(deps: QuoteDeps): QuoteController {
  const now = deps.now ?? (() => new Date())
  const random = deps.random ?? Math.random

  const attach = (request: QuoteRequest): Promise<AttachResult> => deps.withLock(async () => {
    const { composeSessionId, input } = request
    const sessionId = deps.composeSession()
    if (composeSessionId === undefined || composeSessionId !== sessionId) {
      return { status: 'refused', reason: 'compose-session' }
    }
    if (request.annotations.length === 0) return { status: 'refused', reason: 'empty' }
    if (request.phase !== 'plain') return { status: 'refused', reason: 'composer-busy' }
    const snapshot = deps.store.getSnapshot()
    if (snapshot.status !== 'ready') return { status: 'refused', reason: 'unavailable' }
    if (snapshot.pending !== null) return { status: 'refused', reason: 'duplicate' }
    if (input === undefined || typeof input.insertQuote !== 'function') {
      return { status: 'refused', reason: 'unavailable' }
    }

    const roundId = newRoundId(random)
    const pending: PendingReview = {
      roundId,
      annotations: [...request.annotations],
      createdAt: now().toISOString(),
    }
    const written = await deps.store.attach(pending)
    if (written.status !== 'saved') {
      if (written.status === 'refused') return { status: 'refused', reason: attachFailureOf(written.reason) }
      if (written.status === 'failed') return { status: 'failed', reason: 'save-failed', message: written.message }
      return { status: 'failed', reason: 'save-failed', message: `draft exceeds ${written.limit} bytes` }
    }

    const text = renderQuote({
      title: request.title,
      roundId,
      sourcePath: request.sourcePath,
      annotations: request.annotations,
      unlocatable: request.unlocatable,
      ...(request.editedSinceOpen === true ? { editedSinceOpen: true } : {}),
    })
    const summary: QuoteSummaryView = {
      label: request.label,
      title: request.sourcePath,
      detail: request.detail,
      body: request.body,
    }
    let accepted: boolean
    try {
      accepted = input.insertQuote(text, summary) === true
    } catch (error) {
      await deps.store.detach(roundId)
      return { status: 'failed', reason: 'insert-failed', message: messageOf(error) }
    }
    if (!accepted) {
      await deps.store.detach(roundId)
      return { status: 'refused', reason: 'composer-busy' }
    }
    return { status: 'attached', pending }
  })

  const detach = (roundId: string): Promise<DetachResult> => deps.withLock(async () => {
    const written = await deps.store.detach(roundId)
    if (written.status === 'saved') return { status: 'detached' }
    if (written.status === 'refused') return { status: 'refused', reason: written.reason }
    if (written.status === 'failed') return { status: 'failed', reason: 'save-failed', message: written.message }
    return { status: 'failed', reason: 'save-failed', message: `draft exceeds ${written.limit} bytes` }
  })

  return { attach, detach }
}
