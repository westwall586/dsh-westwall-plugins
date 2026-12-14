import test from 'node:test'
import assert from 'node:assert/strict'

import { parseDocument } from '../src/format/blocks.ts'
import type { Block } from '../src/format/model.ts'
import {
  allLinesMarked,
  changeMarksOf,
  tocEntries,
  updatedSections,
  type DocumentDiff,
} from '../client/src/markdown/diff.ts'

function blocksOf(source: string): readonly Block[] {
  return parseDocument(source).blocks
}

function updatedIndexes(result: DocumentDiff): number[] {
  return result.statuses.flatMap((status, index) => status === 'updated' ? [index] : [])
}

function marksOf(source: string, lines: readonly number[], coarse = false): DocumentDiff {
  return changeMarksOf(blocksOf(source), { lines, coarse })
}

test('命中行所在的那一块算更新，其他块不变', () => {
  const result = marksOf('# 一\n\n第一段。\n\n第二段。', [3])
  assert.deepEqual(updatedIndexes(result), [1])
  assert.deepEqual(result.counts, { updated: 1 })
  assert.deepEqual([...result.lines], [3])
})

test('列表内的行让整个顶层列表更新', () => {
  const result = marksOf('# 一\n\n- 一\n- 二\n\n结尾。', [4])
  assert.deepEqual(updatedIndexes(result), [1])
  assert.deepEqual(result.counts, { updated: 1 })
})

test('粗比较把每个顶层块的起始行都标出来', () => {
  const result = marksOf('# 一\n\n第一段。\n\n第二段。', [], true)
  assert.deepEqual(result.counts, { updated: 3 })
  assert.deepEqual(updatedIndexes(result), [0, 1, 2])
  assert.deepEqual([...result.lines].sort((left, right) => left - right), [1, 3, 5])
})

test('没有标记或纯删除都是 0 处，空集合', () => {
  for (const result of [changeMarksOf(blocksOf('# 一\n\n第一段。'), null), marksOf('# 一\n\n第一段。', [])]) {
    assert.deepEqual(result.counts, { updated: 0 })
    assert.deepEqual(updatedIndexes(result), [])
    assert.deepEqual([...result.lines], [])
  }
})

test('没有块时粗比较也是 0 处', () => {
  assert.deepEqual(changeMarksOf([], { lines: [], coarse: true }), {
    statuses: [],
    lines: new Set(),
    counts: { updated: 0 },
  })
})

test('标记行落在块区间之外时不给任何块状态', () => {
  const result = marksOf('# 一\n\n正文。', [99])
  assert.deepEqual(updatedIndexes(result), [])
  assert.deepEqual(result.counts, { updated: 0 })
})

test('H2 下的段落更新只标 H2，不标父级 H1', () => {
  const source = '# 一\n\n## 二\n\n新段落。'
  const result = marksOf(source, [5])
  assert.deepEqual(updatedSections(blocksOf(source), result.statuses), ['二'])
})

test('H2 标题本身更新时标它自己', () => {
  const source = '# 一\n\n## 新二\n\n段落。'
  const result = marksOf(source, [3])
  assert.deepEqual(updatedSections(blocksOf(source), result.statuses), ['新二'])
})

test('第一个标题之前的块更新不产生章节更新点', () => {
  const source = '新前言。\n\n# 标题'
  const result = marksOf(source, [1])
  assert.deepEqual(updatedSections(blocksOf(source), result.statuses), [])
})

test('tocEntries 按文档顺序列出 H1-H6 与层级', () => {
  const source = '# A\n\n## B\n\n### C\n\n#### D\n\n##### E\n\n###### F\n\n正文。'
  assert.deepEqual(tocEntries(blocksOf(source)), [
    { anchor: 'a', text: 'A', level: 1 },
    { anchor: 'b', text: 'B', level: 2 },
    { anchor: 'c', text: 'C', level: 3 },
    { anchor: 'd', text: 'D', level: 4 },
    { anchor: 'e', text: 'E', level: 5 },
    { anchor: 'f', text: 'F', level: 6 },
  ])
  assert.deepEqual(tocEntries(blocksOf('没有标题。')), [])
})

test('每一行都标到才算整篇更新，空行不参与', () => {
  const source = ['# 一', '', '第一段。']
  assert.equal(allLinesMarked([1, 2, 3], source), true)
  assert.equal(allLinesMarked([1, 3], source), true, '空行没标也算整篇')
  assert.equal(allLinesMarked([1], source), false)
  assert.equal(allLinesMarked([], source), false)
  assert.equal(allLinesMarked([1], []), false)
})

test('只有空行的文档不算整篇更新', () => {
  assert.equal(allLinesMarked([1, 2], ['', '   ']), false)
})
