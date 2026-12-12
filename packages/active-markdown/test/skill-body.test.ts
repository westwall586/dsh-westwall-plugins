import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { EXTENSIONS } from '../src/format/extensions.ts'

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
const body = await readFile(new URL('../assets/skill/active-markdown.md', import.meta.url), 'utf8')
const skeleton = await readFile(new URL('../assets/skill/scenario-skill.md', import.meta.url), 'utf8')

test('正文第一行说明技能做什么，并给出触发手势', () => {
  const first = body.split('\n', 1)[0] ?? ''
  assert.match(first, /active-markdown/)
  assert.match(first, /\/active-markdown/)
})

test('生成块给出插件版本与全部扩展 id', () => {
  const block = /<!-- begin:extensions -->([\s\S]*?)<!-- end:extensions -->/.exec(body)
  assert.ok(block !== null, '缺少生成标记区')
  assert.match(block[1]!, new RegExp(`插件 ${pkg.version.replaceAll('.', '\\.')}`))
  for (const extension of EXTENSIONS) assert.match(block[1]!, new RegExp(extension.id), extension.id)
})

test('正文用裸命令，并指向安装脚本与场景骨架', () => {
  assert.match(body, /`active-markdown`/)
  assert.match(body, /active-markdown extensions/)
  assert.match(body, /active-markdown validate/)
  assert.match(body, /install\.mjs/)
  assert.match(body, /scenario-skill\.md/)
})

test('正文不抄扩展语法', () => {
  assert.doesNotMatch(body, /```(mermaid|markmap|mindmap|math)/)
  assert.doesNotMatch(body, /> \[!/)
  assert.doesNotMatch(body, /\$\.\.\.\$/)
})

test('场景骨架具备四段与可替换的占位', () => {
  for (const section of ['## 前置', '## 写作约定', '## 格式', '## 校验']) assert.ok(skeleton.includes(section), section)
  assert.match(skeleton, /<最低版本>/)
  assert.match(skeleton, /active-markdown extensions/)
  assert.match(skeleton, /active-markdown validate/)
  assert.match(body, /disable-model-invocation/)
})
