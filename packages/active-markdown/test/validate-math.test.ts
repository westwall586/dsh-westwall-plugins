import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import katex from 'katex'
import { KATEX_OPTIONS } from '../src/format/engines.ts'
import { validateDocument } from '../src/format/validate/index.ts'
import { validateMath } from '../src/format/validate/math.ts'
import type { KatexEngine } from '../src/format/validate/types.ts'

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/validate/math/${name}`, import.meta.url), 'utf8')

/** The math fixtures have no mermaid block, so loading the engine is a failure. */
const mermaidNotNeeded = (): never => {
  throw new Error('没有 mermaid 块时不应加载引擎')
}

test('合法的行内与行间公式没有诊断', async () => {
  assert.deepEqual(await validateDocument(fixture('ok.md'), { katex, mermaid: mermaidNotNeeded }), [])
})

test('非法的行内与行间公式给出准确的行列与归一化消息', async () => {
  assert.deepEqual(await validateDocument(fixture('bad.md'), { katex, mermaid: mermaidNotNeeded }), [
    { severity: 'error', code: 'math/parse-error', line: 1, column: 6, message: "Expected group after '^'" },
    {
      severity: 'error',
      code: 'math/parse-error',
      line: 4,
      column: 10,
      message: "Unexpected end of input in a macro argument, expected '}'",
    },
  ])
})

test('解析失败的消息不带 KaTeX 前缀，位置按 TeX 内的换行换算', () => {
  const diagnostics = validateMath(katex, 'a +\n\\frac{1}{', 10, 3, true)
  assert.equal(diagnostics.length, 1)
  const diagnostic = diagnostics[0]
  assert.ok(diagnostic !== undefined)
  assert.equal(diagnostic.line, 11)
  assert.equal(diagnostic.column, 10)
  assert.equal(diagnostic.code, 'math/parse-error')
})

test('displayMode 与 KATEX_OPTIONS 一起交给引擎', async () => {
  const calls: { tex: string, options: object }[] = []
  const engine: KatexEngine = {
    renderToString(tex, options) {
      calls.push({ tex, options })
      return ''
    },
  }
  await validateDocument('行内 $x$\n\n$$\ny\n$$', { katex: engine, mermaid: mermaidNotNeeded })
  assert.deepEqual(calls, [
    { tex: 'x', options: { ...KATEX_OPTIONS, displayMode: false } },
    { tex: 'y', options: { ...KATEX_OPTIONS, displayMode: true } },
  ])
})

test('嵌套在强调、列表与引用里的行内公式也会被校验', async () => {
  const text = '- **加粗 $x^$**\n\n> 引用 $y^$\n'
  const diagnostics = await validateDocument(text, { katex, mermaid: mermaidNotNeeded })
  assert.deepEqual(diagnostics.map(diagnostic => [diagnostic.code, diagnostic.line]), [
    ['math/parse-error', 1],
    ['math/parse-error', 3],
  ])
})
