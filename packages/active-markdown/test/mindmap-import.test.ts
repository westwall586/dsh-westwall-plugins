import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'

import { sanitizeMindmapData } from '../client/src/rich/mindmap/sanitize.ts'

const { window, document, DOMParser } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, {
  window,
  document,
  DOMParser,
  Node: window.Node,
  Element: window.Element,
  SVGElement: window.SVGElement,
})

const { parseMarkdown } = await import('@mind-elixir/import-markdown')
const PARSER = { parseFromString: (html: string) => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document }

test('普通 Markdown 的全部块都进节点，导入后的危险 HTML 被清洗', () => {
  const source = [
    '# T',
    '',
    'Intro **bold**',
    '',
    '> quote',
    '',
    '```js',
    'const x = 1',
    '```',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    '- item',
    '',
    '<script>alert(1)</script>',
    '',
    '<img src=x onerror=alert(1)>',
    '',
  ].join('\n')
  const data = parseMarkdown(source, { filename: 'doc', h1AsRoot: false })
  sanitizeMindmapData(data, PARSER)
  const seen: string[] = []
  const walk = (node: { topic?: string, dangerouslySetInnerHTML?: string, children?: unknown[] }): void => {
    seen.push(node.dangerouslySetInnerHTML ?? node.topic ?? '')
    for (const child of node.children ?? []) walk(child as typeof node)
  }
  walk(data.nodeData)
  const all = seen.join('\n')
  assert.match(all, /<h1>T<\/h1>/)
  assert.match(all, /<p>Intro <strong>bold<\/strong><\/p>/)
  assert.match(all, /<blockquote>/)
  assert.match(all, /<pre><code>const x = 1/)
  assert.match(all, /<table>/)
  assert.match(all, /<p>item<\/p>/)
  assert.equal(all.includes('<script'), false)
  assert.equal(/onerror|javascript:/i.test(all), false)
})
