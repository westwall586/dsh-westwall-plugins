import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import katex from 'katex'
import { validateDocument } from '../src/format/validate/index.ts'

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/validate/callout/${name}`, import.meta.url), 'utf8')

const mermaidNotNeeded = (): never => {
  throw new Error('没有 mermaid 块时不应加载引擎')
}

const check = (text: string) => validateDocument(text, { katex, mermaid: mermaidNotNeeded })

const EMPTY_BODY = 'callout 没有正文，正文应另起一行写 ">"'
const MARKER_NOT_FIRST = 'callout 标记必须在引用块首行，整块按普通引用渲染'
const NOT_TOP_LEVEL = 'callout 只支持顶层引用块，这里的标记按普通引用渲染'

test('有正文的 callout 与省略标题的 callout 没有诊断', async () => {
  assert.deepEqual(await check('> [!note] 标题\n> 正文\n\n> [!tip]\n> 正文\n'), [])
})

test('空正文的 callout 报在标记行', async () => {
  assert.deepEqual(await check('> [!abstract] 整段结论塞在标题位\n'), [{
    severity: 'warning',
    code: 'callout/empty-body',
    line: 1,
    column: 3,
    message: EMPTY_BODY,
  }])
})

test('标记不在引用块首行时报在标记行', async () => {
  assert.deepEqual(await check('> 前言\n> [!warning] 标记不在首行\n> 正文\n'), [{
    severity: 'warning',
    code: 'callout/marker-not-first',
    line: 2,
    column: 3,
    message: MARKER_NOT_FIRST,
  }])
})

test('没有 > 的惰性续行上的标记也会检查', async () => {
  assert.deepEqual(await check('> 前言\n[!warning] 标记\n'), [{
    severity: 'warning',
    code: 'callout/marker-not-first',
    line: 2,
    column: 1,
    message: MARKER_NOT_FIRST,
  }])
})

test('引用里的围栏示例不报', async () => {
  assert.deepEqual(await check('> 例子：\n> ```\n> [!warning] 这是示例\n> ```\n'), [])
})

test('折叠语法与未知类型都不报', async () => {
  assert.deepEqual(await check('> [!note]- 标题\n> 正文\n\n> [!unknown] 标题\n> 正文\n'), [])
})

test('列表项里的 callout 只报不支持的层级', async () => {
  assert.deepEqual(await check('- 列表项\n\n  > [!info] 列表里的 callout\n  > 正文\n'), [{
    severity: 'warning',
    code: 'callout/not-top-level',
    line: 3,
    column: 5,
    message: NOT_TOP_LEVEL,
  }])
})

test('列表项缩进更深时也报不支持的层级', async () => {
  assert.deepEqual(await check('- 列表项\n\n    > [!info] 列表里的 callout\n    > 正文\n'), [{
    severity: 'warning',
    code: 'callout/not-top-level',
    line: 3,
    column: 7,
    message: NOT_TOP_LEVEL,
  }])
})

test('嵌套引用里的标记只报一次不支持的层级', async () => {
  assert.deepEqual(await check('> > [!note] 标题\n> > 正文\n'), [{
    severity: 'warning',
    code: 'callout/not-top-level',
    line: 1,
    column: 5,
    message: NOT_TOP_LEVEL,
  }])
})

test('块从空 > 行开始时，空正文报在标记行', async () => {
  assert.deepEqual(await check('>\n> [!note] 标题\n'), [{
    severity: 'warning',
    code: 'callout/empty-body',
    line: 2,
    column: 3,
    message: EMPTY_BODY,
  }])
})

test('列号按原始行的 [! 位置计算', async () => {
  assert.deepEqual(await check('>   [!note] 标题\n'), [{
    severity: 'warning',
    code: 'callout/empty-body',
    line: 1,
    column: 5,
    message: EMPTY_BODY,
  }])
})

test('同一文档的两条诊断按行排序', async () => {
  const diagnostics = await check('> [!tip]\n\n> 前言\n> [!note] 标题\n> 正文\n')
  assert.deepEqual(diagnostics.map(diagnostic => [diagnostic.line, diagnostic.code]), [
    [1, 'callout/empty-body'],
    [4, 'callout/marker-not-first'],
  ])
})

test('ok fixture 没有诊断', async () => {
  assert.deepEqual(await check(fixture('ok.md')), [])
})

test('warn fixture 给出三条按行排序的 warning', async () => {
  assert.deepEqual(await check(fixture('warn.md')), [
    { severity: 'warning', code: 'callout/empty-body', line: 3, column: 3, message: EMPTY_BODY },
    { severity: 'warning', code: 'callout/marker-not-first', line: 6, column: 3, message: MARKER_NOT_FIRST },
    { severity: 'warning', code: 'callout/not-top-level', line: 11, column: 5, message: NOT_TOP_LEVEL },
  ])
})
