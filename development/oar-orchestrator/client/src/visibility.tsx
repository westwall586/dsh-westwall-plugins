/** Session-panel entries, start-tool receipts, and the read-only external viewer tab. */
import * as React from 'react'
import type {
  ClientContext, SessionPanelActivityItem, Translate,
} from './context.ts'
import type { HandleSummary, LiveRuntimeApi } from './api.ts'
import { HandleRegistry, TranscriptRegistry } from './live.ts'
import { BrandMark, useColorScheme } from './brand.tsx'
import {
  activityStatus, activityTime, handleRunning, runtimeLabel, tabLabel, toolRuntime,
} from './presentation.ts'
import { createViewerComponents } from './viewer.tsx'

const NS = 'oar-orchestrator'
const ACTIVITY_ID = 'oar-external-subagents'
const VIEWER_KIND = 'oar-external-viewer'
const VIEWER_TAB_ID = '@westwall/dsh-oar-orchestrator/external-viewer'

function ActivityIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="doar-activity-icon">
      <path d="M8 3.2 3.6 10.4M8 3.2l4.4 7.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="8" cy="3" r="1.8" fill="currentColor" />
      <circle cx="3.5" cy="11" r="1.5" fill="currentColor" />
      <circle cx="12.5" cy="11" r="1.5" fill="currentColor" />
    </svg>
  )
}

function makeActivityItems(
  handles: readonly HandleSummary[],
  sessionId: string,
  t: Translate,
  openViewer: (sessionId: string, handleId: string, label: string) => void,
): readonly SessionPanelActivityItem[] {
  return handles.map(handle => {
    const status = activityStatus(handle)
    const title = handle.description.length > 0 ? handle.description : handle.path
    const description = [
      `${runtimeLabel(handle.runtime)} · ${handle.path}`,
      ...(handle.lastOutcome?.diagnostic === undefined ? [] : [handle.lastOutcome.diagnostic]),
    ]
    return {
      id: handle.handleId,
      status,
      text: title,
      time: activityTime(handle),
      action: { kind: 'goto', onClick: () => openViewer(sessionId, handle.handleId, tabLabel(handle)) },
      details: { title, description },
    } satisfies SessionPanelActivityItem
  })
}

function itemStatusGlyphFactory(handles: HandleRegistry, ctx: ClientContext) {
  return function ItemStatusGlyph(props: {
    readonly itemId: string
    readonly status: string
    readonly sessionId: string
  }): React.ReactElement {
    const store = handles.watch(props.sessionId)
    const snapshot = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
    const scheme = useColorScheme(ctx)
    const handle = snapshot.handles.find(candidate => candidate.handleId === props.itemId)
    return (
      <span className="doar-glyph" data-status={props.status} aria-hidden="true">
        {handle === undefined
          ? <span className="doar-glyph-fallback" />
          : <BrandMark runtime={handle.runtime} scheme={scheme} className="doar-glyph-logo" />}
        <span className="doar-glyph-dot" />
      </span>
    )
  }
}

function readArg(block: unknown, name: string): string | undefined {
  if (block === null || typeof block !== 'object') return undefined
  const args = (block as { readonly args?: { readonly text?: unknown } }).args
  if (args === null || typeof args !== 'object' || typeof args.text !== 'function') return undefined
  try {
    const value = (args.text as (field: string) => unknown)(name)
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
  } catch {
    return undefined
  }
}

function resultContent(block: unknown): string {
  if (block === null || typeof block !== 'object') return ''
  const content = (block as { readonly content?: unknown }).content
  if (!Array.isArray(content)) return ''
  return content
    .filter((item): item is { readonly type: string; readonly text?: string } => item !== null && typeof item === 'object')
    .filter(item => item.type === 'text' && typeof item.text === 'string')
    .map(item => item.text as string)
    .join('\n')
}

function resultName(block: unknown): string | undefined {
  if (block === null || typeof block !== 'object') return undefined
  const meta = (block as { readonly meta?: unknown }).meta
  if (meta !== null && typeof meta === 'object') {
    const name = (meta as { readonly name?: unknown }).name
    if (typeof name === 'string' && name.length > 0) return name
  }
  const fromMetaContent = /^started subagent (\S+)/m.exec(resultContent(block))
  if (fromMetaContent !== null) return fromMetaContent[1]
  return readArg(block, 'name')
}

function errorMessage(block: unknown): string {
  if (block === null || typeof block !== 'object') return ''
  const error = (block as { readonly error?: { readonly reason?: unknown } }).error
  const fromError = error !== null && typeof error === 'object' && typeof error.reason === 'string' ? error.reason : ''
  return fromError.length > 0 ? fromError : resultContent(block)
}

