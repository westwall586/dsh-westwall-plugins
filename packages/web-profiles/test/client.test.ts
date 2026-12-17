import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  REMOTE_METHODS, REMOTE_NAMESPACE, REMOTE_PACKAGE, REMOTE_SERVICE,
} from '../src/contract.ts'
import {
  CLIENT_CONTRIBUTION, DESCRIPTOR_METHODS, DESCRIPTORS, JSON_CODEC, createApi, unwrap,
} from '../client/src/api.mjs'
import { copyText } from '../client/src/clipboard.mjs'
import {
  elapsedSince, errorMessage, formatDuration, formatLastSeen, primarySlotOf, runningCount,
  secondaryLines, stateLabelKey, stopFirstReasonKey,
} from '../client/src/format.mjs'
import { createStore } from '../client/src/store.mjs'

const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))

function flatKeys(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return child && typeof child === 'object' && !Array.isArray(child)
      ? flatKeys(child, path)
      : [path]
  })
}

const ACTIONS_NEVER = { lifecycle: 'none', open: false, copy: false, edit: false, remove: false, logs: true }

function profileWith(state, actions = ACTIONS_NEVER) {
  return {
    name: 'notes',
    port: 3085,
    host: '127.0.0.1',
    hostAvailable: true,
    description: '',
    builtin: false,
    profilePath: '~/.dsh/profiles/notes',
    state,
    actions,
  }
}

function runningProfile() {
  return profileWith({
    kind: 'running',
    startedAt: new Date().toISOString(),
    pid: 4872,
    source: 'panel',
    openable: true,
  }, { lifecycle: 'stop', open: true, copy: false, edit: false, remove: false, logs: true })
}

function stoppedProfile() {
  return profileWith({
    kind: 'stopped',
    endedAt: new Date().toISOString(),
    portOccupied: false,
  }, { lifecycle: 'start', open: false, copy: true, edit: true, remove: true, logs: true })
}

test('zh and en ship the same copy keys and the plugin-page metadata', () => {
  assert.deepEqual(flatKeys(zh).sort(), flatKeys(en).sort())
  assert.equal(zh.meta.title, 'Web Profiles')
  assert.equal(en.meta.title, 'Web Profiles')
  assert.ok(zh.meta.description.length > 0)
  assert.ok(en.meta.description.length > 0)
  assert.ok(zh.meta.description.length <= 120)
})

test('remote descriptors mirror the Host contract', () => {
  assert.equal(CLIENT_CONTRIBUTION.package, REMOTE_PACKAGE)
  assert.deepEqual(DESCRIPTOR_METHODS, [...REMOTE_METHODS])
  assert.equal(CLIENT_CONTRIBUTION.descriptors.length, REMOTE_METHODS.length)
  const expectedParameters = {
    list: [],
    suggestPort: [],
    localAddresses: [],
    create: ['input'],
    update: ['input'],
    removeProfile: ['name', 'options'],
    start: ['name'],
    stop: ['name'],
    open: ['name'],
    accessUrl: ['name'],
    logs: ['name'],
    command: ['name'],
  }
  for (const descriptor of DESCRIPTORS) {
    assert.equal(descriptor.version, 1)
    assert.equal(descriptor.id, `${REMOTE_PACKAGE}/webProfiles.${descriptor.method}`)
    assert.equal(descriptor.service, REMOTE_SERVICE)
    assert.equal(descriptor.namespace, REMOTE_NAMESPACE)
    assert.deepEqual(descriptor.invocation, { kind: 'direct' })
    assert.deepEqual(descriptor.parameters.map(parameter => parameter.name), expectedParameters[descriptor.method])
    for (const parameter of descriptor.parameters) {
      assert.equal(parameter.wire, parameter.name)
      assert.equal(parameter.source, 'json')
      assert.equal(parameter.codec, JSON_CODEC)
    }
    assert.equal(descriptor.result, JSON_CODEC)
  }
  const value = { profiles: [] }
  assert.equal(JSON_CODEC.create().parse(value), value)
})

test('unwrap returns the value and keeps the Host error message and code', () => {
  const value = { profiles: [] }
  assert.equal(unwrap({ ok: true, value }), value)

  let thrown
  try {
    unwrap({ ok: false, error: { code: 'E_PORT_IN_USE', message: '端口已被占用' } })
  } catch (error) {
    thrown = error
  }
  assert.ok(thrown instanceof Error)
  assert.equal(thrown.message, '端口已被占用')
  assert.equal(thrown.code, 'E_PORT_IN_USE')
})

