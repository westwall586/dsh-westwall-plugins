import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { EXTENSIONS } from '../src/format/extensions.ts'

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
const source = await readFile(new URL('../skill/active-markdown/SKILL.md', import.meta.url), 'utf8')
const asset = await readFile(new URL('../assets/skill/active-markdown/SKILL.md', import.meta.url), 'utf8')

test('源文件使用标准 frontmatter，且只允许用户触发', () => {
  assert.match(source, /^---\n/)
  assert.match(source, /^name: active-markdown$/m)
  assert.match(source, /^description: .+$/m)
  assert.match(source, /^disable-model-invocation: true$/m)
})

test('正文第一行说明技能做什么', () => {
  const body = source.slice(source.indexOf('\n---\n', 4) + 5)
  const first = body.trim().split('\n', 1)[0] ?? ''
  assert.match(first, /安装或更新/)
  assert.match(first, /active-markdown/)
})

test('生成块给出插件版本与全部扩展 id', () => {
  const block = /<!-- begin:extensions -->([\s\S]*?)<!-- end:extensions -->/.exec(asset)
  assert.ok(block !== null, '缺少生成标记区')
  assert.match(block[1]!, new RegExp(`插件 ${pkg.version.replaceAll('.', '\\.')}`))
  for (const extension of EXTENSIONS) assert.match(block[1]!, new RegExp(extension.id), extension.id)
})

test('正文解释命令如何被其他技能调用，且不抄扩展语法', () => {
  assert.match(source, /active-markdown --version/)
  assert.match(source, /active-markdown extensions/)
  assert.match(source, /active-markdown validate/)
  assert.match(source, /<技能目录>\/\.\.\/\.\.\/install\.mjs/)
  assert.doesNotMatch(source, /```(mermaid|markmap|mindmap|math)/)
  assert.doesNotMatch(source, /> \[!/)
  assert.doesNotMatch(source, /scenario-skill/)
})
