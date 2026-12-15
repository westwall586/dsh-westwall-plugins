/** The Brainstorm map mode: classifying a document and the draft/save state machine. */
import { sameText, type WriteTextResult } from '../edit/model.ts'

export type MapKind = 'plaintext' | 'markdown'

export interface MapSourceSnapshot {
  readonly text: string
  readonly version: string
}

export interface MapWrite {
  readonly sessionId: string
  readonly path: string
}

export type MapInput =
  | { readonly kind: 'plaintext'; readonly text: string; readonly write: MapWrite | null }
  | { readonly kind: 'markdown'; readonly text: string }

/** Obsidian's convention: a trimmed document starting with `- ` is Mind Elixir plaintext. */
export function classifyMapText(text: string): MapKind {
  return text.trim().startsWith('- ') ? 'plaintext' : 'markdown'
}

/** Derive the map input and its derived editability from the text and write gate. */
export function mapInputOf(text: string, write: MapWrite | null): MapInput {
  return classifyMapText(text) === 'plaintext'
    ? { kind: 'plaintext', text, write }
    : { kind: 'markdown', text }
}

/** Only plaintext with an allowed write gate may edit and autosave. */
export function mapEditable(input: MapInput): boolean {
  return input.kind === 'plaintext' && input.write !== null
}

export type MapWriteFailure =
  | Exclude<WriteTextResult, { status: 'saved' } | { status: 'stale' }>
  | { status: 'error', message: string }

export type MapSaveState =
  | { readonly status: 'clean' }
  | { readonly status: 'dirty' }
  | { readonly status: 'saving' }
  | { readonly status: 'stale' }
  | { readonly status: 'failed', readonly failure: MapWriteFailure, readonly overwrite: boolean }

export interface MapSession {
  readonly input: MapInput
  /** The disk snapshot the next replace write is guarded against. */
  readonly base: MapSourceSnapshot
  readonly draft: string
  readonly save: MapSaveState
  /** Changes only when the map must reload its data (a new session or a document reload). */
  readonly revision: number
}

export type MapEvent =
  | { type: 'edit', text: string }
  | { type: 'save-start' }
  | { type: 'saved', text: string, version: string }
  | { type: 'stale' }
  | { type: 'failed', failure: MapWriteFailure, overwrite: boolean }

export function createMapSession(input: MapInput, snapshot: MapSourceSnapshot, revision: number): MapSession {
  return { input, base: snapshot, draft: snapshot.text, save: { status: 'clean' }, revision }
}

/** True while the session has a draft or save state that must not be silently thrown away. */
export function mapSessionPending(session: MapSession | null): boolean {
  return session !== null && session.save.status !== 'clean'
}

/**
 * Apply one map event. Folds never dispatch here, so they never mark the draft
 * dirty; only an edit does. A stale session keeps its draft and ignores further
 * auto-save attempts until the reader reloads or overwrites.
 */
export function mapReduce(state: MapSession, event: MapEvent): MapSession {
  switch (event.type) {
    case 'edit': {
      if (!mapEditable(state.input) || state.draft === event.text) return state
      const save = state.save.status === 'stale' || state.save.status === 'saving'
        ? state.save
        : { status: sameText(event.text, state.base.text) ? 'clean' as const : 'dirty' as const }
      return { ...state, draft: event.text, save }
    }
    case 'save-start':
      if (state.save.status === 'saving') return state
      return { ...state, save: { status: 'saving' } }
    case 'saved': {
      if (state.save.status !== 'saving') return state
      const base = { text: event.text, version: event.version }
      const input = state.input.kind === 'plaintext' ? { ...state.input, text: event.text } : state.input
      const save = sameText(state.draft, event.text) ? { status: 'clean' as const } : { status: 'dirty' as const }
      return { ...state, input, base, save }
    }
    case 'stale':
      if (state.save.status !== 'saving') return state
      return { ...state, save: { status: 'stale' } }
    case 'failed':
      if (state.save.status !== 'saving') return state
      return { ...state, save: { status: 'failed', failure: event.failure, overwrite: event.overwrite } }
  }
}

/** Localized failure copy, shared by the map page and any future caller. */
export function mapFailureMessage(
  failure: MapWriteFailure,
  format: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (failure.status) {
    case 'error':
      return format('edit.saveFailed', { message: failure.message })
    case 'denied':
      return failure.mode === 'read-only' ? format('edit.readOnly') : format('edit.denied', { mode: failure.mode })
    case 'too-large':
      return format('edit.tooLarge')
    case 'exists':
      return format('edit.exists')
    case 'unsupported':
      return format('edit.unsupported')
  }
}
