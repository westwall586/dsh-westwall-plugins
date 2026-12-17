import test from 'node:test'
import assert from 'node:assert/strict'
import { bootPlain, FakeOarPort } from './harness.ts'
import { OrchestratorEngine } from '../src/engine.ts'
import { MemoryRecordStore } from '../src/store.ts'
import type { ExternalRecord } from '../src/types.ts'

test('a reload turns running records into interrupted notices and unpublished starting names into abandoned', async (t) => {
  const plain = await bootPlain()
  t.after(() => plain.dispose())
  const now = Date.now()
  const base: ExternalRecord = {
    handleId: 'h1', runtime: 'codex', nativeSessionId: 'native-1', name: 'codex-1', path: 'codex-1',
    description: 'work', creatorSessionId: plain.root.id, creatorPath: 'lead', rootSessionId: plain.root.id,
    cwd: '/tmp', policy: { runtime: 'codex', nativePermissions: 'inherit' }, phase: 'running',
    publishedAt: now - 1000, active: { turnSeq: 1, inputId: 'i1', startedAt: now - 500 },
    inputs: { i1: { inputId: 'i1', kind: 'prompt', state: 'accepted', seq: 1, at: now - 500 } },
    createdAt: now - 1000, updatedAt: now - 500,
  }
  const starting: ExternalRecord = {
    ...base, handleId: 'h2', name: 'codex-2', path: 'codex-2', phase: 'starting', active: undefined,
    inputs: {}, publishedAt: undefined, nativeSessionId: undefined,
  }
  const store = new MemoryRecordStore()
  store.records.set(base.handleId, base)
  store.records.set(starting.handleId, starting)
  const engine = new OrchestratorEngine({ ctx: plain.ctx, store, port: new FakeOarPort() })
  await engine.init()

  const interrupted = engine.getRecord('h1')!
  assert.equal(interrupted.phase, 'interrupted')
  assert.equal(interrupted.active, undefined)
  assert.equal(interrupted.lastOutcome?.stopReason, 'aborted')
  assert.equal(interrupted.notice?.state, 'pending')
  assert.equal(interrupted.inputs.i1?.state, 'unknown')
  assert.match(interrupted.lastOutcome?.diagnostic ?? '', /DSH restarted/)

  const abandoned = engine.getRecord('h2')!
  assert.equal(abandoned.phase, 'abandoned')
  assert.equal(abandoned.lastOutcome, undefined)

  await engine.deliverPendingNotices(plain.root)
  // inject() parks the notice in next-step without waking the parent. It is
  // not a durable Session event until a turn claims it; the notice therefore
  // stays pending until that log observation marks it delivered.
  const parked = (plain.root.inbox as unknown as {
    nextStep: readonly { source?: { kind?: string; senderSessionId?: string } }[]
  }).nextStep
  assert.ok(parked.some(message => message.source?.kind === 'subagent-settled' && message.source.senderSessionId === 'h1'))
  const record = engine.getRecord('h1')!
  assert.equal(record.notice?.state, 'pending')
  assert.ok((record.notice?.attempts ?? 0) >= 1)
})
