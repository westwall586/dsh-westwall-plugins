import test from 'node:test'
import assert from 'node:assert/strict'

import { commitDraft, initialDraft } from '../client/src/model/query.ts'
import { searchNotes } from '../client/src/model/search.ts'
import {
  buildDashboard,
  drawRandomReview,
  heatThresholds,
} from '../client/src/model/stats.ts'
import { note, snapshot } from './fixtures.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()

function at(year: number, monthIndex: number, day: number, hour = 12): number {
  return new Date(year, monthIndex, day, hour, 0, 0).getTime()
}

function query(patch: Parameters<typeof commitDraft>[0]) {
  const result = commitDraft(patch)
  assert.ok(result.ok)
  return result.query
}

test('概览按滚动窗口计算，总数取快照 total', () => {
  const notes = [
    note({ id: 'a.md', title: '6d', createdAt: NOW - 6 * DAY }),
    note({ id: 'b.md', title: '8d', createdAt: NOW - 8 * DAY }),
    note({ id: 'c.md', title: '29d', createdAt: NOW - 29 * DAY }),
    note({ id: 'd.md', title: '31d', createdAt: NOW - 31 * DAY }),
    note({ id: 'e.md', title: 'future', createdAt: NOW + DAY }),
  ]
  const stats = buildDashboard(snapshot(notes, 9), NOW)
  assert.deepEqual(stats.overview, { total: 9, last30: 3, last7: 1 })
})

test('最近新增最多 10 篇，按创建时间倒序、同时间 id 升序', () => {
  const unique = Array.from({ length: 15 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 1000 - index }))
  assert.deepEqual(
    buildDashboard(snapshot(unique), NOW).recent.map(row => row.id),
    ['00.md', '01.md', '02.md', '03.md', '04.md', '05.md', '06.md', '07.md', '08.md', '09.md'],
  )

  const tied = [
    note({ id: 'b.md', title: 'b', createdAt: 100 }),
    note({ id: 'a.md', title: 'a', createdAt: 100 }),
    note({ id: 'c.md', title: 'c', createdAt: 200 }),
  ]
  assert.deepEqual(
    buildDashboard(snapshot(tied), NOW).recent.map(row => row.id),
    ['c.md', 'a.md', 'b.md'],
  )
})

test('热力图 84 格、周一起始、未来格留空', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', createdAt: at(2026, 11, 16) }),
    note({ id: 'b.md', title: 'b', createdAt: at(2026, 11, 16) }),
    note({ id: 'c.md', title: 'c', createdAt: at(2026, 11, 10) }),
  ]
  const { cells } = buildDashboard(snapshot(notes), NOW).heatmap
  assert.equal(cells.length, 84)
  const first = cells[0]
  const last = cells[83]
  assert.equal(first.date, '2026-09-28')
  assert.equal(new Date(`${first.date}T00:00:00`).getDay(), 1)
  assert.equal(last.date, '2026-12-20')
  assert.equal(last.future, true)
  assert.equal(last.level, null)
  assert.equal(cells.find(cell => cell.date === '2026-12-16')?.count, 2)
  assert.equal(cells.find(cell => cell.date === '2026-12-10')?.count, 1)
  assert.equal(cells.find(cell => cell.date === '2026-12-17')?.future, true)
  assert.equal(cells.find(cell => cell.date === '2026-12-17')?.count, 0)
})

test('热力图只标窗口内开始的月份，不给窗口首月的残角贴标签', () => {
  const { monthMarks } = buildDashboard(snapshot([]), NOW).heatmap
  assert.deepEqual(monthMarks, [
    { column: 1, month: 10 },
    { column: 5, month: 11 },
    { column: 10, month: 12 },
  ])
})

test('热力图按最近秩法动态分四档，同值归低档', () => {
  assert.deepEqual(heatThresholds([1, 1, 2, 3, 4, 5]), { p25: 1, p50: 2, p75: 4 })
  assert.deepEqual(heatThresholds([1]), { p25: 1, p50: 1, p75: 1 })
  assert.equal(heatThresholds([]), null)

  const notes = [
    note({ id: 'a.md', title: 'a', createdAt: at(2026, 11, 16) }),
    note({ id: 'b.md', title: 'b', createdAt: at(2026, 11, 16) }),
    note({ id: 'c.md', title: 'c', createdAt: at(2026, 11, 15) }),
    note({ id: 'd.md', title: 'd', createdAt: at(2026, 11, 14) }),
    note({ id: 'e.md', title: 'e', createdAt: at(2026, 11, 14) }),
    note({ id: 'f.md', title: 'f', createdAt: at(2026, 11, 14) }),
  ]
  const { cells, thresholds } = buildDashboard(snapshot(notes), NOW).heatmap
  assert.deepEqual(thresholds, { p25: 1, p50: 2, p75: 3 })
  assert.equal(cells.find(cell => cell.date === '2026-12-16')?.level, 2)
  assert.equal(cells.find(cell => cell.date === '2026-12-15')?.level, 1)
  assert.equal(cells.find(cell => cell.date === '2026-12-14')?.level, 3)
})

test('按月新增为当前自然月与前两个月，带年份的 MonthId 并按最大值归一化', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', createdAt: at(2026, 9, 5) }),
    note({ id: 'b.md', title: 'b', createdAt: at(2026, 10, 5) }),
    note({ id: 'c.md', title: 'c', createdAt: at(2026, 10, 6) }),
    note({ id: 'd.md', title: 'd', createdAt: at(2026, 11, 5) }),
  ]
  const months = buildDashboard(snapshot(notes), NOW).months
  assert.deepEqual(months.map(month => month.id), ['2026-10', '2026-11', '2026-12'])
  assert.deepEqual(months.map(month => month.month), [10, 11, 12])
  assert.deepEqual(months.map(month => month.count), [1, 2, 1])
  assert.deepEqual(months.map(month => month.ratio), [50, 100, 50])
})

