/** 会话视图「知识库」：状态机、挂载取数、打开笔记与内容选择。 */
import * as React from 'react'
import type { KbNote, KbSnapshotResult } from '../../src/contract.ts'
import type { ConversationViewProps } from './context.ts'
import { Dashboard } from './Dashboard.tsx'
import { Results } from './Results.tsx'
import { SearchPanel } from './SearchPanel.tsx'
import { EmptyKbState, ErrorState, LoadingState, UnconfiguredState } from './States.tsx'
import { createInitialState, reduce, selectPageView, type PageEvent, type PageState } from './model/state.ts'

interface PageInjected {
  loadSnapshot: () => Promise<KbSnapshotResult>
  openNote: (note: KbNote) => void
}

export type PageProps = ConversationViewProps & PageInjected

function reduceState(state: PageState, event: PageEvent): PageState {
  return reduce(state, event).state
}

export function Page({ t, useDocumentPortal, loadSnapshot, openNote }: PageProps): React.ReactElement {
  const [state, dispatch] = React.useReducer(reduceState, undefined, createInitialState)
  const Portal = useDocumentPortal()

  const loadRef = React.useRef(loadSnapshot)
  loadRef.current = loadSnapshot
  const requestRef = React.useRef<{ requestId: number; promise: Promise<KbSnapshotResult> } | null>(null)

  React.useEffect(() => {
    dispatch({ type: 'activate' })
  }, [])

  React.useEffect(() => {
    const fetch = state.fetch
    if (fetch.kind !== 'loading') return
    let active = true
    let entry = requestRef.current
    if (entry === null || entry.requestId !== fetch.requestId) {
      entry = { requestId: fetch.requestId, promise: loadRef.current() }
      requestRef.current = entry
    }
    const { requestId } = fetch
    void entry.promise.then(
      (result) => {
        if (active) dispatch({ type: 'settled', requestId, result })
      },
      (error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : String(error)
        dispatch({ type: 'settled', requestId, result: { status: 'error', code: 'request-failed', message } })
      },
    )
    return () => { active = false }
  }, [state.fetch])

  const view = selectPageView(state, Date.now())
  const panel = 'panel' in view ? view.panel : null

  let content: React.ReactElement
  if (view.kind === 'reading') {
    content = <div className="kb-content kb-content--state"><LoadingState t={t} /></div>
  } else if (view.kind === 'unconfigured') {
    content = <div className="kb-content kb-content--state"><UnconfiguredState t={t} /></div>
  } else if (view.kind === 'error') {
    content = (
      <div className="kb-content kb-content--state">
        <ErrorState t={t} onRetry={() => dispatch({ type: 'retry' })} />
      </div>
    )
  } else if (view.kind === 'empty-kb') {
    content = <div className="kb-content kb-content--state"><EmptyKbState t={t} /></div>
  } else if (view.kind === 'dashboard') {
    content = (
      <div className="kb-content kb-content--scroll">
        <Dashboard
          stats={view.dashboard}
          randomReview={state.randomReview}
          Portal={Portal}
          t={t}
          onOpenNote={openNote}
          onIntent={intent => dispatch({ type: 'apply-intent', intent })}
        />
      </div>
    )
  } else if (view.kind === 'results') {
    content = (
      <div className="kb-content kb-content--results">
        <Results
          rows={view.rows}
          count={view.count}
          total={view.total}
          terms={view.terms}
          caseSensitive={view.caseSensitive}
          t={t}
          onOpenNote={openNote}
        />
      </div>
    )
  } else {
    content = (
      <div className="kb-content kb-content--results">
        <Results rows={[]} count={0} total={view.total} terms={[]} caseSensitive={false} t={t} onOpenNote={openNote} />
      </div>
    )
  }

  return (
    <div className="kb-page" data-kb-page data-conversation-composer-overlay="">
      {panel !== null && <SearchPanel panel={panel} dispatch={dispatch} t={t} />}
      {content}
    </div>
  )
}
