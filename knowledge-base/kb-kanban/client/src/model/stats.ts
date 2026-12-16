/** 看板统计的纯函数：全部时间基准来自调用方传入的 now。 */
import type { KbNote, KbSnapshot } from '../../../src/contract.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export interface OverviewStats {
  total: number
  last30: number
  last7: number
}

export interface HeatCell {
  /** 本地日期，YYYY-MM-DD。 */
  date: string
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
  /** 1–12。 */
  month: number
  count: number
  /** 0–100，按三个月最大值归一化。 */
  ratio: number
}

export interface TypeGroup {
  /** 原始 type；空字符串表示未分类。 */
  type: string
  label: string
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
  typeCount: number
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** 本地日期键，YYYY-MM-DD。 */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** 界面日期，本地时区 YYYY-MM-DD。 */
export function formatDate(timestamp: number): string {
  return localDateKey(new Date(timestamp))
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** 该日期所在周的周一（本地时间）。 */
export function startOfWeekMonday(date: Date): Date {
  const day = startOfLocalDay(date)
  const offset = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - offset)
  return day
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
  const counts = new Map<string, number>()
  for (const note of notes) {
    const key = localDateKey(new Date(note.createdAt))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const today = startOfLocalDay(now)
  const start = startOfWeekMonday(now)
  start.setDate(start.getDate() - 11 * 7)

  const cells: HeatCell[] = []
  const positiveCounts: number[] = []
  for (let week = 0; week < 12; week++) {
    for (let day = 0; day < 7; day++) {
      const date = new Date(start)
      date.setDate(start.getDate() + week * 7 + day)
      const future = date.getTime() > today.getTime()
      const key = localDateKey(date)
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
      // 窗口从月中开始时，首月只露出一角；不给它标签，避免与下个月的标签重叠。
      if (!(week === 0 && start.getDate() !== 1)) monthMarks.push({ column: week, month })
      lastMonth = month
    }
  }
  return { cells, monthMarks, thresholds }
}

function buildMonths(notes: readonly KbNote[], now: Date): MonthStats[] {
  const current = new Date(now.getFullYear(), now.getMonth(), 1)
  const months: { month: number; start: Date; end: Date }[] = []
  for (let offset = -2; offset <= 0; offset++) {
    const start = new Date(current.getFullYear(), current.getMonth() + offset, 1)
    const end = new Date(current.getFullYear(), current.getMonth() + offset + 1, 1)
    months.push({ month: start.getMonth() + 1, start, end })
  }
  const counts = months.map(({ start, end }) =>
    notes.filter(note => note.createdAt >= start.getTime() && note.createdAt < end.getTime()).length)
  const max = Math.max(0, ...counts)
  return months.map(({ month }, index) => ({
    month,
    count: counts[index],
    ratio: max === 0 ? 0 : (counts[index] / max) * 100,
  }))
}

function buildTypes(notes: readonly KbNote[], labelOf: (type: string) => string): TypeGroup[] {
  const counts = new Map<string, number>()
  for (const note of notes) {
    const type = note.type.trim()
    counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  const groups = [...counts].map(([type, count]) => ({ type, label: labelOf(type), count }))
  groups.sort((left, right) => right.count - left.count || (left.label < right.label ? -1 : left.label > right.label ? 1 : 0))
  const max = groups[0]?.count ?? 0
  return groups.map(group => ({ ...group, ratio: max === 0 ? 0 : (group.count / max) * 100 }))
}

/**
 * 从同一份快照计算看板所需的全部派生数据。
 * @param snapshot 快照。
 * @param now 当前时刻（毫秒）。
 * @param labelOf 把 type 映射为界面标签，空字符串用于未分类。
 */
export function buildDashboard(
  snapshot: KbSnapshot,
  now: number,
  labelOf: (type: string) => string,
): DashboardStats {
  const notes = snapshot.notes
  const nowDate = new Date(now)
  const within = (days: number): number => {
    const window = days * DAY_MS
    return notes.filter(note => note.createdAt <= now && now - note.createdAt < window).length
  }
  return {
    overview: { total: snapshot.total, last30: within(30), last7: within(7) },
    recent: [...notes].sort(compareCreated).slice(0, 5),
    heatmap: buildHeatmap(notes, nowDate),
    months: buildMonths(notes, nowDate),
    types: buildTypes(notes, labelOf),
    typeCount: new Set(notes.map(note => note.type.trim())).size,
  }
}
