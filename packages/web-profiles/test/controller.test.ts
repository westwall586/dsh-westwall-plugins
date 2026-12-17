import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { readConfig } from '../src/config.ts'
import { isPortListening } from '../src/ports.ts'
import { storePaths } from '../src/paths.ts'
import {
  addProfile, cleanupHome, makeController, makeFakeInstall, makeHome, readState, runRecord, waitFor,
  writeLockRecord, writeRunRecord,
} from './helpers.ts'

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true } catch { return false }
}

test('create uses the official Web template, keeps config in sync, edits and deletes', async () => {
  const home = await makeHome()
  try {
    const install = await makeFakeInstall(home)
    const controller = makeController(home, install)
    await addProfile(home, 'web')
    assert.deepEqual((await controller.list()).profiles.map(item => item.name), ['web'])

    const port = await controller.suggestPort()
    await controller.create({ name: 'notes', port, description: '  笔记与摘录  ' })
    const listed = (await controller.list()).profiles
    assert.deepEqual(listed.map(item => item.name), ['web', 'notes'])
    const web = listed[0]!
    assert.equal(web.builtin, true)
    assert.equal(web.actions.remove, false)
    const notes = listed[1]!
    assert.equal(notes.description, '笔记与摘录')
    assert.equal(notes.port, port)
    assert.equal(notes.state.kind, 'stopped')
    assert.equal(notes.actions.lifecycle, 'start')
    assert.equal(notes.actions.copy, true)
    assert.match(notes.profilePath, /[\\/]profiles[\\/]notes$/)

    const manifest = JSON.parse(await readFile(join(home, 'profiles', 'notes', 'package.json'), 'utf8')) as {
      dsh: { profile: { bundles: string[] } }
    }
    assert.deepEqual(manifest.dsh.profile.bundles, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    assert.ok(await exists(join(home, 'profiles', 'notes', 'cordis.patch.yml')))
    assert.equal((await readConfig(storePaths(home).configPath)).profiles.notes?.port, port)

    const again = await controller.suggestPort()
    assert.notEqual(again, port)

    await assert.rejects(controller.create({ name: 'notes', port: 41000, description: '' }), /已存在同名/)
    await assert.rejects(controller.create({ name: 'web', port: 41001, description: '' }), /保留名称/)
    await assert.rejects(controller.create({ name: 'desktop', port: 41001, description: '' }), /保留名称/)
    await assert.rejects(controller.create({ name: 'bad name', port: 41001, description: '' }), /英文名/)
    await assert.rejects(controller.create({ name: 'other', port, description: '' }), /已被 Profile/)
    await assert.rejects(controller.create({ name: 'other', port: 41002, description: 'x'.repeat(81) }), /80/)
    assert.deepEqual((await controller.list()).profiles.map(item => item.name), ['web', 'notes'])
    assert.deepEqual((await readdir(join(home, 'profiles'))).filter(name => name.startsWith('.')), [])

    const newPort = await controller.suggestPort()
    await controller.update({ name: 'notes', port: newPort, description: '新的描述' })
    const updated = (await controller.list()).profiles.find(item => item.name === 'notes')!
    assert.equal(updated.port, newPort)
    assert.equal(updated.description, '新的描述')

    await assert.rejects(controller.remove('web'), /内置/)
    await controller.remove('notes')
    assert.deepEqual((await controller.list()).profiles.map(item => item.name), ['web'])
    assert.equal(await exists(join(home, 'profiles', 'notes')), false)
    assert.equal((await readConfig(storePaths(home).configPath)).profiles.notes, undefined)
  } finally {
    await cleanupHome(home)
  }
})

test('a created profile starts a detached Runner; stop clears its URL and lock', async () => {
  const home = await makeHome()
  let controller: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    controller = makeController(home, install, { env: { ...process.env, FAKE_DSH_TOKEN: 'super-secret-token' } })
    const before = (await controller.list()).profiles[0]!
    assert.equal(before.state.kind, 'stopped')
    const port = before.port

    await controller.start('demo')
    const running = await waitFor(async () => {
      const view = (await controller!.list()).profiles[0]!
      return view.state.kind === 'running' ? view : undefined
    }, 6000)
    assert.equal(running.builtin, false)
    assert.equal(running.actions.lifecycle, 'stop')
    assert.equal(running.actions.open, true)
    assert.equal(running.actions.copy, false)
    assert.equal(running.actions.remove, false)
    if (running.state.kind !== 'running') throw new Error('expected running')
    assert.ok(running.state.pid > 0)
    assert.equal(running.state.openable, true)

    const state = await readState(home, 'demo')
    assert.equal(state.phase, 'running')
    assert.equal(state.port, port)
    assert.equal('token' in state, false)
    const launchUrl = await readFile(storePaths(home).launchUrlPath('demo'), 'utf8')
    assert.match(launchUrl, new RegExp(`^http://127\\.0\\.0\\.1:${port}/\\?token=super-secret-token$`))
    assert.equal((await stat(storePaths(home).launchUrlPath('demo'))).mode & 0o777, 0o600)
    assert.equal((await stat(storePaths(home).statePath('demo'))).mode & 0o777, 0o600)
    assert.equal((await stat(storePaths(home).runDir('demo'))).mode & 0o777, 0o700)
    assert.equal(JSON.stringify(await controller.list()).includes('super-secret-token'), false)

    const logs = await controller.logs('demo')
    assert.ok(logs.lines.some(line => line.includes('dsh web:')))
    assert.ok(logs.lines.some(line => line.includes('token=••••')))
    assert.equal(logs.lines.join('\n').includes('super-secret-token'), false)

    const opened = await controller.open('demo')
    assert.equal(opened.url, launchUrl)
    const response = await fetch(opened.url)
    assert.equal(response.status, 200)
    await response.text()

    await assert.rejects(controller.start('demo'), /正在运行/)
    await assert.rejects(controller.command('demo'), /当前状态不能复制/)
    await assert.rejects(controller.remove('demo'), /正在使用中/)
    const secondHost = makeController(home, install)
    await assert.rejects(secondHost.start('demo'), /正在运行/)

    await controller.stop('demo')
    await waitFor(async () => {
      const view = (await controller!.list()).profiles[0]!
      return view.state.kind === 'stopped' ? view : undefined
    }, 6000)
    assert.equal(await isPortListening(port), false)
    assert.equal(await exists(storePaths(home).launchUrlPath('demo')), false)
    assert.equal(await exists(storePaths(home).lockPath('demo')), false)
    const ended = await readState(home, 'demo')
    assert.equal(ended.phase, 'stopped')
    assert.equal(ended.lastError, null)
    assert.equal(typeof ended.endedAt, 'string')
    await assert.rejects(controller.open('demo'), /尚未运行/)

    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'running', 6000)
    const newState = await readState(home, 'demo')
    assert.notEqual(newState.runId, state.runId)
    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'stopped', 6000)
  } finally {
    if (controller !== undefined) {
      try { await controller.stop('demo') } catch {}
    }
    await cleanupHome(home)
  }
})

