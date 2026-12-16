import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDashboard,
  formatDate,
  heatThresholds,
  localDateKey,
  startOfWeekMonday,
} from '../client/src/model/stats.ts'
import { note, snapshot } from './fixtures.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()

function at(year: number, monthIndex: number, day: number, hour = 12): number {
  return new Date(year, monthIndex, day, hour, 0, 0).getTime()
}

const labelOf = (type: string): string => type === '' ? '未分类' : type

test('概览按滚动窗口计算，总数取快照 total', () => {
  const notes = [
    note({ id: 'a.md', title: '6d', createdAt: NOW - 6 * DAY }),
    note({ id: 'b.md', title: '8d', createdAt: NOW - 8 * DAY }),
    note({ id: 'c.md', title: '29d', createdAt: NOW - 29 * DAY }),
    note({ id: 'd.md', title: '31d', createdAt: NOW - 31 * DAY }),
    note({ id: 'e.md', title: 'future', createdAt: NOW + DAY }),
  ]
  const stats = buildDashboard(snapshot(notes, 9), NOW, labelOf)
  assert.deepEqual(stats.overview, { total: 9, last30: 3, last7: 1 })
  assert.deepEqual(stats.recent.map(row => row.id), ['e.md', 'a.md', 'b.md', 'c.md', 'd.md'])
})

test('最近新增只取 5 条，按创建时间倒序、id 升序', () => {
  const notes = Array.from({ length: 7 }, (_, index) =>
    note({ id: `${String(index).padStart(2, '0')}.md`, title: `n${index}`, createdAt: 100 - index }))
  assert.deepEqual(
    buildDashboard(snapshot(notes), NOW, labelOf).recent.map(row => row.id),
    ['00.md', '01.md', '02.md', '03.md', '04.md'],
  )
})

test('日期使用本地时区', () => {
  assert.equal(formatDate(at(2026, 11, 16, 0)), '2026-12-16')
  assert.equal(localDateKey(new Date(2026, 0, 5)), '2026-01-05')
  const monday = startOfWeekMonday(new Date(2026, 11, 16))
  assert.equal(monday.getDay(), 1)
  assert.equal(localDateKey(monday), '2026-12-14')
})

test('热力图 84 格、周一起始、未来格留空', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', createdAt: at(2026, 11, 16) }),
    note({ id: 'b.md', title: 'b', createdAt: at(2026, 11, 16) }),
    note({ id: 'c.md', title: 'c', createdAt: at(2026, 11, 10) }),
  ]
  const { cells } = buildDashboard(snapshot(notes), NOW, labelOf).heatmap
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
})

test('热力图只标窗口内开始的月份，不给窗口首月的残角贴标签', () => {
  const { monthMarks } = buildDashboard(snapshot([]), NOW, labelOf).heatmap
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
  const { cells, thresholds } = buildDashboard(snapshot(notes), NOW, labelOf).heatmap
  assert.deepEqual(thresholds, { p25: 1, p50: 2, p75: 3 })
  assert.equal(cells.find(cell => cell.date === '2026-12-16')?.level, 2)
  assert.equal(cells.find(cell => cell.date === '2026-12-15')?.level, 1)
  assert.equal(cells.find(cell => cell.date === '2026-12-14')?.level, 3)
})

test('按月新增为当前自然月与前两个月，并按最大值归一化', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', createdAt: at(2026, 9, 5) }),
    note({ id: 'b.md', title: 'b', createdAt: at(2026, 10, 5) }),
    note({ id: 'c.md', title: 'c', createdAt: at(2026, 10, 6) }),
    note({ id: 'd.md', title: 'd', createdAt: at(2026, 11, 5) }),
  ]
  const months = buildDashboard(snapshot(notes), NOW, labelOf).months
  assert.deepEqual(months.map(month => month.month), [10, 11, 12])
  assert.deepEqual(months.map(month => month.count), [1, 2, 1])
  assert.deepEqual(months.map(month => month.ratio), [50, 100, 50])
})

test('类型分布按篇数倒序、同数按标签升序，空类型归未分类', () => {
  const notes = [
    note({ id: 'a.md', title: 'a', type: 'b' }),
    note({ id: 'b.md', title: 'b', type: 'a' }),
    note({ id: 'c.md', title: 'c', type: 'c' }),
    note({ id: 'd.md', title: 'd', type: 'c' }),
    note({ id: 'e.md', title: 'e', type: '' }),
  ]
  const stats = buildDashboard(snapshot(notes), NOW, labelOf)
  assert.equal(stats.typeCount, 4)
  assert.deepEqual(stats.types.map(group => [group.label, group.count]), [
    ['c', 2],
    ['a', 1],
    ['b', 1],
    ['未分类', 1],
  ])
  assert.deepEqual(stats.types.map(group => group.ratio), [100, 50, 50, 50])
})

test('空快照给出零值与空列表', () => {
  const stats = buildDashboard(snapshot([]), NOW, labelOf)
  assert.deepEqual(stats.overview, { total: 0, last30: 0, last7: 0 })
  assert.deepEqual(stats.recent, [])
  assert.equal(stats.heatmap.cells.length, 84)
  assert.equal(stats.months.length, 3)
  assert.deepEqual(stats.types, [])
  assert.equal(stats.typeCount, 0)
})
