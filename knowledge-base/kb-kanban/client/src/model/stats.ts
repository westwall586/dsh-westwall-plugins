/** 看板统计与随机回顾的纯函数；全部时间基准来自调用方传入的 now。 */
import type { KbNote, KbSnapshot } from '../../../src/contract.ts'
import {
  dayOf,
  monthOf,
  startOfWeekMonday,
  type Day,
  type MonthId,
} from './day.ts'
import {
  DOMAIN_OPTIONS,
  TYPE_OPTIONS,
  knownDomainsOf,
  knownTypeOf,
  type DomainOption,
  type TypeOption,
} from './query.ts'

export { formatDate, localDateKey, startOfWeekMonday } from './day.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export const RECENT_LIMIT = 10
export const REVIEW_SIZE = 10

export interface OverviewStats {
  total: number
  last30: number
  last7: number
}

export interface HeatCell {
  date: Day
  count: number
  /** 0 无活动，1–4 为从少到多的四档；未来格为 null。 */
  level: 0 | 1 | 2 | 3 | 4 | null
  future: boolean
}

export interface HeatThresholds {
  p25: number
  p50: number
  p75: number
}

export interface HeatmapStats {
  cells: HeatCell[]
  /** 每个自然周的第一天（周一起始）所在月份，用于月份标签。 */
  monthMarks: { column: number; month: number }[]
  thresholds: HeatThresholds | null
}

export interface MonthStats {
  id: MonthId
  /** 1–12，只用于月份标签。 */
  month: number
  count: number
  /** 0–100，按三个月最大值归一化。 */
  ratio: number
}

export interface TypeGroup {
  type: TypeOption
  count: number
  /** 0–100，按最大分组归一化。 */
  ratio: number
}

export interface DomainGroup {
  domain: DomainOption
  count: number
  /** 0–100，按最大分组归一化。 */
  ratio: number
}

export interface DashboardStats {
  overview: OverviewStats
  recent: KbNote[]
  heatmap: HeatmapStats
  months: MonthStats[]
  types: TypeGroup[]
  domains: DomainGroup[]
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function compareCreated(left: KbNote, right: KbNote): number {
  return right.createdAt - left.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
}

/**
 * 最近秩法的分位数阈值。
 * @param values 升序数值列表。
 * @param percent 0–1。
 */
function nearestRank(values: readonly number[], percent: number): number {
  if (values.length === 0) return 0
  const rank = Math.ceil(percent * values.length)
  return values[Math.min(values.length - 1, Math.max(0, rank - 1))]
}

/** 仅用正数日计算四档阈值；没有活动日时返回 null。 */
export function heatThresholds(positiveCounts: readonly number[]): HeatThresholds | null {
  if (positiveCounts.length === 0) return null
  const sorted = [...positiveCounts].sort((left, right) => left - right)
  return {
    p25: nearestRank(sorted, 0.25),
    p50: nearestRank(sorted, 0.5),
    p75: nearestRank(sorted, 0.75),
  }
}

function heatLevel(count: number, thresholds: HeatThresholds | null): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (thresholds === null) return 1
  if (count <= thresholds.p25) return 1
  if (count <= thresholds.p50) return 2
  if (count <= thresholds.p75) return 3
  return 4
}

