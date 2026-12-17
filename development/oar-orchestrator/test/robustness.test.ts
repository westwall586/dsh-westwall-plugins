import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as ToolSubagent from '@deepseek-ai/dsh-tool-subagent'
import { boot, bootPlain, seedOfficialSubagentProviders, waitFor } from './harness.ts'

test('a failed resume prompt restores the previous phase and a later send works', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  b.port.last().finish({ kind: 'completed' }, 'first answer')
  await waitFor(() => b.ctx.oarOrchestrator!.allRecords()[0]?.phase === 'idle')

  b.port.nextPromptError = new Error('boom on resume')
  const send = b.ctx.tools.get('send_message', b.root)!
  await assert.rejects(
    () => send.execute({ agent: 'codex-1', message: 'more' }, { agent: b.root, signal: new AbortController().signal, callId: 'c2' } as never),
    /boom on resume/,
  )
  const record = b.ctx.oarOrchestrator!.allRecords()[0]!
  assert.equal(record.phase, 'idle')
  assert.equal(record.active, undefined)
  assert.ok(Object.values(record.inputs).some(input => input.state === 'unknown' && input.kind === 'prompt'))
  // The failed attempt must not poison the handle: a later send opens a fresh native session.
  const sent = await send.execute({ agent: 'codex-1', message: 'try again' }, {
    agent: b.root, signal: new AbortController().signal, callId: 'c3',
  } as never) as { messageId: string }
  assert.equal(typeof sent.messageId, 'string')
  assert.equal(b.ctx.oarOrchestrator!.allRecords()[0]?.phase, 'running')
})

test('duplicate names are refused; concurrent starts with one name produce exactly one winner', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  const run = (name: string, callId: string) => start.execute({ description: 'd', prompt: 'p', name }, {
    agent: b.root, signal: new AbortController().signal, callId,
  } as never)
  await run('unique', 'c1')
  await assert.rejects(() => run('unique', 'c2'), (error: unknown) => (error as { code?: string }).code === 'SUBAGENT_NAME_TAKEN')
  const outcomes = await Promise.allSettled([run('race', 'c3'), run('race', 'c4')])
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1)
  assert.equal(outcomes.filter(outcome => outcome.status === 'rejected').length, 1)
  const rejected = outcomes.find(outcome => outcome.status === 'rejected') as PromiseRejectedResult
  assert.equal((rejected.reason as { code?: string }).code, 'SUBAGENT_NAME_TAKEN')
})

test('engaging one tree leaves another tree on the native control surface', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const other = await b.harness.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: b.rootDir })
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  assert.equal(b.ctx.tools.get('interrupt_agent', b.root)?.name, 'interrupt_agent')
  assert.equal(b.ctx.tools.get('interrupt_agent', other), undefined)
  assert.equal(b.ctx.tools.get('send_message', other)?.description?.startsWith('Send a message to an agent.'), true)
  assert.equal(b.ctx.tools.getAll(other).some(tool => tool.name === 'interrupt_agent'), false)
})

test('agent-scope restriction does not hide the plugin own-layer control tools (documented limitation)', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  b.root.ctx.tools.restrict({ deny: ['send_message', 'interrupt_agent', 'list_agents'] })
  assert.match(b.ctx.tools.get('send_message', b.root)?.description ?? '', /external OAR/)
  assert.ok(b.ctx.tools.get('interrupt_agent', b.root))
  assert.ok(b.ctx.tools.get('list_agents', b.root))
})

test('official Codex/Claude one-shot tools and the OAR tools coexist when official bundles load first', async (t) => {
  const b = await boot({ beforePlugin: async (ctx) => { await seedOfficialSubagentProviders(ctx) } })
  t.after(() => b.dispose())
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name)
  for (const name of ['subagent_oar_codex', 'subagent_oar_claude_code', 'subagent_codex', 'subagent_claude_code']) {
    assert.ok(names.includes(name), `expected ${name}`)
  }
})

test('official one-shot tools loaded after the OAR plugin coexist without a duplicate-name error', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  await seedOfficialSubagentProviders(b.ctx)
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name)
  for (const name of ['subagent_oar_codex', 'subagent_oar_claude_code', 'subagent_codex', 'subagent_claude_code']) {
    assert.ok(names.includes(name), `expected ${name}`)
  }
})

test('official one-shot tools still mount alongside the OAR control tools in an engaged tree', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  await seedOfficialSubagentProviders(b.ctx)
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name)
  assert.ok(names.includes('subagent_codex'))
  assert.ok(names.includes('interrupt_agent'))
  assert.ok(names.includes('subagent_oar_codex'))
})
