import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildBlocks,
  countText,
  foldLengthPreserving,
  pointAt,
  reanchorMatch,
  searchBlocks,
  stepMatch,
  type FindMatch,
  type TextRun,
} from '../client/src/find/model.ts'

/** A run whose node handle is just a name, since the model never touches a DOM. */
function run(blockKey: string, node: string, text: string): TextRun<string> {
  return { blockKey, node, text }
}

function matchesOf(blocks: ReturnType<typeof buildBlocks<string>>, query: string, caseSensitive = false): FindMatch[] {
  return searchBlocks(blocks, query, caseSensitive)
}

test('buildBlocks 按 key 分块、丢弃空 run、在块文本里分配段偏移', () => {
  const blocks = buildBlocks([
    run('a', 'a1', 'ab'),
    run('a', 'a2', 'cd'),
    run('b', 'b1', ''),
    run('b', 'b2', 'ef'),
    run('a', 'a3', 'gh'),
  ])

  assert.deepEqual(blocks.map(block => block.key), ['a', 'b', 'a'])
  assert.equal(blocks[0]!.text, 'abcd')
  assert.deepEqual(blocks[0]!.segments.map(segment => [segment.node, segment.start, segment.end]), [
    ['a1', 0, 2],
    ['a2', 2, 4],
  ])
  assert.deepEqual(blocks[1]!.segments.map(segment => [segment.node, segment.start, segment.end]), [['b2', 0, 2]])
  assert.equal(blocks[2]!.text, 'gh')
})

test('searchBlocks 默认不区分大小写', () => {
  const blocks = buildBlocks([run('a', 'n', 'Hello World')])
  assert.deepEqual(matchesOf(blocks, 'hello'), [{ block: 0, blockKey: 'a', start: 0, end: 5 }])
})

test('searchBlocks 的区分大小写开关生效', () => {
  const blocks = buildBlocks([run('a', 'n', 'Hello hello')])
  assert.deepEqual(matchesOf(blocks, 'hello', true), [{ block: 0, blockKey: 'a', start: 6, end: 11 }])
  assert.deepEqual(matchesOf(blocks, 'hello'), [
    { block: 0, blockKey: 'a', start: 0, end: 5 },
    { block: 0, blockKey: 'a', start: 6, end: 11 },
  ])
})

test('searchBlocks 空查询没有匹配', () => {
  const blocks = buildBlocks([run('a', 'n', 'anything')])
  assert.deepEqual(matchesOf(blocks, ''), [])
  assert.deepEqual(matchesOf([], 'x'), [])
})

test('searchBlocks 的匹配互不重叠', () => {
  const blocks = buildBlocks([run('a', 'n', 'aaaa')])
  assert.deepEqual(matchesOf(blocks, 'aa'), [
    { block: 0, blockKey: 'a', start: 0, end: 2 },
    { block: 0, blockKey: 'a', start: 2, end: 4 },
  ])
})

test('searchBlocks 不跨块匹配，各块偏移从零开始', () => {
  const blocks = buildBlocks([run('a', 'n1', 'ab'), run('b', 'n2', 'cd')])
  assert.deepEqual(matchesOf(blocks, 'bc'), [])
  assert.deepEqual(matchesOf(blocks, 'c'), [{ block: 1, blockKey: 'b', start: 0, end: 1 }])
})

test('searchBlocks 的偏移是 UTF-16 单元，CJK 与 emoji 都落在正文位置', () => {
  const blocks = buildBlocks([run('a', 'n', '😀中文')])
  assert.deepEqual(matchesOf(blocks, '中'), [{ block: 0, blockKey: 'a', start: 2, end: 3 }])
  assert.deepEqual(matchesOf(blocks, '😀'), [{ block: 0, blockKey: 'a', start: 0, end: 2 }])
})

