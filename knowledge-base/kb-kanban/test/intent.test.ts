import test from 'node:test'
import assert from 'node:assert/strict'

import {
  draftWithIntent,
  intentForCell,
  intentForDomain,
  intentForMonth,
  intentForType,
} from '../client/src/model/intent.ts'
import type { Day, MonthId } from '../client/src/model/day.ts'
import { commitDraft, initialDraft, type SearchDraft } from '../client/src/model/query.ts'
import type { DomainGroup, HeatCell, MonthStats, TypeGroup } from '../client/src/model/stats.ts'

function draft(patch: Partial<SearchDraft> = {}): SearchDraft {
  return { ...initialDraft(), ...patch }
}

const base = draft({
  keyword: 'alpha  beta',
  types: ['topic', 'opensource'],
  domains: ['金融'],
  created: { from: '2026-01-01', to: '2026-01-31' },
  caseSensitive: true,
})

test('type / domain 意图只替换对应维度，其余草稿原样保留', () => {
  const byType = draftWithIntent(base, { kind: 'type', value: 'method' })
  assert.deepEqual(byType.types, ['method'])
  assert.deepEqual(byType.domains, base.domains)
  assert.equal(byType.keyword, base.keyword)
  assert.deepEqual(byType.created, base.created)
  assert.equal(byType.caseSensitive, true)
  assert.deepEqual(base.types, ['topic', 'opensource'])

  const byDomain = draftWithIntent(base, { kind: 'domain', value: 'AI-Agent' })
  assert.deepEqual(byDomain.domains, ['AI-Agent'])
  assert.deepEqual(byDomain.types, base.types)
  assert.equal(byDomain.keyword, base.keyword)
  assert.deepEqual(byDomain.created, base.created)
})

test('日期与月份意图只替换 created，单日与整月都带首尾', () => {
  const byDay = draftWithIntent(base, { kind: 'day', date: '2026-02-03' as Day })
  assert.deepEqual(byDay.created, { from: '2026-02-03', to: '2026-02-03' })
  assert.deepEqual(byDay.types, base.types)
  assert.deepEqual(byDay.domains, base.domains)
  assert.equal(byDay.keyword, base.keyword)

  const byMonth = draftWithIntent(base, { kind: 'month', month: '2025-12' as MonthId })
  assert.deepEqual(byMonth.created, { from: '2025-12-01', to: '2025-12-31' })
  assert.deepEqual(byMonth.types, base.types)
  assert.equal(byMonth.keyword, base.keyword)
})

test('点击图表后提交整份当前草稿，与手填同样内容再提交等价', () => {
  const clicked = draftWithIntent(draft({ keyword: ' alpha ', domains: ['金融'], caseSensitive: true }), {
    kind: 'type',
    value: 'method',
  })
  const typed = draft({
    keyword: ' alpha ',
    domains: ['金融'],
    caseSensitive: true,
    types: ['method'],
  })
  const fromClick = commitDraft(clicked)
  const fromTyping = commitDraft(typed)
  assert.ok(fromClick.ok && fromTyping.ok)
  assert.deepEqual(fromClick.query, fromTyping.query)
  assert.deepEqual(fromClick.query.terms, ['alpha'])
  assert.deepEqual(fromClick.query.types, ['method'])
  assert.deepEqual(fromClick.query.domains, ['金融'])
})

test('统计项产生类型与领域意图', () => {
  const typeGroup: TypeGroup = { type: 'method', count: 2, ratio: 100 }
  const domainGroup: DomainGroup = { domain: '金融', count: 1, ratio: 50 }
  assert.deepEqual(intentForType(typeGroup), { kind: 'type', value: 'method' })
  assert.deepEqual(intentForDomain(domainGroup), { kind: 'domain', value: '金融' })
})

test('只有有笔记且不是未来的热力格才可点', () => {
  const cell = (patch: Partial<HeatCell>): HeatCell => ({
    date: '2026-12-16' as Day,
    count: 1,
    level: 1,
    future: false,
    ...patch,
  })
  assert.deepEqual(intentForCell(cell({})), { kind: 'day', date: '2026-12-16' })
  assert.equal(intentForCell(cell({ count: 0, level: 0 })), null)
  assert.equal(intentForCell(cell({ count: 2, future: true, level: null })), null)
})

test('只有有笔记的月份才可点，意图保留带年份的 MonthId', () => {
  const month = (patch: Partial<MonthStats>): MonthStats => ({
    id: '2025-12' as MonthId,
    month: 12,
    count: 1,
    ratio: 100,
    ...patch,
  })
  assert.deepEqual(intentForMonth(month({})), { kind: 'month', month: '2025-12' })
  assert.equal(intentForMonth(month({ count: 0, ratio: 0 })), null)
})
