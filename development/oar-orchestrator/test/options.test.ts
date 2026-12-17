import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSessionOptions, oarEnvironment } from '../src/oar/oar-port.ts'

test('buildSessionOptions re-supplies cwd, scrub overlay, resume and the chosen runtime permission shape', () => {
  const codexInherit = buildSessionOptions({
    runtime: 'codex', cwd: '/tmp/work', resume: 'native-1', policy: { runtime: 'codex', nativePermissions: 'inherit' },
  })
  assert.equal(codexInherit.cwd, '/tmp/work')
  assert.equal(codexInherit.resume, 'native-1')
  assert.equal(codexInherit.nativePermissions, 'inherit')
  assert.equal(codexInherit.launchArgs, undefined)
  assert.equal(typeof codexInherit.env, 'object')

  const codexSandbox = buildSessionOptions({
    runtime: 'codex', cwd: '/tmp/work', policy: { runtime: 'codex', sandbox: 'workspace-write' },
  })
  assert.equal(codexSandbox.nativePermissions, undefined)
  assert.equal(codexSandbox.env?.OAR_CODEX_SANDBOX, 'workspace-write')

  const claude = buildSessionOptions({
    runtime: 'claude', cwd: '/tmp/work', resume: 'native-2', policy: { runtime: 'claude', permissionMode: 'dontAsk' },
  })
  assert.deepEqual(claude.launchArgs, ['--permission-mode', 'dontAsk'])
  assert.equal(claude.nativePermissions, undefined)
  assert.equal(claude.resume, 'native-2')
})

test('oarEnvironment removes DSH_* and credential-like names from the inherited env overlay', () => {
  const before = { key: process.env.DEEPSEEK_API_KEY, dsh: process.env.DSH_OAR_TEST_MARK, gh: process.env.GITHUB_TOKEN }
  process.env.DEEPSEEK_API_KEY = 'sk-test-secret'
  process.env.DSH_OAR_TEST_MARK = '1'
  process.env.GITHUB_TOKEN = 'ghp_secret'
  try {
    const env = oarEnvironment()
    assert.equal(env.DEEPSEEK_API_KEY, null)
    assert.equal(env.DSH_OAR_TEST_MARK, null)
    assert.equal(env.GITHUB_TOKEN, null)
    assert.equal(env.PATH === undefined || typeof env.PATH === 'string', true)
    const extra = oarEnvironment({ OAR_CODEX_SANDBOX: 'read-only' })
    assert.equal(extra.OAR_CODEX_SANDBOX, 'read-only')
  } finally {
    if (before.key === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = before.key
    if (before.dsh === undefined) delete process.env.DSH_OAR_TEST_MARK; else process.env.DSH_OAR_TEST_MARK = before.dsh
    if (before.gh === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = before.gh
  }
})
