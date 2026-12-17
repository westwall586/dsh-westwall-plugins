import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createInitialState,
  reduce,
  selectPageView,
  type PageState,
} from '../client/src/model/state.ts'
import type { Day, MonthId } from '../client/src/model/day.ts'
import { hasConditions } from '../client/src/model/query.ts'
import type { KbNote } from '../src/contract.ts'
import { note, snapshot } from './fixtures.ts'

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()
const RANDOM = (): number => 0.5

function baseNotes(): KbNote[] {
  return [
    note({ id: 'a.md', title: '知识库体系', type: 'practice', domains: ['AI-Agent'], createdAt: NOW }),
    note({ id: 'b.md', title: 'Alpha', type: 'opensource', domains: ['AI-Agent'], createdAt: NOW - 10 }),
  ]
}

function readyState(
  notes: readonly KbNote[] = baseNotes(),
  total: number = notes.length,
  random: () => number = RANDOM,
): PageState {
  let state = createInitialState()
  state = reduce(state, { type: 'activate' }).state
  state = reduce(state, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot(notes, total) },
  }, random).state
  return state
}

function reviewNotes(): KbNote[] {
  return Array.from({ length: 13 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 100 }))
}

test('初始状态与挂载 activate 只触发一次请求', () => {
  const initial = createInitialState()
  assert.equal(initial.fetch.kind, 'idle')
  assert.equal(initial.randomReview, null)
  assert.equal(initial.draft.keyword, '')
  assert.equal(hasConditions(initial.applied), false)
  assert.equal(initial.popover, 'none')

  const first = reduce(initial, { type: 'activate' })
  assert.equal(first.state.fetch.kind, 'loading')
  assert.deepEqual(first.effects, [{ type: 'snapshot', requestId: 1 }])
  const second = reduce(first.state, { type: 'activate' })
  assert.equal(second.state, first.state)
  assert.deepEqual(second.effects, [])
})

test('刷新从 ready 保留快照，旧请求 ID 的结算被丢弃', () => {
  const ready = readyState()
  const refreshing = reduce(ready, { type: 'refresh' })
  assert.equal(refreshing.state.fetch.kind, 'loading')
  if (refreshing.state.fetch.kind !== 'loading') return
  assert.equal(refreshing.state.fetch.kept, ready.fetch.kind === 'ready' ? ready.fetch.snapshot : null)
  const view = selectPageView(refreshing.state, NOW)
  assert.equal(view.kind, 'dashboard')
  if (view.kind === 'dashboard') assert.equal(view.panel.busy, true)

  const stale = reduce(refreshing.state, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'stale.md', title: 'stale', createdAt: NOW })]) },
  }, RANDOM)
  assert.equal(stale.state, refreshing.state)

  const fresh = reduce(refreshing.state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'fresh.md', title: 'fresh', createdAt: NOW })]) },
  }, RANDOM)
  assert.equal(fresh.state.fetch.kind, 'ready')
  assert.equal(selectPageView(fresh.state, NOW).kind, 'dashboard')
})

test('刷新保留草稿与已提交条件，结算后同样保留', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  const draft = state.draft
  const applied = state.applied
  const refreshed = reduce(state, { type: 'refresh' })
  assert.equal(refreshed.state.draft, draft)
  assert.equal(refreshed.state.applied, applied)
  assert.equal(selectPageView(refreshed.state, NOW).kind, 'results')
  const settled = reduce(refreshed.state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'a.md', title: '知识库体系', createdAt: NOW })]) },
  }, RANDOM)
  assert.equal(settled.state.draft, draft)
  assert.equal(settled.state.applied, applied)
  assert.equal(selectPageView(settled.state, NOW).kind, 'results')
})

test('草稿修改不影响已提交内容，提交后生效', () => {
  const ready = readyState()
  const edited = reduce(ready, { type: 'edit-keyword', value: '知识库' })
  assert.equal(edited.effects.length, 0)
  assert.equal(selectPageView(edited.state, NOW).kind, 'dashboard')
  const panel = selectPageView(edited.state, NOW)
  if (panel.kind === 'dashboard') assert.equal(panel.panel.dirty, true)

  const submitted = reduce(edited.state, { type: 'submit' })
  assert.deepEqual(submitted.state.applied.terms, ['知识库'])
  const view = selectPageView(submitted.state, NOW)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') {
    assert.deepEqual(view.rows.map(row => row.id), ['a.md'])
    assert.equal(view.count, 1)
    assert.equal(view.total, 2)
  }
})

