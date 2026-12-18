import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activityStatus, activityTime, handleRunning, resumeCommandFor, shellQuote, tabLabel, toolRuntime,
} from '../client/src/presentation.ts'

test('native resume commands use the saved directory and the correct CLI syntax', () => {
  assert.equal(toolRuntime('subagent_oar_codex'), 'codex')
  assert.equal(toolRuntime('subagent_oar_claude_code'), 'claude')
  assert.equal(toolRuntime('subagent'), undefined)
  assert.equal(
    resumeCommandFor({ runtime: 'claude', nativeSessionId: 'abc-123', cwd: '/tmp/a b' }),
    "cd '/tmp/a b' && claude --resume 'abc-123'",
  )
  assert.equal(
    resumeCommandFor({ runtime: 'codex', nativeSessionId: '018a', cwd: '/tmp/work' }),
    "cd '/tmp/work' && codex resume '018a'",
  )
  assert.equal(shellQuote("it's safe"), "'it'\\''s safe'")
  assert.equal(resumeCommandFor({ runtime: 'codex', cwd: '/tmp/work' }), undefined)
})

test('activity status separates success, cancellation, failure, and uncertainty', () => {
  assert.equal(activityStatus({ phase: 'running' }), 'running')
  assert.equal(activityStatus({ phase: 'starting' }), 'running')
  assert.equal(activityStatus({ phase: 'idle', lastOutcome: { stopReason: 'completed', endedAt: 1 } }), 'done')
  assert.equal(activityStatus({ phase: 'interrupted' }), 'canceled')
  assert.equal(activityStatus({ phase: 'idle', lastOutcome: { stopReason: 'aborted', endedAt: 1 } }), 'canceled')
  assert.equal(activityStatus({ phase: 'idle', lastOutcome: { stopReason: 'error', endedAt: 1 } }), 'failed')
  assert.equal(activityStatus({ phase: 'unknown' }), 'attention')
  assert.equal(handleRunning({ phase: 'running' }), true)
  assert.equal(handleRunning({ phase: 'idle' }), false)
})

test('activity times use the active start and the settled end', () => {
  assert.equal(activityTime({ phase: 'running', active: { startedAt: 100 }, updatedAt: 150 }), 100)
  assert.equal(activityTime({
    phase: 'idle', updatedAt: 150, lastOutcome: { stopReason: 'completed', endedAt: 120 },
  }), 120)
  assert.equal(tabLabel({ runtime: 'claude', path: 'researcher/claude-1' }), 'Claude Code · researcher/claude-1')
})

test('built client carries the activity, tool-view, viewer, and remote stream entry points', async () => {
  const { readFileSync } = await import('node:fs')
  const js = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  for (const marker of [
    'sessionPanelActivities',
    'conversation.session.panel.activity.item.status',
    'tool.call.toolview',
    'sidebar.right.pane.tab',
    'watchTree',
    'watchTranscript',
    'claude --resume',
    'codex resume',
    'doar-round',
    'doar-md',
    'noopener noreferrer',
  ]) {
    assert.ok(js.includes(marker), `client.js is missing ${marker}`)
  }
})
