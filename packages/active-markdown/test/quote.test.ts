import test from 'node:test'
import assert from 'node:assert/strict'

import { createQuoteController, type QuoteRequest } from '../client/src/annotate/quote.ts'
import type { Annotation } from '../client/src/annotate/model.ts'
import { createDocumentStore } from '../client/src/store/document.ts'
import type {
  AnnotationLoadRequest,
  AnnotationSaveRequest,
  HostBridge,
  QuoteSummaryView,
} from '../client/src/context.ts'

const KEY = { session: 's1', path: '/w/a.md' }

function annotation(overrides: Partial<Annotation> = {}): Annotation {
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
    ...overrides,
  }
}

interface Harness {
  host: HostBridge
  store: ReturnType<ReturnType<typeof createDocumentStore>['notesFor']>['notes']
  controller: ReturnType<typeof createQuoteController>
  events: string[]
  inserted: Array<{ text: string, summary?: QuoteSummaryView }>
  flags: { saveFails: boolean, insertResult: boolean }
}

function harness(): Harness {
  const events: string[] = []
  const inserted: Array<{ text: string, summary?: QuoteSummaryView }> = []
  const flags = { saveFails: false, insertResult: true }

  const host = {
    async annotationLoad(_request: AnnotationLoadRequest) { return null },
    async annotationSave(_request: AnnotationSaveRequest) {
      events.push('save')
      if (flags.saveFails) throw new Error('disk full')
      return { status: 'saved', durable: true }
    },
    async annotationClear(_request: AnnotationLoadRequest) { return {} },
    async annotationPending() { return [] },
  } as unknown as HostBridge

  const documents = createDocumentStore({ host: async () => host })
  const { notes: store, withLock } = documents.notesFor(KEY.session, KEY.path, KEY.session)
  const controller = createQuoteController({
    store,
    withLock,
    composeSession: () => KEY.session,
    now: () => new Date('2026-11-17T00:00:00.000Z'),
    random: () => 0.25,
  })

  return { host, store, controller, events, inserted, flags }
}

function request(overrides: Partial<QuoteRequest> = {}): QuoteRequest {
  return {
    composeSessionId: 's1',
    sourcePath: 'docs/a.md',
    annotations: [annotation()],
    unlocatable: new Set(),
    input: { insertQuote: () => true },
    phase: 'plain',
    label: '批注',
    title: '批注 · a.md · 1 条',
    body: 'a.md · 1 条',
    detail: '1 条批注',
    ...overrides,
  }
}

async function attachWithInput(
  value: Harness,
  overrides: Partial<QuoteRequest> = {},
): Promise<Awaited<ReturnType<typeof value.controller.attach>>> {
  return value.controller.attach({
    ...request(),
    ...overrides,
    input: {
      insertQuote(text, summary) {
        value.events.push('insert')
        value.inserted.push({ text, summary })
        return value.flags.insertResult
      },
    },
  })
}

async function ready(harnessValue: Harness): Promise<void> {
  await harnessValue.store.write([annotation()])
  harnessValue.events.length = 0
}

test('加入对话先写待发送记录，再插入引用', async () => {
  const value = harness()
  await ready(value)

  const result = await attachWithInput(value)
  assert.equal(result.status, 'attached')
  if (result.status !== 'attached') return
  assert.deepEqual(value.events, ['save', 'insert'])
  assert.equal(result.pending.roundId, 'jjjjjjjj')
  assert.equal(result.pending.annotations.length, 1)
  assert.equal(result.pending.createdAt, '2026-11-17T00:00:00.000Z')
  assert.equal(value.store.getSnapshot().pending?.roundId, result.pending.roundId)
})

test('插入的文本以人类标题开头并带标记行，摘要与文本首行一致', async () => {
  const value = harness()
  await ready(value)

  const result = await attachWithInput(value)
  assert.equal(result.status, 'attached')
  const quote = value.inserted[0]
  assert.ok(quote !== undefined)
  const lines = quote.text.split('\n')
  assert.equal(lines[0], '批注 · a.md · 1 条')
  assert.equal(lines.at(-2), 'dsh-active-markdown-review: jjjjjjjj')
  assert.equal(lines.at(-1), 'source: docs/a.md')
  assert.deepEqual(quote.summary, {
    label: '批注',
    title: 'docs/a.md',
    detail: '1 条批注',
    body: 'a.md · 1 条',
  })
})