test('createApi sends the wire arguments the descriptors name', async () => {
  const calls = []
  const namespace = {}
  for (const method of REMOTE_METHODS) {
    namespace[method] = async (...args) => {
      calls.push([method, args])
      return { ok: true, value: { method, args } }
    }
  }
  const api = createApi(namespace)
  const created = { name: 'notes', port: 3086, description: '笔记与摘录' }
  const updated = { name: 'notes', port: 3087, description: '' }

  await api.list()
  await api.suggestPort()
  await api.localAddresses()
  assert.deepEqual(await api.create(created), { method: 'create', args: [created] })
  assert.deepEqual(await api.update(updated), { method: 'update', args: [updated] })
  await api.remove('notes')
  await api.remove('scratch', { deleteDshHome: true })
  await api.start('notes')
  await api.stop('notes')
  await api.open('notes')
  await api.accessUrl('notes')
  await api.logs('notes')
  await api.command('notes')

  assert.deepEqual(calls, [
    ['list', []],
    ['suggestPort', []],
    ['localAddresses', []],
    ['create', [created]],
    ['update', [updated]],
    ['removeProfile', ['notes', {}]],
    ['removeProfile', ['scratch', { deleteDshHome: true }]],
    ['start', ['notes']],
    ['stop', ['notes']],
    ['open', ['notes']],
    ['accessUrl', ['notes']],
    ['logs', ['notes']],
    ['command', ['notes']],
  ])
})

test('duration, last-seen, and elapsed time use the row formats', () => {
  assert.equal(formatDuration(3 * 60 * 1000), '3m')
  assert.equal(formatDuration((60 + 24) * 60 * 1000), '1h 24m')
  assert.equal(formatDuration((2 * 24 + 4) * 60 * 60 * 1000), '2d 4h')
  assert.equal(formatDuration(59 * 1000), '59s')
  assert.equal(formatDuration(60 * 60 * 1000), '1h')
  assert.equal(formatDuration(2 * 24 * 60 * 60 * 1000), '2d')
  assert.equal(formatDuration(-5), '0s')

  const local = new Date(2026, 11, 16, 18, 2)
  assert.equal(formatLastSeen(local.toISOString()), '12-16 18:02')
  assert.equal(formatLastSeen('not a date'), null)

  const now = Date.parse('2026-12-17T03:00:00.000Z')
  assert.equal(elapsedSince('2026-12-17T00:00:00.000Z', now), '3h')
  assert.equal(elapsedSince('nope', now), null)
})

test('secondary lines follow the Host state', () => {
  const now = Date.parse('2026-12-17T03:00:00.000Z')

  const running = profileWith({
    kind: 'running',
    startedAt: '2026-12-17T02:57:00.000Z',
    pid: 4872,
    source: 'panel',
    openable: true,
  })
  assert.deepEqual(secondaryLines(running, now), [
    { kind: 'runningDetail', pid: 4872, duration: '3m', tone: 'muted' },
  ])

  const unopenable = profileWith({
    kind: 'running',
    startedAt: '2026-12-17T02:57:00.000Z',
    pid: 4872,
    source: 'panel',
    openable: false,
    urlProblem: '登录地址不可用，请重新启动该 Profile',
  })
  assert.deepEqual(secondaryLines(unopenable, now), [
    { kind: 'urlProblem', text: '登录地址不可用，请重新启动该 Profile', tone: 'warn' },
  ])
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'running',
    startedAt: '2026-12-17T02:57:00.000Z',
    pid: 4872,
    source: 'panel',
    openable: false,
  }), now), [{ kind: 'urlProblem', text: null, tone: 'warn' }])

  const endedAt = new Date(2026, 11, 16, 18, 2).toISOString()
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'stopped',
    endedAt,
    portOccupied: true,
  }), now), [
    { kind: 'lastSeen', time: '12-16 18:02', tone: 'muted' },
    { kind: 'portOccupied', tone: 'warn' },
  ])
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'stopped',
    portOccupied: false,
  }), now), [])
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'error',
    reason: '心跳中断，端口仍被占用',
    portOccupied: true,
  }), now), [{ kind: 'reason', text: '心跳中断，端口仍被占用', tone: 'err' }])
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'starting',
    startedAt: endedAt,
    source: 'panel',
  }), now), [])
  assert.deepEqual(secondaryLines(profileWith({
    kind: 'stopping',
    startedAt: endedAt,
    pid: 1,
  }), now), [])
  assert.deepEqual(secondaryLines({
    ...profileWith({ kind: 'stopped', portOccupied: false }),
    hostAvailable: false,
  }, now), [{ kind: 'hostUnavailable', tone: 'warn' }])
  assert.deepEqual(secondaryLines({
    ...profileWith({
      kind: 'running',
      startedAt: endedAt,
      pid: 4872,
      source: 'panel',
      openable: false,
      urlProblem: '监听地址已不在本机，请停止后重新选择',
    }),
    hostAvailable: false,
  }, now), [{ kind: 'urlProblem', text: '监听地址已不在本机，请停止后重新选择', tone: 'warn' }])
})

