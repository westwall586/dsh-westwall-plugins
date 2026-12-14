import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'

import ActiveMarkdown from '../src/index.ts'
import { createMemoryAnnotationTable } from '../src/annotate/store.ts'
import type { Annotation } from '../src/annotate/schema.ts'
import type { ChangeEventLike } from '../src/changes.ts'
import { FALLBACK_MAX_TOKENS, type LlmCallOptions, type LlmLike } from '../src/translate/call.ts'
import { LANGUAGES } from '../src/translate/language.ts'
import { MAX_TEXT_BYTES } from '../src/translate/request.ts'
import { PROMPT_VERSION } from '../src/translate/prompt.ts'

interface FakeLlmOptions {
  readonly chunks?: readonly string[]
  readonly finish?: { readonly kind: string, readonly failure?: { readonly message?: string } }
  readonly defaultMaxTokens?: number
}

function fakeLlm(options: FakeLlmOptions = {}): { llm: LlmLike, calls: LlmCallOptions[] } {
  const calls: LlmCallOptions[] = []
  const llm: LlmLike = {
    async resolveModelInfo() {
      return options.defaultMaxTokens === undefined ? {} : { defaultMaxTokens: options.defaultMaxTokens }
    },
    stream(callOptions) {
      calls.push(callOptions)
      return (async function* produce() {
        for (const text of options.chunks ?? []) yield { type: 'text-delta', text }
        if (options.finish !== undefined) yield { type: 'finish', reason: options.finish }
      })()
    },
  }
  return { llm, calls }
}

function serviceWith(services: Record<string, unknown>, config?: unknown): ActiveMarkdown {
  const ctx = new Context()
  const provide = (ctx as unknown as { provide(name: string, value: unknown): void }).provide.bind(ctx)
  for (const [name, value] of Object.entries(services)) provide(name, value)
  if (config !== undefined) {
    (ctx as unknown as { fiber: { rawConfig: unknown } }).fiber.rawConfig = config
  }
  return new ActiveMarkdown(ctx)
}

const SOURCE = '# Title\n\nBody line.\n'

function codeOf(error: unknown): string | undefined {
  return (error as { code?: string }).code
}

test('translate 返回整篇译文，行数与原文一致', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['# 标题\n', '\n', '正文。\n'], defaultMaxTokens: 4096 })
  const service = serviceWith({ llm })
  const view = await service.translate('session-1', 'docs/README.md', SOURCE, 'zh', 'deepseek', 'chat', PROMPT_VERSION, '')

  assert.equal(view.text.split('\n').length, SOURCE.split('\n').length)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].purpose, 'activeMarkdown.translate')
  assert.equal(calls[0].temperature, 0)
  assert.equal(calls[0].maxTokens, 4096)
  assert.match(calls[0].system ?? '', /- 目标语言：简体中文/)
})

test('省略 provider 与 model 时用会话默认模型', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['译文'] })
  const service = serviceWith({
    llm,
    agentDefaultModel: { currentSelection: () => ({ provider: 'default-provider', model: 'default-model' }) },
  })
  await service.translate('session-1', 'a.md', SOURCE, 'zh', '', '', PROMPT_VERSION, '')
  assert.deepEqual([calls[0].provider, calls[0].model], ['default-provider', 'default-model'])
  assert.equal(calls[0].maxTokens, FALLBACK_MAX_TOKENS)
})

test('显式 provider 与 model 压过默认选择', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['译文'] })
  const service = serviceWith({
    llm,
    agentDefaultModel: { currentSelection: () => ({ provider: 'default-provider', model: 'default-model' }) },
  })
  await service.translate('session-1', 'a.md', SOURCE, 'zh', 'explicit-provider', 'explicit-model', PROMPT_VERSION)
  assert.deepEqual([calls[0].provider, calls[0].model], ['explicit-provider', 'explicit-model'])
})

test('describe 回提示词版本、生效设置与语言表', () => {
  const service = serviceWith({})
  assert.deepEqual(service.describe(), {
    promptVersion: PROMPT_VERSION,
    settings: { lang: 'zh', model: null, translateComments: true },
    languages: LANGUAGES,
  })
})

test('describe 读插件设置里的模型、语言代码与注释策略', () => {
  const service = serviceWith({}, {
    model: { provider: 'p', model: 'm' },
    lang: 'en',
    translateComments: false,
  })
  assert.deepEqual(service.describe().settings, {
    lang: 'en',
    model: { provider: 'p', model: 'm' },
    translateComments: false,
  })
})