test('筛选只改草稿，提交后与关键词取交集', () => {
  const ready = readyState()
  let state = reduce(ready, { type: 'toggle-filter', dimension: 'types', value: 'opensource' }).state
  assert.deepEqual(state.draft.types, ['opensource'])
  assert.deepEqual(state.applied.types, [])
  state = reduce(state, { type: 'submit' }).state
  const view = selectPageView(state, NOW)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.deepEqual(view.rows.map(row => row.id), ['b.md'])
})

test('Aa 切换提交后才影响结果', () => {
  const ready = readyState([note({ id: 'a.md', title: 'Alpha', createdAt: NOW })])
  let state = reduce(ready, { type: 'edit-keyword', value: 'alpha' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW).kind, 'results')
  state = reduce(state, { type: 'toggle-case' }).state
  assert.equal(selectPageView(state, NOW).kind, 'results')
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW).kind, 'no-results')
})

test('× 立即清空关键词、类型、领域与日期并回看板，保留 Aa 与固定设置', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'toggle-case' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'domains', value: 'AI-Agent' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-12-01' }).state
  state = reduce(state, { type: 'edit-date', edge: 'to', value: '2026-12-31' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW).kind, 'results')

  const cleared = reduce(state, { type: 'clear-all' })
  assert.equal(cleared.state.draft.keyword, '')
  assert.deepEqual(cleared.state.draft.types, [])
  assert.deepEqual(cleared.state.draft.domains, [])
  assert.deepEqual(cleared.state.draft.created, { from: '', to: '' })
  assert.equal(hasConditions(cleared.state.applied), false)
  assert.equal(cleared.state.applied.caseSensitive, true)
  assert.equal(cleared.state.draft.caseSensitive, true)
  assert.equal(cleared.state.draft.scope, 'wiki')
  assert.equal(cleared.state.draft.mode, 'summary')
  assert.equal(cleared.state.popover, 'none')
  assert.equal(selectPageView(cleared.state, NOW).kind, 'dashboard')
  const panel = selectPageView(cleared.state, NOW)
  if (panel.kind === 'dashboard') assert.equal(panel.panel.clearVisible, false)
})

test('清空全部时同步未提交的 Aa 开关，不留 dirty 状态', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: 'Alpha' }).state
  state = reduce(state, { type: 'submit' }).state
  state = reduce(state, { type: 'toggle-case' }).state
  assert.equal(state.draft.caseSensitive, true)
  assert.equal(state.applied.caseSensitive, false)

  const cleared = reduce(state, { type: 'clear-all' }).state
  assert.equal(cleared.draft.caseSensitive, true)
  assert.equal(cleared.applied.caseSensitive, true)
  const view = selectPageView(cleared, NOW)
  assert.equal(view.kind, 'dashboard')
  if (view.kind === 'dashboard') assert.equal(view.panel.dirty, false)
})

test('× 可见性看草稿或已提交条件，日期也算条件', () => {
  const ready = readyState()
  const clearVisible = (state: PageState): boolean => {
    const current = selectPageView(state, NOW)
    return current.kind === 'dashboard' || current.kind === 'results' || current.kind === 'no-results'
      ? current.panel.clearVisible
      : false
  }
  assert.equal(clearVisible(ready), false)
  assert.equal(clearVisible(reduce(ready, { type: 'edit-keyword', value: 'x' }).state), true)
  assert.equal(clearVisible(reduce(ready, { type: 'edit-keyword', value: '  ' }).state), false)
  assert.equal(clearVisible(reduce(ready, { type: 'edit-date', edge: 'to', value: '2026-12-31' }).state), true)
})

test('草稿清空后 applied 条件仍让 × 可见，点 × 一次清空', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  state = reduce(state, { type: 'edit-keyword', value: '' }).state
  const view = selectPageView(state, NOW)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.equal(view.panel.clearVisible, true)
  const cleared = reduce(state, { type: 'clear-all' }).state
  assert.equal(hasConditions(cleared.applied), false)
  assert.equal(selectPageView(cleared, NOW).kind, 'dashboard')
})

test('提交空白关键词回到看板', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW).kind, 'results')
  state = reduce(state, { type: 'edit-keyword', value: '   ' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW).kind, 'dashboard')
})