test('按月新增跨年时不能丢年份，月界按本地自然日归月', () => {
  const now = new Date(2026, 0, 15, 12).getTime()
  const notes = [
    note({ id: 'dec.md', title: 'dec', createdAt: new Date(2025, 11, 31, 23, 59).getTime() }),
    note({ id: 'jan.md', title: 'jan', createdAt: new Date(2026, 0, 1, 0, 0).getTime() }),
  ]
  const months = buildDashboard(snapshot(notes), now).months
  assert.deepEqual(months.map(month => month.id), ['2025-11', '2025-12', '2026-01'])
  assert.deepEqual(months.map(month => month.month), [11, 12, 1])
  assert.deepEqual(months.map(month => month.count), [0, 1, 1])
  assert.deepEqual(months.map(month => month.ratio), [0, 100, 100])
})

test('类型分布只含固定选项中有笔记的项，按篇数降序、同数固定顺序', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', type: 'method' }),
    note({ id: 'b.md', title: 'b', type: 'method' }),
    note({ id: 'c.md', title: 'c', type: 'opensource' }),
    note({ id: 'd.md', title: 'd', type: 'topic' }),
    note({ id: 'e.md', title: 'e', type: 'unknown' }),
    note({ id: 'f.md', title: 'f', type: 'unknown' }),
    note({ id: 'g.md', title: 'g', type: '' }),
    note({ id: 'h.md', title: 'h', type: ' practice ' }),
  ]
  const stats = buildDashboard(snapshot(notes), NOW)
  assert.deepEqual(stats.types.map(group => [group.type, group.count]), [
    ['method', 2],
    ['opensource', 1],
    ['practice', 1],
    ['topic', 1],
  ])
  assert.deepEqual(stats.types.map(group => group.ratio), [100, 50, 50, 50])
})

test('领域分布逐项计数、同一篇重复值只计一次，并排除未知与空白', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', domains: ['AI-Agent', 'AI-Coding'] }),
    note({ id: 'b.md', title: 'b', domains: [' AI-Agent ', '未知'] }),
    note({ id: 'c.md', title: 'c', domains: ['金融', 'AI-Agent'] }),
    note({ id: 'd.md', title: 'd', domains: ['AI-Agent', 'AI-Agent', ''] }),
    note({ id: 'e.md', title: 'e', domains: [] }),
  ]
  const stats = buildDashboard(snapshot(notes), NOW)
  assert.deepEqual(stats.domains.map(group => [group.domain, group.count]), [
    ['AI-Agent', 4],
    ['AI-Coding', 1],
    ['金融', 1],
  ])
  assert.deepEqual(stats.domains.map(group => group.ratio), [100, 25, 25])
})

test('搜索命中与分布共用已知值规则', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', type: ' method ', domains: [' AI-Agent ', 'AI-Agent'] }),
    note({ id: 'b.md', title: 'b', type: 'method', domains: ['金融'] }),
    note({ id: 'c.md', title: 'c', type: 'unknown', domains: ['未知'] }),
  ]
  const stats = buildDashboard(snapshot(notes), NOW)
  for (const group of stats.types) {
    const outcome = searchNotes(notes, query({ ...initialDraft(), types: [group.type] }), 3)
    assert.equal(outcome.count, group.count, `type ${group.type}`)
  }
  for (const group of stats.domains) {
    const outcome = searchNotes(notes, query({ ...initialDraft(), domains: [group.domain] }), 3)
    assert.equal(outcome.count, group.count, `domain ${group.domain}`)
  }
})

test('随机回顾排除最新 10 篇，最多 10 篇且无重复', () => {
  const notes = Array.from({ length: 25 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 1000 - index }))
  const picked = drawRandomReview(notes, () => 0.5)
  assert.equal(picked.length, 10)
  assert.equal(new Set(picked.map(note => note.id)).size, 10)
  const recentIds = new Set(buildDashboard(snapshot(notes), NOW).recent.map(note => note.id))
  for (const note of picked) assert.equal(recentIds.has(note.id), false)
})

test('随机回顾使用注入的随机源，顺序可复现', () => {
  const notes = Array.from({ length: 13 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 100 }))
  assert.deepEqual(drawRandomReview(notes, () => 0).map(note => note.id), ['11.md', '12.md', '10.md'])
  assert.deepEqual(drawRandomReview(notes, () => 0.999).map(note => note.id), ['10.md', '11.md', '12.md'])
  assert.deepEqual(drawRandomReview(notes, () => 0).map(note => note.id), ['11.md', '12.md', '10.md'])
})

test('随机候选池不足 10 篇时全部取出，空池返回空数组', () => {
  const twelve = Array.from({ length: 12 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 100 }))
  assert.deepEqual(drawRandomReview(twelve, () => 0).map(note => note.id), ['11.md', '10.md'])

  const ten = Array.from({ length: 10 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 100 }))
  assert.deepEqual(drawRandomReview(ten, () => 0), [])
  assert.deepEqual(drawRandomReview([], () => 0), [])
})

test('空快照给出零值与空列表', () => {
  const stats = buildDashboard(snapshot([]), NOW)
  assert.deepEqual(stats.overview, { total: 0, last30: 0, last7: 0 })
  assert.deepEqual(stats.recent, [])
  assert.equal(stats.heatmap.cells.length, 84)
  assert.equal(stats.months.length, 3)
  assert.deepEqual(stats.types, [])
  assert.deepEqual(stats.domains, [])
})