test('a fresh controller adopts a live Runner after its Host restarts', async () => {
  const home = await makeHome()
  let first: ReturnType<typeof makeController> | undefined
  let second: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    first = makeController(home, install)
    await first.list()
    await first.start('demo')
    await waitFor(async () => (await first!.list()).profiles[0]!.state.kind === 'running', 6000)

    second = makeController(home, install)
    const adopted = await waitFor(async () => {
      const view = (await second!.list()).profiles[0]!
      return view.state.kind === 'running' ? view : undefined
    }, 1000)
    assert.equal(adopted.state.kind, 'running')
    const opened = await second.open('demo')
    assert.match(opened.url, /^http:\/\/127\.0\.0\.1:\d+\/\?token=/)
    await second.stop('demo')
    await waitFor(async () => (await second!.list()).profiles[0]!.state.kind === 'stopped', 6000)
    const seenByFirst = await first.list()
    assert.equal(seenByFirst.profiles[0]!.state.kind, 'stopped')
  } finally {
    if (second !== undefined) { try { await second.stop('demo') } catch {} }
    if (first !== undefined) { try { await first.stop('demo') } catch {} }
    await cleanupHome(home)
  }
})

test('a crash and a bad launch URL both surface as an abnormal state with a reason', async () => {
  for (const [mode, reason] of [['crash', /退出码 42/], ['bad-port', /端口与配置不一致/], ['no-token', /缺少 token/]] as const) {
    const home = await makeHome()
    try {
      const install = await makeFakeInstall(home)
      await addProfile(home, 'demo')
      const controller = makeController(home, install, { env: { ...process.env, FAKE_DSH_MODE: mode } })
      await controller.list()
      try { await controller.start('demo') } catch (error) {
        assert.match((error as Error).message, /启动|退出/)
      }
      const failed = await waitFor(async () => {
        const view = (await controller.list()).profiles[0]!
        return view.state.kind === 'error' ? view : undefined
      }, 6000)
      if (failed.state.kind !== 'error') throw new Error('expected error')
      assert.match(failed.state.reason, reason, mode)
      assert.equal(failed.actions.lifecycle, 'retry')
      assert.equal(failed.actions.copy, true)
      assert.equal(failed.actions.edit, true)
      assert.equal(failed.actions.remove, true)
      assert.equal(await exists(storePaths(home).launchUrlPath('demo')), false)
      assert.equal(await exists(storePaths(home).lockPath('demo')), false)
      const record = await readState(home, 'demo')
      assert.equal(record.phase, 'failed')
      assert.equal(typeof record.lastError, 'string')
    } finally {
      await cleanupHome(home)
    }
  }
})

test('an occupied port is shown as unmanaged and refuses to start', async () => {
  const home = await makeHome()
  const server = createServer()
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    const controller = makeController(home, install)
    const port = (await controller.list()).profiles[0]!.port
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', resolve)
    })
    const blocked = (await controller.list()).profiles[0]!
    assert.equal(blocked.state.kind, 'stopped')
    assert.equal(blocked.state.kind === 'stopped' && blocked.state.portOccupied, true)
    assert.equal(blocked.actions.lifecycle, 'start')
    await assert.rejects(controller.start('demo'), /已被占用/)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await cleanupHome(home)
  }
})