test('foldLengthPreserving 保持长度，土耳其点 I 不被拆开', () => {
  assert.equal(foldLengthPreserving('İ'), 'İ')
  assert.equal(foldLengthPreserving('İ').length, 1)
  assert.equal(foldLengthPreserving('İstanbul').length, 'İstanbul'.length)
  assert.equal(foldLengthPreserving('ABC'), 'abc')

  const blocks = buildBlocks([run('a', 'n', 'İI')])
  assert.deepEqual(matchesOf(blocks, 'i'), [{ block: 0, blockKey: 'a', start: 1, end: 2 }])
  assert.deepEqual(matchesOf(blocks, 'İ'), [{ block: 0, blockKey: 'a', start: 0, end: 1 }])
})

test('pointAt 跨两个段映射起止，段边界归前一段末尾', () => {
  const block = buildBlocks([run('a', 'n1', 'ab'), run('a', 'n2', 'cd')])[0]!
  assert.deepEqual(pointAt(block, 0, 'start'), { node: 'n1', offset: 0 })
  assert.deepEqual(pointAt(block, 1, 'start'), { node: 'n1', offset: 1 })
  assert.deepEqual(pointAt(block, 2, 'start'), { node: 'n2', offset: 0 })
  assert.deepEqual(pointAt(block, 2, 'end'), { node: 'n1', offset: 2 })
  assert.deepEqual(pointAt(block, 3, 'end'), { node: 'n2', offset: 1 })
  assert.deepEqual(pointAt(block, 4, 'end'), { node: 'n2', offset: 2 })
})

test('pointAt 在跨段匹配里给出两个不同的节点', () => {
  const block = buildBlocks([run('a', 'n1', 'ab'), run('a', 'n2', 'cd')])[0]!
  const [match] = matchesOf([block], 'bc')
  assert.deepEqual(match, { block: 0, blockKey: 'a', start: 1, end: 3 })
  assert.deepEqual(pointAt(block, match!.start, 'start'), { node: 'n1', offset: 1 })
  assert.deepEqual(pointAt(block, match!.end, 'end'), { node: 'n2', offset: 1 })
})

test('pointAt 对越界偏移返回 null', () => {
  const block = buildBlocks([run('a', 'n', 'ab')])[0]!
  assert.equal(pointAt(block, 0, 'end'), null)
  assert.equal(pointAt(block, 2, 'start'), null)
  assert.equal(pointAt(block, 3, 'end'), null)
})

test('stepMatch 两端循环，总数为 0 时返回 -1', () => {
  assert.equal(stepMatch(0, 3, 1), 1)
  assert.equal(stepMatch(2, 3, 1), 0)
  assert.equal(stepMatch(0, 3, -1), 2)
  assert.equal(stepMatch(-1, 3, 1), 0)
  assert.equal(stepMatch(-1, 3, -1), 2)
  assert.equal(stepMatch(0, 0, 1), -1)
  assert.equal(stepMatch(-1, 0, -1), -1)
})

test('reanchorMatch 先在原块内按偏移前进，再退回原块首条', () => {
  const matches: FindMatch[] = [
    { block: 0, blockKey: 'a', start: 1, end: 2 },
    { block: 1, blockKey: 'b', start: 0, end: 1 },
    { block: 2, blockKey: 'a', start: 5, end: 6 },
  ]
  assert.equal(reanchorMatch(null, matches), 0)
  assert.equal(reanchorMatch({ block: 0, blockKey: 'a', start: 0, end: 1 }, matches), 0)
  assert.equal(reanchorMatch({ block: 0, blockKey: 'a', start: 3, end: 4 }, matches), 2)
  assert.equal(reanchorMatch({ block: 0, blockKey: 'a', start: 9, end: 10 }, matches), 0)
  assert.equal(reanchorMatch({ block: 0, blockKey: 'missing', start: 0, end: 1 }, matches), 0)
  assert.equal(reanchorMatch(null, []), -1)
})

test('countText 生成计数文案', () => {
  assert.equal(countText(2, 17), '3/17')
  assert.equal(countText(0, 1), '1/1')
  assert.equal(countText(0, 0), '0/0')
  assert.equal(countText(-1, 0), '0/0')
})
