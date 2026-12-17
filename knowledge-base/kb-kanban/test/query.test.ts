import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DOMAIN_OPTIONS,
  TYPE_OPTIONS,
  clearDraft,
  clearQuery,
  commitDraft,
  hasConditions,
  hasDraftInput,
  initialDraft,
  knownDomainsOf,
  knownTypeOf,
  sameQuery,
  splitTerms,
  toggleOption,
  type Query,
  type SearchDraft,
} from '../client/src/model/query.ts'
import { note } from './fixtures.ts'

function draft(patch: Partial<SearchDraft> = {}): SearchDraft {
  return { ...initialDraft(), ...patch }
}

function query(patch: Partial<SearchDraft> = {}): Query {
  const result = commitDraft(draft(patch))
  assert.ok(result.ok, 'expected a valid draft')
  return result.query
}

test('关键词 trim 后按空白切词，空白视为无条件', () => {
  assert.deepEqual(splitTerms('  知识库  体系 '), ['知识库', '体系'])
  assert.deepEqual(splitTerms('   '), [])
  assert.deepEqual(query({ keyword: '  知识库   体系  ' }).terms, ['知识库', '体系'])
  assert.deepEqual(query({ keyword: '   ' }).terms, [])
})

test('types 与 domains 去重、trim、按固定顺序排列并丢弃未知值', () => {
  const committed = query({
    types: ['topic', 'unknown', 'opensource', 'topic', ' practice '],
    domains: ['金融', 'AI-Agent', ' 金融 ', ' Nope ', 'AI-Coding'],
  })
  assert.deepEqual(committed.types, ['opensource', 'practice', 'topic'])
  assert.deepEqual(committed.domains, ['AI-Agent', 'AI-Coding', '金融'])
  assert.deepEqual(query({ types: ['unknown'], domains: [''] }).types, [])
  assert.deepEqual(query({ domains: ['unknown'] }).domains, [])
})

test('固定选项常量保持界面顺序', () => {
  assert.deepEqual([...TYPE_OPTIONS], ['opensource', 'practice', 'method', 'viewpoint', 'concept', 'resource', 'tool', 'topic'])
  assert.deepEqual([...DOMAIN_OPTIONS], ['AI-Agent', 'AI-Coding', '软件开发', 'AI-AIGC', '其他', '金融', 'AI副业'])
})

test('Aa、scope 与 mode 往返保留', () => {
  const committed = query({ caseSensitive: true })
  assert.equal(committed.caseSensitive, true)
  assert.equal(committed.scope, 'wiki')
  assert.equal(committed.mode, 'summary')
})

test('空日期得到 null，单边得到开放区间，双边得到闭区间', () => {
  assert.equal(query().created, null)
  assert.deepEqual(query({ created: { from: '2026-01-01', to: '' } }).created, { from: '2026-01-01', to: null })
  assert.deepEqual(query({ created: { from: '', to: '2026-01-31' } }).created, { from: null, to: '2026-01-31' })
  assert.deepEqual(query({ created: { from: '2026-01-01', to: '2026-01-31' } }).created, { from: '2026-01-01', to: '2026-01-31' })
})

test('非法日期与反向区间是 DraftIssue，不产生 Query', () => {
  const invalidFrom = commitDraft(draft({ created: { from: '2026-02-30', to: '' } }))
  assert.deepEqual(invalidFrom, { ok: false, issues: [{ field: 'from', kind: 'invalid-day' }] })

  const invalidTo = commitDraft(draft({ created: { from: '', to: '2026-13-01' } }))
  assert.deepEqual(invalidTo, { ok: false, issues: [{ field: 'to', kind: 'invalid-day' }] })

  const bothInvalid = commitDraft(draft({ created: { from: '2026-02-30', to: 'bad' } }))
  assert.deepEqual(bothInvalid, {
    ok: false,
    issues: [
      { field: 'from', kind: 'invalid-day' },
      { field: 'to', kind: 'invalid-day' },
    ],
  })

  const reversed = commitDraft(draft({ created: { from: '2026-02-10', to: '2026-02-01' } }))
  assert.deepEqual(reversed, { ok: false, issues: [{ field: 'to', kind: 'before-from' }] })
})

test('修正非法日期后同一草稿可以恢复提交', () => {
  const broken = draft({ created: { from: '2026-02-30', to: '2026-03-01' }, keyword: '  x ' })
  assert.equal(commitDraft(broken).ok, false)
  const fixed = { ...broken, created: { from: '2026-02-28', to: '2026-03-01' } }
  const result = commitDraft(fixed)
  assert.ok(result.ok)
  assert.deepEqual(result.query.created, { from: '2026-02-28', to: '2026-03-01' })
  assert.deepEqual(result.query.terms, ['x'])
})

