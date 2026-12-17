import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, waitFor } from './harness.ts'

test('boots with start tools and keeps the native control surface when no external handle is published', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name).sort()
  assert.ok(names.includes('subagent_oar_codex'))
  assert.ok(names.includes('subagent_oar_claude_code'))
  assert.equal(names.includes('interrupt_agent'), false)
  assert.ok(names.includes('list_agents'))
  assert.ok(names.includes('send_message'))
  assert.ok(names.includes('subagent'))
  assert.ok(names.includes('wait_agent'))
})

test('engages on first published handle and flows through send/list/settle', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')
  assert.ok(start)
  const started = await start.execute({ description: 'do work', prompt: 'solve it' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c1',
  } as never)
  assert.deepEqual(started, { kind: 'activation', name: 'codex-1' })
  // The created tool is captured only at the next model step.
  const namesWhileStepCaptured = b.ctx.tools.getAll(b.root).map(tool => tool.name)
  assert.ok(namesWhileStepCaptured.includes('send_message'))
  assert.equal(namesWhileStepCaptured.includes('interrupt_agent'), true)
  assert.equal(b.ctx.tools.get('interrupt_agent', b.root)?.description?.includes('resumable'), true)
  const session = b.port.last()
  assert.deepEqual(session.calls.map(call => call.kind), ['prompt'])
  const engine = b.ctx.oarOrchestrator!
  const rec = engine.allRecords()
  assert.equal(rec.length, 1)
  assert.equal(rec[0]?.phase, 'running')
  assert.ok(rec[0]?.publishedAt !== undefined)
  // Let the fake session finish its turn, then inspect settlement notice text.
  session.finish({ kind: 'completed' }, 'final answer')
  await waitFor(() => engine.allRecords()[0]?.phase === 'idle')
  const after = engine.allRecords()[0]!
  assert.equal(after.phase, 'idle')
  assert.equal(after.lastOutcome?.stopReason, 'completed')
  assert.equal(after.lastOutcome?.text, 'final answer')
  assert.equal(session.disposals.count, 1)
  // send_message to an idle idle external resumes via native session id.
  const send = b.ctx.tools.get('send_message', b.root)
  const sent = await send!.execute({ agent: 'codex-1', message: 'more' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c2',
  } as never) as { messageId: string }
  assert.equal(typeof sent.messageId, 'string')
  assert.equal(b.port.opened.length, 2)
  assert.equal(b.port.last().id, 'native-1')
})

test('interrupt_agent aborts the current external turn and keeps the conversation resumable', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  const interrupt = b.ctx.tools.get('interrupt_agent', b.root)
  assert.ok(interrupt)
  const result = await interrupt!.execute({ agent: 'codex-1' }, { agent: b.root, signal: new AbortController().signal, callId: 'c2' } as never)
  assert.deepEqual(result, { accepted: true })
  const session = b.port.last()
  assert.ok(session.calls.some(call => call.kind === 'abort'))
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')
  assert.equal(b.ctx.oarOrchestrator!.allRecords()[0]?.lastOutcome?.stopReason, 'aborted')
})

test('capacity is shared: the ninth external subagent in a tree is refused', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  for (let index = 0; index < 8; index += 1) {
    await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: `c${index}` } as never)
  }
  await assert.rejects(
    () => start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c8' } as never),
    (error: unknown) => (error as { code?: string }).code === 'SUBAGENT_LIMIT_REACHED',
  )
  assert.equal(b.port.opened.length, 8)
  assert.equal(b.ctx.oarOrchestrator!.allRecords().length, 8)
})

test('list_agents merges local rows with published external rows and counts active capacity', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'external job', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  const list = b.ctx.tools.get('list_agents', b.root)!
  const value = await list.execute({}, { agent: b.root, signal: new AbortController().signal, callId: 'c2' } as never) as {
    running: number; limit: number; agents: Array<{ name: string; status: string; description?: string }>
  }
  assert.equal(value.limit, b.ctx.subagents.maxActiveSubagents)
  assert.equal(value.running, 1)
  assert.equal(value.agents[0]?.name, 'lead')
  const external = value.agents.find(entry => entry.name === 'codex-1')
  assert.deepEqual(external, { name: 'codex-1', status: 'running', description: 'external job' })
})