test('未显式给注释策略时用插件设置，显式值压过设置', async () => {
  const off = fakeLlm({ chunks: ['译文'] })
  const offService = serviceWith({ llm: off.llm }, { translateComments: false })
  await offService.translate('session-1', 'a.md', SOURCE, 'zh', 'p', 'm', PROMPT_VERSION, '')
  assert.match(off.calls[0]!.system ?? '', /代码里的注释也逐字保留/)

  const on = fakeLlm({ chunks: ['译文'] })
  const onService = serviceWith({ llm: on.llm }, { translateComments: false })
  await onService.translate('session-1', 'a.md', SOURCE, 'zh', 'p', 'm', PROMPT_VERSION, '', true)
  assert.match(on.calls[0]!.system ?? '', /代码里的注释翻译成目标语言/)
})

test('边界守卫以 Remote 错误码返回，而不是裸异常', async () => {
  const { llm } = fakeLlm({ chunks: ['译文'] })
  const service = serviceWith({ llm })

  await assert.rejects(
    service.translate('', 'a.md', SOURCE, 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/invalid-request',
  )
  await assert.rejects(
    service.translate('session-1', 'a.md', '   ', 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/invalid-request',
  )
  await assert.rejects(
    service.translate('session-1', 'a.md', 'a'.repeat(MAX_TEXT_BYTES + 1), 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/text-too-large',
  )
  await assert.rejects(
    service.translate('session-1', 'a.md', SOURCE, '', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/invalid-request',
  )
  await assert.rejects(
    service.translate('session-1', 'a.md', SOURCE, 'zh', '', '', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/no-model',
  )
})

function liveSession(events: readonly ChangeEventLike[]): { ownEvents(): readonly ChangeEventLike[] } {
  return { ownEvents: () => events }
}

const CHANGE_EVENT: ChangeEventLike = { seq: 5, type: 'workspace/changes', time: 100, data: { turn: 2 } }

test('changeMarks 从最近轮次的摘要与比较返回更新行', async () => {
  const service = serviceWith({
    sessions: { get: (id: string) => (id === 's1' ? liveSession([CHANGE_EVENT]) : undefined) },
    workspaceChanges: {
      summary: (sessionId: string, seq: number) => (sessionId === 's1' && seq === 5
        ? { turn: 2, cwd: '/w', files: [{ path: 'docs/a.md' }] }
        : undefined),
      diff: async () => ({
        kind: 'text',
        hunks: [{ newStart: 3, newLines: 2, lines: ['-旧行', '+新行', '+补充'] }],
        coarse: false,
        before: true,
        after: true,
      }),
    },
  })
  assert.deepEqual(await service.changeMarks(['s1'], '/w/docs/a.md'), { turn: 2, lines: [3, 4], coarse: false, created: false })
})

test('changeMarks 跨两个会话按事件时间取最新', async () => {
  const service = serviceWith({
    sessions: {
      get: (id: string) => liveSession([{
        seq: id === 'doc' ? 1 : 2,
        type: 'workspace/changes',
        time: id === 'doc' ? 100 : 200,
        data: { turn: id === 'doc' ? 1 : 2 },
      }]),
    },
    workspaceChanges: {
      summary: (sessionId: string, seq: number) => ({ turn: seq === 1 ? 1 : 2, cwd: '/w', files: [{ path: 'a.md' }] }),
      diff: async () => ({ kind: 'text', hunks: [{ newStart: 1, newLines: 1, lines: ['+新行'] }], coarse: false, before: true, after: true }),
    },
  })
  assert.deepEqual(await service.changeMarks(['doc', 'compose'], '/w/a.md'), { turn: 2, lines: [1], coarse: false, created: false })
})

test('changeMarks 缺少服务、会话或摘要时返回 null', async () => {
  const withChanges = {
    summary: () => undefined,
    diff: async () => undefined,
  }
  assert.equal(await serviceWith({}).changeMarks(['s1'], '/w/a.md'), null)
  assert.equal(await serviceWith({ workspaceChanges: withChanges }).changeMarks(['s1'], '/w/a.md'), null)
  assert.equal(await serviceWith({ sessions: { get: () => liveSession([]) } }).changeMarks(['s1'], '/w/a.md'), null)
  assert.equal(await serviceWith({
    sessions: { get: () => liveSession([CHANGE_EVENT]) },
    workspaceChanges: withChanges,
  }).changeMarks(['s1'], '/w/a.md'), null)

  const neverLive = serviceWith({
    sessions: { get: () => undefined },
    workspaceChanges: {
      summary: () => ({ turn: 1, cwd: '/w', files: [{ path: 'a.md' }] }),
      diff: async () => ({ kind: 'text', hunks: [], coarse: false, before: true, after: true }),
    },
  })
  assert.equal(await neverLive.changeMarks(['s1'], '/w/a.md'), null)
})

test('changeMarks 空 id、非法路径与坏 id 都不抛错', async () => {
  const service = serviceWith({
    sessions: { get: () => liveSession([CHANGE_EVENT]) },
    workspaceChanges: {
      summary: () => ({ turn: 1, cwd: '/w', files: [{ path: 'a.md' }] }),
      diff: async () => ({ kind: 'text', hunks: [], coarse: false, before: true, after: true }),
    },
  })
  assert.equal(await service.changeMarks([], '/w/a.md'), null)
  assert.equal(await service.changeMarks(['  '], '/w/a.md'), null)
  assert.equal(await service.changeMarks(['s1'], 'relative.md'), null)
})

test('模型失败以 Remote 错误码返回', async () => {
  const { llm } = fakeLlm({ chunks: ['半截'], finish: { kind: 'error', failure: { message: 'rate limited' } } })
  const service = serviceWith({ llm })
  await assert.rejects(
    service.translate('session-1', 'a.md', SOURCE, 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/model-failed',
  )
})

const REPAIR_SOURCE = '# Guide\n\nIntro.\n\n## Setup\n\nOne.\nTwo.\n'
const REPAIR_TRANSLATED = '# 指南\n\n简介。\n\n## 安装\n\n一。\n'
const REPAIR_SECTION = '## Setup\n\nOne.\nTwo.'

test('repair 续同一次会话，只送问题节', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['## 安装\n\n一。\n二。\n'] })
  const service = serviceWith({ llm })
  const view = await service.repair(
    'session-1',
    'docs/README.md',
    REPAIR_SOURCE,
    REPAIR_TRANSLATED,
    REPAIR_SECTION,
    4,
    [],
    'zh',
    'deepseek',
    'chat',
    PROMPT_VERSION,
    '',
  )

  assert.equal(view.text, '## 安装\n\n一。\n二。\n')
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.purpose, 'activeMarkdown.translate')
  assert.equal(calls[0]!.messages.length, 3)
  assert.deepEqual(calls[0]!.messages.map(message => message.role), ['user', 'assistant', 'user'])
  assert.match(calls[0]!.system ?? '', /- 目标语言：简体中文/)
  assert.match(calls[0]!.system ?? '', /输出行数必须与输入行数完全一致/)
})

test('repair 的坏输入与模型失败都以 Remote 错误码返回', async () => {
  const { llm } = fakeLlm({ chunks: ['译文'] })
  const service = serviceWith({ llm })

  await assert.rejects(
    service.repair('session-1', 'a.md', REPAIR_SOURCE, REPAIR_TRANSLATED, REPAIR_SECTION, 0, [], 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/invalid-request',
  )
  await assert.rejects(
    service.repair('session-1', 'a.md', REPAIR_SOURCE, REPAIR_TRANSLATED, REPAIR_SECTION, 4, [], 'zh', 'p', 'm', 'am.translate.v0'),
    (error: unknown) => codeOf(error) === 'activeMarkdown/prompt-version',
  )

  const failed = fakeLlm({ chunks: ['半截'], finish: { kind: 'error', failure: { message: 'rate limited' } } })
  const failing = serviceWith({ llm: failed.llm })
  await assert.rejects(
    failing.repair('session-1', 'a.md', REPAIR_SOURCE, REPAIR_TRANSLATED, REPAIR_SECTION, 4, [], 'zh', 'p', 'm', PROMPT_VERSION),
    (error: unknown) => codeOf(error) === 'activeMarkdown/model-failed',
  )
})

function annotation(): Annotation {
  return {
    id: 'a1',
    seq: 1,
    kind: 'text',
    body: '意见',
    quote: '原文',
    prefix: '',
    suffix: '',
    startOffset: 0,
    blockStartId: 'paragraph-1',
    blockEndId: 'paragraph-1',
    blockSignature: '',
    section: '',
    lineStart: 1,
    lineEnd: 1,
    createdAt: '2026-11-17T00:00:00.000Z',
  }
}

test('批注方法走 storageDomain，非法路径映射成 Remote 错误码', async () => {
  const table = createMemoryAnnotationTable()
  const service = serviceWith({
    storageDomain: { open: async () => ({ table: () => table }) },
  })

  const saved = await service.annotationSave('s1', '/w/a.md', [annotation()], null)
  assert.deepEqual(saved, { status: 'saved', durable: true })
  assert.equal((await service.annotationLoad('s1', '/w/a.md'))?.annotations[0]?.body, '意见')
  assert.deepEqual(await service.annotationPending('s1'), [])
  assert.deepEqual(await service.annotationClear('s1', '/w/a.md'), {})
  assert.equal(await service.annotationLoad('s1', '/w/a.md'), null)

  await assert.rejects(
    service.annotationSave('s1', 'relative.md', [annotation()], null),
    (error: unknown) => codeOf(error) === 'activeMarkdown/invalid-request',
  )
})
