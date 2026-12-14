import test from 'node:test'
import assert from 'node:assert/strict'

import type { LlmCallOptions, LlmLike, LlmMessage, LlmStreamChunk } from '../src/translate/call.ts'
import { FALLBACK_MAX_TOKENS } from '../src/translate/call.ts'
import {
  MAX_PRIOR_ATTEMPTS,
  MAX_TEXT_BYTES,
  repairRequest,
  resolveModel,
  translateRequest,
  TranslateError,
  type RepairAttemptInput,
  type RepairInput,
  type TranslateErrorCode,
  type TranslateInput,
} from '../src/translate/request.ts'
import { buildSystemPrompt, PROMPT_VERSION } from '../src/translate/prompt.ts'

interface FakeLlmOptions {
  readonly chunks?: readonly string[]
  readonly finish?: { readonly kind: string, readonly failure?: { readonly code?: string, readonly message?: string } }
  readonly defaultMaxTokens?: number
  readonly resolveError?: string
}

function fakeLlm(options: FakeLlmOptions = {}): { llm: LlmLike, calls: LlmCallOptions[] } {
  const calls: LlmCallOptions[] = []
  const llm: LlmLike = {
    async resolveModelInfo() {
      if (options.resolveError !== undefined) throw new Error(options.resolveError)
      return options.defaultMaxTokens === undefined ? {} : { defaultMaxTokens: options.defaultMaxTokens }
    },
    stream(callOptions) {
      calls.push(callOptions)
      const chunks: LlmStreamChunk[] = (options.chunks ?? []).map(text => ({ type: 'text-delta', text }))
      if (options.finish !== undefined) chunks.push({ type: 'finish', reason: options.finish })
      return (async function* produce() {
        for (const chunk of chunks) yield chunk
      })()
    },
  }
  return { llm, calls }
}

const SOURCE = '# Title\n\nBody line.\n'

function request(overrides: Partial<TranslateInput> = {}): TranslateInput {
  return {
    sessionId: 'session-1',
    path: 'docs/README.md',
    text: SOURCE,
    lang: 'zh',
    promptVersion: PROMPT_VERSION,
    translateComments: true,
    ...overrides,
  }
}

const DEFAULT_SELECTION = { provider: 'deepseek', model: 'deepseek-chat' }

async function expectCode(code: TranslateErrorCode, run: () => Promise<unknown>): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof TranslateError, `期望 TranslateError，实际 ${String(error)}`)
    assert.equal(error.code, code)
    return true
  })
}

test('一次调用返回整篇译文，行数与原文一致', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['# 标题\n', '\n', '正文。\n'], defaultMaxTokens: 4096 })
  const view = await translateRequest({
    llm,
    readDefault: () => DEFAULT_SELECTION,
    request: request(),
  })

  assert.equal(view.text.split('\n').length, SOURCE.split('\n').length)
  assert.equal(calls.length, 1, '整篇只发一次请求')
  assert.equal(calls[0].purpose, 'activeMarkdown.translate')
  assert.equal(calls[0].temperature, 0)
  assert.equal(calls[0].maxTokens, 4096, '输出上限取模型声明的默认值')
  assert.equal(calls[0].provider, 'deepseek')
  assert.equal(calls[0].model, 'deepseek-chat')
  assert.match(calls[0].system ?? '', /- 目标语言：简体中文/)
  assert.deepEqual(calls[0].messages, [{ role: 'user', content: [{ type: 'text', text: SOURCE }] }])
})

test('取消信号原样传到模型解析与 llm.stream，缺省时不上线', async () => {
  const controller = new AbortController()
  const calls: LlmCallOptions[] = []
  const resolutions: Array<AbortSignal | undefined> = []
  const llm: LlmLike = {
    async resolveModelInfo(_provider, _model, signal) {
      resolutions.push(signal)
      return {}
    },
    stream(callOptions) {
      calls.push(callOptions)
      return (async function* produce() {
        yield { type: 'text-delta', text: '译文' }
      })()
    },
  }

  await translateRequest({ llm, readDefault: () => DEFAULT_SELECTION, request: request(), signal: controller.signal })
  assert.equal(resolutions[0], controller.signal)
  assert.equal(calls[0].signal, controller.signal)

  await translateRequest({ llm, readDefault: () => DEFAULT_SELECTION, request: request() })
  assert.equal(resolutions[1], undefined)
  assert.equal(calls[1].signal, undefined)
})

test('目标语言 code 映射成 label，注释策略进入 system prompt', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['译文'] })
  await translateRequest({
    llm,
    readDefault: () => DEFAULT_SELECTION,
    request: request({ lang: 'en', translateComments: false }),
  })
  assert.match(calls[0].system ?? '', /- 目标语言：English/)
  assert.doesNotMatch(calls[0].system ?? '', /- 目标语言：en/)
  assert.match(calls[0].system ?? '', /代码里的注释也逐字保留/)
})

