import test from 'node:test'
import assert from 'node:assert/strict'

import {
  activationTrigger,
  createInitialState,
  reduce,
  selectPageView,
  type PageState,
  type SnapshotOutcome,
} from '../client/src/model/state.ts'
import type { KbSnapshot } from '../src/contract.ts'
import { note, snapshot } from './fixtures.ts'

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()
const labelOf = (type: string): string => type === '' ? '未分类' : type

function readyState(notes = [
  note({ id: 'a.md', title: '知识库体系', type: 'practice', createdAt: NOW }),
  note({ id: 'b.md', title: 'Alpha', type: 'opensource', createdAt: NOW - 10 } ),
], total: number = notes.length): PageState {
  let state = createInitialState()
  state = reduce(state, { type: 'activate' }).state
  state = reduce(state, { type: 'settled', requestId: 1, result: { status: 'ok', snapshot: snapshot(notes, total) } }).state
  return state
}

test('初始状态与激活只触发一次刷新', () => {
  const initial = createInitialState()
  assert.equal(initial.fetch.kind, 'idle')
  assert.deepEqual(initial.draft, initial.applied)
  const first = reduce(initial, { type: 'activate' })
  assert.equal(first.state.fetch.kind, 'loading')
  assert.deepEqual(first.effects, [{ type: 'snapshot', requestId: 1 }])
  const second = reduce(first.state, { type: 'activate' })
  assert.equal(second.state, first.state)
  assert.deepEqual(second.effects, [])
  assert.equal(activationTrigger(false, true), true)
  assert.equal(activationTrigger(true, true), false)
  assert.equal(activationTrigger(true, false), false)
})

test('刷新从 ready 保留快照，旧请求 ID 的结算被丢弃', () => {
  const ready = readyState()
  const refreshing = reduce(ready, { type: 'refresh' })
  assert.equal(refreshing.state.fetch.kind, 'loading')
  if (refreshing.state.fetch.kind !== 'loading') return
  assert.equal(refreshing.state.fetch.kept, ready.fetch.kind === 'ready' ? ready.fetch.snapshot : null)
  const view = selectPageView(refreshing.state, NOW, labelOf)
  assert.equal(view.kind, 'dashboard')
  if (view.kind === 'dashboard') assert.equal(view.panel.busy, true)

  const stale = reduce(refreshing.state, {
    type: 'settled',
    requestId: 1,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'stale.md', title: 'stale', createdAt: NOW })]) },
  })
  assert.equal(stale.state, refreshing.state)

  const fresh = reduce(refreshing.state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'fresh.md', title: 'fresh', createdAt: NOW })]) },
  })
  assert.equal(fresh.state.fetch.kind, 'ready')
  const viewAfter = selectPageView(fresh.state, NOW, labelOf)
  assert.equal(viewAfter.kind, 'dashboard')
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
  assert.equal(selectPageView(refreshed.state, NOW, labelOf).kind, 'results')
  const settled = reduce(refreshed.state, {
    type: 'settled',
    requestId: 2,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'a.md', title: '知识库体系', createdAt: NOW })]) },
  })
  assert.equal(settled.state.draft, draft)
  assert.equal(settled.state.applied, applied)
  assert.equal(selectPageView(settled.state, NOW, labelOf).kind, 'results')
})

test('草稿修改不影响已提交内容，提交后生效', () => {
  const ready = readyState()
  const edited = reduce(ready, { type: 'edit-keyword', value: '知识库' })
  assert.equal(edited.effects.length, 0)
  assert.equal(selectPageView(edited.state, NOW, labelOf).kind, 'dashboard')
  const panel = selectPageView(edited.state, NOW, labelOf)
  if (panel.kind === 'dashboard') assert.equal(panel.panel.dirty, true)

  const submitted = reduce(edited.state, { type: 'submit' })
  assert.equal(submitted.state.applied.keyword, '知识库')
  const view = selectPageView(submitted.state, NOW, labelOf)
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
  const view = selectPageView(state, NOW, labelOf)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.deepEqual(view.rows.map(row => row.id), ['b.md'])
})

test('Aa 切换提交后才影响结果', () => {
  const ready = readyState([note({ id: 'a.md', title: 'Alpha', createdAt: NOW })])
  let state = reduce(ready, { type: 'edit-keyword', value: 'alpha' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'results')
  state = reduce(state, { type: 'toggle-case' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'results')
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'no-results')
})

test('× 立即清空两份条件并回看板，保留 Aa 等字段', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'toggle-case' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'results')
  const cleared = reduce(state, { type: 'clear-all' })
  assert.equal(cleared.state.draft.keyword, '')
  assert.equal(cleared.state.applied.keyword, '')
  assert.deepEqual(cleared.state.draft.types, [])
  assert.deepEqual(cleared.state.applied.types, [])
  assert.equal(cleared.state.draft.caseSensitive, true)
  assert.equal(cleared.state.draft.scope, 'wiki')
  assert.equal(cleared.state.draft.mode, 'summary')
  assert.equal(cleared.state.popover, 'none')
  assert.equal(selectPageView(cleared.state, NOW, labelOf).kind, 'dashboard')
  const panel = selectPageView(cleared.state, NOW, labelOf)
  if (panel.kind === 'dashboard') assert.equal(panel.panel.clearVisible, false)
})

