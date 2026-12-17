import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

import {
  dayOf,
  formatDate,
  localDateKey,
  matchesDateRange,
  monthBounds,
  monthOf,
  parseDay,
  startOfDay,
  startOfNextDay,
  startOfWeekMonday,
} from '../client/src/model/day.ts'
import type { MonthId } from '../client/src/model/day.ts'

test('parseDay 只接受真实存在的 YYYY-MM-DD', () => {
  assert.equal(parseDay('2026-12-16'), '2026-12-16')
  assert.equal(parseDay('2024-02-29'), '2024-02-29')
  assert.equal(parseDay('2026-02-29'), null)
  assert.equal(parseDay('2026-02-30'), null)
  assert.equal(parseDay('2026-13-01'), null)
  assert.equal(parseDay('2026-00-01'), null)
  assert.equal(parseDay('2026-04-31'), null)
  assert.equal(parseDay('2026-1-1'), null)
  assert.equal(parseDay(' 2026-01-01 '), null)
  assert.equal(parseDay('2026-01-01T00:00:00'), null)
  assert.equal(parseDay(''), null)
})

test('本地日期键与月份只读本地时间', () => {
  assert.equal(localDateKey(new Date(2026, 0, 5)), '2026-01-05')
  assert.equal(dayOf(new Date(2026, 11, 16, 0, 0, 0)), '2026-12-16')
  assert.equal(dayOf(new Date(2026, 11, 16, 23, 59, 59)), '2026-12-16')
  assert.equal(formatDate(new Date(2026, 11, 16, 12).getTime()), '2026-12-16')
  assert.equal(monthOf(parseDay('2025-12-31')!), '2025-12')
  assert.equal(monthOf(parseDay('2026-01-01')!), '2026-01')
})

test('日期区间含首尾，按本地日比较 createdAt', () => {
  const from = parseDay('2026-12-16')!
  const to = parseDay('2026-12-17')!
  const range = { from, to }
  const at = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0): number =>
    new Date(year, month, day, hour, minute, second, ms).getTime()

  assert.equal(matchesDateRange(at(2026, 11, 15, 23, 59, 59, 999), range), false)
  assert.equal(matchesDateRange(at(2026, 11, 16), range), true)
  assert.equal(matchesDateRange(at(2026, 11, 16, 23, 59, 59, 999), range), true)
  assert.equal(matchesDateRange(at(2026, 11, 17, 23, 59, 59, 999), range), true)
  assert.equal(matchesDateRange(at(2026, 11, 18), range), false)
  assert.equal(matchesDateRange(at(2026, 11, 16), { from, to: from }), true)
  assert.equal(matchesDateRange(at(2026, 11, 17), { from, to: from }), false)
})

test('日期区间可只填一端，也可跨月跨年', () => {
  const from = parseDay('2026-12-16')!
  const to = parseDay('2026-12-17')!
  const at = (year: number, month: number, day: number, hour = 12): number =>
    new Date(year, month, day, hour).getTime()

  assert.equal(matchesDateRange(at(2026, 11, 15), { from, to: null }), false)
  assert.equal(matchesDateRange(at(2026, 11, 16), { from, to: null }), true)
  assert.equal(matchesDateRange(at(2030, 0, 1), { from, to: null }), true)
  assert.equal(matchesDateRange(at(2026, 0, 1), { from: null, to: to }), true)
  assert.equal(matchesDateRange(at(2026, 11, 17), { from: null, to }), true)
  assert.equal(matchesDateRange(at(2026, 11, 18), { from: null, to }), false)

  const crossing = { from: parseDay('2025-12-31')!, to: parseDay('2026-01-01')! }
  assert.equal(matchesDateRange(at(2025, 11, 31, 23), crossing), true)
  assert.equal(matchesDateRange(at(2026, 0, 1, 0), crossing), true)
  assert.equal(matchesDateRange(at(2026, 0, 2, 0), crossing), false)
})

test('startOfDay / startOfNextDay 落在本地午夜并跨月跨年', () => {
  assert.equal(startOfDay(parseDay('2026-12-16')!), new Date(2026, 11, 16).getTime())
  assert.equal(startOfNextDay(parseDay('2026-12-31')!), new Date(2027, 0, 1).getTime())
  assert.equal(startOfNextDay(parseDay('2024-02-28')!), new Date(2024, 1, 29).getTime())
  assert.equal(startOfNextDay(parseDay('2025-02-28')!), new Date(2025, 2, 1).getTime())
})

test('monthBounds 给出含首尾的整月，跨年与闰月正确', () => {
  assert.deepEqual(monthBounds('2025-12' as MonthId), { from: '2025-12-01', to: '2025-12-31' })
  assert.deepEqual(monthBounds('2026-01' as MonthId), { from: '2026-01-01', to: '2026-01-31' })
  assert.deepEqual(monthBounds('2026-02' as MonthId), { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(monthBounds('2024-02' as MonthId), { from: '2024-02-01', to: '2024-02-29' })
  assert.throws(() => monthBounds('2026-13' as MonthId))
  assert.throws(() => monthBounds('2026-1' as MonthId))
})

test('周一的日期作为热力图自然周起点', () => {
  const monday = startOfWeekMonday(new Date(2026, 11, 16, 15))
  assert.equal(monday.getDay(), 1)
  assert.equal(localDateKey(monday), '2026-12-14')
  assert.equal(localDateKey(startOfWeekMonday(new Date(2026, 11, 14))), '2026-12-14')
  assert.equal(localDateKey(startOfWeekMonday(new Date(2026, 11, 20))), '2026-12-14')
})

test('夏令时切换当天仍按本地日历日匹配', () => {
  const moduleUrl = new URL('../client/src/model/day.ts', import.meta.url).href
  const script = [
    "import assert from 'node:assert/strict'",
    `import { dayOf, matchesDateRange, parseDay, startOfDay, startOfNextDay } from ${JSON.stringify(moduleUrl)}`,
    "const day = parseDay('2026-03-08')",
    "const next = parseDay('2026-03-09')",
    'assert.ok(day && next)',
    "assert.equal(dayOf(new Date(2026, 2, 8, 0, 30)), '2026-03-08')",
    "assert.equal(dayOf(new Date(2026, 2, 8, 23, 30)), '2026-03-08')",
    "assert.equal(startOfNextDay(day), startOfDay(next))",
    'assert.equal(startOfNextDay(day) - startOfDay(day), 23 * 60 * 60 * 1000)',
    "assert.equal(matchesDateRange(new Date(2026, 2, 8, 23, 30).getTime(), { from: day, to: day }), true)",
    "assert.equal(matchesDateRange(new Date(2026, 2, 9, 0, 0).getTime(), { from: day, to: day }), false)",
  ].join('\n')
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    env: { ...process.env, TZ: 'America/Los_Angeles' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
})
