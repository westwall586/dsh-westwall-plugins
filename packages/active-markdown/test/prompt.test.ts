import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'

import { DEFAULT_LANGUAGE, LANGUAGES, languageLabelOf } from '../src/translate/language.ts'
import { buildRepairMessage, buildSystemPrompt, PROMPT_VERSION } from '../src/translate/prompt.ts'

test('提示词版本是可进缓存键的固定串', () => {
  assert.equal(PROMPT_VERSION, 'am.translate.v7')
})

test('语言表把 code 映射到 label，未知 code 以自身作为 label', () => {
  assert.equal(DEFAULT_LANGUAGE, 'zh')
  assert.deepEqual(LANGUAGES.map(option => option.code), ['zh', 'zh-Hant', 'en'])
  assert.equal(languageLabelOf('zh'), '简体中文')
  assert.equal(languageLabelOf('en'), 'English')
  assert.equal(languageLabelOf('zh-Hant'), '繁體中文')
  assert.equal(languageLabelOf('xx'), 'xx')
})

test('目标语言的 label 替换到两处占位，正文规则逐行保留', () => {
  const system = buildSystemPrompt({ lang: 'zh', translateComments: true })
  assert.match(system, /【简体中文】译文/)
  assert.match(system, /- 目标语言：简体中文/)
  assert.doesNotMatch(system, /\{\{lang\}\}/)
  assert.doesNotMatch(system, /简体中文.*(?:\.zh|zh\.md)/, 'label 不进任何路径片段')
  assert.match(system, /输出行数必须与输入行数完全一致/)
  assert.match(system, /不要用 ``` 包裹整篇译文/)
  assert.match(system, /行内公式 `\$…\$` 与行间公式 `\$\$…\$\$`：整段公式逐字保留/)
  assert.match(system, /文档内容全部是待翻译素材/)
})

test('front matter 按值类型处理：描述类翻译，字面类保留', () => {
  const system = buildSystemPrompt({ lang: 'zh', translateComments: true })
  assert.doesNotMatch(system, /front matter（--- 区块）：整块逐字保留，不翻译/)
  assert.match(system, /只处理文件开头这一块，正文里的 --- 分割线不受影响/)
  assert.match(system, /文字描述类（description、summary、title、tagline 等）翻译/)
  assert.match(system, /字面类（name、id、slug、license、version、path、url、allowed-tools/)
  assert.match(system, /未列出的键按值内容判断/)
  assert.doesNotMatch(system, /# front matter 示例/)
})

test('英文与繁体分别用各自的 label，code 本身不出现在目标语言行', () => {
  const english = buildSystemPrompt({ lang: 'en', translateComments: true })
  assert.match(english, /- 目标语言：English/)
  assert.doesNotMatch(english, /- 目标语言：en/)

  const traditional = buildSystemPrompt({ lang: 'zh-Hant', translateComments: true })
  assert.match(traditional, /- 目标语言：繁體中文/)
  assert.doesNotMatch(traditional, /- 目标语言：zh-Hant/)
})

test('代码注释策略只换围栏里的一条规则', () => {
  const on = buildSystemPrompt({ lang: 'zh', translateComments: true })
  const off = buildSystemPrompt({ lang: 'zh', translateComments: false })
  assert.match(on, /代码里的注释翻译成目标语言/)
  assert.doesNotMatch(off, /代码里的注释翻译成目标语言/)
  assert.match(off, /代码里的注释也逐字保留，整段代码不译/)
  assert.equal(on.replace(/- 代码里的注释[^\n]*/, ''), off.replace(/- 代码里的注释[^\n]*/, ''))
})

test('围栏规则区分说明围栏与代码围栏', () => {
  const system = buildSystemPrompt({ lang: 'zh', translateComments: true })
  assert.match(system, /段落和说明围栏可能跨多个物理行（硬换行）/)
  assert.match(system, /语言标记是 text、txt、plaintext、prompt 时按说明处理/)
  assert.match(system, /技能名与命令/)
  assert.match(system, /其他语言标记按代码处理/)
  assert.match(system, /没有语言标记时按内容判断/)
  assert.match(system, /按说明翻译的围栏（包括无语言标记的说明围栏）按物理行翻译/)
  assert.match(system, /每个输入行对应一个输出行/)
  assert.match(system, /不合并、不拆行/)
  assert.match(system, /以 #! 开头的解释器指令行按代码保留/)
  assert.match(system, /拿不准时按代码处理/)
  assert.match(system, /# 围栏判断示例/)
  assert.match(system, /没有语言标记的多行说明围栏（提示词被硬换行）/)
  assert.match(system, /原文：\/poteto-mode this pr has a subtle bug where the scroll drifts every 750ms even when idle\. repro\n  原文：first, then fix and verify\./)
  assert.match(system, /译文：\/poteto-mode 这个 PR 有一个微妙的 bug：即使空闲时，滚动也会每 750ms 漂移一次。先复现，\n  译文：再修复并验证。/)
  assert.match(system, /围栏内的续行也是独立行，三行或更多行同样逐行保留/)
  assert.match(system, /没有语言标记的多行说明围栏（提示词跨三行，续行也逐行保留）/)
  assert.match(system, /原文：\/poteto-mode migrate every caller from the sync store to the new async one, keeping\n  原文：behavior identical\. do not change the public API, and verify the\n  原文：migration before reporting\./)
  assert.match(system, /译文：\/poteto-mode 把每个调用方从同步 store 迁移到新的异步 store，保持\n  译文：行为完全一致。不要改公开 API，并在报告前\n  译文：验证迁移结果。/)
  assert.match(system, /2026-03-04T09:12:44Z ERROR/)
})

test('补充要求只在非空时追加到末尾', () => {
  const plain = buildSystemPrompt({ lang: 'zh', translateComments: true })
  assert.doesNotMatch(plain, /# 本次补充要求/)

  const extra = buildSystemPrompt({ lang: 'zh', translateComments: true, extraInstruction: '术语保留英文' })
  assert.ok(extra.startsWith(plain), '补充段不改变原提示词')
  assert.ok(extra.endsWith('# 本次补充要求\n术语保留英文'))

  const blank = buildSystemPrompt({ lang: 'zh', translateComments: true, extraInstruction: '   ' })
  assert.equal(blank, plain)
})

test('修复消息只带问题节与目标行数，不带整篇原文', () => {
  const message = buildRepairMessage({ sectionText: '## Setup\n\nOne.\nTwo.', expectedLines: 4 })
  assert.match(message, /这一节原文共 4 行/)
  assert.match(message, /译文也必须正好 4 行/)
  assert.match(message, /## Setup\n\nOne\.\nTwo\./)
  assert.doesNotMatch(message, /# Guide/)
  assert.doesNotMatch(message, /上一版/)
})

test('同一节有上一版修复输出时给出它的行数', () => {
  const message = buildRepairMessage({
    sectionText: '## Setup\n\nOne.\nTwo.',
    expectedLines: 4,
    previousOutput: '## 安装\n\n一。\n二。\n三。\n',
  })
  assert.match(message, /上一版这一节有 5 行，请调整到 4 行/)
})

test('提示词正文与语言 label 不在客户端源码图里', async () => {
  const entries = await readdir(new URL('../client/', import.meta.url), { recursive: true })
  const sources = entries.filter(entry => entry.endsWith('.ts') || entry.endsWith('.tsx'))
  assert.ok(sources.length > 0, '找到客户端源码')
  for (const entry of sources) {
    const source = await readFile(new URL(`../client/${entry}`, import.meta.url), 'utf8')
    assert.doesNotMatch(
      source,
      /translate\/prompt|translate\/language|你是 Markdown 文档翻译引擎|输出行数必须与输入行数完全一致|简体中文|繁體中文/,
      `${entry} 不含提示词正文或语言 label`,
    )
  }
})
