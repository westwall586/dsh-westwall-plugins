import test from 'node:test'
import assert from 'node:assert/strict'

import { commitDraft, initialDraft, type Query, type SearchDraft } from '../client/src/model/query.ts'
import { highlightRanges, searchNotes, splitHighlighted } from '../client/src/model/search.ts'
import { note } from './fixtures.ts'

function query(patch: Partial<SearchDraft> = {}): Query {
  const result = commitDraft({ ...initialDraft(), ...patch })
  assert.ok(result.ok, 'expected a valid draft')
  return result.query
}

const notes = [
  note({
    id: 'a.md',
    title: '知识库体系',
    type: 'practice',
    domains: ['AI-Coding', '软件开发'],
    aliases: ['KBase'],
    description: '包含知识库关键字的描述',
    createdAt: 400,
  }),
  note({
    id: 'b.md',
    title: 'Alpha Guide',
    type: 'opensource',
    domains: ['AI-Agent'],
    aliases: ['knowledge'],
    description: 'A guide for 知识库',
    createdAt: 500,
  }),
  note({
    id: 'c.md',
    title: 'beta',
    type: 'method',
    domains: ['金融'],
    aliases: ['Beta Alias'],
    description: 'DESCRIPTION WORD',
    createdAt: 600,
  }),
  note({
    id: 'd.md',
    title: 'Gamma',
    type: 'method',
    domains: ['AI-Agent', '金融'],
    aliases: ['知识库 alias'],
    description: '',
    createdAt: 700,
  }),
  note({
    id: 'e.md',
    title: '知识库',
    type: 'viewpoint',
    domains: ['AI-Agent'],
    aliases: [],
    description: 'unique WORD',
    createdAt: 800,
  }),
]

test('关键词 trim、按空白分词，空白视为无关键词', () => {
  const outcome = searchNotes(notes, query({ keyword: '   知识库   ' }), 10)
  assert.deepEqual(outcome.rows.map(row => row.id), ['e.md', 'a.md', 'd.md', 'b.md'])
  assert.equal(outcome.count, 4)
  assert.equal(outcome.total, 10)

  const blank = searchNotes(notes, query({ keyword: '   ' }), 10)
  assert.deepEqual(blank.rows.map(row => row.id), ['e.md', 'd.md', 'c.md', 'b.md', 'a.md'])
  assert.equal(blank.count, 5)
})

