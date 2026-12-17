/** 图表点击产生的意图，以及意图到草稿一维的映射。 */
import { monthBounds, type Day, type MonthId } from './day.ts'
import type { DomainOption, SearchDraft, TypeOption } from './query.ts'
import type { DomainGroup, HeatCell, MonthStats, TypeGroup } from './stats.ts'

export type ChartIntent =
  | { readonly kind: 'type'; readonly value: TypeOption }
  | { readonly kind: 'domain'; readonly value: DomainOption }
  | { readonly kind: 'day'; readonly date: Day }
  | { readonly kind: 'month'; readonly month: MonthId }

/** 只替换被点击的维度，其余草稿原样保留。调用方随后提交整份草稿。 */
export function draftWithIntent(draft: SearchDraft, intent: ChartIntent): SearchDraft {
  switch (intent.kind) {
    case 'type':
      return { ...draft, types: [intent.value] }
    case 'domain':
      return { ...draft, domains: [intent.value] }
    case 'day':
      return { ...draft, created: { from: intent.date, to: intent.date } }
    case 'month': {
      const bounds = monthBounds(intent.month)
      return { ...draft, created: { from: bounds.from, to: bounds.to } }
    }
  }
}

export function intentForType(group: TypeGroup): ChartIntent {
  return { kind: 'type', value: group.type }
}

export function intentForDomain(group: DomainGroup): ChartIntent {
  return { kind: 'domain', value: group.domain }
}

export function intentForCell(cell: HeatCell): ChartIntent | null {
  return cell.count > 0 && !cell.future ? { kind: 'day', date: cell.date } : null
}

export function intentForMonth(month: MonthStats): ChartIntent | null {
  return month.count > 0 ? { kind: 'month', month: month.id } : null
}