test('模型未声明输出上限时回落到 8192', async () => {
  const calls: LlmCallOptions[] = []
  const llm: LlmLike = {
    stream(callOptions) {
      calls.push(callOptions)
      return (async function* produce() {
        yield { type: 'text-delta', text: '译文' }
      })()
    },
  }
  const view = await translateRequest({ llm, readDefault: () => DEFAULT_SELECTION, request: request() })
  assert.equal(view.text, '译文')
  assert.equal(calls[0].maxTokens, FALLBACK_MAX_TOKENS)
  assert.equal(FALLBACK_MAX_TOKENS, 8192)
})

test('显式模型压过默认选择；缺省的一半由默认补齐', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['译文'] })

  await translateRequest({
    llm,
    readDefault: () => ({ provider: 'default-provider', model: 'default-model' }),
    request: request({ provider: 'explicit-provider', model: 'explicit-model' }),
  })
  assert.deepEqual([calls[0].provider, calls[0].model], ['explicit-provider', 'explicit-model'])

  await translateRequest({
    llm,
    readDefault: () => ({ provider: 'default-provider', model: 'default-model' }),
    request: request(),
  })
  assert.deepEqual([calls[1].provider, calls[1].model], ['default-provider', 'default-model'])

  await translateRequest({
    llm,
    readDefault: () => ({ provider: 'default-provider', model: 'default-model' }),
    request: request({ provider: 'explicit-provider' }),
  })
  assert.deepEqual([calls[2].provider, calls[2].model], ['explicit-provider', 'default-model'])
})

test('没有显式模型也没有默认选择时拒绝为 no-model', async () => {
  const { llm } = fakeLlm({ chunks: ['译文'] })
  await expectCode('no-model', () =>
    translateRequest({ llm, readDefault: () => null, request: request() }))
  await expectCode('no-model', () =>
    translateRequest({
      llm,
      readDefault: () => ({ provider: 'deepseek', model: '' }),
      request: request(),
    }))
})

test('空字符串按未提供处理，回落到默认模型', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['译文'] })
  await translateRequest({
    llm,
    readDefault: () => DEFAULT_SELECTION,
    request: request({ provider: '', model: '', extraInstruction: '' }),
  })
  assert.deepEqual([calls[0].provider, calls[0].model], ['deepseek', 'deepseek-chat'])
  assert.doesNotMatch(calls[0].system ?? '', /# 本次补充要求/)
})

test('边界守卫拒绝每个坏输入，并给出类型化错误码', async () => {
  const { llm } = fakeLlm({ chunks: ['译文'] })
  const readDefault = () => DEFAULT_SELECTION

  await expectCode('invalid-session', () =>
    translateRequest({ llm, readDefault, request: request({ sessionId: '  ' }) }))
  await expectCode('invalid-text', () =>
    translateRequest({ llm, readDefault, request: request({ text: '   ' }) }))
  await expectCode('text-too-large', () =>
    translateRequest({ llm, readDefault, request: request({ text: 'a'.repeat(MAX_TEXT_BYTES + 1) }) }))
  await expectCode('invalid-language', () =>
    translateRequest({ llm, readDefault, request: request({ lang: '' }) }))
  await expectCode('prompt-version', () =>
    translateRequest({ llm, readDefault, request: request({ promptVersion: 'am.translate.v0' }) }))
  await expectCode('llm-unavailable', () =>
    translateRequest({ llm: null, readDefault, request: request() }))
})

test('模型解析失败与模型调用失败都变成类型化错误', async () => {
  const unknown = fakeLlm({ resolveError: 'provider not found' })
  await expectCode('provider-unknown', () =>
    translateRequest({ llm: unknown.llm, readDefault: () => DEFAULT_SELECTION, request: request() }))

  const failed = fakeLlm({
    chunks: ['半截'],
    finish: { kind: 'error', failure: { message: 'rate limited' } },
  })
  await expectCode('model-failed', () =>
    translateRequest({ llm: failed.llm, readDefault: () => DEFAULT_SELECTION, request: request() }))

  const empty = fakeLlm({ chunks: [] })
  await expectCode('model-failed', () =>
    translateRequest({ llm: empty.llm, readDefault: () => DEFAULT_SELECTION, request: request() }))
})

test('resolveModel 只看显式半与默认半', () => {
  assert.deepEqual(
    resolveModel({ provider: 'p', model: 'm', readDefault: () => null }),
    { provider: 'p', model: 'm' },
  )
  assert.deepEqual(
    resolveModel({ provider: 'p', readDefault: () => ({ provider: 'd', model: 'm2' }) }),
    { provider: 'p', model: 'm2' },
  )
  assert.throws(
    () => resolveModel({ readDefault: () => null }),
    (error: unknown) => error instanceof TranslateError && error.code === 'no-model',
  )
})

const REPAIR_SOURCE = '# Guide\n\nIntro.\n\n## Setup\n\nOne.\nTwo.\n'
const REPAIR_TRANSLATED = '# 指南\n\n简介。\n\n## 安装\n\n一。\n'
const REPAIR_SECTION = '## Setup\n\nOne.\nTwo.'