function buildHeatmap(notes: readonly KbNote[], now: Date): HeatmapStats {
  const counts = new Map<Day, number>()
  for (const note of notes) {
    const key = dayOf(new Date(note.createdAt))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const start = startOfWeekMonday(now)
  start.setDate(start.getDate() - 11 * 7)

  const cells: HeatCell[] = []
  const positiveCounts: number[] = []
  for (let week = 0; week < 12; week++) {
    for (let day = 0; day < 7; day++) {
      const date = new Date(start)
      date.setDate(start.getDate() + week * 7 + day)
      const future = date.getTime() > today.getTime()
      const key = dayOf(date)
      const count = future ? 0 : counts.get(key) ?? 0
      if (count > 0) positiveCounts.push(count)
      cells.push({ date: key, count, level: future ? null : 0, future })
    }
  }
  const thresholds = heatThresholds(positiveCounts)
  for (const cell of cells) {
    if (cell.future) {
      cell.level = null
      cell.count = 0
    } else {
      cell.level = heatLevel(cell.count, thresholds)
    }
  }

  const monthMarks: { column: number; month: number }[] = []
  let lastMonth = -1
  for (let week = 0; week < 12; week++) {
    const date = new Date(start)
    date.setDate(start.getDate() + week * 7)
    const month = date.getMonth() + 1
    if (month !== lastMonth) {
      if (!(week === 0 && start.getDate() !== 1)) monthMarks.push({ column: week, month })
      lastMonth = month
    }
  }
  return { cells, monthMarks, thresholds }
}

function buildMonths(notes: readonly KbNote[], now: Date): MonthStats[] {
  const months: { id: MonthId; month: number; count: number }[] = []
  for (let offset = -2; offset <= 0; offset++) {
    const anchor = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const id = `${anchor.getFullYear()}-${pad2(anchor.getMonth() + 1)}` as MonthId
    const count = notes.filter(note => monthOf(dayOf(new Date(note.createdAt))) === id).length
    months.push({ id, month: anchor.getMonth() + 1, count })
  }
  const max = Math.max(0, ...months.map(month => month.count))
  return months.map(month => ({ ...month, ratio: max === 0 ? 0 : (month.count / max) * 100 }))
}

function countByOption<T extends string>(
  notes: readonly KbNote[],
  options: readonly T[],
  valuesOf: (note: KbNote) => readonly T[],
): { value: T; count: number; ratio: number }[] {
  const counts = new Map<T, number>()
  for (const note of notes) {
    for (const value of valuesOf(note)) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const present = options.filter(option => (counts.get(option) ?? 0) > 0)
  const order = new Map(options.map((option, index) => [option, index]))
  present.sort((left, right) =>
    (counts.get(right) ?? 0) - (counts.get(left) ?? 0)
    || (order.get(left) ?? 0) - (order.get(right) ?? 0))
  const max = present.length === 0 ? 0 : counts.get(present[0]) ?? 0
  return present.map(value => {
    const count = counts.get(value) ?? 0
    return { value, count, ratio: max === 0 ? 0 : (count / max) * 100 }
  })
}

function buildTypes(notes: readonly KbNote[]): TypeGroup[] {
  return countByOption(notes, TYPE_OPTIONS, note => {
    const type = knownTypeOf(note)
    return type === null ? [] : [type]
  }).map(({ value, count, ratio }) => ({ type: value, count, ratio }))
}

function buildDomains(notes: readonly KbNote[]): DomainGroup[] {
  return countByOption(notes, DOMAIN_OPTIONS, note => knownDomainsOf(note))
    .map(({ value, count, ratio }) => ({ domain: value, count, ratio }))
}

/** 从同一份快照计算看板所需的全部派生数据。 */
export function buildDashboard(snapshot: KbSnapshot, now: number): DashboardStats {
  const notes = snapshot.notes
  const nowDate = new Date(now)
  const within = (days: number): number => {
    const window = days * DAY_MS
    return notes.filter(note => note.createdAt <= now && now - note.createdAt < window).length
  }
  return {
    overview: { total: snapshot.total, last30: within(30), last7: within(7) },
    recent: [...notes].sort(compareCreated).slice(0, RECENT_LIMIT),
    heatmap: buildHeatmap(notes, nowDate),
    months: buildMonths(notes, nowDate),
    types: buildTypes(notes),
    domains: buildDomains(notes),
  }
}

/**
 * 排除最新 10 篇后，在其余笔记中做 Fisher–Yates 洗牌并取最多 10 篇。
 */
export function drawRandomReview(notes: readonly KbNote[], random: () => number = Math.random): readonly KbNote[] {
  const pool = [...notes].sort(compareCreated).slice(RECENT_LIMIT)
  for (let index = pool.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1))
    const current = pool[index]
    pool[index] = pool[swapIndex]
    pool[swapIndex] = current
  }
  return pool.slice(0, REVIEW_SIZE)
}
