/** 按已提交查询做匹配、排序、日期过滤与高亮。 */
import type { KbNote } from '../../../src/contract.ts'
import { matchesDateRange } from './day.ts'
import { knownDomainsOf, knownTypeOf, type Query } from './query.ts'

/** 大小写不敏感时统一折叠拉丁字母；中文不受影响。 */
function fold(value: string, caseSensitive: boolean): string {
  return caseSensitive ? value : value.toLowerCase()
}

function compareCreated(left: KbNote, right: KbNote): number {
  return right.createdAt - left.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
}

function anyTermInField(field: string, terms: readonly string[], caseSensitive: boolean): boolean {
  const haystack = fold(field, caseSensitive)
  return terms.some(term => haystack.includes(fold(term, caseSensitive)))
}

function matchesTerms(note: KbNote, terms: readonly string[], caseSensitive: boolean): boolean {
  return terms.every(term => {
    const needle = fold(term, caseSensitive)
    return fold(note.title, caseSensitive).includes(needle)
      || note.aliases.some(alias => fold(alias, caseSensitive).includes(needle))
      || fold(note.description, caseSensitive).includes(needle)
  })
}

/** 0 = 标题命中，1 = 别名命中，2 = 描述命中。调用前已保证每个词都命中。 */
function rankOf(note: KbNote, terms: readonly string[], caseSensitive: boolean): number {
  if (anyTermInField(note.title, terms, caseSensitive)) return 0
  if (note.aliases.some(alias => anyTermInField(alias, terms, caseSensitive))) return 1
  return 2
}

export interface SearchOutcome {
  rows: KbNote[]
  count: number
  total: number
}

/** 按已提交查询返回结果与计数；日期、类型、领域与关键词取交集。 */
export function searchNotes(notes: readonly KbNote[], query: Query, total: number): SearchOutcome {
  const types = new Set(query.types)
  const domains = new Set(query.domains)
  const filtered = notes.filter(note => {
    if (types.size > 0) {
      const type = knownTypeOf(note)
      if (type === null || !types.has(type)) return false
    }
    if (domains.size > 0 && !knownDomainsOf(note).some(domain => domains.has(domain))) return false
    if (query.created !== null && !matchesDateRange(note.createdAt, query.created)) return false
    return true
  })

  let rows: KbNote[]
  if (query.terms.length > 0) {
    rows = filtered.filter(note => matchesTerms(note, query.terms, query.caseSensitive))
    rows.sort((left, right) =>
      rankOf(left, query.terms, query.caseSensitive) - rankOf(right, query.terms, query.caseSensitive)
      || compareCreated(left, right))
  } else {
    rows = [...filtered].sort(compareCreated)
  }
  return { rows, count: rows.length, total }
}

export interface HighlightRange {
  start: number
  end: number
}

/** 找出关键词在原文中的全部命中区间；重叠区间合并。 */
export function highlightRanges(text: string, terms: readonly string[], caseSensitive: boolean): HighlightRange[] {
  const haystack = fold(text, caseSensitive)
  const ranges: HighlightRange[] = []
  for (const term of terms) {
    const needle = fold(term, caseSensitive)
    if (needle === '') continue
    let from = 0
    while (from <= haystack.length) {
      const found = haystack.indexOf(needle, from)
      if (found === -1) break
      ranges.push({ start: found, end: found + needle.length })
      from = found + needle.length
    }
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end)
  const merged: HighlightRange[] = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last !== undefined && range.start <= last.end) {
      last.end = Math.max(last.end, range.end)
    } else {
      merged.push({ ...range })
    }
  }
  return merged
}

export interface HighlightSegment {
  text: string
  marked: boolean
}

/** 把原文切成高亮 / 非高亮片段，供结果行渲染。 */
export function splitHighlighted(text: string, terms: readonly string[], caseSensitive: boolean): HighlightSegment[] {
  const ranges = highlightRanges(text, terms, caseSensitive)
  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const range of ranges) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), marked: false })
    segments.push({ text: text.slice(range.start, range.end), marked: true })
    cursor = range.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), marked: false })
  return segments
}
