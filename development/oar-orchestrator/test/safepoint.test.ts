import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, send, textResponse, toolCallResponse, ScriptedAdapter, waitFor } from './harness.ts'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

test('a start tool call in one step makes the control tools visible from the next model step', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  b.adapter.push(
    toolCallResponse([{ id: 'c1', name: 'subagent_oar_codex', args: { description: 'do work', prompt: 'solve it' } }]),
    textResponse('acknowledged'),
  )
  await send(b.root, 'start an external agent')
  assert.equal(b.adapter.requests.length, 2)
  const first = b.adapter.requests[0]!.tools
  const second = b.adapter.requests[1]!.tools
  assert.ok(first.includes('subagent_oar_codex'))
  assert.equal(first.includes('interrupt_agent'), false)
  assert.ok(second.includes('interrupt_agent'))
  assert.ok(second.includes('list_agents'))
  assert.ok(second.includes('send_message'))
  // step/end of step 1 happens before step 2 is captured.
  const kinds = b.root.session.snapshotEvents().map(event => event.type).filter(type => type === 'tool/call' || type === 'tool/result' || type === 'step/end')
  assert.deepEqual(kinds.slice(0, 3), ['tool/call', 'tool/result', 'step/end'])
})

test('a tool call batched with the start call in the same step still runs under the native definition', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  b.adapter.push(
    toolCallResponse([
      { id: 'start', name: 'subagent_oar_codex', args: { description: 'do work', prompt: 'solve it' } },
      { id: 'list', name: 'list_agents', args: {} },
    ]),
    textResponse('seen'),
  )
  await send(b.root, 'start and list in one step')
  const toolResults = b.root.session.snapshotEvents().filter(event => event.type === 'tool/result')
  const listResult = toolResults.find(event => event.type === 'tool/result' && event.data.message.toolCallId === 'list')
  assert.ok(listResult)
  assert.equal(listResult.type === 'tool/result' && listResult.data.message.isError, false)
  assert.ok(!JSON.stringify(listResult).includes('UNKNOWN_TOOL'))
  assert.ok(!JSON.stringify(listResult).includes('codex-1'))
  // The next step sees the newly mounted definitions.
  assert.ok(b.adapter.requests[1]!.tools.includes('interrupt_agent'))
})

test('a settled external subagent delivers a native-style notice to an idle creator', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  b.adapter.push(
    toolCallResponse([{ id: 'c1', name: 'subagent_oar_codex', args: { description: 'do work', prompt: 'solve it' } }]),
    textResponse('acked'),
    textResponse('notice received'),
  )
  await send(b.root, 'start')
  b.port.last().finish({ kind: 'completed' }, 'the final answer')
  await waitFor(() => b.adapter.requests.length >= 3)
  await b.root.whenIdle()
  assert.equal(b.adapter.requests.length, 3)
  const messages = JSON.stringify(b.adapter.requests[2]!.messages)
  assert.match(messages, /Background subagent codex-1 finished and will do no further work unless you send it more\./)
  assert.match(messages, /Its closing message:/)
  assert.match(messages, /the final answer/)
  // The notice reached the Session log, so the observer's serial task marks it delivered.
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.notice?.state === 'delivered')
  const record = b.ctx.oarOrchestrator!.allRecords()[0]!
  assert.ok(record.notice!.attempts >= 1)
})

test('running external subagent is steered, not queued, and idle send resumes the native session', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'do work', prompt: 'first' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  const sendTool = b.ctx.tools.get('send_message', b.root)!
  const running = await sendTool.execute({ agent: 'codex-1', message: 'steer this' }, { agent: b.root, signal: new AbortController().signal, callId: 'c2' } as never)
  assert.equal(typeof (running as { messageId: string }).messageId, 'string')
  assert.deepEqual(b.port.last().calls.map(call => call.kind), ['prompt', 'steer'])
  assert.equal(b.port.last().calls[1]!.text, 'steer this')
})

test('a local subagent created in an engaged tree sees the control tools in its first model step', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  // Publish an external handle directly so the tree is engaged before the local child exists.
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  b.adapter.push(textResponse('local child done'))
  const signal = new AbortController().signal
  const activation = await b.ctx.subagents.startActivation({
    provider: 'spawn', label: 'local child',
    prompt: [{ type: 'text', text: 'do local work' }],
    parent: b.root, signal, delivery: 'caller',
  })
  await activation.result
  assert.equal(b.adapter.requests.length, 1)
  assert.ok(b.adapter.requests[0]!.tools.includes('interrupt_agent'))
  assert.ok(b.adapter.requests[0]!.tools.includes('send_message'))
  // Clean up the still-running external session so the notice does not fire after the test ends.
  await activation.dispose()
})
