import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TranscriptLog } from '../src/transcript.ts'
import type { RawEvent } from '../src/oar/types.ts'
import type { HandleDetail, HandleTreeEvent, TranscriptStreamEvent } from '../src/remote.ts'
import { boot, waitFor } from './harness.ts'

function frame(sessionId: string, seq: number, text: string, receivedAt = 1000 + seq): RawEvent {
  return {
    kind: 'frame', sessionId, agentPath: [], seq, receivedAt,
    body: {
      type: 'sample', native: { seq },
      events: [{ kind: 'text_delta', text }],
    },
  }
}

test('transcript journal persists segments in order and reloads them', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-oar-transcript-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const log = new TranscriptLog(join(dir, 'nested', 'transcripts'))
  log.append('h1', 'segment-a', frame('s1', 0, 'first one'))
  log.append('h1', 'segment-a', frame('s1', 1, 'first two'))
  log.append('h1', 'segment-b', frame('s1', 0, 'resumed'))
  const entries = await log.entries('h1')
  assert.deepEqual(entries.map(entry => [entry.segment, entry.record.seq]), [
    ['segment-a', 0], ['segment-a', 1], ['segment-b', 0],
  ])
  const reloaded = new TranscriptLog(join(dir, 'nested', 'transcripts'))
  assert.equal((await reloaded.entries('h1')).length, 3)
  assert.deepEqual((await reloaded.entries('h1')).map(entry => entry.segment), ['segment-a', 'segment-a', 'segment-b'])
})

test('transcript journal replays what exists, then delivers live entries', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-oar-transcript-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const log = new TranscriptLog(join(dir, 'transcripts'))
  log.append('h1', 'seg-1', frame('s1', 0, 'old'))
  assert.equal((await log.entries('h1')).length, 1)
  const received: RawEvent[] = []
  const watch = await log.openWatch('h1', entry => { received.push(entry.record) })
  assert.equal(watch.entries.length, 1)
  log.append('h1', 'seg-2', frame('s1', 0, 'new'))
  await waitFor(() => received.length === 1)
  assert.equal((received[0] as { seq: number }).seq, 0)
  watch.close()
  log.append('h1', 'seg-2', frame('s1', 1, 'ignored'))
  await log.entries('h1')
  assert.equal(received.length, 1)
})

test('a partial trailing line does not swallow the record appended after a restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-oar-transcript-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const directory = join(dir, 'transcripts')
  const first = new TranscriptLog(directory)
  first.append('h1', 'seg-1', frame('s1', 0, 'before crash'))
  assert.equal((await first.entries('h1')).length, 1)
  await appendFile(join(directory, 'h1.jsonl'), '{"segment":"seg-1","record":{')

  const afterRestart = new TranscriptLog(directory)
  assert.equal((await afterRestart.entries('h1')).length, 1)
  afterRestart.append('h1', 'seg-1', frame('s1', 1, 'after crash'))
  assert.equal((await afterRestart.entries('h1')).length, 2)
  const readAgain = new TranscriptLog(directory)
  assert.deepEqual((await readAgain.entries('h1')).map(entry => entry.record.seq), [0, 1])
})

type WatchTree = { watchTree(sessionId: string): AsyncGenerator<HandleTreeEvent> }
type WatchTranscript = { watchTranscript(handleId: string): AsyncGenerator<TranscriptStreamEvent> }

test('watchTree reports a new handle and its running to idle transitions', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const remote = b.ctx.get('oarRuntime') as unknown as WatchTree
  const stream = remote.watchTree(b.root.id)
  assert.deepEqual((await stream.next()).value, { handles: [] })

  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'inspect', prompt: 'work' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c1',
  } as never)
  const running = (await stream.next()).value as HandleTreeEvent
  assert.equal(running.handles.length, 1)
  assert.equal(running.handles[0]?.phase, 'running')
  assert.equal(running.handles[0]?.path, 'codex-1')
  b.port.last().finish({ kind: 'completed' }, 'done')
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')
  let idle: HandleTreeEvent | undefined
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const next = await stream.next()
    if (next.done === true) break
    idle = next.value as HandleTreeEvent
    if (idle.handles[0]?.phase === 'idle') break
  }
  assert.equal(idle?.handles[0]?.phase, 'idle')
  assert.equal(idle?.handles[0]?.lastOutcome?.stopReason, 'completed')
  await stream.return(undefined)
})

