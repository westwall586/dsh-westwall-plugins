import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actionsFor, heartbeatFresh, HEARTBEAT_STALE_MS, isActivePhase, parseLockRecord, parseRunRecord, projectRecord,
  type RunRecord,
} from '../src/state.ts'

const NOW = Date.parse('2026-12-17T01:00:00.000Z')

function record(patch: Partial<RunRecord> = {}): RunRecord {
  return {
    version: 1, runId: 'run-1', profile: 'research', port: 3085, phase: 'running', source: 'panel',
    runnerPid: 4820, childPid: 4821, startedAt: '2026-12-17T00:58:00.000Z', heartbeatAt: '2026-12-17T00:59:58.000Z',
    logPath: '/tmp/server.log', lastError: null, exitCode: null, exitSignal: null, ...patch,
  }
}

test('run records parse only complete v1 shapes', () => {
  assert.deepEqual(parseRunRecord(record()), record())
  assert.deepEqual(parseRunRecord(record({ host: '192.168.1.23' })), record({ host: '192.168.1.23' }))
  assert.deepEqual(parseRunRecord(record({ dshHome: '/srv/dsh-homes/notes' })), record({ dshHome: '/srv/dsh-homes/notes' }))
  assert.equal(parseRunRecord({ ...record(), dshHome: '' }), null)
  assert.equal(parseRunRecord({ ...record(), dshHome: 42 }), null)
  assert.equal(parseRunRecord({ ...record(), host: 'localhost' }), null)
  assert.equal(parseRunRecord({ ...record(), host: '0.0.0.0' }), null)
  assert.equal(parseRunRecord({ ...record(), version: 2 }), null)
  assert.equal(parseRunRecord({ ...record(), phase: 'bogus' }), null)
  assert.equal(parseRunRecord({ ...record(), runnerPid: 0 }), null)
  assert.equal(parseRunRecord({ ...record(), heartbeatAt: 'not-a-date' }), null)
  assert.equal(parseRunRecord(null), null)
  assert.equal(parseLockRecord({ version: 1, runId: 'r', profile: 'x', source: 'panel', createdAt: '2026-12-17T00:00:00.000Z' })?.runId, 'r')
})

test('heartbeat freshness uses the six-second boundary', () => {
  assert.equal(heartbeatFresh(record({ heartbeatAt: new Date(NOW - HEARTBEAT_STALE_MS).toISOString() }), NOW), true)
  assert.equal(heartbeatFresh(record({ heartbeatAt: new Date(NOW - HEARTBEAT_STALE_MS - 1).toISOString() }), NOW), false)
  assert.equal(heartbeatFresh(record({ heartbeatAt: new Date(NOW + 1000).toISOString() }), NOW), true)
})

test('a fresh running record is openable only with a listening port and a usable URL', () => {
  const base = record()
  const running = projectRecord({ record: base, fresh: true, portListening: true, url: { ok: true } })
  assert.deepEqual(running, {
    kind: 'running', startedAt: base.startedAt, pid: 4821, source: 'panel', openable: true,
  })
  const noUrl = projectRecord({ record: base, fresh: true, portListening: true, url: { ok: false, problem: '登录地址不可用，请重新启动该 Profile' } })
  assert.equal(noUrl.kind, 'running')
  assert.equal(noUrl.openable, false)
  assert.equal(noUrl.urlProblem, '登录地址不可用，请重新启动该 Profile')
  const noPort = projectRecord({ record: base, fresh: true, portListening: false, url: { ok: true } })
  assert.equal(noPort.kind, 'error')
})

test('a live run whose listen address vanished stays visible and stoppable', () => {
  const base = record()
  const lost = projectRecord({
    record: base, fresh: true, portListening: false, url: { ok: true }, hostAvailable: false,
  })
  assert.deepEqual(lost, {
    kind: 'running', startedAt: base.startedAt, pid: 4821, source: 'panel',
    openable: false, urlProblem: '监听地址已不在本机，请停止后重新选择',
  })
  assert.equal(actionsFor(lost, false).lifecycle, 'stop')
  assert.equal(actionsFor(lost, false).open, false)
})