test('错误进错误态，保留草稿与已提交条件，重试成功恢复', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'refresh' }).state
  const failed = reduce(state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'error', code: 'missing-wiki', message: 'missing' },
  })
  assert.equal(failed.state.fetch.kind, 'error')
  assert.equal(selectPageView(failed.state, NOW).kind, 'error')
  assert.equal(failed.state.draft.keyword, '知识库')
  assert.deepEqual(failed.state.applied.terms, ['知识库'])
  assert.deepEqual(failed.state.draft.types, ['practice'])
  const retried = reduce(failed.state, { type: 'retry' })
  assert.equal(retried.state.fetch.kind, 'loading')
  assert.equal(retried.effects.length, 1)
  const restored = reduce(retried.state, {
    type: 'settled',
    requestId: 3,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'a.md', title: '知识库', type: 'practice', createdAt: NOW })]) },
  }, RANDOM)
  assert.equal(selectPageView(restored.state, NOW).kind, 'results')
})

test('空知识库优先于搜索条件；未配置与读取中不显示搜索面板', () => {
  const ready = readyState([], 0)
  const baseView = selectPageView(ready, NOW)
  assert.equal(baseView.kind, 'empty-kb')
  if (baseView.kind === 'empty-kb') assert.equal(baseView.panel.dirty, false)

  const withCondition = reduce(ready, { type: 'edit-keyword', value: 'x' }).state
  assert.equal(selectPageView(withCondition, NOW).kind, 'empty-kb')

  assert.deepEqual(selectPageView(createInitialState(), NOW), { kind: 'reading' })
  const unconfigured = reduce(createInitialState(), { type: 'activate' }).state
  const ucView = selectPageView(
    reduce(unconfigured, { type: 'settled', requestId: 1, result: { status: 'unconfigured' } }).state,
    NOW,
  )
  assert.deepEqual(ucView, { kind: 'unconfigured' })
})