test('an old heartbeat gets one grace cycle, then reports the port truthfully', async () => {
  const home = await makeHome()
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    let now = Date.parse('2026-12-17T01:00:00.000Z')
    let occupied = true
    const controller = makeController(home, install, {
      now: () => now, isPortListening: async () => occupied, isPortBindable: async () => true,
    })
    const port = (await controller.list()).profiles[0]!.port
    const paths = storePaths(home)
    await mkdir(paths.runDir('demo'), { recursive: true, mode: 0o700 })
    await writeRunRecord(home, 'demo', runRecord({
      profile: 'demo', port, phase: 'running', runId: 'run-grace', heartbeatAt: new Date(now).toISOString(),
    }))
    await writeLockRecord(home, 'demo', { version: 1, runId: 'run-grace', profile: 'demo', source: 'panel', createdAt: new Date(now).toISOString() })
    await writeFile(paths.launchUrlPath('demo'), `http://127.0.0.1:${port}/?token=live-token`)

    assert.equal((await controller.list()).profiles[0]!.state.kind, 'running')
    now += 7000
    assert.equal((await controller.list()).profiles[0]!.state.kind, 'running')
    now += 2500
    const failed = (await controller.list()).profiles[0]!
    assert.equal(failed.state.kind, 'error')
    assert.equal(failed.state.kind === 'error' && failed.state.reason, '心跳中断，端口仍被占用')

    occupied = false
    const freshHost = makeController(home, install, {
      now: () => now, isPortListening: async () => false, isPortBindable: async () => true,
    })
    const restarted = (await freshHost.list()).profiles[0]!
    assert.equal(restarted.state.kind, 'error')
    assert.equal(restarted.state.kind === 'error' && restarted.state.reason, '进程已退出，心跳中断')
  } finally {
    await cleanupHome(home)
  }
})

test('a corrupt state file is an error that a retry can replace; a missing lock is reported separately', async () => {
  const home = await makeHome()
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    const controller = makeController(home, install)
    const port = (await controller.list()).profiles[0]!.port
    const paths = storePaths(home)
    await mkdir(paths.runDir('demo'), { recursive: true, mode: 0o700 })
    await writeFile(paths.statePath('demo'), '{ broken')
    const broken = (await controller.list()).profiles[0]!
    assert.equal(broken.state.kind, 'error')
    assert.equal(broken.state.kind === 'error' && broken.state.reason, '运行状态文件损坏')
    assert.equal(broken.actions.logs, true)
    assert.equal(broken.actions.lifecycle, 'retry')

    await controller.start('demo')
    await waitFor(async () => (await controller.list()).profiles[0]!.state.kind === 'running', 6000)
    assert.equal(await isPortListening(port), true)

    await controller.stop('demo')
    await waitFor(async () => (await controller.list()).profiles[0]!.state.kind === 'stopped', 6000)
    await writeRunRecord(home, 'demo', runRecord({
      profile: 'demo', port, phase: 'running', runId: 'orphan', heartbeatAt: new Date().toISOString(),
    }))
    const noLock = (await controller.list()).profiles[0]!
    assert.equal(noLock.state.kind, 'error')
    assert.equal(noLock.state.kind === 'error' && noLock.state.reason, '运行状态与锁不一致')
  } finally {
    await cleanupHome(home)
  }
})

test('the copied command runs in the foreground, contains no token, and Ctrl+C stops it', async () => {
  const home = await makeHome()
  let shell: ReturnType<typeof spawn> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    const controller = makeController(home, install)
    await controller.list()
    const view = await controller.command('demo')
    assert.equal(view.profile, 'demo')
    assert.equal(view.command.includes('token='), false)
    assert.equal(view.command.includes('super-secret-token'), false)
    assert.ok(view.command.includes('--profile'))
    assert.ok(view.command.includes('--port'))
    assert.ok(view.command.includes('--source'))

    shell = spawn('sh', ['-c', view.command], {
      cwd: home, env: { ...process.env, FAKE_DSH_TOKEN: 'super-secret-token', FAKE_DSH_MODE: 'ok' },
      stdio: 'ignore', detached: true,
    })
    const running = await waitFor(async () => {
      const next = (await controller.list()).profiles[0]!
      return next.state.kind === 'running' ? next : undefined
    }, 6000)
    if (running.state.kind !== 'running') throw new Error('expected running')
    assert.equal(running.state.source, 'command')

    await assert.rejects(controller.command('demo'), /当前状态不能复制/)
    await assert.rejects(controller.start('demo'), /正在运行/)

    process.kill(-(shell.pid as number), 'SIGINT')
    await waitFor(async () => (await controller.list()).profiles[0]!.state.kind === 'stopped', 6000)
    assert.equal(await exists(storePaths(home).lockPath('demo')), false)
    assert.equal(await exists(storePaths(home).launchUrlPath('demo')), false)
  } finally {
    if (shell?.pid !== undefined) {
      try { process.kill(-shell.pid, 'SIGKILL') } catch {}
    }
    await cleanupHome(home)
  }
})
