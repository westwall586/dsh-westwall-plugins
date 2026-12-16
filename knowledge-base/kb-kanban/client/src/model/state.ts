/** 看板页面的搜索 / 刷新状态机与唯一派生视图。 */
import type { KbNote, KbSnapshot, KbSnapshotErrorCode } from '../../../src/contract.ts'
import {
  commitSearch,
  hasConditions,
  initialSearchState,
  sameSearch,
  searchNotes,
  termsOf,
  toggleOption,
  TYPE_OPTIONS,
  DOMAIN_OPTIONS,
  type SearchState,
} from './search.ts'
import { buildDashboard, type DashboardStats } from './stats.ts'

export type PopoverKind = 'none' | 'types' | 'domains' | 'scope'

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
  draft: SearchState
  applied: SearchState
  popover: PopoverKind
}

export type PageEvent =
  | { type: 'edit-keyword'; value: string }
  | { type: 'toggle-case' }
  | { type: 'toggle-filter'; dimension: 'types' | 'domains'; value: string }
  | { type: 'clear-filter'; dimension: 'types' | 'domains' }
  | { type: 'open-popover'; popover: Exclude<PopoverKind, 'none'> }
  | { type: 'close-popover' }
  | { type: 'submit' }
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
  const initial = initialSearchState()
  return {
    fetch: { kind: 'idle' },
    nextRequestId: 1,
    draft: initial,
    applied: initial,
    popover: 'none',
  }
}

/** 只在不可见变可见的边沿触发一次刷新。 */
export function activationTrigger(previous: boolean, next: boolean): boolean {
  return !previous && next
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

function withDraft(state: PageState, patch: Partial<SearchState>): PageState {
  return { ...state, draft: { ...state.draft, ...patch } }
}

function settle(state: PageState, requestId: number, result: SnapshotOutcome): PageState {
  if (state.fetch.kind !== 'loading' || state.fetch.requestId !== requestId) return state
  if (result.status === 'ok') {
    return { ...state, fetch: { kind: 'ready', requestId, snapshot: result.snapshot } }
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

/** 页面唯一的事件入口。纯函数，不触碰网络、时钟或 React。 */
export function reduce(state: PageState, event: PageEvent): ReduceResult {
  switch (event.type) {
    case 'activate':
    case 'refresh':
    case 'retry':
      return startRefresh(state)
    case 'settled':
      return { state: settle(state, event.requestId, event.result), effects: [] }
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
    case 'clear-filter':
      return {
        state: withDraft(state, event.dimension === 'types' ? { types: [] } : { domains: [] }),
        effects: [],
      }
    case 'open-popover':
      return {
        state: { ...state, popover: state.popover === event.popover ? 'none' : event.popover },
        effects: [],
      }
    case 'close-popover':
      return { state: state.popover === 'none' ? state : { ...state, popover: 'none' }, effects: [] }
    case 'submit':
      return { state: { ...state, applied: commitSearch(state.draft), popover: 'none' }, effects: [] }
    case 'clear-all': {
      const cleared = (search: SearchState): SearchState => ({ ...search, keyword: '', types: [], domains: [] })
      return {
        state: {
          ...state,
          draft: cleared(state.draft),
          applied: cleared(state.applied),
          popover: 'none',
        },
        effects: [],
      }
    }
  }
}

export interface PanelView {
  draft: SearchState
  dirty: boolean
  clearVisible: boolean
  busy: boolean
  popover: PopoverKind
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
  return {
    draft: state.draft,
    dirty: !sameSearch(state.draft, state.applied),
    clearVisible: hasConditions(state.draft) || hasConditions(state.applied),
    busy: state.fetch.kind === 'loading',
    popover: state.popover,
  }
}

/**
 * 把状态折叠成页面唯一视图。空知识库优先于搜索条件；读取失败与未配置隐藏搜索面板。
 * @param state 页面状态。
 * @param now 当前时刻（毫秒）。
 * @param labelOf type 的界面标签，空字符串用于未分类。
 */
export function selectPageView(
  state: PageState,
  now: number,
  labelOf: (type: string) => string,
): PageView {
  const { fetch } = state
  if (fetch.kind === 'idle') return { kind: 'reading' }
  if (fetch.kind === 'unconfigured') return { kind: 'unconfigured' }
  if (fetch.kind === 'error') return { kind: 'error', failure: fetch.failure }

  const snapshot = fetch.kind === 'ready' ? fetch.snapshot : fetch.kept
  if (snapshot === null) return { kind: 'reading' }

  const panel = panelOf(state)
  if (snapshot.total === 0) return { kind: 'empty-kb', panel }
  if (!hasConditions(state.applied)) {
    return { kind: 'dashboard', panel, dashboard: buildDashboard(snapshot, now, labelOf) }
  }
  const outcome = searchNotes(snapshot.notes, state.applied, snapshot.total)
  if (outcome.count === 0) return { kind: 'no-results', panel, total: outcome.total }
  return {
    kind: 'results',
    panel,
    rows: outcome.rows,
    count: outcome.count,
    total: outcome.total,
    terms: termsOf(state.applied),
    caseSensitive: state.applied.caseSensitive,
  }
}
