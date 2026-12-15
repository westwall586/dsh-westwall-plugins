import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { plaintextToMindElixir } from 'mind-elixir/plaintextConverter'

import { parseDocument } from '../src/format/blocks.ts'
import { CALLOUT_TYPES } from '../src/format/callout.ts'
import { EXTENSIONS, type Syntax } from '../src/format/extensions.ts'
import { COMPONENT_REGISTRY } from '../client/src/components/registry.ts'

const docsUrl = new URL('../docs/extensions/', import.meta.url)

function docOf(id: string): string {
  return readFileSync(new URL(`${id}.md`, docsUrl), 'utf8')
}

/** One source that exercises a syntax rule, built from the rule itself. */
function sampleFor(syntax: Syntax): string {
  switch (syntax.kind) {
    case 'fence': {
      const body = syntax.info === 'mermaid' ? 'graph TD\n  A --> B' : syntax.info === 'math' ? 'x + y' : '- 根\n  - 子'
      return `\`\`\`${syntax.info}\n${body}\n\`\`\``
    }
    case 'block-delimiter':
      return `${syntax.open}x + y${syntax.close}`
    case 'inline-delimiter':
      return `前 ${syntax.open}x${syntax.close} 后`
    case 'quote-marker':
      return `> [!${CALLOUT_TYPES[0].id}] 标题`
  }
}

test('注册表顺序固定且 id 唯一', () => {
  assert.deepEqual(EXTENSIONS.map(extension => extension.id), ['callout', 'mermaid', 'mindmap', 'math'])
  assert.equal(new Set(EXTENSIONS.map(extension => extension.id)).size, EXTENSIONS.length)
})

test('每个注册表条目都有说明文件，docs/extensions 没有游离文件', () => {
  assert.deepEqual(
    readdirSync(docsUrl).sort(),
    EXTENSIONS.map(extension => `${extension.id}.md`).sort(),
  )
})

test('说明文件的 H1 等于 title，源文件不超过 40 行', () => {
  for (const extension of EXTENSIONS) {
    const source = docOf(extension.id)
    const lines = source.replace(/\n$/, '').split('\n')
    assert.equal(lines[0], `# ${extension.title}`, `${extension.id} 的 H1`)
    assert.ok(lines.length <= 40, `${extension.id} 有 ${lines.length} 行，超过 40`)
  }
})

test('callout 说明里的类型表与 CALLOUT_TYPES 逐项一致', () => {
  const rows = docOf('callout').split('\n').flatMap(line => {
    const match = /^\|\s*`([a-z]+)`\s*\|\s*(.*?)\s*\|$/.exec(line)
    if (match === null) return []
    return [{
      id: match[1],
      aliases: [...match[2].matchAll(/`([a-z]+)`/g)].map(alias => alias[1]),
    }]
  })
  assert.deepEqual(rows, CALLOUT_TYPES.map(type => ({ id: type.id, aliases: [...type.aliases] })))
})

test('mindmap 说明继承 Mind Elixir 纯文本的完整语法', () => {
  const doc = docOf('mindmap')
  for (const feature of [
    '[^id]', '{"color"', '>-标签->', '<-标签->', '- }', ':N',
    '多个顶层节点', '不接受 Markdown 大纲', '不校验 Mind Elixir',
  ]) {
    assert.ok(doc.includes(feature), `mindmap 说明缺少 ${feature}`)
  }
  const example = /```mindmap\n([\s\S]*?)```/.exec(doc)
  assert.ok(example !== null, 'mindmap 说明缺少完整示例')
  const data = plaintextToMindElixir(example[1]!)
  assert.equal(data.nodeData.topic, '根节点')
  assert.equal(data.nodeData.children?.[0]?.metadata?.refId, 'a')
  assert.equal(data.nodeData.children?.[0]?.style?.color, '#3298db')
  assert.equal(data.summaries?.[0]?.label, '叶子一和叶子二')
  assert.equal(data.arrows?.[0]?.label, '推进')
})

test('每条 syntax 都能被 parseDocument 识别', () => {
  for (const extension of EXTENSIONS) {
    for (const syntax of extension.syntax) {
      const blocks = parseDocument(sampleFor(syntax)).blocks
      const first = blocks[0]
      switch (syntax.kind) {
        case 'fence':
          assert.equal(first?.type, extension.renderer, `${extension.id} 的 ${syntax.info} 围栏`)
          break
        case 'block-delimiter':
          assert.ok(first !== undefined && first.type === 'math', `${extension.id} 的块定界符`)
          assert.equal(first.tex, 'x + y')
          assert.equal(first.texLine, 1)
          assert.equal(first.texColumn, syntax.open.length + 1)
          break
        case 'inline-delimiter': {
          assert.ok(first !== undefined && first.type === 'paragraph', `${extension.id} 的行内定界符`)
          const math = first.inline.filter(node => node.kind === 'math')
          assert.equal(math.length, 1)
          const node = math[0]
          assert.ok(node !== undefined && node.kind === 'math')
          assert.equal(node.tex, 'x')
          assert.equal(node.line, 1)
          assert.equal(node.column, '前 '.length + syntax.open.length + 1)
          break
        }
        case 'quote-marker':
          assert.ok(first !== undefined && first.type === 'callout', `${extension.id} 的引用标记`)
          assert.equal(first.kind, CALLOUT_TYPES[0].id)
          break
      }
    }
  }
})

test('renderer 指向的组件都在组件表里，且不落进标准 Markdown 的 table/code', () => {
  const renderers = EXTENSIONS.map(extension => extension.renderer)
  assert.deepEqual(renderers, ['callout', 'mermaid', 'mindmap', 'math'])
  for (const renderer of renderers) assert.ok(COMPONENT_REGISTRY[renderer] !== undefined, renderer)
  assert.equal(renderers.includes('table'), false)
  assert.equal(renderers.includes('code'), false)
})