function StartToolRow(props: {
  readonly phase: 'preparing' | 'start' | 'result'
  readonly block: unknown
  readonly toolName: string
  readonly sessionId: string
  readonly t: Translate
  readonly handles: HandleRegistry
  readonly openViewer: (sessionId: string, handleId: string, label: string) => void
  readonly ctx: ClientContext
}): React.ReactElement | null {
  const runtime = toolRuntime(props.toolName)
  const store = props.handles.watch(props.sessionId)
  const snapshot = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const scheme = useColorScheme(props.ctx)
  if (runtime === undefined) return null
  const label = runtimeLabel(runtime)
  const failed = props.phase === 'result' && (props.block as { readonly isError?: unknown }).isError === true
  const description = readArg(props.block, 'description')
  const name = props.phase === 'result' ? resultName(props.block) : readArg(props.block, 'name')
  const handle = name === undefined
    ? undefined
    : snapshot.handles.find(candidate => candidate.path === name || candidate.name === name)
  const title = props.phase === 'result'
    ? (failed ? props.t('tool.failed', { runtime: label }) : props.t('tool.started', { runtime: label }))
    : (props.phase === 'start' ? props.t('tool.starting', { runtime: label }) : props.t('tool.preparing', { runtime: label }))
  return (
    <div className={`doar-toolcard${failed ? ' is-error' : ''}`} data-phase={props.phase}>
      <div className="doar-toolcard-head">
        <BrandMark runtime={runtime} scheme={scheme} className="doar-toolcard-brand" />
        <span className="doar-toolcard-title">{title}</span>
        {handle === undefined || props.phase !== 'result' || failed ? null : (
          <button
            type="button"
            className="doar-toolcard-open"
            onClick={() => props.openViewer(props.sessionId, handle.handleId, tabLabel(handle))}
          >
            {props.t('tool.open')}
          </button>
        )}
      </div>
      {description === undefined ? null : <div className="doar-toolcard-description">{description}</div>}
      {failed ? <pre className="doar-toolcard-error">{errorMessage(props.block)}</pre> : null}
      {!failed && props.phase === 'result' && name !== undefined
        ? <div className="doar-toolcard-name">{name}</div>
        : null}
    </div>
  )
}

export function registerVisibility(ctx: ClientContext, api: LiveRuntimeApi, t: Translate): void {
  const handles = new HandleRegistry(api)
  const transcripts = new TranscriptRegistry(api)
  const viewer = createViewerComponents(ctx, t, transcripts)
  const openViewer = (sessionId: string, handleId: string, label: string): void => {
    try {
      ctx.sidebarRight.openContent(VIEWER_KIND, { handleId, sessionId, label }, { key: handleId })
    } catch (error: unknown) {
      console.warn('[dsh-oar-orchestrator] could not open the external subagent viewer:', error)
    }
  }
  const disposers: Array<() => void> = []
  const keep = (dispose: (() => void) | void): void => {
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  keep(ctx.sessionPanelActivities.register({
    id: ACTIVITY_ID,
    title: () => t('activity.title'),
    order: 210,
    observe: (sessionId: string) => {
      const store = handles.watch(sessionId)
      let lastHandles: readonly HandleSummary[] | undefined
      let lastItems: readonly SessionPanelActivityItem[] = []
      return {
        subscribe: store.subscribe,
        getSnapshot: () => {
          const snapshot = store.getSnapshot()
          if (snapshot.handles !== lastHandles) {
            lastHandles = snapshot.handles
            lastItems = makeActivityItems(snapshot.handles, sessionId, t, openViewer)
          }
          return lastItems
        },
      }
    },
  }))

  keep(ctx.slots.inject('conversation.session.panel.activity.icon', () => ctx.slots.register({
    name: 'conversation.session.panel.activity.icon',
    key: ACTIVITY_ID,
  }, ActivityIcon)))

  keep(ctx.slots.inject('conversation.session.panel.activity.item.status', () => ctx.slots.register({
    name: 'conversation.session.panel.activity.item.status',
    key: ACTIVITY_ID,
    inject: (sessionId: string) => ({ sessionId, handles, ctx }),
  }, itemStatusGlyphFactory(handles, ctx))))

  for (const toolName of ['subagent_oar_codex', 'subagent_oar_claude_code'] as const) {
    keep(ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: toolName,
      inject: (sessionId: string) => ({ sessionId, t, handles, openViewer, ctx }),
    }, StartToolRow)))
  }

  keep(ctx.sidebarRightTabs.register({
    id: VIEWER_TAB_ID,
    kind: VIEWER_KIND,
    title: () => t('viewer.title'),
  }))
  keep(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: VIEWER_TAB_ID,
    locale: NS,
  }, viewer.Body)))
  keep(ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab.title',
    key: VIEWER_TAB_ID,
    locale: NS,
  }, viewer.Title)))

  ctx.effect(() => () => {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { /* Already disposed by the owning service. */ }
    }
    handles.dispose()
    transcripts.dispose()
  }, 'oar-orchestrator visibility UI')
}
