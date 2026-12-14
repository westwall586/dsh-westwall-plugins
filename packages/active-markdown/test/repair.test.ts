import test from 'node:test'
import assert from 'node:assert/strict'

import type { HostBridge, RepairRequest } from '../client/src/context.ts'
import { normalize } from '../client/src/translate/plan.ts'
import { MAX_REPAIR_ATTEMPTS, repairChunk, type RepairChunkInput } from '../client/src/translate/repair.ts'
import { aligned } from '../client/src/translate/verify.ts'

const SOURCE = '# Guide\n\nIntro.\n\n## Setup\n\nOne.\nTwo.\n\n## Usage\n\nUse.\n'
/** Its middle section lost the second content line. */
const FIRST = '# 指南\n\n简介。\n\n## 安装\n\n一。\n\n## 用法\n\n使用。\n'
/** Splicing this section back restores the source line count. */
const FIXED_SECTION = '## 安装\n\n一。\n二。'
const FIXED = '# 指南\n\n简介。\n\n## 安装\n\n一。\n二。\n\n## 用法\n\n使用。\n'

function base(bridge: HostBridge, overrides: Partial<RepairChunkInput> = {}): RepairChunkInput {
  return {
    bridge,
    sessionId: 's1',
    path: '/w/a.md',
    sourceText: SOURCE,
    translatedText: FIRST,
    lang: 'zh',
    provider: 'deepseek',
    model: 'chat',
    promptVersion: 'am.translate.v6',
    extraInstruction: '',
    translateComments: true,
    signal: new AbortController().signal,
    ...overrides,
  }
}

function recordingBridge(answer: (request: RepairRequest, call: number) => string): {
  bridge: HostBridge
  requests: RepairRequest[]
} {
  const requests: RepairRequest[] = []
  const bridge = {
    repair(request: RepairRequest) {
      requests.push(request)
      return Promise.resolve(answer(request, requests.length))
    },
  } as unknown as HostBridge
  return { bridge, requests }
}

test('行数不一致时续会话修复问题节，拼回后对齐', async () => {
  const { bridge, requests } = recordingBridge(() => FIXED_SECTION)
  const result = await repairChunk(base(bridge))

  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.sectionText, '## Setup\n\nOne.\nTwo.')
  assert.equal(requests[0]!.expectedLines, 4)
  assert.deepEqual(requests[0]!.priorAttempts, [])
  assert.equal(requests[0]!.translatedText, FIRST, '每轮都传初始译文 chunk')
  assert.equal(result.text, normalize(FIXED))
  assert.equal(aligned(result.alignment), true)
  assert.equal(result.attempts, 1)
})

test('修复 3 次仍不对齐时保留最后一次拼接结果', async () => {
  const { bridge, requests } = recordingBridge(() => '## 安装\n\n一。\n二。\n三。')
  const result = await repairChunk(base(bridge))

  assert.equal(MAX_REPAIR_ATTEMPTS, 3)
  assert.equal(requests.length, 3)
  assert.deepEqual(requests.map(request => request.priorAttempts.length), [0, 1, 2])
  assert.ok(requests.every(request => request.translatedText === FIRST), '历史里不回灌拼接后的 chunk')
  assert.deepEqual(requests[1]!.priorAttempts[0]!.output, '## 安装\n\n一。\n二。\n三。')
  assert.equal(result.attempts, 3)
  assert.equal(aligned(result.alignment), false)
  assert.match(result.text, /三。/)
})

test('修复调用抛错时接受当前译文，不往外抛', async () => {
  const bridge = {
    repair() {
      return Promise.reject(new Error('rate limited'))
    },
  } as unknown as HostBridge
  const result = await repairChunk(base(bridge))

  assert.equal(result.attempts, 0)
  assert.equal(result.text, normalize(FIRST))
  assert.equal(aligned(result.alignment), false)
})

test('取消不会被吞：修复调用因 abort 失败时照常抛出', async () => {
  const controller = new AbortController()
  const failure = new DOMException('aborted', 'AbortError')
  const bridge = {
    repair() {
      controller.abort()
      return Promise.reject(failure)
    },
  } as unknown as HostBridge

  await assert.rejects(
    repairChunk(base(bridge, { signal: controller.signal })),
    (error: unknown) => error === failure,
  )
})

test('进入修复前已取消就直接结束，不再请求模型', async () => {
  const controller = new AbortController()
  controller.abort()
  const { bridge, requests } = recordingBridge(() => FIXED_SECTION)

  await assert.rejects(
    repairChunk(base(bridge, { signal: controller.signal })),
    (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
  )
  assert.equal(requests.length, 0)
})

test('已经对齐的译文不发起修复', async () => {
  const { bridge, requests } = recordingBridge(() => FIXED_SECTION)
  const result = await repairChunk(base(bridge, { translatedText: FIXED }))

  assert.equal(requests.length, 0)
  assert.equal(result.attempts, 0)
  assert.equal(aligned(result.alignment), true)
})

test('只有空行分隔符不一致时不调用修复', async () => {
  const source = '# Guide\n\nIntro.\n\n## Setup\n\nOne.\nTwo.\n\n## Usage\n\nUse.\n'
  const translated = '# 指南\n\n简介。\n\n## 安装\n\n一。\n二。\n\n\n## 用法\n\n使用。\n'
  const { bridge, requests } = recordingBridge(() => FIXED_SECTION)
  const result = await repairChunk(base(bridge, { sourceText: source, translatedText: translated }))

  assert.equal(requests.length, 0)
  assert.equal(result.attempts, 0)
  assert.equal(aligned(result.alignment), false)
})
