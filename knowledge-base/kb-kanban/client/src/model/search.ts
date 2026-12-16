/** 搜索、筛选、命中层级与高亮的纯函数。 */
import type { KbNote } from '../../../src/contract.ts'

/** 首期固定的类型筛选项，顺序即界面顺序。 */
export const TYPE_OPTIONS = [
  'opensource',
  'practice',
  'method',
  'viewpoint',
  'concept',
  'resource',
  'tool',
  'topic',
] as const

/** 首期固定的领域筛选项，顺序即界面顺序。 */
export const DOMAIN_OPTIONS = [
  'AI-Agent',
  'AI-Coding',
  '软件开发',
  'AI-AIGC',
  '其他',
  '金融',
  'AI副业',
] as const

export interface SearchState {
  scope: 'wiki'
  /** 输入原值；提交时才 trim。 */
  keyword: string
  types: string[]
  domains: string[]
  mode: 'summary'
  caseSensitive: boolean
}

export function initialSearchState(): SearchState {
  return { scope: 'wiki', keyword: '', types: [], domains: [], mode: 'summary', caseSensitive: false }
}

function selectedInOrder(options: readonly string[], selected: readonly string[]): string[] {
  const set = new Set(selected)
  return options.filter(option => set.has(option))
}

/** 提交口径：关键词 trim，筛选按选项顺序规范化，其余字段原样保留。 */
export function commitSearch(state: SearchState): SearchState {
  return {
    scope: state.scope,
    keyword: state.keyword.trim(),
    types: selectedInOrder(TYPE_OPTIONS, state.types),
    domains: selectedInOrder(DOMAIN_OPTIONS, state.domains),
    mode: state.mode,
    caseSensitive: state.caseSensitive,
  }
}

/** 大小写不敏感时统一折叠拉丁字母；中文不受影响。 */
function fold(value: string, caseSensitive: boolean): string {
  return caseSensitive ? value : value.toLowerCase()
}

/** 关键词按空白分词；trim 后为空时没有词。 */
export function splitTerms(keyword: string): string[] {
  const trimmed = keyword.trim()
  return trimmed === '' ? [] : trimmed.split(/\s+/).filter(term => term !== '')
}

/** 是否有任一已提交的搜索条件。 */
export function hasConditions(state: SearchState): boolean {
  return state.keyword.trim() !== '' || state.types.length > 0 || state.domains.length > 0
}

/** 两份搜索状态提交后是否相同；输入框首尾空白不算修改。 */
export function sameSearch(left: SearchState, right: SearchState): boolean {
  const a = commitSearch(left)
  const b = commitSearch(right)
  return a.keyword === b.keyword
    && a.caseSensitive === b.caseSensitive
    && a.scope === b.scope
    && a.mode === b.mode
    && a.types.length === b.types.length
    && a.types.every((value, index) => value === b.types[index])
    && a.domains.length === b.domains.length
    && a.domains.every((value, index) => value === b.domains[index])
}

/** 勾选或取消一个多选项，结果仍按选项顺序排列。 */
export function toggleOption(options: readonly string[], selected: readonly string[], value: string): string[] {
  const next = new Set(selected)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return selectedInOrder(options, [...next])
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

/**
 * 按已提交条件返回结果与计数。
 * @param notes 当前范围的笔记。
 * @param state 搜索状态；内部按提交口径归一化。
 * @param total 当前范围的总篇数。
 */
export function searchNotes(notes: readonly KbNote[], state: SearchState, total: number): SearchOutcome {
  const committed = commitSearch(state)
  const terms = splitTerms(committed.keyword)
  const types = new Set(committed.types)
  const domains = new Set(committed.domains)
  const filtered = notes.filter(note =>
    (types.size === 0 || types.has(note.type))
    && (domains.size === 0 || note.domains.some(domain => domains.has(domain))))

  let rows: KbNote[]
  if (terms.length > 0) {
    rows = filtered.filter(note => matchesTerms(note, terms, committed.caseSensitive))
    rows.sort((left, right) =>
      rankOf(left, terms, committed.caseSensitive) - rankOf(right, terms, committed.caseSensitive)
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

/** 结果行用于高亮的关键词列表。 */
export function termsOf(state: SearchState): string[] {
  return splitTerms(state.keyword)
}