test('an expired heartbeat turns running into an actionable error without claiming the port is free', () => {
  const withPort = projectRecord({ record: record(), fresh: false, portListening: true, url: { ok: true } })
  assert.equal(withPort.kind, 'error')
  assert.equal(withPort.reason, '心跳中断，端口仍被占用')
  assert.equal(withPort.portOccupied, true)
  const withoutPort = projectRecord({ record: record(), fresh: false, portListening: false, url: { ok: true } })
  assert.equal(withoutPort.kind, 'error')
  assert.equal(withoutPort.reason, '进程已退出，心跳中断')
  assert.equal(withoutPort.portOccupied, false)
})

test('starting and stopping preserve phases while fresh and explain stale states', () => {
  const starting = record({ phase: 'starting', childPid: null })
  assert.equal(projectRecord({ record: starting, fresh: true, portListening: false, url: { ok: false } }).kind, 'starting')
  assert.equal(projectRecord({ record: starting, fresh: false, portListening: true, url: { ok: false } }).reason, '心跳中断，端口仍被占用')
  assert.equal(projectRecord({ record: starting, fresh: false, portListening: false, url: { ok: false } }).reason, '启动已中断，进程已退出')
  const stopping = record({ phase: 'stopping' })
  const projected = projectRecord({ record: stopping, fresh: true, portListening: true, url: { ok: false } })
  assert.equal(projected.kind, 'stopping')
  assert.equal(projected.pid, 4821)
  assert.equal(projectRecord({ record: stopping, fresh: false, portListening: false, url: { ok: false } }).kind, 'stopped')
  assert.equal(projectRecord({ record: stopping, fresh: false, portListening: true, url: { ok: false } }).kind, 'error')
})

test('terminal records keep their result and port occupancy', () => {
  const stopped = projectRecord({ record: record({ phase: 'stopped', endedAt: '2026-12-17T00:59:00.000Z' }), fresh: false, portListening: true, url: { ok: false } })
  assert.deepEqual(stopped, { kind: 'stopped', endedAt: '2026-12-17T00:59:00.000Z', portOccupied: true })
  const failed = projectRecord({ record: record({ phase: 'failed', lastError: '端口已被占用', endedAt: '2026-12-17T00:59:00.000Z' }), fresh: false, portListening: false, url: { ok: false } })
  assert.deepEqual(failed, { kind: 'error', reason: '端口已被占用', endedAt: '2026-12-17T00:59:00.000Z', portOccupied: false })
})

test('actions follow the product matrix', () => {
  const stopped = actionsFor({ kind: 'stopped', portOccupied: true }, false)
  assert.deepEqual(stopped, { lifecycle: 'start', open: false, copy: true, edit: true, remove: true, logs: true })
  assert.equal(actionsFor({ kind: 'stopped', portOccupied: false }, true).remove, false)
  assert.deepEqual(actionsFor({ kind: 'starting', startedAt: '', source: 'panel' }, false), {
    lifecycle: 'cancel', open: false, copy: false, edit: false, remove: false, logs: true,
  })
  assert.deepEqual(actionsFor({ kind: 'running', startedAt: '', pid: 1, source: 'panel', openable: false, urlProblem: 'x' }, false), {
    lifecycle: 'stop', open: false, copy: false, edit: false, remove: false, logs: true,
  })
  assert.equal(actionsFor({ kind: 'running', startedAt: '', pid: 1, source: 'panel', openable: true }, false).open, true)
  assert.equal(actionsFor({ kind: 'stopping', startedAt: '', pid: 1 }, false).lifecycle, 'none')
  assert.equal(actionsFor({ kind: 'error', reason: 'x', portOccupied: false }, true).remove, false)
  assert.equal(isActivePhase('stopped'), false)
})
