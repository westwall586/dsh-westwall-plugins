import test from 'node:test'
import assert from 'node:assert/strict'

import { parseDocument } from '../src/format/blocks.ts'
import type { Block, Inline } from '../src/format/model.ts'

/** All inline math nodes in a block tree, in document order. */
function inlineMath(blocks: readonly Block[]): Extract<Inline, { kind: 'math' }>[] {
  const found: Extract<Inline, { kind: 'math' }>[] = []
  const walkInline = (inlines: readonly Inline[]): void => {
    for (const inline of inlines) {
      if (inline.kind === 'math') found.push(inline)
      else if (inline.kind === 'strong' || inline.kind === 'em' || inline.kind === 'del' || inline.kind === 'link') {
        walkInline(inline.children)
      }
    }
  }
  const walk = (list: readonly Block[]): void => {
    for (const block of list) {
      if (block.type === 'heading' || block.type === 'paragraph') walkInline(block.inline)
      if (block.type === 'list') for (const item of block.items) walk(item.blocks)
      if (block.type === 'quote' || block.type === 'callout') walk(block.blocks)
    }
  }
  walk(blocks)
  return found
}

/** The first math block in a block tree. */
function mathBlock(blocks: readonly Block[]): Extract<Block, { type: 'math' }> {
  for (const block of blocks) {
    if (block.type === 'math') return block
    const nested = block.type === 'list'
      ? block.items.flatMap(item => item.blocks)
      : block.type === 'quote' || block.type === 'callout' ? block.blocks : []
    if (nested.length > 0) {
      try {
        return mathBlock(nested)
      } catch {
        continue
      }
    }
  }
  throw new Error('没有公式块')
}

test('普通段落里的行内公式带精确行列', () => {
  const node = inlineMath(parseDocument('质能方程 $E = mc^2$').blocks)[0]
  assert.ok(node !== undefined)
  assert.equal(node.line, 1)
  assert.equal(node.column, 7)
})

test('列表项里的行内公式列号按行内内容计', () => {
  const node = inlineMath(parseDocument('- 条目 $a+b$').blocks)[0]
  assert.ok(node !== undefined)
  assert.equal(node.line, 1)
  assert.equal(node.column, 5)
})

test('引用块里的行内公式列号按行内内容计', () => {
  const node = inlineMath(parseDocument('> 引用 $x$').blocks)[0]
  assert.ok(node !== undefined)
  assert.equal(node.line, 1)
  assert.equal(node.column, 5)
})

test('$$ 独占一行时公式首字符在下一行第一列', () => {
  const block = mathBlock(parseDocument('$$\nx + y\n$$').blocks)
  assert.equal(block.texLine, 2)
  assert.equal(block.texColumn, 1)
})

test('$$ 与公式同行时列号指向第一个 TeX 字符', () => {
  const block = mathBlock(parseDocument('$$x + y$$').blocks)
  assert.equal(block.texLine, 1)
  assert.equal(block.texColumn, 3)
})

test('```math 围栏的公式从 fence 的下一行第一列开始', () => {
  const block = mathBlock(parseDocument('```math\nx + y\n```').blocks)
  assert.equal(block.texLine, 2)
  assert.equal(block.texColumn, 1)
})

test('front matter 之后的块行号包含 front matter 的行数', () => {
  const block = mathBlock(parseDocument('---\ntitle: x\n---\n$$x$$').blocks)
  assert.equal(block.texLine, 4)
  assert.equal(block.texColumn, 3)
})