test('composer 不在 plain 时拒绝，不写记录也不插入', async () => {
  const value = harness()
  await ready(value)
  const result = await attachWithInput(value, { phase: 'sending' })
  assert.deepEqual(result, { status: 'refused', reason: 'composer-busy' })
  assert.deepEqual(value.events, [])
})

test('没有批注时拒绝', async () => {
  const value = harness()
  await ready(value)
  const result = await attachWithInput(value, { annotations: [] })
  assert.deepEqual(result, { status: 'refused', reason: 'empty' })
  assert.deepEqual(value.events, [])
})

test('insertQuote 返回 false 时回滚待发送记录，批注保留', async () => {
  const value = harness()
  await ready(value)
  value.flags.insertResult = false
  const result = await attachWithInput(value)
  assert.deepEqual(result, { status: 'refused', reason: 'composer-busy' })
  assert.deepEqual(value.events, ['save', 'insert', 'save'])
  assert.equal(value.store.getSnapshot().pending, null)
  assert.equal(value.store.getSnapshot().annotations.length, 1)
})

test('insertQuote 抛错时同样回滚', async () => {
  const value = harness()
  await ready(value)
  const result = await value.controller.attach({
    ...request(),
    input: {
      insertQuote() {
        value.events.push('insert')
        throw new Error('editor gone')
      },
    },
  })
  assert.deepEqual(result, { status: 'failed', reason: 'insert-failed', message: 'editor gone' })
  assert.equal(value.store.getSnapshot().pending, null)
  assert.equal(value.store.getSnapshot().annotations.length, 1)
})

test('保存待发送记录失败时不插入引用', async () => {
  const value = harness()
  await ready(value)
  value.flags.saveFails = true
  const result = await attachWithInput(value)
  assert.deepEqual(result, { status: 'failed', reason: 'save-failed', message: 'disk full' })
  assert.deepEqual(value.events, ['save'])
  assert.equal(value.store.getSnapshot().pending, null)
  assert.equal(value.store.getSnapshot().annotations.length, 1)
})

test('再次加入被拒绝，已有 pending 时不插入', async () => {
  const value = harness()
  await ready(value)
  const first = await attachWithInput(value)
  assert.equal(first.status, 'attached')
  value.events.length = 0
  const second = await attachWithInput(value)
  assert.deepEqual(second, { status: 'refused', reason: 'duplicate' })
  assert.deepEqual(value.events, [])
})

test('会话里没有 insertQuote 时拒绝为 unavailable', async () => {
  const value = harness()
  await ready(value)
  const result = await value.controller.attach({
    ...request(),
    input: undefined,
  })
  assert.deepEqual(result, { status: 'refused', reason: 'unavailable' })
  assert.deepEqual(value.events, [])
})

test('compose session 与草稿键不一致时拒绝', async () => {
  const value = harness()
  await ready(value)
  const result = await attachWithInput(value, { composeSessionId: 's2' })
  assert.deepEqual(result, { status: 'refused', reason: 'compose-session' })
  assert.deepEqual(value.events, [])
})

test('detach 只清匹配的 roundId，清掉记录并保留批注', async () => {
  const value = harness()
  await ready(value)
  const attached = await attachWithInput(value)
  assert.equal(attached.status, 'attached')
  if (attached.status !== 'attached') return
  value.events.length = 0

  const mismatch = await value.controller.detach('other-round')
  assert.equal(mismatch.status, 'refused')
  assert.deepEqual(value.events, [])

  const detached = await value.controller.detach(attached.pending.roundId)
  assert.deepEqual(detached, { status: 'detached' })
  assert.deepEqual(value.events, ['save'])
  assert.equal(value.store.getSnapshot().pending, null)
  assert.equal(value.store.getSnapshot().annotations.length, 1)
})
