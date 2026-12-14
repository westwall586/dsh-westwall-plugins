import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createPendingHub,
  initialCommitterState,
  observeCommitter,
  runCommitterEffects,
  sentRoundIdsOfNodes,
  settleCommitterState,
  type CommitterEffectPorts,
  type CommitterObservation,
  type PendingEntry,
} from '../client/src/annotate/committer.ts'
import type { Annotation, PendingReview } from '../client/src/annotate/model.ts'
import type { ChatMessageView, InputPhase } from '../client/src/context.ts'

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

function entry(roundId: string): PendingEntry {
  const pending: PendingReview = {
    roundId,
    annotations: [annotation()],
    createdAt: '2026-11-17T00:00:00.000Z',
  }
  return { key: { session: 's1', path: `/w/${roundId}.md` }, pending }
}

function observe(
  phase: InputPhase,
  present: readonly string[],
  sent: readonly string[] = [],
): CommitterObservation {
  return { phase, present: new Set(present), sent: new Set(sent) }
}

function options(ports: Partial<CommitterEffectPorts> = {}): CommitterEffectPorts {
  return {
    async commit() { return 'committed' },
    async detach() { return 'detached' },
    ...ports,
  }
}

test('只有 A 的引用在输入框并发送时，只提交 A', () => {
  const a = entry('ra')
  const b = entry('rb')
  let state = initialCommitterState([a, b])

  const sending = observeCommitter(state, observe('sending', ['ra']))
  state = sending.state
  assert.equal(sending.effects.length, 0)

  const plain = observeCommitter(state, observe('plain', []))
  assert.deepEqual(plain.effects.map(effect => [effect.kind, effect.entry.pending.roundId]), [['commit', 'ra']])
})

test('A 与 B 的引用同时发送时，两个都提交', () => {
  const a = entry('ra')
  const b = entry('rb')
  let state = initialCommitterState([a, b])
  state = observeCommitter(state, observe('sending', ['ra', 'rb'])).state
  const outcome = observeCommitter(state, observe('plain', []))
  assert.deepEqual(outcome.effects.map(effect => effect.entry.pending.roundId).sort(), ['ra', 'rb'])
})

test('无关的 round id 不提交', () => {
  const a = entry('ra')
  let state = initialCommitterState([a])
  state = observeCommitter(state, observe('sending', ['ra', 'clip-draft'])).state
  const outcome = observeCommitter(state, observe('plain', [], ['clip']))
  assert.deepEqual(outcome.effects.map(effect => effect.entry.pending.roundId), ['ra'])
})

test('手动移除引用走 detach，批注不提交', () => {
  const a = entry('ra')
  let state = initialCommitterState([a])
  state = observeCommitter(state, observe('plain', ['ra'])).state
  const outcome = observeCommitter(state, observe('plain', []))
  assert.deepEqual(outcome.effects.map(effect => effect.kind), ['detach'])
  assert.equal(outcome.state.candidates.length, 1, '效果执行前候选还在')
})

test('发送失败：回到 plain 时引用还在，不提交也不 detach', () => {
  const a = entry('ra')
  let state = initialCommitterState([a])
  state = observeCommitter(state, observe('sending', ['ra'])).state
  const failed = observeCommitter(state, observe('plain', ['ra']))
  assert.equal(failed.effects.length, 0)
  assert.equal(failed.state.latched.size, 0)
  // A later manual removal is then a detach, not a commit.
  const removed = observeCommitter(failed.state, observe('plain', []))
  assert.deepEqual(removed.effects.map(effect => effect.kind), ['detach'])
})

test('两次顺序发送各自提交，第二次不受第一次 inFlight 影响', () => {
  const first = entry('r1')
  let state = initialCommitterState([first])
  state = observeCommitter(state, observe('sending', ['r1'])).state
  const firstOutcome = observeCommitter(state, observe('plain', []))
  state = settleCommitterState(firstOutcome.state, [{ roundId: 'r1', effect: 'commit', result: 'committed' }])
  assert.equal(state.candidates.length, 0)

  const second = entry('r2')
  state = { ...state, candidates: [second] }
  state = observeCommitter(state, observe('sending', ['r2'])).state
  const secondOutcome = observeCommitter(state, observe('plain', []))
  assert.deepEqual(secondOutcome.effects.map(effect => effect.entry.pending.roundId), ['r2'])
})

test('重复的移除观察只产生一次 detach', () => {
  const a = entry('ra')
  let state = observeCommitter(initialCommitterState([a]), observe('plain', ['ra'])).state
  const first = observeCommitter(state, observe('plain', []))
  assert.equal(first.effects.length, 1)
  state = first.state
  const second = observeCommitter(state, observe('plain', []))
  assert.equal(second.effects.length, 0)
})

