/** 看板页面的草稿 / 查询状态机与唯一派生视图。 */
import type { KbNote, KbSnapshot, KbSnapshotErrorCode } from '../../../src/contract.ts'
import { draftWithIntent, type ChartIntent } from './intent.ts'
import {
  DOMAIN_OPTIONS,
  TYPE_OPTIONS,
  clearDraft,
  clearQuery,
  commitDraft,
  hasConditions,
  hasDraftInput,
  initialDraft,
  sameQuery,
  toggleOption,
  type DraftIssue,
  type Query,
  type SearchDraft,
} from './query.ts'
import { searchNotes } from './search.ts'
import { buildDashboard, drawRandomReview, type DashboardStats } from './stats.ts'

export type PopoverKind = 'none' | 'types' | 'domains' | 'dates' | 'scope'

export type FailureCode = KbSnapshotErrorCode | 'request-failed'

export interface Failure {
  code: FailureCode
  message: string
}

/** Host 结果加上传输失败后的统一结算形状。 */
export type SnapshotOutcome =
  | { status: 'ok'; snapshot: KbSnapshot }
  | { status: 'unconfigured' }
  | { status: 'error'; code: FailureCode; message: string }

export type Fetch =
  | { kind: 'idle' }
  | { kind: 'loading'; requestId: number; kept: KbSnapshot | null }
  | { kind: 'ready'; requestId: number; snapshot: KbSnapshot }
  | { kind: 'unconfigured'; requestId: number }
  | { kind: 'error'; requestId: number; failure: Failure }

export interface PageState {
  fetch: Fetch
  nextRequestId: number
  draft: SearchDraft
  applied: Query
  popover: PopoverKind
  randomReview: readonly KbNote[] | null
}

export type PageEvent =
  | { type: 'edit-keyword'; value: string }
  | { type: 'toggle-case' }
  | { type: 'toggle-filter'; dimension: 'types' | 'domains'; value: string }
  | { type: 'clear-filter'; dimension: 'types' | 'domains' | 'dates' }
  | { type: 'edit-date'; edge: 'from' | 'to'; value: string }
  | { type: 'open-popover'; popover: Exclude<PopoverKind, 'none'> }
  | { type: 'close-popover' }
  | { type: 'submit' }
  | { type: 'apply-intent'; intent: ChartIntent }
  | { type: 'clear-all' }
  | { type: 'activate' }
  | { type: 'refresh' }
  | { type: 'retry' }
  | { type: 'settled'; requestId: number; result: SnapshotOutcome }

export type PageEffect = { type: 'snapshot'; requestId: number }

export interface ReduceResult {
  state: PageState
  effects: readonly PageEffect[]
}

export function createInitialState(): PageState {
  const draft = initialDraft()
  const committed = commitDraft(draft)
  if (!committed.ok) throw new Error('initial draft must commit')
  return {
    fetch: { kind: 'idle' },
    nextRequestId: 1,
    draft,
    applied: committed.query,
    popover: 'none',
    randomReview: null,
  }
}

function startRefresh(state: PageState): ReduceResult {
  if (state.fetch.kind === 'loading') return { state, effects: [] }
  const requestId = state.nextRequestId
  const kept = state.fetch.kind === 'ready' ? state.fetch.snapshot : null
  return {
    state: {
      ...state,
      fetch: { kind: 'loading', requestId, kept },
      nextRequestId: requestId + 1,
    },
    effects: [{ type: 'snapshot', requestId }],
  }
}

function withDraft(state: PageState, patch: Partial<SearchDraft>): PageState {
  return { ...state, draft: { ...state.draft, ...patch } }
}

function settle(state: PageState, requestId: number, result: SnapshotOutcome, random: () => number): PageState {
  if (state.fetch.kind !== 'loading' || state.fetch.requestId !== requestId) return state
  if (result.status === 'ok') {
    return {
      ...state,
      fetch: { kind: 'ready', requestId, snapshot: result.snapshot },
      randomReview: drawRandomReview(result.snapshot.notes, random),
    }
  }
  if (result.status === 'unconfigured') {
    return { ...state, fetch: { kind: 'unconfigured', requestId }, popover: 'none' }
  }
  return {
    ...state,
    fetch: { kind: 'error', requestId, failure: { code: result.code, message: result.message } },
    popover: 'none',
  }
}