test('大小写默认不敏感，Aa 打开后区分', () => {
  assert.deepEqual(searchNotes(notes, query({ keyword: 'ALPHA' }), 5).rows.map(row => row.id), ['b.md'])
  assert.deepEqual(searchNotes(notes, query({ keyword: 'ALPHA', caseSensitive: true }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, query({ keyword: 'knowledge' }), 5).rows.map(row => row.id), ['b.md'])
  assert.deepEqual(searchNotes(notes, query({ keyword: 'KNOWLEDGE', caseSensitive: true }), 5).rows, [])
})

test('多个词取交集，可跨标题、别名与描述', () => {
  assert.deepEqual(searchNotes(notes, query({ keyword: '知识库 体系' }), 5).rows.map(row => row.id), ['a.md'])
  assert.deepEqual(searchNotes(notes, query({ keyword: '知识库 WORD' }), 5).rows.map(row => row.id), ['e.md'])
})

test('标题、别名、描述按命中层级排序', () => {
  const rankNotes = [
    note({ id: 'z-title.md', title: 'needle title', createdAt: 100 }),
    note({ id: 'm-title.md', title: 'needle title', createdAt: 100 }),
    note({ id: 'a-alias.md', title: 'other', aliases: ['needle alias'], createdAt: 900 }),
    note({ id: 'b-alias.md', title: 'other', aliases: ['needle alias'], createdAt: 900 }),
    note({ id: 'c-desc.md', title: 'other', description: 'needle desc', createdAt: 2000 }),
  ]
  assert.deepEqual(
    searchNotes(rankNotes, query({ keyword: 'needle' }), 5).rows.map(row => row.id),
    ['m-title.md', 'z-title.md', 'a-alias.md', 'b-alias.md', 'c-desc.md'],
  )
})

test('type 与 domains 不参与关键词匹配', () => {
  assert.deepEqual(searchNotes(notes, query({ keyword: 'practice' }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, query({ keyword: 'AI-Coding' }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, query({ keyword: 'WOrd' }), 5).rows.map(row => row.id), ['e.md', 'c.md'])
})

test('同一维度并集、跨维度交集、与关键词交集', () => {
  assert.deepEqual(
    searchNotes(notes, query({ types: ['viewpoint', 'opensource'] }), 5).rows.map(row => row.id),
    ['e.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, query({ domains: ['AI-Agent'] }), 5).rows.map(row => row.id),
    ['e.md', 'd.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, query({ domains: ['AI-Agent', '金融'] }), 5).rows.map(row => row.id),
    ['e.md', 'd.md', 'c.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, query({ types: ['method'], domains: ['AI-Agent'] }), 5).rows.map(row => row.id),
    ['d.md'],
  )
  assert.deepEqual(
    searchNotes(notes, query({ types: ['method'], keyword: 'WORD' }), 5).rows.map(row => row.id),
    ['c.md'],
  )
})

test('只有筛选时按创建时间倒序，同级按 id 升序', () => {
  const sameTime = [
    note({ id: 'b.md', title: 'b', type: 'tool', createdAt: 10 }),
    note({ id: 'a.md', title: 'a', type: 'tool', createdAt: 10 }),
    note({ id: 'c.md', title: 'c', type: 'tool', createdAt: 20 }),
  ]
  assert.deepEqual(
    searchNotes(sameTime, query({ types: ['tool'] }), 3).rows.map(row => row.id),
    ['c.md', 'a.md', 'b.md'],
  )
})

test('日期过滤按本地自然日含首尾，单边开放', () => {
  const at = (day: number, hour = 0, minute = 0, second = 0, ms = 0): number =>
    new Date(2026, 11, day, hour, minute, second, ms).getTime()
  const dated = [
    note({ id: 'before.md', title: 'before', createdAt: at(15, 23, 59, 59, 999) }),
    note({ id: 'start.md', title: 'start', createdAt: at(16, 0, 0, 0, 0) }),
    note({ id: 'end.md', title: 'end', createdAt: at(17, 23, 59, 59, 999) }),
    note({ id: 'after.md', title: 'after', createdAt: at(18, 0, 0, 0, 0) }),
  ]
  const range = { from: '2026-12-16', to: '2026-12-17' }
  assert.deepEqual(
    searchNotes(dated, query({ created: range }), 4).rows.map(row => row.id),
    ['end.md', 'start.md'],
  )
  assert.deepEqual(
    searchNotes(dated, query({ created: { from: '2026-12-16', to: '' } }), 4).rows.map(row => row.id),
    ['after.md', 'end.md', 'start.md'],
  )
  assert.deepEqual(
    searchNotes(dated, query({ created: { from: '', to: '2026-12-17' } }), 4).rows.map(row => row.id),
    ['end.md', 'start.md', 'before.md'],
  )
  assert.deepEqual(
    searchNotes(dated, query({ created: { from: '2026-12-16', to: '2026-12-16' } }), 4).rows.map(row => row.id),
    ['start.md'],
  )
})

test('日期过滤可跨月跨年', () => {
  const dated = [
    note({ id: 'dec31.md', title: 'dec31', createdAt: new Date(2025, 11, 31, 23, 30).getTime() }),
    note({ id: 'jan1.md', title: 'jan1', createdAt: new Date(2026, 0, 1, 0, 30).getTime() }),
    note({ id: 'jan2.md', title: 'jan2', createdAt: new Date(2026, 0, 2, 0, 30).getTime() }),
  ]
  assert.deepEqual(
    searchNotes(dated, query({ created: { from: '2025-12-31', to: '2026-01-01' } }), 3).rows.map(row => row.id),
    ['jan1.md', 'dec31.md'],
  )
})

test('日期与关键词、类型、领域取交集', () => {
  const at = (day: number, hour = 12): number => new Date(2026, 11, day, hour).getTime()
  const combined = [
    note({ id: 'a.md', title: 'match', type: 'practice', domains: ['AI-Agent'], createdAt: at(16) }),
    note({ id: 'b.md', title: 'match', type: 'practice', domains: ['金融'], createdAt: at(16) }),
    note({ id: 'c.md', title: 'match', type: 'opensource', domains: ['AI-Agent'], createdAt: at(16) }),
    note({ id: 'd.md', title: 'other', type: 'practice', domains: ['AI-Agent'], createdAt: at(16) }),
    note({ id: 'e.md', title: 'match', type: 'practice', domains: ['AI-Agent'], createdAt: at(18) }),
  ]
  const outcome = searchNotes(combined, query({
    keyword: 'match',
    types: ['practice'],
    domains: ['AI-Agent'],
    created: { from: '2026-12-16', to: '2026-12-17' },
  }), 5)
  assert.deepEqual(outcome.rows.map(row => row.id), ['a.md'])
})

test('搜索命中与分布共用已知值规则：trim、去重、未知值不命中', () => {
  const ruleNotes = [
    note({ id: 'known.md', title: 'known', type: ' practice ', domains: [' AI-Agent ', 'AI-Agent', '未知'] }),
    note({ id: 'unknown.md', title: 'unknown', type: 'practice2', domains: ['未知'] }),
  ]
  assert.deepEqual(
    searchNotes(ruleNotes, query({ types: ['practice'] }), 2).rows.map(row => row.id),
    ['known.md'],
  )
  assert.deepEqual(
    searchNotes(ruleNotes, query({ domains: ['AI-Agent'] }), 2).rows.map(row => row.id),
    ['known.md'],
  )
  assert.deepEqual(
    searchNotes(ruleNotes, query(), 2).rows.map(row => row.id),
    ['known.md', 'unknown.md'],
  )
})

test('高亮范围合并重叠，大小写规则与，切回原文', () => {
  assert.deepEqual(highlightRanges('Alpha alpha ALPHA', ['alpha'], false), [
    { start: 0, end: 5 },
    { start: 6, end: 11 },
    { start: 12, end: 17 },
  ])
  assert.deepEqual(highlightRanges('Alpha alpha ALPHA', ['alpha'], true), [{ start: 6, end: 11 }])
  assert.deepEqual(highlightRanges('知识库知识库', ['知识', '知识库'], false), [{ start: 0, end: 6 }])
  assert.deepEqual(splitHighlighted('a知识b', ['知识'], false), [
    { text: 'a', marked: false },
    { text: '知识', marked: true },
    { text: 'b', marked: false },
  ])
})
