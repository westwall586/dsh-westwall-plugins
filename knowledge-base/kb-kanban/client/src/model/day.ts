/** 本地自然日、月份与日期区间的纯函数。 */

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

export type Day = string & { readonly __brand: 'Day' }
export type MonthId = string & { readonly __brand: 'MonthId' }

/** 含首尾的本地自然日闭区间；至少有一端存在，两端为空由 null 表示。 */
export type DateRange =
  | { readonly from: Day; readonly to: Day | null }
  | { readonly from: null; readonly to: Day }

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** 本地日期键，YYYY-MM-DD。 */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function dayOf(date: Date): Day {
  return localDateKey(date) as Day
}

/** 严格校验 YYYY-MM-DD 且是真实存在的日历日。 */
export function parseDay(raw: string): Day | null {
  const match = DAY_PATTERN.exec(raw)
  if (match === null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return raw as Day
}

export function monthOf(day: Day): MonthId {
  return day.slice(0, 7) as MonthId
}

function startOfLocalDay(year: number, month: number, day: number): Date {
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(year, month - 1, day)
  return date
}

export function startOfDay(day: Day): number {
  const [year, month, date] = day.split('-').map(Number)
  return startOfLocalDay(year, month, date).getTime()
}

export function startOfNextDay(day: Day): number {
  const next = new Date(startOfDay(day))
  next.setDate(next.getDate() + 1)
  return next.getTime()
}

/** 该日期所在周的周一（本地时间）。 */
export function startOfWeekMonday(date: Date): Date {
  const day = startOfLocalDay(date.getFullYear(), date.getMonth() + 1, date.getDate())
  const offset = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - offset)
  return day
}

/** 界面日期，本地时区 YYYY-MM-DD。 */
export function formatDate(timestamp: number): string {
  return localDateKey(new Date(timestamp))
}

/** 一个自然月的首尾本地日。 */
export function monthBounds(month: MonthId): { readonly from: Day; readonly to: Day } {
  const match = MONTH_PATTERN.exec(month)
  if (match === null) throw new RangeError(`invalid month: ${month}`)
  const year = Number(match[1])
  const monthNumber = Number(match[2])
  if (monthNumber < 1 || monthNumber > 12) throw new RangeError(`invalid month: ${month}`)
  const last = startOfLocalDay(year, monthNumber + 1, 0)
  return {
    from: `${year}-${pad2(monthNumber)}-01` as Day,
    to: localDateKey(last) as Day,
  }
}

/** createdAt 的本地日键是否落在含首尾的区间里。 */
export function matchesDateRange(createdAt: number, range: DateRange): boolean {
  const day = dayOf(new Date(createdAt))
  if (range.from !== null && day < range.from) return false
  if (range.to !== null && day > range.to) return false
  return true
}
