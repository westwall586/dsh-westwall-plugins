import test from 'node:test'
import assert from 'node:assert/strict'

import { newRoundId, renderQuote } from '../client/src/annotate/feedback.ts'
import type { Annotation } from '../client/src/annotate/model.ts'

function annotation(overrides: Partial<Annotation> = {}): Annotation {
  return {
    id: 'a1',
    seq: 1,
    kind: 'text',
    body: '意见一',
    quote: '原文一\n第二行',
    prefix: '',
    suffix: '',
    startOffset: 0,
    blockStartId: 'paragraph-1',
    blockEndId: 'paragraph-1',
    blockSignature: '',
    section: '章节',
    lineStart: 12,
    lineEnd: 14,
    createdAt: '2026-11-17T00:00:00.000Z',
    ...overrides,
  }
}

const TITLE = '批注 · README.md · 1 条'

test('roundId 短且只含 [a-z0-9]', () => {
  const values = [0, 0.1, 0.5, 0.99, 0.999]
  let index = 0
  const id = newRoundId(() => values[index++ % values.length]!)
  assert.match(id, /^[a-z0-9]{8}$/)
  assert.equal(newRoundId(() => 0), 'aaaaaaaa')
  assert.equal(newRoundId(() => 0.999), '99999999')
})

test('引用文本与模板逐行一致：首行标题、标记行、来源与条目', () => {
  const content = renderQuote({
    title: TITLE,
    roundId: 'ab12cd34',
    sourcePath: 'packages/active-markdown/README.md',
    annotations: [annotation()],
  })
  assert.equal(content, [
    TITLE,
    '',
    '行号：12-14',
    '原文：',
    '> 原文一',
    '> 第二行',
    '',
    '意见：',
    '> 意见一',
    '',
    'dsh-active-markdown-review: ab12cd34',
    'source: packages/active-markdown/README.md',
  ].join('\n'))
})

test('首行是人类标题而不是标记，来源路径只出现一次', () => {
  const sourcePath = 'docs/a.md'
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1ab2',
    sourcePath,
    annotations: [annotation()],
  })
  const lines = content.split('\n')
  assert.equal(lines[0], TITLE)
  assert.match(lines[0] ?? '', /^批注 · README\.md · 1 条$/)
  assert.equal(lines.at(-2), 'dsh-active-markdown-review: r1ab2')
  assert.equal(lines.at(-1), `source: ${sourcePath}`)
  assert.equal(content.includes('文件路径：'), false)
  assert.equal(content.split(sourcePath).length - 1, 1)
  assert.equal(content.includes('请根据以上反馈修改该文件'), false)
})

test('无法定位的条目排在最后并注明原文可能已变化', () => {
  const first = annotation({ id: 'a1', seq: 1, lineStart: 5, lineEnd: 5, quote: '定位得到' })
  const second = annotation({ id: 'a2', seq: 2, lineStart: 40, lineEnd: 40, quote: '定位不到' })
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1',
    sourcePath: 'docs/a.md',
    annotations: [second, first],
    unlocatable: new Set(['a2']),
  })
  assert.ok(content.indexOf('定位得到') < content.indexOf('定位不到'))
  assert.ok(content.includes('行号：40（原文可能已变化）'))
  assert.equal(content.includes('行号：5（原文可能已变化）'), false)
})

test('可定位条目保持草稿顺序', () => {
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1',
    sourcePath: 'docs/a.md',
    annotations: [
      annotation({ id: 'a2', seq: 2, quote: '第二条' }),
      annotation({ id: 'a1', seq: 1, quote: '第一条' }),
    ],
  })
  assert.ok(content.indexOf('第二条') < content.indexOf('第一条'))
})

test('单行批注的行号不带范围', () => {
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1',
    sourcePath: 'a.md',
    annotations: [annotation({ lineStart: 7, lineEnd: 7 })],
  })
  assert.ok(content.includes('行号：7\n'))
  assert.equal(content.includes('行号：7-7'), false)
})

test('原文已被用户修改时，提示行紧跟在末尾的 source 行后', () => {
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1',
    sourcePath: 'docs/a.md',
    annotations: [annotation()],
    editedSinceOpen: true,
  })
  const lines = content.split('\n')
  assert.equal(lines.at(-2), 'source: docs/a.md')
  assert.equal(lines.at(-1), '本文件已被用户修改，请重新读取。')
})

test('末尾空行被去掉，正文不以换行结束', () => {
  const content = renderQuote({
    title: TITLE,
    roundId: 'r1',
    sourcePath: 'docs/a.md',
    annotations: [annotation()],
  })
  assert.equal(content.endsWith('\n'), false)
  assert.equal(/\n\n$/u.test(content), false)
})

test('多条批注之间空一行', () => {
  const content = renderQuote({
    title: '批注 · a.md · 2 条',
    roundId: 'r1',
    sourcePath: 'docs/a.md',
    annotations: [
      annotation({ id: 'a1', seq: 1, quote: '第一条', body: '意见一' }),
      annotation({ id: 'a2', seq: 2, quote: '第二条', body: '意见二' }),
    ],
  })
  assert.ok(content.includes('> 意见一\n\n行号：'))
})