/** 页面唯一的事件入口。纯函数，随机性由调用方注入。 */
export function reduce(state: PageState, event: PageEvent, random: () => number = Math.random): ReduceResult {
  switch (event.type) {
    case 'activate':
    case 'refresh':
    case 'retry':
      return startRefresh(state)
    case 'settled':
      return { state: settle(state, event.requestId, event.result, random), effects: [] }
    case 'edit-keyword':
      return { state: withDraft(state, { keyword: event.value }), effects: [] }
    case 'toggle-case':
      return { state: withDraft(state, { caseSensitive: !state.draft.caseSensitive }), effects: [] }
    case 'toggle-filter': {
      const options = event.dimension === 'types' ? TYPE_OPTIONS : DOMAIN_OPTIONS
      const current = state.draft[event.dimension]
      const next = toggleOption(options, current, event.value)
      return {
        state: withDraft(state, event.dimension === 'types' ? { types: next } : { domains: next }),
        effects: [],
      }
    }
    case 'clear-filter': {
      if (event.dimension === 'dates') {
        return { state: withDraft(state, { created: { from: '', to: '' } }), effects: [] }
      }
      return {
        state: withDraft(state, event.dimension === 'types' ? { types: [] } : { domains: [] }),
        effects: [],
      }
    }
    case 'edit-date': {
      const created = event.edge === 'from'
        ? { ...state.draft.created, from: event.value }
        : { ...state.draft.created, to: event.value }
      return { state: withDraft(state, { created }), effects: [] }
    }
    case 'open-popover':
      return {
        state: { ...state, popover: state.popover === event.popover ? 'none' : event.popover },
        effects: [],
      }
    case 'close-popover':
      return { state: state.popover === 'none' ? state : { ...state, popover: 'none' }, effects: [] }
    case 'submit': {
      const result = commitDraft(state.draft)
      if (!result.ok) return { state: { ...state, popover: 'dates' }, effects: [] }
      return { state: { ...state, applied: result.query, popover: 'none' }, effects: [] }
    }
    case 'apply-intent': {
      const draft = draftWithIntent(state.draft, event.intent)
      const result = commitDraft(draft)
      if (!result.ok) return { state: { ...state, draft, popover: 'dates' }, effects: [] }
      return { state: { ...state, draft, applied: result.query, popover: 'none' }, effects: [] }
    }
    case 'clear-all':
      return {
        state: {
          ...state,
          draft: clearDraft(state.draft),
          applied: clearQuery({ ...state.applied, caseSensitive: state.draft.caseSensitive }),
          popover: 'none',
        },
        effects: [],
      }
  }
}

export interface PanelView {
  draft: SearchDraft
  dirty: boolean
  clearVisible: boolean
  busy: boolean
  popover: PopoverKind
  issues: readonly DraftIssue[]
}

export type PageView =
  | { kind: 'reading' }
  | { kind: 'unconfigured' }
  | { kind: 'error'; failure: Failure }
  | { kind: 'empty-kb'; panel: PanelView }
  | { kind: 'dashboard'; panel: PanelView; dashboard: DashboardStats }
  | {
    kind: 'results'
    panel: PanelView
    rows: KbNote[]
    count: number
    total: number
    terms: string[]
    caseSensitive: boolean
  }
  | { kind: 'no-results'; panel: PanelView; total: number }

function panelOf(state: PageState): PanelView {
  const committed = commitDraft(state.draft)
  return {
    draft: state.draft,
    dirty: !committed.ok || !sameQuery(committed.query, state.applied),
    clearVisible: hasDraftInput(state.draft) || hasConditions(state.applied),
    busy: state.fetch.kind === 'loading',
    popover: state.popover,
    issues: committed.ok ? [] : committed.issues,
  }
}

/** 把状态折叠成页面唯一视图。空知识库优先于搜索条件；读取失败与未配置隐藏搜索面板。 */
export function selectPageView(state: PageState, now: number): PageView {
  const { fetch } = state
  if (fetch.kind === 'idle') return { kind: 'reading' }
  if (fetch.kind === 'unconfigured') return { kind: 'unconfigured' }
  if (fetch.kind === 'error') return { kind: 'error', failure: fetch.failure }

  const snapshot = fetch.kind === 'ready' ? fetch.snapshot : fetch.kept
  if (snapshot === null) return { kind: 'reading' }

  const panel = panelOf(state)
  if (snapshot.total === 0) return { kind: 'empty-kb', panel }
  if (!hasConditions(state.applied)) {
    return { kind: 'dashboard', panel, dashboard: buildDashboard(snapshot, now) }
  }
  const outcome = searchNotes(snapshot.notes, state.applied, snapshot.total)
  if (outcome.count === 0) return { kind: 'no-results', panel, total: outcome.total }
  return {
    kind: 'results',
    panel,
    rows: outcome.rows,
    count: outcome.count,
    total: outcome.total,
    terms: [...state.applied.terms],
    caseSensitive: state.applied.caseSensitive,
  }
}
