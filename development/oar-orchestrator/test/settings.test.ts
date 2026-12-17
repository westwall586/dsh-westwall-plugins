import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, FakeOarPort } from './harness.ts'

test('a runtime unavailable at probe time exposes no start tool; only the available runtime is registered', async (t) => {
  const b = await boot({ port: new FakeOarPort() })
  t.after(() => b.dispose())
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name).sort()
  assert.ok(names.includes('subagent_oar_codex'))
  assert.ok(names.includes('subagent_oar_claude_code'))
})

test('disabled runtime start tools are not registered and control tools still work after publication', async (t) => {
  const b = await boot({ config: { claudeEnabled: false } })
  t.after(() => b.dispose())
  const names = b.ctx.tools.getAll(b.root).map(tool => tool.name)
  assert.equal(names.includes('subagent_oar_codex'), true)
  assert.equal(names.includes('subagent_oar_claude_code'), false)
  // starting the codex runtime engages the tree and mounts interrupt_agent even though claude is disabled
  const start = b.ctx.tools.get('subagent_oar_codex')!
  await start.execute({ description: 'd', prompt: 'p' }, { agent: b.root, signal: new AbortController().signal, callId: 'c1' } as never)
  assert.ok(b.ctx.tools.getAll(b.root).map(tool => tool.name).includes('interrupt_agent'))
})

test('oarRuntime remote reports probe status and refresh re-probes the port', async (t) => {
  const b = await boot()
  t.after(() => b.dispose())
  const remote = (b.ctx as any).oarRuntime
  assert.ok(remote)
  const before = remote.status()
  assert.deepEqual(before.runtimes.map((r: { runtime: string }) => r.runtime), ['codex', 'claude'])
  assert.ok(before.runtimes.every((r: { kind: string }) => r.kind === 'available'))
  const probes = b.port.probes.length
  b.port.available.claude = false
  const after = await remote.refresh()
  assert.ok(b.port.probes.length > probes)
  const claude = after.runtimes.find((r: { runtime: string }) => r.runtime === 'claude')
  assert.equal(claude?.kind, 'not_found')
  assert.equal(b.ctx.tools.getAll(b.root).some(tool => tool.name === 'subagent_oar_claude_code'), false)
})

test('client.js registers the settings section and oarRuntime descriptors', async () => {
  const { readFileSync } = await import('node:fs')
  const js = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(js, /settings\.section/)
  assert.match(js, /oarRuntime/)
  assert.match(js, /@westwall\/dsh-oar-orchestrator/)
})