test('watchTranscript replays every segment and pushes live records plus handle changes', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'inspect', prompt: 'work' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c1',
  } as never)
  const record = b.ctx.oarOrchestrator!.allRecords()[0]!
  const firstSession = b.port.last()
  firstSession.emitRaw(frame(firstSession.id, 0, 'hello'))
  await b.transcripts.entries(record.handleId)

  const remote = b.ctx.get('oarRuntime') as unknown as WatchTranscript
  const stream = remote.watchTranscript(record.handleId)
  const initial = await stream.next()
  assert.equal(initial.done, false)
  const snapshot = initial.value as Extract<TranscriptStreamEvent, { kind: 'snapshot' }>
  assert.equal(snapshot.kind, 'snapshot')
  assert.equal(snapshot.entries.length, 1)
  assert.equal(snapshot.handle.handleId, record.handleId)

  firstSession.emitRaw(frame(firstSession.id, 1, 'world'))
  const next = await stream.next()
  assert.deepEqual((next.value as Extract<TranscriptStreamEvent, { kind: 'records' }>).kind, 'records')
  assert.equal((next.value as { entries: unknown[] }).entries.length, 1)

  firstSession.finish({ kind: 'completed' }, 'hello world')
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')
  let detail: HandleDetail | undefined
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const item = await stream.next()
    if (item.done === true) break
    const event = item.value as TranscriptStreamEvent
    if (event.kind === 'handle') {
      detail = event.handle
      if (detail.phase === 'idle') break
    }
  }
  assert.equal(detail?.phase, 'idle')
  assert.equal(detail?.lastOutcomeText, 'hello world')

  const send = b.ctx.tools.get('send_message', b.root)!
  await send.execute({ agent: 'codex-1', message: 'again' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c2',
  } as never)
  const secondSession = b.port.last()
  assert.notEqual(secondSession, firstSession)
  secondSession.emitRaw(frame(secondSession.id, 0, 'second segment'))
  await b.transcripts.entries(record.handleId)
  let recordsEvent: Extract<TranscriptStreamEvent, { kind: 'records' }> | undefined
  for (let attempt = 0; attempt < 8 && recordsEvent === undefined; attempt += 1) {
    const second = await stream.next()
    if (second.done === true) break
    const event = second.value as TranscriptStreamEvent
    if (event.kind === 'records') recordsEvent = event
  }
  assert.ok(recordsEvent, 'expected a records event after the resumed segment emitted a record')
  const all = await b.transcripts.entries(record.handleId)
  assert.equal(all.length, 3)
  assert.equal(all[0]?.segment, all[1]?.segment)
  assert.notEqual(all[1]?.segment, all[2]?.segment)
  assert.deepEqual(all.map(entry => entry.record.seq), [0, 1, 0])
  await stream.return(undefined)
})

test('watchTranscript still opens for a handle that has no journal and exposes the last result', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'older handle', prompt: 'work' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c1',
  } as never)
  b.port.last().finish({ kind: 'completed' }, 'previous answer')
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')
  const record = b.ctx.oarOrchestrator!.allRecords()[0]!
  assert.equal((await b.transcripts.entries(record.handleId)).length, 0)
  const remote = b.ctx.get('oarRuntime') as unknown as WatchTranscript
  const stream = remote.watchTranscript(record.handleId)
  const first = await stream.next()
  const snapshot = first.value as Extract<TranscriptStreamEvent, { kind: 'snapshot' }>
  assert.equal(snapshot.kind, 'snapshot')
  assert.equal(snapshot.entries.length, 0)
  assert.equal(snapshot.handle.lastOutcomeText, 'previous answer')
  await stream.return(undefined)
})

test('resuming a handle wakes watchers before the native session is reopened', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'inspect', prompt: 'work' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c1',
  } as never)
  b.port.last().finish({ kind: 'completed' }, 'done')
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')
  const record = b.ctx.oarOrchestrator!.allRecords()[0]!
  const seen: string[] = []
  const off = b.ctx.oarOrchestrator!.onChanged(() => {
    seen.push(b.ctx.oarOrchestrator!.getRecord(record.handleId)!.phase)
  })
  t.after(off)

  let releaseOpen: (() => void) | undefined
  const openGate = new Promise<void>(resolve => { releaseOpen = resolve })
  let opened: (() => void) | undefined
  const openStarted = new Promise<void>(resolve => { opened = resolve })
  const original = b.port.open.bind(b.port)
  b.port.open = async (request) => {
    opened?.()
    await openGate
    return original(request)
  }
  const send = b.ctx.tools.get('send_message', b.root)!
  const pending = send.execute({ agent: 'codex-1', message: 'again' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c2',
  } as never)
  await openStarted
  assert.equal(b.ctx.oarOrchestrator!.getRecord(record.handleId)?.phase, 'running')
  assert.equal(seen.includes('running'), true, 'watchers must wake before port.open completes')
  releaseOpen?.()
  await pending
  assert.ok(b.ctx.oarOrchestrator!.getRecord(record.handleId)?.active?.startedAt !== undefined)
})