test('× 可见性看草稿或已提交条件', () => {
  const ready = readyState()
  const view = (state: PageState) => {
    const current = selectPageView(state, NOW, labelOf)
    return current.kind === 'dashboard' || current.kind === 'results' || current.kind === 'no-results' ? current.panel.clearVisible : false
  }
  assert.equal(view(ready), false)
  const typed = reduce(ready, { type: 'edit-keyword', value: 'x' }).state
  assert.equal(view(typed), true)
  const clearedDraft = reduce(typed, { type: 'edit-keyword', value: '  ' }).state
  assert.equal(view(clearedDraft), false)
})

test('草稿清空后 applied 条件仍让 × 可见，点 × 一次清空', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  state = reduce(state, { type: 'edit-keyword', value: '' }).state
  const view = selectPageView(state, NOW, labelOf)
  assert.equal(view.kind, 'results')
  if (view.kind === 'results') assert.equal(view.panel.clearVisible, true)
  const cleared = reduce(state, { type: 'clear-all' }).state
  assert.equal(cleared.applied.keyword, '')
  assert.equal(selectPageView(cleared, NOW, labelOf).kind, 'dashboard')
})

test('提交空白关键词回到看板', () => {
  let state = readyState()
  state = reduce(state, { type: 'edit-keyword', value: '知识库' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'results')
  state = reduce(state, { type: 'edit-keyword', value: '   ' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(selectPageView(state, NOW, labelOf).kind, 'dashboard')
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
  assert.equal(selectPageView(failed.state, NOW, labelOf).kind, 'error')
  assert.equal(failed.state.draft.keyword, '知识库')
  assert.equal(failed.state.applied.keyword, '知识库')
  assert.deepEqual(failed.state.draft.types, ['practice'])
  const retried = reduce(failed.state, { type: 'retry' })
  assert.equal(retried.state.fetch.kind, 'loading')
  assert.equal(retried.effects.length, 1)
  const restored = reduce(retried.state, {
    type: 'settled',
    requestId: 3,
    result: { status: 'ok', snapshot: snapshot([note({ id: 'a.md', title: '知识库', createdAt: NOW })]) },
  })
  assert.equal(selectPageView(restored.state, NOW, labelOf).kind, 'results')
})

test('空知识库优先于搜索条件；未配置与读取中不显示搜索面板', () => {
  const ready = readyState([], 0)
  const baseView = selectPageView(ready, NOW, labelOf)
  assert.equal(baseView.kind, 'empty-kb')
  if (baseView.kind === 'empty-kb') assert.equal(baseView.panel.dirty, false)

  const withCondition = reduce(ready, { type: 'edit-keyword', value: 'x' }).state
  assert.equal(selectPageView(withCondition, NOW, labelOf).kind, 'empty-kb')

  assert.deepEqual(selectPageView(createInitialState(), NOW, labelOf), { kind: 'reading' })
  const unconfigured = reduce(createInitialState(), { type: 'activate' }).state
  const ucView = selectPageView(
    reduce(unconfigured, { type: 'settled', requestId: 1, result: { status: 'unconfigured' } }).state,
    NOW,
    labelOf,
  )
  assert.deepEqual(ucView, { kind: 'unconfigured' })
})

test('弹层同一时间只开一个，提交与关闭只影响弹层', () => {
  const ready = readyState()
  let state = reduce(ready, { type: 'open-popover', popover: 'types' }).state
  assert.equal(state.popover, 'types')
  state = reduce(state, { type: 'open-popover', popover: 'domains' }).state
  assert.equal(state.popover, 'domains')
  state = reduce(state, { type: 'open-popover', popover: 'domains' }).state
  assert.equal(state.popover, 'none')
  state = reduce(state, { type: 'open-popover', popover: 'scope' }).state
  state = reduce(state, { type: 'submit' }).state
  assert.equal(state.popover, 'none')
  state = reduce(state, { type: 'open-popover', popover: 'types' }).state
  state = reduce(state, { type: 'close-popover' }).state
  assert.equal(state.popover, 'none')
})

test('筛选弹层的清空只清空该维度草稿', () => {
  let state = readyState()
  state = reduce(state, { type: 'toggle-filter', dimension: 'types', value: 'practice' }).state
  state = reduce(state, { type: 'toggle-filter', dimension: 'domains', value: 'AI-Agent' }).state
  state = reduce(state, { type: 'clear-filter', dimension: 'types' }).state
  assert.deepEqual(state.draft.types, [])
  assert.deepEqual(state.draft.domains, ['AI-Agent'])
  assert.deepEqual(state.applied.domains, [])
})
