/** 草稿、规范查询与固定选项的唯一模型。 */
import type { KbNote } from '../../../src/contract.ts'
import { parseDay, type DateRange, type Day } from './day.ts'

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

export type TypeOption = (typeof TYPE_OPTIONS)[number]
export type DomainOption = (typeof DOMAIN_OPTIONS)[number]

export interface SearchDraft {
  readonly keyword: string
  readonly types: readonly string[]
  readonly domains: readonly string[]
  /** 输入框原值，'' 表示这一端开放。 */
  readonly created: { readonly from: string; readonly to: string }
  readonly caseSensitive: boolean
  readonly scope: 'wiki'
  readonly mode: 'summary'
}

export type DraftIssue =
  | { readonly field: 'from' | 'to'; readonly kind: 'invalid-day' }
  | { readonly field: 'to'; readonly kind: 'before-from' }

declare const queryBrand: unique symbol

export interface QueryShape {
  readonly terms: readonly string[]
  readonly types: readonly TypeOption[]
  readonly domains: readonly DomainOption[]
  readonly created: DateRange | null
  readonly caseSensitive: boolean
  readonly scope: 'wiki'
  readonly mode: 'summary'
}

export type Query = QueryShape & { readonly [queryBrand]: true }

export type CommitResult =
  | { readonly ok: true; readonly query: Query }
  | { readonly ok: false; readonly issues: readonly DraftIssue[] }

function brandQuery(query: QueryShape): Query {
  return query as unknown as Query
}

export function splitTerms(keyword: string): string[] {
  const trimmed = keyword.trim()
  return trimmed === '' ? [] : trimmed.split(/\s+/).filter(term => term !== '')
}

export function selectedInOrder<T extends string>(options: readonly T[], selected: readonly string[]): T[] {
  const values = new Set(selected.map(value => value.trim()))
  return options.filter(option => values.has(option))
}

/** 勾选或取消一个多选项，结果仍按选项顺序排列。 */
export function toggleOption(options: readonly string[], selected: readonly string[], value: string): string[] {
  const next = new Set(selected)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return options.filter(option => next.has(option))
}

export function initialDraft(): SearchDraft {
  return {
    keyword: '',
    types: [],
    domains: [],
    created: { from: '', to: '' },
    caseSensitive: false,
    scope: 'wiki',
    mode: 'summary',
  }
}

/** 唯一从原始输入产生规范查询的入口。 */
export function commitDraft(draft: SearchDraft): CommitResult {
  const issues: DraftIssue[] = []
  const fromRaw = draft.created.from.trim()
  const toRaw = draft.created.to.trim()
  const from = fromRaw === '' ? null : parseDay(fromRaw)
  const to = toRaw === '' ? null : parseDay(toRaw)
  if (fromRaw !== '' && from === null) issues.push({ field: 'from', kind: 'invalid-day' })
  if (toRaw !== '' && to === null) issues.push({ field: 'to', kind: 'invalid-day' })
  if (from !== null && to !== null && from > to) issues.push({ field: 'to', kind: 'before-from' })
  if (issues.length > 0) return { ok: false, issues }

  let created: DateRange | null
  if (from === null && to === null) created = null
  else if (from !== null && to !== null) created = { from, to }
  else if (from !== null) created = { from, to: null }
  else created = { from: null, to: to as Day }

  const query = brandQuery({
    terms: splitTerms(draft.keyword),
    types: selectedInOrder(TYPE_OPTIONS, draft.types),
    domains: selectedInOrder(DOMAIN_OPTIONS, draft.domains),
    created,
    caseSensitive: draft.caseSensitive,
    scope: draft.scope,
    mode: draft.mode,
  })
  return { ok: true, query }
}

export function clearDraft(draft: SearchDraft): SearchDraft {
  return { ...draft, keyword: '', types: [], domains: [], created: { from: '', to: '' } }
}

/** 清掉全部条件，保留 Aa 与固定设置。 */
export function clearQuery(query: Query): Query {
  return brandQuery({
    terms: [],
    types: [],
    domains: [],
    created: null,
    caseSensitive: query.caseSensitive,
    scope: query.scope,
    mode: query.mode,
  })
}

export function hasConditions(query: Query): boolean {
  return query.terms.length > 0
    || query.types.length > 0
    || query.domains.length > 0
    || query.created !== null
}

export function hasDraftInput(draft: SearchDraft): boolean {
  return draft.keyword.trim() !== ''
    || draft.types.length > 0
    || draft.domains.length > 0
    || draft.created.from.trim() !== ''
    || draft.created.to.trim() !== ''
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function sameDateRange(left: DateRange | null, right: DateRange | null): boolean {
  if (left === null || right === null) return left === right
  return left.from === right.from && left.to === right.to
}

export function sameQuery(left: Query, right: Query): boolean {
  return left.caseSensitive === right.caseSensitive
    && left.scope === right.scope
    && left.mode === right.mode
    && sameList(left.terms, right.terms)
    && sameList(left.types, right.types)
    && sameList(left.domains, right.domains)
    && sameDateRange(left.created, right.created)
}

/** 笔记的 type 去掉首尾空白后只接受固定选项。 */
export function knownTypeOf(note: KbNote): TypeOption | null {
  const value = note.type.trim()
  return (TYPE_OPTIONS as readonly string[]).includes(value) ? value as TypeOption : null
}

/** 笔记的 domains 去掉首尾空白、去重并只接受固定选项，结果按固定顺序。 */
export function knownDomainsOf(note: KbNote): readonly DomainOption[] {
  const values = new Set(note.domains.map(value => value.trim()))
  return DOMAIN_OPTIONS.filter(option => values.has(option))
}
