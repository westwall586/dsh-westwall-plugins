import test from 'node:test'
import assert from 'node:assert/strict'
import { openTerminalWithCommand } from '../client/src/terminal-open.ts'

function harness(initialState: any) {
  let state = initialState
  const listeners = new Set<() => void>()
  const writes: string[] = []
  const view = {
    state: {
      getSnapshot: (): any => state,
      subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    write: (data: string): void => {
      writes.push(data)
    },
  }
  const tabs: any[] = []
  const sidebarRight = {
    openTabs: { getSnapshot: (): any[] => tabs },
    openTabIn: (): void => {
      tabs.push({ sessionId: 'session-1', tabId: 'tab-1', kind: 'terminal', contentId: 'content-1' })
    },
  }
  const webTerminals = { view: (): typeof view => view }
  return {
    writes,
    open: (command: string): ReturnType<typeof openTerminalWithCommand> =>
      openTerminalWithCommand({ sidebarRight, webTerminals } as any, 'session-1', command),
    set: (patch: any): void => {
      state = { ...state, ...patch }
      for (const listener of [...listeners]) listener()
    },
  }
}

function output(revision: number, data: string) {
  return { revision, frame: { type: 'output' as const, data } }
}

function snapshot(revision: number, screen: string) {
  return { revision, frame: { type: 'snapshot' as const, screen } }
}

test('waits for visible prompt output and the line-editor marker to settle', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({ phase: 'connected', writable: true, render: snapshot(1, '') })
  const pending = h.open('echo hello')

  t.mock.timers.tick(500)
  assert.deepEqual(h.writes, [], 'an empty initial snapshot is not a shell prompt')

  h.set({ render: output(2, '\u001b[?25l') })
  t.mock.timers.tick(500)
  assert.deepEqual(h.writes, [], 'control-only output does not count as visible shell output')

  h.set({ render: output(3, '$ ') })
  t.mock.timers.tick(100)
  assert.deepEqual(h.writes, [], 'without a line-editor marker the fallback still waits')

  h.set({ render: output(4, '\u001b[?20') })
  t.mock.timers.tick(10)
  h.set({ render: output(5, '04h') })
  t.mock.timers.tick(70)
  assert.deepEqual(h.writes, [], 'the prompt marker is still settling')

  h.set({ render: output(6, '\u001b[?2004h') })
  t.mock.timers.tick(70)
  assert.deepEqual(h.writes, [], 'a later output frame resets the settle timer')

  t.mock.timers.tick(10)
  assert.deepEqual(await pending, { ok: true })
  assert.deepEqual(h.writes, ['echo hello'])
})

test('uses the longer fallback when the shell never sends a line-editor marker', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({ phase: 'connected', writable: true, render: snapshot(1, '') })
  const pending = h.open('echo fallback')
  h.set({ render: output(2, '$ ') })

  t.mock.timers.tick(399)
  assert.deepEqual(h.writes, [])
  t.mock.timers.tick(1)
  assert.deepEqual(await pending, { ok: true })
  assert.deepEqual(h.writes, ['echo fallback'])
})

test('writes once after a prompt already present in the first snapshot settles', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({
    phase: 'connected',
    writable: true,
    render: snapshot(1, 'restored\r\n$ \u001b[?2004h'),
  })
  const pending = h.open('echo restored')

  t.mock.timers.tick(79)
  assert.deepEqual(h.writes, [])
  t.mock.timers.tick(1)
  assert.deepEqual(await pending, { ok: true })
  assert.deepEqual(h.writes, ['echo restored'])
})

test('a reconnect does not reuse visible output from the previous terminal state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({
    phase: 'connected',
    writable: true,
    render: snapshot(1, '$ \u001b[?2004h'),
  })
  const pending = h.open('echo reconnect')

  t.mock.timers.tick(10)
  h.set({ phase: 'connecting', writable: false })
  t.mock.timers.tick(10)
  h.set({ phase: 'connected', writable: true, render: snapshot(2, '') })
  t.mock.timers.tick(500)
  assert.deepEqual(h.writes, [], 'old visible output does not make a new empty snapshot ready')

  h.set({ render: output(2, '$ \u001b[?2004h') })
  t.mock.timers.tick(80)
  assert.deepEqual(await pending, { ok: true })
  assert.deepEqual(h.writes, ['echo reconnect'])
})

test('reports a terminal failure while waiting for the prompt', async () => {
  const h = harness({ phase: 'connecting', writable: false })
  const pending = h.open('echo nope')
  h.set({ phase: 'failed', error: 'boom' })
  assert.deepEqual(await pending, { ok: false, problem: 'failed', detail: 'boom' })
  assert.deepEqual(h.writes, [])
})