test('hasConditions 与 hasDraftInput 把日期算作条件，但不把 Aa 算作条件', () => {
  assert.equal(hasConditions(query()), false)
  assert.equal(hasConditions(query({ caseSensitive: true })), false)
  assert.equal(hasConditions(query({ created: { from: '2026-01-01', to: '' } })), true)
  assert.equal(hasConditions(query({ types: ['topic'] })), true)
  assert.equal(hasConditions(query({ domains: ['金融'] })), true)
  assert.equal(hasConditions(query({ keyword: 'x' })), true)

  assert.equal(hasDraftInput(draft({ keyword: '   ' })), false)
  assert.equal(hasDraftInput(draft({ caseSensitive: true })), false)
  assert.equal(hasDraftInput(draft({ keyword: ' x ' })), true)
  assert.equal(hasDraftInput(draft({ created: { from: '', to: '2026-01-01' } })), true)
})

test('clearQuery 与 clearDraft 清掉全部条件并保留 Aa 与固定设置', () => {
  const committed = query({
    keyword: 'x',
    types: ['topic'],
    domains: ['金融'],
    created: { from: '2026-01-01', to: '2026-01-02' },
    caseSensitive: true,
  })
  const cleared = clearQuery(committed)
  assert.deepEqual(cleared.terms, [])
  assert.deepEqual(cleared.types, [])
  assert.deepEqual(cleared.domains, [])
  assert.equal(cleared.created, null)
  assert.equal(cleared.caseSensitive, true)
  assert.equal(cleared.scope, 'wiki')
  assert.equal(cleared.mode, 'summary')

  const clearedDraft = clearDraft(draft({
    keyword: 'x',
    types: ['topic'],
    domains: ['金融'],
    created: { from: '2026-01-01', to: '2026-01-02' },
    caseSensitive: true,
  }))
  assert.equal(clearedDraft.keyword, '')
  assert.deepEqual(clearedDraft.types, [])
  assert.deepEqual(clearedDraft.domains, [])
  assert.deepEqual(clearedDraft.created, { from: '', to: '' })
  assert.equal(clearedDraft.caseSensitive, true)
  assert.equal(clearedDraft.scope, 'wiki')
  assert.equal(clearedDraft.mode, 'summary')
})

test('sameQuery 比较规范化结果，包括日期与 Aa，不含输入空白差异', () => {
  assert.equal(sameQuery(query({ keyword: 'x  ' }), query({ keyword: ' x ' })), true)
  assert.equal(sameQuery(query({ types: ['topic', 'opensource'] }), query({ types: ['opensource', 'topic'] })), true)
  assert.equal(sameQuery(query({ keyword: 'x' }), query({ keyword: 'x', caseSensitive: true })), false)
  assert.equal(sameQuery(query(), query({ created: { from: '2026-01-01', to: '' } })), false)
  assert.equal(
    sameQuery(query({ created: { from: '2026-01-01', to: '2026-01-02' } }), query({ created: { from: '2026-01-01', to: '2026-01-03' } })),
    false,
  )
  assert.equal(
    sameQuery(query({ created: { from: '2026-01-01', to: '' } }), query({ created: { from: '2026-01-01', to: '2026-01-02' } })),
    false,
  )
})

test('已知 type / domains 的命中规则共用 trim、去重与固定选项', () => {
  assert.equal(knownTypeOf(note({ id: 'a.md', title: 'a', type: ' practice ' })), 'practice')
  assert.equal(knownTypeOf(note({ id: 'a.md', title: 'a', type: 'unknown' })), null)
  assert.equal(knownTypeOf(note({ id: 'a.md', title: 'a', type: '' })), null)
  assert.deepEqual(
    knownDomainsOf(note({ id: 'a.md', title: 'a', domains: [' 金融 ', 'AI-Agent', 'AI-Agent', '未知', ''] })),
    ['AI-Agent', '金融'],
  )
  assert.deepEqual(knownDomainsOf(note({ id: 'a.md', title: 'a', domains: ['unknown'] })), [])
})

test('toggleOption 保持固定选项顺序', () => {
  assert.deepEqual(toggleOption(TYPE_OPTIONS, [], 'topic'), ['topic'])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, ['topic'], 'topic'), [])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, ['topic'], 'opensource'), ['opensource', 'topic'])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, ['topic'], 'unknown'), ['topic'])
})
