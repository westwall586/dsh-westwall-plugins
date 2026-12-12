import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { parseHTML } from 'linkedom'
import katex from 'katex'
import { validateDocument } from '../src/format/validate/index.ts'
import type { MermaidEngine } from '../src/format/validate/types.ts'

// Same shim the engine installs, in place before mermaid is evaluated.
const { window, document, DOMParser } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, {
  window,
  document,
  DOMParser,
  Node: window.Node,
  Element: window.Element,
  SVGElement: window.SVGElement,
})

const engine = await import('../src/format/validate/mermaid/engine.ts')
const providers = { katex, mermaid: async (): Promise<MermaidEngine> => engine }

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/validate/mermaid/${name}`, import.meta.url), 'utf8')

test('合法的 mermaid 图没有诊断', async () => {
  assert.deepEqual(await validateDocument(fixture('ok.md'), providers), [])
})

test('老解析器的错误用 hash.line 换算源行，消息只留期望列表', async () => {
  const diagnostics = await validateDocument(fixture('bad.md'), providers)
  assert.deepEqual(diagnostics, [{
    severity: 'error',
    code: 'mermaid/parse-error',
    line: 5,
    column: null,
    message: "Expecting 'STR', 'MD_STR', 'UNICODE_TEXT', 'EDGE_TEXT', got '1'",
  }])
})

test('新 langium 解析器用消息里的行列，并去掉前缀与位置段', async () => {
  const text = '```mermaid\npie title Pets\n  "Dogs" 3\n```\n'
  assert.deepEqual(await validateDocument(text, providers), [{
    severity: 'error',
    code: 'mermaid/parse-error',
    line: 3,
    column: 10,
    message: "Expecting token of type ':' but found `3`.",
  }])
})

test('无法识别图类型时按解析失败报在块首行', async () => {
  const text = '```mermaid\nnot a diagram\n```\n'
  assert.deepEqual(await validateDocument(text, providers), [{
    severity: 'error',
    code: 'mermaid/parse-error',
    line: 1,
    column: null,
    message: '无法识别图类型',
  }])
})

test('超过 maxTextSize 的块在解析前按错误报告', async () => {
  const text = `\`\`\`mermaid\n${'x'.repeat(20001)}\n\`\`\`\n`
  assert.deepEqual(await validateDocument(text, providers), [{
    severity: 'error',
    code: 'mermaid/too-large',
    line: 1,
    column: null,
    message: '内容 20001 字符，超过上限 20000 字符',
  }])
})

test('自检失败降级为 warning，不冒充语法错误', async () => {
  const unsupported: MermaidEngine = { ...engine, supports: async () => false }
  const text = '```mermaid\ngraph TD\n  A --> B\n```\n'
  assert.deepEqual(
    await validateDocument(text, { katex, mermaid: async () => unsupported }),
    [{
      severity: 'warning',
      code: 'mermaid/unsupported-diagram',
      line: 1,
      column: null,
      message: '该图类型无法在当前环境校验',
    }],
  )
})

test('只有公式的文档不加载 mermaid 引擎', async () => {
  const loaded = { called: false }
  await validateDocument('$x$', {
    katex,
    mermaid: () => {
      loaded.called = true
      throw new Error('不应加载')
    },
  })
  assert.equal(loaded.called, false)
})