test('one row has one primary slot, derived from state and Host actions', () => {
  const withState = (state, lifecycle = 'none', open = false) => ({
    state,
    actions: { ...ACTIONS_NEVER, lifecycle, open },
  })
  assert.equal(primarySlotOf(withState({ kind: 'running' }, 'stop', true)), 'open')
  assert.equal(primarySlotOf(withState({ kind: 'running' }, 'none', false)), 'open')
  assert.equal(primarySlotOf(withState({ kind: 'stopped' }, 'start')), 'lifecycle')
  assert.equal(primarySlotOf(withState({ kind: 'error' }, 'retry')), 'lifecycle')
  assert.equal(primarySlotOf(withState({
    kind: 'starting', startedAt: '2026-12-17T00:00:00.000Z', source: 'panel',
  }, 'cancel')), 'lifecycle')
  assert.equal(primarySlotOf(withState({
    kind: 'stopping', startedAt: '2026-12-17T00:00:00.000Z', pid: 1,
  })), null)
  assert.equal(primarySlotOf(withState({ kind: 'stopped' })), null)
})

test('status labels and stop-first reasons are named from the Host state', () => {
  assert.equal(stateLabelKey('stopped'), 'state.stopped')
  assert.equal(stateLabelKey('starting'), 'state.starting')
  assert.equal(stateLabelKey('running'), 'state.running')
  assert.equal(stateLabelKey('stopping'), 'state.stopping')
  assert.equal(stateLabelKey('error'), 'state.error')
  assert.equal(stopFirstReasonKey('starting'), 'reason.cancelFirst')
  assert.equal(stopFirstReasonKey('running'), 'reason.stopFirst')
  assert.equal(stopFirstReasonKey('stopping'), 'reason.stopping')
  assert.equal(stopFirstReasonKey('stopped'), 'reason.unavailable')
  assert.equal(stateLabelKey('surprise'), 'state.stopped')
})

test('only running rows count toward the sidebar number', () => {
  assert.equal(runningCount([
    runningProfile(),
    stoppedProfile(),
    profileWith({ kind: 'starting', startedAt: new Date().toISOString(), source: 'panel' }),
    runningProfile(),
  ]), 2)
  assert.equal(runningCount([]), 0)
  assert.equal(runningCount(undefined), 0)
})

test('errorMessage keeps only the user-facing message', () => {
  assert.equal(errorMessage(new Error('端口已被占用')), '端口已被占用')
  assert.equal(errorMessage({ message: '登录地址不可用' }), '登录地址不可用')
  assert.equal(errorMessage(null), '')
})

function fakeDocument(execResult) {
  const calls = { created: [], appended: [], removed: 0, exec: [], focus: [] }
  const active = { focus() { calls.focus.push('previous') } }
  const document = {
    activeElement: active,
    body: {
      appendChild(node) {
        calls.appended.push(node)
        return node
      },
    },
    createElement(tag) {
      const node = {
        tag,
        value: '',
        style: {},
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value },
        focus() { calls.focus.push('textarea') },
        select() { this.selected = true },
        remove() { calls.removed += 1 },
      }
      calls.created.push(node)
      return node
    },
    execCommand(command) {
      calls.exec.push(command)
      return execResult
    },
  }
  return { document, calls, active }
}