function repair(overrides: Partial<RepairInput> = {}): RepairInput {
  return {
    sessionId: 'session-1',
    path: 'docs/README.md',
    sourceText: REPAIR_SOURCE,
    translatedText: REPAIR_TRANSLATED,
    sectionText: REPAIR_SECTION,
    expectedLines: 4,
    priorAttempts: [],
    lang: 'zh',
    promptVersion: PROMPT_VERSION,
    translateComments: true,
    ...overrides,
  }
}

/** The only text a message carries. */
function messageText(message: LlmMessage): string {
  return message.content.map(part => part.text).join('')
}

function attempt(overrides: Partial<RepairAttemptInput> = {}): RepairAttemptInput {
  return { sectionText: REPAIR_SECTION, expectedLines: 4, output: '## 安装\n\n一。\n二。', ...overrides }
}

test('repair 续同一次会话：全文 user、全文 assistant、历史轮次、当前节', async () => {
  const { llm, calls } = fakeLlm({ chunks: ['## 安装\n\n一。\n二。\n'] })
  await repairRequest({
    llm,
    readDefault: () => DEFAULT_SELECTION,
    request: repair({ priorAttempts: [attempt()] }),
  })

  const messages = calls[0]!.messages
  assert.equal(messages.length, 5)
  assert.deepEqual(messages[0], { role: 'user', content: [{ type: 'text', text: REPAIR_SOURCE }] })

  const firstReply = messages[1]!
  assert.equal(firstReply.role, 'assistant')
  assert.deepEqual(firstReply.content, [{ type: 'text', text: REPAIR_TRANSLATED }])
  if (firstReply.role !== 'assistant') throw new Error('unreachable')
  assert.deepEqual(firstReply.source, { kind: 'model', provider: 'deepseek', model: 'deepseek-chat' })
  assert.equal(typeof firstReply.id, 'string')
  assert.ok(firstReply.id.length > 0)

  assert.equal(messages[2]!.role, 'user')
  assert.match(messageText(messages[2]!), /## Setup/)
  assert.doesNotMatch(messageText(messages[2]!), /# Guide/, '修复消息不再带整篇原文')
  assert.doesNotMatch(messageText(messages[2]!), /上一版/, '第一次修复没有上一版')

  assert.equal(messages[3]!.role, 'assistant')
  assert.deepEqual(messages[3]!.content, [{ type: 'text', text: attempt().output }])

  assert.equal(messages[4]!.role, 'user')
  assert.match(messageText(messages[4]!), /## Setup/)
  assert.match(messageText(messages[4]!), /上一版这一节有 4 行/)

  assert.equal(calls[0]!.purpose, 'activeMarkdown.translate')
  assert.equal(calls[0]!.system, buildSystemPrompt({ lang: 'zh', translateComments: true }))
})

test('两轮历史按顺序回放，模型身份进入每条 assistant 消息', async () => {
  const first = attempt()
  const second = attempt({ sectionText: '## Usage\n\nUse.', expectedLines: 2, output: '## 用法\n\n使用。' })
  const { llm, calls } = fakeLlm({ chunks: ['## 安装\n\n一。\n二。\n'] })
  await repairRequest({
    llm,
    readDefault: () => DEFAULT_SELECTION,
    request: repair({ priorAttempts: [first, second] }),
  })

  const messages = calls[0]!.messages
  assert.deepEqual(messages.map(message => message.role), [
    'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user',
  ])
  assert.deepEqual(messages[3]!.content, [{ type: 'text', text: first.output }])
  assert.deepEqual(messages[5]!.content, [{ type: 'text', text: second.output }])
  const last = messages[6]!
  assert.match(messageText(last), /## Setup/)
  assert.doesNotMatch(messageText(last), /上一版/, '上一版是另一节，不给行数反馈')
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    assert.deepEqual(message.source, { kind: 'model', provider: 'deepseek', model: 'deepseek-chat' })
  }
})

test('修复历史的长度、行数与空文本都在边界拒绝', async () => {
  const { llm } = fakeLlm({ chunks: ['译文'] })
  const readDefault = () => DEFAULT_SELECTION

  assert.equal(MAX_PRIOR_ATTEMPTS, 2)
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ priorAttempts: [attempt(), attempt(), attempt()] }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ expectedLines: 0 }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ expectedLines: -2 }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ expectedLines: 1.5 }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ expectedLines: Number.NaN }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ sectionText: '   ' }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ sourceText: '' }),
  }))
  await expectCode('invalid-text', () => repairRequest({
    llm, readDefault, request: repair({ translatedText: '' }),
  }))
  await expectCode('prompt-version', () => repairRequest({
    llm, readDefault, request: repair({ promptVersion: 'am.translate.v0' }),
  }))
  await expectCode('llm-unavailable', () => repairRequest({
    llm: null, readDefault, request: repair(),
  }))
})