test('提交效果执行前重复观察只产生一次 commit', () => {
  const a = entry('ra')
  const sending = observeCommitter(initialCommitterState([a]), observe('sending', ['ra']))
  const first = observeCommitter(sending.state, observe('plain', []))
  assert.equal(first.effects.filter(effect => effect.kind === 'commit').length, 1)
  const second = observeCommitter(first.state, observe('plain', []))
  assert.equal(second.effects.length, 0)
})

test('刷新后的兜底：最近用户消息的文本里出现标记即提交', () => {
  const a = entry('ra')
  const outcome = observeCommitter(initialCommitterState([a]), observe('plain', [], ['ra']))
  assert.deepEqual(outcome.effects.map(effect => effect.kind), ['commit'])
})

test('提交失败保留候选，下一次观察重试', async () => {
  const a = entry('ra')
  const observation = observe('plain', [], ['ra'])
  let attempt = 0
  const ports = options({
    async commit() {
      attempt += 1
      return attempt === 1 ? 'failed' : 'committed'
    },
  })

  const first = observeCommitter(initialCommitterState([a]), observation)
  assert.equal(first.effects.length, 1)
  let state = settleCommitterState(first.state, await runCommitterEffects(first.effects, ports))
  assert.equal(state.candidates.length, 1)
  assert.equal(state.inFlight.size, 0)

  const retry = observeCommitter(state, observation)
  assert.deepEqual(retry.effects.map(effect => effect.kind), ['commit'])
  state = settleCommitterState(retry.state, await runCommitterEffects(retry.effects, ports))
  assert.equal(state.candidates.length, 0)
  assert.equal(attempt, 2)
})

test('slash 命令的 submitting 完全忽略，已有候选保留', () => {
  const a = entry('ra')
  let state = initialCommitterState([a])
  state = observeCommitter(state, observe('plain', ['ra'])).state
  const submitting = observeCommitter(state, observe('submitting', []))
  assert.equal(submitting.effects.length, 0)
  assert.deepEqual(submitting.state, state)
})

test('标记扫描认 data.content 与 legacy 顶层 content 的文本块', () => {
  const nodes: ChatMessageView[] = [
    {
      kind: 'user',
      content: [{ type: 'text', text: '> dsh-active-markdown-review: r1\n> source: docs/a.md' }],
    },
    {
      kind: 'user',
      data: { content: [{ type: 'text', text: 'dsh-active-markdown-review: r2' }, { type: 'file' }] },
    },
    { kind: 'steering', content: [{ type: 'text', text: 'dsh-active-markdown-review: r3' }] },
    { kind: 'assistant', content: [{ type: 'text', text: 'dsh-active-markdown-review: r4' }] },
  ]
  assert.deepEqual([...sentRoundIdsOfNodes(nodes)].sort(), ['r1', 'r2', 'r3'])
})

test('只扫描最近 8 条用户或 steering 消息', () => {
  const nodes: ChatMessageView[] = Array.from({ length: 9 }, (_, index) => ({
    kind: 'user',
    content: [{ type: 'text', text: `dsh-active-markdown-review: r${index}` }],
  }))
  const ids = sentRoundIdsOfNodes(nodes)
  assert.equal(ids.has('r0'), false)
  assert.equal(ids.has('r8'), true)
})

test('pending hub 同一文档换轮次时只保留最新一条', () => {
  const hub = createPendingHub()
  const first = entry('ra')
  const second = entry('rc')
  second.key = { ...second.key, path: first.key.path }
  hub.set(first)
  hub.set(second)
  assert.deepEqual(hub.list('s1').map(item => item.pending.roundId), ['rc'])
})

test('pending hub 按会话广播，set/remove/clear 不串会话', () => {
  const hub = createPendingHub()
  const a = entry('ra')
  const b = entry('rb')
  const notifications: string[] = []
  const unsubscribe = hub.subscribe('s1', () => notifications.push('s1'))
  hub.subscribe('s2', () => notifications.push('s2'))

  hub.set(a)
  hub.set(b)
  assert.deepEqual(hub.list('s1').map(item => item.pending.roundId), ['ra', 'rb'])
  hub.remove({ session: 's1', path: '/w/ra.md' }, 'ra')
  assert.deepEqual(hub.list('s1').map(item => item.pending.roundId), ['rb'])
  hub.clear('rb')
  assert.deepEqual(hub.list('s1'), [])
  assert.ok(notifications.length >= 4)
  assert.equal(notifications.includes('s2'), false)
  unsubscribe()
})