test('弹层同一时间只开一个，成功的提交与关闭只影响弹层', () => {
  const ready = readyState()
  let state = reduce(ready, { type: 'open-popover', popover: 'types' }).state
  assert.equal(state.popover, 'types')
  state = reduce(state, { type: 'open-popover', popover: 'domains' }).state
  assert.equal(state.popover, 'domains')
  state = reduce(state, { type: 'open-popover', popover: 'dates' }).state
  assert.equal(state.popover, 'dates')
  state = reduce(state, { type: 'open-popover', popover: 'dates' }).state
  assert.equal(state.popover, 'none')
  state = reduce(state, { type: 'open-popover', popover: 'scope' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(state.popover, 'none')
  state = reduce(state, { type: 'open-popover', popover: 'types' }).state
  state = reduce(state, { type: 'close-popover' }).state
  assert.equal(state.popover, 'none')
})

test('筛选弹层的清空只清空该维度草稿，日期清空只清空 created', () => {
  let state = readyState()
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'domains', value: 'AI-Agent' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-12-01' }).state
  state = reduce(state, { type: 'clear-filter', dimension: 'types' }).state
  assert.deepEqual(state.draft.types, [])
  assert.deepEqual(state.draft.domains, ['AI-Agent'])
  assert.deepEqual(state.draft.created, { from: '2026-12-01', to: '' })
  assert.deepEqual(state.applied.domains, [])
  state = reduce(state, { type: 'clear-filter', dimension: 'dates' }).state
  assert.deepEqual(state.draft.created, { from: '', to: '' })
  assert.deepEqual(state.draft.domains, ['AI-Agent'])
})

test('日期只进草稿；仅日期条件提交后也进入结果页', () => {
  const notes = [
    note({ id: 'in.md', title: 'in', createdAt: new Date(2026, 11, 16, 12).getTime() }),
    note({ id: 'out.md', title: 'out', createdAt: new Date(2026, 10, 16, 12).getTime() }),
  ]
  let state = readyState(notes)
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-12-01' }).state
  state = reduce(state, { type: 'edit-date', edge: 'to', value: '2026-12-31' }).state
  assert.equal(selectPageView(state, NOW).kind, 'dashboard')
  assert.equal(state.applied.created, null)
  const panel = selectPageView(state, NOW)
  if (panel.kind === 'dashboard') {
    assert.equal(panel.panel.dirty, true)
    assert.deepEqual(panel.panel.issues, [])
  }

  state = reduce(state, { type: 'submit' }).state
  assert.deepEqual(state.applied.created, { from: '2026-12-01', to: '2026-12-31' })
  const view = selectPageView(state, NOW)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.deepEqual(view.rows.map(row => row.id), ['in.md'])
})

test('非法日期提交失败：applied 不变、打开日期弹层、问题可见、修正后可恢复', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  const applied = state.applied

  state = reduce(state, { type: 'edit-keyword', value: 'alpha' }).state
  state = reduce(state, { type: 'open-popover', popover: 'types' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-02-30' }).state
  const invalidView = selectPageView(state, NOW)
  assert.equal(invalidView.kind, 'results')
  if (invalidView.kind === 'results') {
    assert.equal(invalidView.panel.dirty, true)
    assert.deepEqual(invalidView.panel.issues, [{ field: 'from', kind: 'invalid-day' }])
  }

  state = reduce(state, { type: 'submit' }).state
  assert.equal(state.applied, applied)
  assert.equal(state.popover, 'dates')
  assert.equal(state.draft.keyword, 'alpha')
  assert.equal(state.draft.created.from, '2026-02-30')

  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-02-28' }).state
  const fixedView = selectPageView(state, NOW)
  if (fixedView.kind === 'results') assert.deepEqual(fixedView.panel.issues, [])
  state = reduce(state, { type: 'submit' }).state
  assert.deepEqual(state.applied.terms, ['alpha'])
  assert.deepEqual(state.applied.created, { from: '2026-02-28', to: null })
  assert.equal(state.popover, 'none')
})

test('开始晚于结束时提交失败并指出 to，修正后可提交', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-02-10' }).state
  state = reduce(state, { type: 'edit-date', edge: 'to', value: '2026-02-01' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(state.applied.created, null)
  assert.equal(state.popover, 'dates')
  const view = selectPageView(state, NOW)
  if (view.kind === 'dashboard') {
    assert.deepEqual(view.panel.issues, [{ field: 'to', kind: 'before-from' }])
  }
  state = reduce(state, { type: 'edit-date', edge: 'to', value: '2026-02-20' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.deepEqual(state.applied.created, { from: '2026-02-10', to: '2026-02-20' })
  assert.equal(state.popover, 'none')
})

test('apply-intent 替换草稿一维后立即提交整份当前草稿', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: 'Alpha' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'domains', value: 'AI-Agent' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-12-01' }).state
  state = reduce(state, { type: 'edit-date', edge: 'to', value: '2026-12-31' }).state
  state = reduce(state, { type: 'apply-intent', intent: { kind: 'type', value: 'opensource' } }).state

  assert.deepEqual(state.draft.types, ['opensource'])
  assert.deepEqual(state.applied.terms, ['Alpha'])
  assert.deepEqual(state.applied.types, ['opensource'])
  assert.deepEqual(state.applied.domains, ['AI-Agent'])
  assert.deepEqual(state.applied.created, { from: '2026-12-01', to: '2026-12-31' })
  assert.equal(state.popover, 'none')
  const view = selectPageView(state, NOW)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.deepEqual(view.rows.map(row => row.id), ['b.md'])
})

test('apply-intent 的单日与跨年整月范围都提交到 applied', () => {
  let state = readyState()
  state = reduce(state, { type: 'apply-intent', intent: { kind: 'day', date: '2026-12-16' as Day } }).state
  assert.deepEqual(state.applied.created, { from: '2026-12-16', to: '2026-12-16' })
  assert.equal(selectPageView(state, NOW).kind, 'results')

  state = readyState()
  state = reduce(state, { type: 'apply-intent', intent: { kind: 'month', month: '2025-12' as MonthId } }).state
  assert.deepEqual(state.applied.created, { from: '2025-12-01', to: '2025-12-31' })
  assert.equal(state.draft.created.from, '2025-12-01')
  assert.equal(state.draft.created.to, '2025-12-31')
})

test('apply-intent 在草稿日期非法时失败：维度留在草稿，applied 不变并打开日期弹层', () => {
  let state = readyState()
  const applied = state.applied
  state = reduce(state, { type: 'edit-keyword', value: 'alpha' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: 'bad-date' }).state
  state = reduce(state, { type: 'apply-intent', intent: { kind: 'type', value: 'method' } }).state

  assert.equal(state.applied, applied)
  assert.deepEqual(state.draft.types, ['method'])
  assert.equal(state.draft.keyword, 'alpha')
  assert.equal(state.popover, 'dates')
  const view = selectPageView(state, NOW)
  if (view.kind === 'dashboard') {
    assert.deepEqual(view.panel.issues, [{ field: 'from', kind: 'invalid-day' }])
  }

  state = reduce(state, { type: 'edit-date', edge: 'from', value: '' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.deepEqual(state.applied.terms, ['alpha'])
  assert.deepEqual(state.applied.types, ['method'])
})

test('随机回顾只在成功且 requestId 匹配的结算时重抽', () => {
  const notes = reviewNotes()
  let calls = 0
  const random = (): number => {
    calls++
    return 0
  }
  let state = createInitialState()
  state = reduce(state, { type: 'activate' }).state
  assert.equal(state.randomReview, null)
  state = reduce(state, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot(notes) },
  }, random).state
  assert.deepEqual(state.randomReview?.map(row => row.id), ['11.md', '12.md', '10.md'])
  assert.ok(calls > 0)

  const sample = state.randomReview
  const callsAfterFirst = calls
  const loading = reduce(state, { type: 'refresh' }).state
  assert.equal(loading.randomReview, sample)
  assert.equal(calls, callsAfterFirst)

  const stale = reduce(loading, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot(notes) },
  }, random)
  assert.equal(stale.state, loading)
  assert.equal(calls, callsAfterFirst)

  const failed = reduce(loading, {
    type: 'settled',
    requestId: 2,
    result: { status: 'error', code: 'scan-failed', message: 'scan failed' },
  }, random).state
  assert.equal(failed.randomReview, sample)
  assert.equal(calls, callsAfterFirst)

  const retrying = reduce(failed, { type: 'retry' }).state
  const retried = reduce(retrying, {
    type: 'settled',
    requestId: 3,
    result: { status: 'ok', snapshot: snapshot(notes) },
  }, random).state
  assert.ok(calls > callsAfterFirst)
  assert.notEqual(retried.randomReview, sample)
  assert.deepEqual(retried.randomReview?.map(row => row.id), ['11.md', '12.md', '10.md'])
})

test('草稿编辑、提交、清除与弹层操作都不重抽随机回顾', () => {
  let calls = 0
  const random = (): number => {
    calls++
    return 0
  }
  let state = readyState(reviewNotes(), 13, random)
  const sample = state.randomReview
  const callsAfterSettle = calls

  state = reduce(state, { type: 'edit-keyword', value: 'n1' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'edit-date', edge: 'from', value: '2026-12-01' }).state
  state = reduce(state, { type: 'open-popover', popover: 'dates' }).state
  state = reduce(state, { type: 'submit' }).state
  state = reduce(state, { type: 'clear-all' }).state

  assert.equal(state.randomReview, sample)
  assert.equal(calls, callsAfterSettle)
  assert.equal(selectPageView(state, NOW).kind, 'dashboard')
})

test('卸载重挂后的新实例没有旧样本，成功结算重新抽取', () => {
  let calls = 0
  const random = (): number => {
    calls++
    return 0
  }
  const first = readyState(reviewNotes(), 13, random)
  const firstSample = first.randomReview
  const callsAfterFirst = calls

  const remounted = createInitialState()
  assert.equal(remounted.randomReview, null)
  let state = reduce(remounted, { type: 'activate' }).state
  state = reduce(state, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot(reviewNotes()) },
  }, random).state
  assert.ok(calls > callsAfterFirst)
  assert.notEqual(state.randomReview, firstSample)
  assert.deepEqual(state.randomReview?.map(row => row.id), ['11.md', '12.md', '10.md'])
})

test('错误态保留旧样本，加载态不先抽一次', () => {
  const notes = reviewNotes()
  let state = readyState(notes, 13, RANDOM)
  const sample = state.randomReview
  state = reduce(state, { type: 'refresh' }).state
  if (state.fetch.kind !== 'loading') return
  assert.equal(state.randomReview, sample)
  state = reduce(state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'unconfigured' },
  }).state
  assert.equal(state.randomReview, sample)
  assert.equal(selectPageView(state, NOW).kind, 'unconfigured')
})

test('空快照成功结算也会得到空样本，类型领域仍为空', () => {
  const state = readyState([], 0, RANDOM)
  assert.deepEqual(state.randomReview, [])
  const view = selectPageView(state, NOW)
  assert.equal(view.kind, 'empty-kb')
})
