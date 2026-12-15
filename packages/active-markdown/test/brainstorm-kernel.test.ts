import test from 'node:test'
import assert from 'node:assert/strict'

import type { HostBridge } from '../client/src/context.ts'
import type { WriteTextRequest, WriteTextResult } from '../client/src/edit/model.ts'
import type { MapInput, MapSourceSnapshot } from '../client/src/brainstorm/model.ts'
import { createBrainstorm, createBrainstormSlot } from '../client/src/store/kernel/brainstorm.ts'
import { createDocumentStore } from '../client/src/store/document.ts'

const SNAPSHOT: MapSourceSnapshot = { text: '- Root\n  - Child', version: 'v1' }
const WRITE = { sessionId: 's1', path: '/w/a.md' }
const PLAINTEXT: MapInput = { kind: 'plaintext', text: SNAPSHOT.text, write: WRITE }
const SAVED = (version: string): WriteTextResult => ({ status: 'saved', absolutePath: '/w/a.md', version, bytes: 20 })

function hostOf(write: (request: WriteTextRequest) => Promise<WriteTextResult>): () => Promise<HostBridge> {
  return async () => ({ writeText: write } as unknown as HostBridge)
}

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolved => { resolve = resolved })
  return { promise, resolve }
}

async function until(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  assert.fail('condition was not reached')
}