test('copyText sends the exact command through the async clipboard', async () => {
  let written = null
  const ok = await copyText('node run.mjs "notes" --port 3086', {
    navigator: { clipboard: { writeText: async (text) => { written = text } } },
  })
  assert.equal(ok, true)
  assert.equal(written, 'node run.mjs "notes" --port 3086')
})

test('copyText falls back to execCommand and restores the previous focus', async () => {
  const { document, calls } = fakeDocument(true)
  const ok = await copyText('node run.mjs notes', {
    navigator: {
      clipboard: {
        writeText: async () => { throw new Error('denied') },
      },
    },
    document,
  })
  assert.equal(ok, true)
  assert.deepEqual(calls.exec, ['copy'])
  assert.equal(calls.created.length, 1)
  assert.equal(calls.created[0].value, 'node run.mjs notes')
  assert.equal(calls.created[0].attributes.readonly, '')
  assert.equal(calls.created[0].selected, true)
  assert.equal(calls.appended.length, 1)
  assert.equal(calls.removed, 1)
  assert.deepEqual(calls.focus, ['textarea', 'previous'])
})

test('copyText reports false when neither clipboard path works', async () => {
  assert.equal(await copyText('x', {}), false)
  const { document, calls } = fakeDocument(false)
  const ok = await copyText('x', {
    navigator: {
      clipboard: {
        writeText: async () => { throw new Error('denied') },
      },
    },
    document,
  })
  assert.equal(ok, false)
  assert.deepEqual(calls.exec, ['copy'])
  assert.equal(calls.removed, 1)
  assert.deepEqual(calls.focus, ['textarea', 'previous'])
})

test('a stop request waits for the refreshed stopped state before toasting', async () => {
  let kind = 'running'
  const api = {
    list: async () => ({ profiles: [kind === 'running' ? runningProfile() : stoppedProfile()] }),
    stop: async () => { kind = 'stopped' },
    start: async () => {},
    open: async () => ({ url: '' }),
    command: async () => ({ profile: 'notes', port: 3085, command: 'node run.mjs notes' }),
  }
  const store = createStore(api, { toastMs: 5000 })
  try {
    await store.refresh()
    assert.equal(store.getSnapshot().profiles[0].state.kind, 'running')
    await store.stop('notes')
    const snapshot = store.getSnapshot()
    assert.equal(snapshot.profiles[0].state.kind, 'stopped')
    assert.equal(snapshot.toast?.key, 'toast.stopped')
    assert.deepEqual(snapshot.pending, {})
  } finally {
    store.dispose()
  }
})

test('opening hands the URL to window.open without putting it in the store', async () => {
  const opened = []
  const previousWindow = globalThis.window
  globalThis.window = {
    open(...args) {
      opened.push(args)
      return null
    },
  }
  const url = 'http://127.0.0.1:3085/?token=secret-token'
  const api = {
    list: async () => ({ profiles: [runningProfile()] }),
    open: async (name) => {
      assert.equal(name, 'notes')
      return { url }
    },
    start: async () => {},
    stop: async () => {},
    command: async () => ({}),
  }
  const store = createStore(api, { toastMs: 5000 })
  try {
    await store.open('notes')
    assert.deepEqual(opened, [[url, '_blank', 'noreferrer']])
    const snapshot = store.getSnapshot()
    assert.equal(JSON.stringify(snapshot).includes('secret-token'), false)
    assert.equal(snapshot.toast?.key, 'toast.openRequested')
  } finally {
    store.dispose()
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})

test('accessUrl returns the tokenized URL for copying without keeping it in the store', async () => {
  const url = 'http://192.168.1.23:3085/?token=secret-token'
  const api = {
    list: async () => ({ profiles: [runningProfile()] }),
    accessUrl: async (name) => {
      assert.equal(name, 'notes')
      return { url }
    },
    start: async () => {},
    stop: async () => {},
    open: async () => ({ url }),
    command: async () => ({}),
  }
  const store = createStore(api, { toastMs: 5000 })
  try {
    assert.deepEqual(await store.accessUrl('notes'), { url })
    const snapshot = store.getSnapshot()
    assert.equal(JSON.stringify(snapshot).includes('secret-token'), false)
    assert.deepEqual(snapshot.pending, {})
  } finally {
    store.dispose()
  }
})
