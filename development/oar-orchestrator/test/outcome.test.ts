import test from 'node:test'
import assert from 'node:assert/strict'
import { mapOarOutcome, settlementSummary, truncateDiagnostic } from '../src/outcome.ts'
import { foldOarOutput } from '../src/oar/oar-port.ts'
import { childPath, engagedRecords, activeCount, isValidName, makePolicy, nextDefaultName, validateRequestedName } from '../src/state.ts'
import type { ExternalRecord } from '../src/types.ts'

test('mapOarOutcome keeps only provable mappings', () => {
  assert.deepEqual(mapOarOutcome({ kind: 'completed' }), { stopReason: 'completed' })
  assert.deepEqual(mapOarOutcome({ kind: 'aborted' }), { stopReason: 'aborted' })
  const refused = mapOarOutcome({ kind: 'failed', failure: 'model_refused', reason: 'nope' })
  assert.equal(refused.stopReason, 'refusal')
  const limited = mapOarOutcome({ kind: 'failed', failure: 'limit_reached', reason: 'max turns' })
  assert.equal(limited.stopReason, 'error')
  assert.match(limited.diagnostic ?? '', /limit_reached/)
})

test('settlement summaries follow the native wording', () => {
  assert.equal(settlementSummary('codex-1', 'completed'),
    'Background subagent codex-1 finished and will do no further work unless you send it more.')
  assert.equal(settlementSummary('codex-1', 'aborted'), 'Background subagent codex-1 was stopped before it finished.')
  assert.equal(settlementSummary('codex-1', 'refusal'), 'Background subagent codex-1 declined the task.')
  assert.equal(settlementSummary('codex-1', 'error'), 'Background subagent codex-1 failed before it finished.')
})

test('truncateDiagnostic respects a utf8 byte budget without splitting', () => {
  const text = 'a'.repeat(10) + '你'.repeat(10)
  const out = truncateDiagnostic(text, 15)
  assert.ok(Buffer.byteLength(out, 'utf8') <= 15)
  assert.ok(!out.includes('\ufffd'))
  assert.equal(truncateDiagnostic('short', 100), 'short')
})

test('codex folds final_answer > partial_answer > unphased and excludes commentary', () => {
  assert.equal(foldOarOutput('codex', [
    { messageId: 'a', phase: 'commentary', text: 'thinking' },
    { messageId: 'b', phase: 'final_answer', text: 'done' },
    { messageId: 'c', phase: 'partial_answer', text: 'partial' },
    { messageId: 'd', text: 'plain' },
  ]), 'done')
  assert.equal(foldOarOutput('codex', [
    { messageId: 'a', phase: 'commentary', text: 'thinking' },
    { messageId: 'c', phase: 'partial_answer', text: 'partial' },
    { messageId: 'd', text: 'plain' },
  ]), 'partial')
  assert.equal(foldOarOutput('codex', [
    { messageId: 'a', phase: 'commentary', text: 'thinking' },
    { messageId: 'd', text: 'plain' },
  ]), 'plain')
  assert.equal(foldOarOutput('codex', [{ messageId: 'a', phase: 'commentary', text: 'thinking' }]), undefined)
})

test('claude folds the last non-empty message', () => {
  assert.equal(foldOarOutput('claude', [
    { messageId: 'a', text: 'first' },
    { messageId: 'a', text: '' },
    { messageId: 'b', text: 'last' },
  ]), 'last')
  assert.equal(foldOarOutput('claude', []), undefined)
})

function record(over: Partial<ExternalRecord>): ExternalRecord {
  const now = 1
  return {
    handleId: 'h1', runtime: 'codex', name: 'codex-1', path: 'codex-1', description: 'work',
    creatorSessionId: 'creator', creatorPath: 'lead', rootSessionId: 'root', cwd: '/tmp/work',
    policy: { runtime: 'codex', nativePermissions: 'inherit' }, phase: 'idle',
    inputs: {}, createdAt: now, updatedAt: now, ...over,
  }
}

test('engaged means a published, non-abandoned handle in that root', () => {
  const records = [
    record({ handleId: 'a', publishedAt: 5 }),
    record({ handleId: 'b', phase: 'abandoned' }),
    record({ handleId: 'c', publishedAt: 5, phase: 'abandoned' }),
    record({ handleId: 'd', phase: 'starting' }),
    record({ handleId: 'e', rootSessionId: 'other', publishedAt: 5 }),
  ]
  assert.deepEqual(engagedRecords(records, 'root').map(r => r.handleId), ['a'])
})

test('activeCount counts starting and running handles including unpublished names', () => {
  const records = [
    record({ handleId: 'a', phase: 'starting' }),
    record({ handleId: 'b', phase: 'running', publishedAt: 1 }),
    record({ handleId: 'c', phase: 'idle', publishedAt: 1 }),
    record({ handleId: 'd', phase: 'running', rootSessionId: 'other' }),
  ]
  assert.equal(activeCount(records, 'root'), 2)
})

test('default names skip taken local and external names', () => {
  const records = [record({ name: 'codex-1' }), record({ handleId: 'h2', name: 'codex-2', creatorSessionId: 'someone' })]
  assert.equal(nextDefaultName(records, 'creator', 'codex', new Set(['codex-1'])), 'codex-2')
  assert.equal(nextDefaultName(records, 'creator', 'codex', new Set(['codex-1', 'codex-2'])), 'codex-3')
  assert.equal(nextDefaultName([], 'creator', 'claude', new Set(['claude-1'])), 'claude-2')
})

test('name rules and path joining', () => {
  assert.equal(isValidName('codex-1'), true)
  assert.equal(isValidName('Bad'), false)
  assert.equal(isValidName('a'.repeat(33)), false)
  assert.equal(validateRequestedName('lead'), 'name "lead" is reserved')
  assert.match(validateRequestedName('Bad') ?? '', /name must match/)
  assert.equal(childPath(undefined, 'codex-1'), 'codex-1')
  assert.equal(childPath('reviewer', 'codex-1'), 'reviewer/codex-1')
})

test('policy defaults and modes match OAR option names', () => {
  assert.deepEqual(makePolicy('codex', 'inherit'), { runtime: 'codex', nativePermissions: 'inherit' })
  assert.deepEqual(makePolicy('codex', 'workspace-write'), { runtime: 'codex', sandbox: 'workspace-write' })
  assert.deepEqual(makePolicy('claude', 'dontAsk'), { runtime: 'claude', permissionMode: 'dontAsk' })
})