test('flush 用 replace 版本守卫保存草稿并通知 onSaved', async () => {
  const requests: WriteTextRequest[] = []
  const saved: string[] = []
  const kernel = createBrainstorm({
    host: hostOf(async (request) => {
      requests.push(request)
      return SAVED('v2')
    }),
    autosaveMs: 60_000,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.onSaved(({ result }) => { saved.push(result.version) })
  kernel.edit('- Root\n  - Child 2\n')
  assert.equal(await kernel.flush(), 'clean')
  assert.deepEqual(requests, [{
    sessionId: 's1',
    path: '/w/a.md',
    text: '- Root\n  - Child 2\n',
    intent: { kind: 'replace', version: 'v1' },
  }])
  assert.equal(kernel.getState()?.save.status, 'clean')
  assert.equal(kernel.getState()?.base.version, 'v2')
  assert.deepEqual(saved, ['v2'])
  kernel.dispose()
})

test('打开与挂载不触发保存，只有用户编辑才调度自动保存', async () => {
  let calls = 0
  const kernel = createBrainstorm({
    host: hostOf(async () => {
      calls += 1
      return SAVED('v2')
    }),
    autosaveMs: 1,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(calls, 0)
  assert.equal(kernel.getState()?.save.status, 'clean')
  kernel.dispose()
})

test('自动保存把用户编辑写回原文件', async () => {
  const requests: WriteTextRequest[] = []
  const kernel = createBrainstorm({
    host: hostOf(async (request) => {
      requests.push(request)
      return SAVED('v2')
    }),
    autosaveMs: 1,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.edit('- Root\n  - Edited\n')
  await until(() => kernel.getState()?.save.status === 'clean')
  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.text, '- Root\n  - Edited\n')
  assert.equal(kernel.getState()?.base.version, 'v2')
  kernel.dispose()
})

test('stale 停止自动保存；显式 overwrite 才能用覆盖意图写回', async () => {
  const requests: WriteTextRequest[] = []
  let mode: 'stale' | 'save' = 'stale'
  const kernel = createBrainstorm({
    host: hostOf(async (request) => {
      requests.push(request)
      return mode === 'stale' ? { status: 'stale' } : SAVED('v3')
    }),
    autosaveMs: 60_000,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.edit('- Root\n  - A\n')
  assert.equal(await kernel.flush(), 'stale')
  assert.equal(requests.length, 1)
  kernel.edit('- Root\n  - B\n')
  assert.equal(kernel.getState()?.save.status, 'stale')
  assert.equal(await kernel.flush(), 'stale')
  assert.equal(requests.length, 1, 'stale 期间 flush 不再发写请求')
  mode = 'save'
  assert.equal(await kernel.overwrite(), 'clean')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1]!.intent, { kind: 'overwrite' })
  assert.equal(kernel.getState()?.save.status, 'clean')
  assert.equal(kernel.getState()?.base.version, 'v3')
  kernel.dispose()
})

test('写入被拒绝后进入 failed，重试沿用原版本守卫再次保存', async () => {
  const requests: WriteTextRequest[] = []
  let fail = true
  const kernel = createBrainstorm({
    host: hostOf(async (request) => {
      requests.push(request)
      return fail ? { status: 'denied', mode: 'workspace-write' } : SAVED('v2')
    }),
    autosaveMs: 60_000,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.edit('- Root\n  - A\n')
  assert.equal(await kernel.flush(), 'failed')
  const failed = kernel.getState()?.save
  assert.equal(failed?.status, 'failed')
  if (failed?.status === 'failed') assert.deepEqual(failed.failure, { status: 'denied', mode: 'workspace-write' })
  fail = false
  assert.equal(await kernel.retry(), 'clean')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1]!.intent, { kind: 'replace', version: 'v1' })
  kernel.dispose()
})

test('保存期间继续编辑，safe 结果不会吞掉新草稿，下一次写入使用新版本', async () => {
  const pending: Array<{ request: WriteTextRequest, deferred: Deferred<WriteTextResult> }> = []
  const kernel = createBrainstorm({
    host: hostOf((request) => {
      const next = deferred<WriteTextResult>()
      pending.push({ request, deferred: next })
      return next.promise
    }),
    autosaveMs: 60_000,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.edit('- Root\n  - A\n')
  const flushing = kernel.flush()
  await until(() => pending.length === 1)
  kernel.edit('- Root\n  - B\n')
  assert.equal(kernel.getState()?.save.status, 'saving')
  pending[0]!.deferred.resolve(SAVED('v2'))
  await until(() => pending.length === 2)
  assert.deepEqual(pending[0]!.request, {
    sessionId: 's1',
    path: '/w/a.md',
    text: '- Root\n  - A\n',
    intent: { kind: 'replace', version: 'v1' },
  })
  assert.deepEqual(pending[1]!.request, {
    sessionId: 's1',
    path: '/w/a.md',
    text: '- Root\n  - B\n',
    intent: { kind: 'replace', version: 'v2' },
  })
  pending[1]!.deferred.resolve(SAVED('v3'))
  assert.equal(await flushing, 'clean')
  assert.equal(kernel.getState()?.base.version, 'v3')
  assert.equal(kernel.getState()?.save.status, 'clean')
  kernel.dispose()
})

test('discard 后迟到的保存结果不会写回或通知', async () => {
  const pending: Array<Deferred<WriteTextResult>> = []
  const saved: string[] = []
  const kernel = createBrainstorm({
    host: hostOf(() => {
      const next = deferred<WriteTextResult>()
      pending.push(next)
      return next.promise
    }),
    autosaveMs: 60_000,
  }, createBrainstormSlot())
  kernel.open(PLAINTEXT, SNAPSHOT)
  kernel.onSaved(({ result }) => { saved.push(result.version) })
  kernel.edit('- Root\n  - A\n')
  const flushing = kernel.flush()
  await until(() => pending.length === 1)
  kernel.discard()
  pending[0]!.resolve(SAVED('v2'))
  assert.equal(await flushing, 'clean')
  assert.equal(kernel.getState(), null)
  assert.deepEqual(saved, [])
  kernel.dispose()
})

test('头脑风暴草稿随 crate 跨挂载保留，卸载内存时清空', () => {
  const documents = createDocumentStore({
    host: async () => ({ writeText: async () => SAVED('v2') } as unknown as HostBridge),
  })
  const ref = { session: 's1', compose: 's1', path: '/w/a.md' }
  documents.mount(ref)
  const first = documents.brainstormFor('s1', '/w/a.md')
  first.open(PLAINTEXT, SNAPSHOT)
  first.edit('- Root\n  - Keep me\n')
  documents.unmount(ref)

  documents.mount(ref)
  const again = documents.brainstormFor('s1', '/w/a.md')
  assert.equal(again, first)
  assert.equal(again.getState()?.draft, '- Root\n  - Keep me\n')

  documents.dispose('s1', '/w/a.md', 'unload')
  assert.equal(again.getState(), null)
})
