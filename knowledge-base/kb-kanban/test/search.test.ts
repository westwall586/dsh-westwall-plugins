import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DOMAIN_OPTIONS,
  TYPE_OPTIONS,
  commitSearch,
  hasConditions,
  highlightRanges,
  initialSearchState,
  sameSearch,
  searchNotes,
  splitHighlighted,
  splitTerms,
  toggleOption,
  type SearchState,
} from '../client/src/model/search.ts'
import { note } from './fixtures.ts'

function state(patch: Partial<SearchState>): SearchState {
  return { ...initialSearchState(), ...patch }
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
  assert.deepEqual(splitTerms('  知识库  体系 '), ['知识库', '体系'])
  assert.deepEqual(splitTerms('   '), [])
  const outcome = searchNotes(notes, state({ keyword: '   知识库   ' }), 10)
  assert.deepEqual(outcome.rows.map(row => row.id), ['e.md', 'a.md', 'd.md', 'b.md'])
  assert.equal(outcome.count, 4)
  assert.equal(outcome.total, 10)

  const blank = searchNotes(notes, state({ keyword: '   ' }), 10)
  assert.deepEqual(blank.rows.map(row => row.id), ['e.md', 'd.md', 'c.md', 'b.md', 'a.md'])
  assert.equal(blank.count, 5)
})

test('大小写默认不敏感，Aa 打开后区分', () => {
  assert.deepEqual(searchNotes(notes, state({ keyword: 'ALPHA' }), 5).rows.map(row => row.id), ['b.md'])
  assert.deepEqual(searchNotes(notes, state({ keyword: 'ALPHA', caseSensitive: true }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, state({ keyword: 'knowledge' }), 5).rows.map(row => row.id), ['b.md'])
  assert.deepEqual(searchNotes(notes, state({ keyword: 'KNOWLEDGE', caseSensitive: true }), 5).rows, [])
})

test('多个词取交集，可跨标题、别名与描述', () => {
  assert.deepEqual(searchNotes(notes, state({ keyword: '知识库 体系' }), 5).rows.map(row => row.id), ['a.md'])
  assert.deepEqual(searchNotes(notes, state({ keyword: '知识库 WORD' }), 5).rows.map(row => row.id), ['e.md'])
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
    searchNotes(rankNotes, state({ keyword: 'needle' }), 5).rows.map(row => row.id),
    ['m-title.md', 'z-title.md', 'a-alias.md', 'b-alias.md', 'c-desc.md'],
  )
})

test('type 与 domains 不参与关键词匹配', () => {
  assert.deepEqual(searchNotes(notes, state({ keyword: 'practice' }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, state({ keyword: 'AI-Coding' }), 5).rows, [])
  assert.deepEqual(searchNotes(notes, state({ keyword: 'WOrd' }), 5).rows.map(row => row.id), ['e.md', 'c.md'])
})

test('同一维度并集、跨维度交集、与关键词交集', () => {
  assert.deepEqual(
    searchNotes(notes, state({ types: ['viewpoint', 'opensource'] }), 5).rows.map(row => row.id),
    ['e.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, state({ domains: ['AI-Agent'] }), 5).rows.map(row => row.id),
    ['e.md', 'd.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, state({ domains: ['AI-Agent', '金融'] }), 5).rows.map(row => row.id),
    ['e.md', 'd.md', 'c.md', 'b.md'],
  )
  assert.deepEqual(
    searchNotes(notes, state({ types: ['method'], domains: ['AI-Agent'] }), 5).rows.map(row => row.id),
    ['d.md'],
  )
  assert.deepEqual(
    searchNotes(notes, state({ types: ['method'], keyword: 'WORD' }), 5).rows.map(row => row.id),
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
    searchNotes(sameTime, state({ types: ['tool'] }), 3).rows.map(row => row.id),
    ['c.md', 'a.md', 'b.md'],
  )
})

test('提交口径 trim 关键词，筛选按选项顺序排列', () => {
  const committed = commitSearch(state({ keyword: '  x  ', types: ['topic', 'opensource'], domains: ['金融', 'AI-Agent'] }))
  assert.equal(committed.keyword, 'x')
  assert.deepEqual(committed.types, ['opensource', 'topic'])
  assert.deepEqual(committed.domains, ['AI-Agent', '金融'])
  assert.equal(hasConditions(state({ keyword: '   ' })), false)
  assert.equal(hasConditions(state({ keyword: ' x ' })), true)
  assert.equal(sameSearch(state({ keyword: 'x  ' }), state({ keyword: ' x ' })), true)
  assert.equal(sameSearch(state({ keyword: 'x' }), state({ keyword: 'x', caseSensitive: true })), false)
})

test('选项顺序与切换', () => {
  assert.deepEqual([...TYPE_OPTIONS], ['opensource', 'practice', 'method', 'viewpoint', 'concept', 'resource', 'tool', 'topic'])
  assert.deepEqual([...DOMAIN_OPTIONS], ['AI-Agent', 'AI-Coding', '软件开发', 'AI-AIGC', '其他', '金融', 'AI副业'])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, [], 'topic'), ['topic'])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, ['topic'], 'topic'), [])
  assert.deepEqual(toggleOption(TYPE_OPTIONS, ['topic'], 'opensource'), ['opensource', 'topic'])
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
