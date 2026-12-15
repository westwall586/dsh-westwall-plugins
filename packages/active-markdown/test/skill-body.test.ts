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
  const description = /^description: (.+)$/m.exec(source)?.[1] ?? ''
  assert.match(description, /安装或更新 active-markdown 命令/)
  assert.doesNotMatch(description, /头脑风暴/)
  assert.match(source, /^disable-model-invocation: true$/m)
})

test('正文第一行说明技能做什么', () => {
  const body = source.slice(source.indexOf('\n---\n', 4) + 5)
  const first = body.trim().split('\n', 1)[0] ?? ''
  assert.match(first, /安装或更新/)
  assert.match(first, /active-markdown/)
  assert.doesNotMatch(first, /头脑风暴/)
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
  assert.match(source, /stdout 报告/)
  assert.match(source, /<技能目录>\/\.\.\/\.\.\/install\.mjs/)
  assert.doesNotMatch(source, /```(mermaid|mindmap|math)/)
  assert.doesNotMatch(source, /> \[!/)
  assert.doesNotMatch(source, /scenario-skill/)
})

test('正文说明用头脑风暴起草文档的流程与两条成文路径', () => {
  for (const text of [source, asset]) {
    assert.match(text, /## 用「头脑风暴」起草文档/)
    assert.match(text, /active-markdown extensions mindmap/)
    assert.match(text, /源码编辑/)
    assert.match(text, /重新读取/)
    assert.match(text, /扩展成正式 Markdown 文档/)
    assert.match(text, /另开一个新的 Markdown 文件/)
    assert.match(text, /由场景技能或用户决定/)
    assert.match(text, /「头脑风暴」模式下的特有格式/)
    assert.match(text, /不要加.*`mindmap` 围栏/)
    assert.match(text, /正式文档都不要以 `- ` 开头/)
  }
})
