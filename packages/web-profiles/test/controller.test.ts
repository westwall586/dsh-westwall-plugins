import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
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

const FAKE_LAN_HOST = '192.0.2.23'

async function makeDataHomeRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'wp-data-homes-'))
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
    assert.equal(web.host, '127.0.0.1')
    assert.equal(web.hostAvailable, true)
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
    assert.ok(view.command.includes('--host'))
    assert.ok(view.command.includes('127.0.0.1'))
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

test('a profile can listen on one local IPv4 address and expose the tokenized access URL', async () => {
  const home = await makeHome()
  let controller: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    let addressesAvailable = true
    const listAddresses = () => (addressesAvailable ? [{ address: FAKE_LAN_HOST, interface: 'en0' }] : [])
    const listenedHosts = new Set<string>()
    controller = makeController(home, install, {
      env: { ...process.env, FAKE_DSH_TOKEN: 'lan-secret-token' },
      listAddresses,
      isPortListening: async (port, host) => {
        listenedHosts.add(host)
        return isPortListening(port, host === FAKE_LAN_HOST ? '127.0.0.1' : host)
      },
      isPortBindable: async () => true,
    })
    const port = (await controller.list()).profiles[0]!.port
    assert.deepEqual(await controller.localAddresses(), { addresses: listAddresses() })

    await controller.update({ name: 'demo', port, description: '局域网', host: FAKE_LAN_HOST })
    const updated = (await controller.list()).profiles[0]!
    assert.equal(updated.host, FAKE_LAN_HOST)
    assert.equal(updated.hostAvailable, true)
    assert.equal(updated.state.kind, 'stopped')

    await controller.start('demo')
    const running = await waitFor(async () => {
      const view = (await controller!.list()).profiles[0]!
      return view.state.kind === 'running' ? view : undefined
    }, 6000)
    assert.equal(running.state.kind === 'running' && running.state.openable, true)
    assert.ok(listenedHosts.has(FAKE_LAN_HOST))

    const state = await readState(home, 'demo')
    assert.equal(state.host, FAKE_LAN_HOST)
    const launchUrl = `http://${FAKE_LAN_HOST}:${port}/?token=lan-secret-token`
    assert.equal(await readFile(storePaths(home).launchUrlPath('demo'), 'utf8'), launchUrl)
    assert.equal(JSON.stringify(await controller.list()).includes('lan-secret-token'), false)
    assert.equal((await controller.open('demo')).url, launchUrl)
    assert.equal((await controller.accessUrl('demo')).url, launchUrl)
    assert.equal((await controller.logs('demo')).lines.join('\n').includes('lan-secret-token'), false)

    addressesAvailable = false
    const lost = (await controller.list()).profiles[0]!
    assert.equal(lost.hostAvailable, false)
    assert.equal(lost.state.kind, 'running')
    assert.equal(lost.state.kind === 'running' && lost.state.openable, false)
    assert.match(lost.state.kind === 'running' ? (lost.state.urlProblem ?? '') : '', /监听地址已不在本机/)
    assert.equal(lost.actions.lifecycle, 'stop')
    assert.equal(lost.actions.open, false)

    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'stopped', 6000)
    await assert.rejects(controller.accessUrl('demo'), /尚未运行/)
    assert.equal(await exists(storePaths(home).launchUrlPath('demo')), false)
  } finally {
    if (controller !== undefined) { try { await controller.stop('demo') } catch {} }
    await cleanupHome(home)
  }
})

test('a listen address must be local now, is saved without a loopback override, and can be reverted', async () => {
  const home = await makeHome()
  try {
    const install = await makeFakeInstall(home)
    const listAddresses = () => [{ address: FAKE_LAN_HOST, interface: 'en0' }]
    const controller = makeController(home, install, {
      listAddresses,
      isPortListening: async () => false,
      isPortBindable: async () => true,
    })
    await controller.list()
    const port = await controller.suggestPort()
    await controller.create({ name: 'demo', port, description: '', host: FAKE_LAN_HOST })
    assert.equal((await readConfig(storePaths(home).configPath)).profiles.demo?.host, FAKE_LAN_HOST)
    assert.equal((await controller.list()).profiles[0]!.host, FAKE_LAN_HOST)

    await assert.rejects(controller.create({ name: 'other', port: port + 1, host: '192.0.2.24' }), /不在本机/)
    await assert.rejects(controller.update({ name: 'demo', port, host: '192.0.2.24' }), /不在本机/)
    await assert.rejects(controller.update({ name: 'demo', port, host: '0.0.0.0' }), /通配地址/)
    await assert.rejects(controller.update({ name: 'demo', port, host: 'localhost' }), /IPv4/)

    const withoutHost = makeController(home, install, {
      listAddresses: () => [],
      isPortListening: async () => false,
      isPortBindable: async () => true,
    })
    const gone = (await withoutHost.list()).profiles[0]!
    assert.equal(gone.host, FAKE_LAN_HOST)
    assert.equal(gone.hostAvailable, false)
    await assert.rejects(withoutHost.start('demo'), /监听地址 192\.0\.2\.23 不在本机/)
    await assert.rejects(withoutHost.command('demo'), /不在本机/)

    await withoutHost.update({ name: 'demo', port, host: '127.0.0.1' })
    const back = (await withoutHost.list()).profiles[0]!
    assert.equal(back.host, '127.0.0.1')
    assert.equal(back.hostAvailable, true)
    assert.equal('host' in (await readConfig(storePaths(home).configPath)).profiles.demo!, false)
  } finally {
    await cleanupHome(home)
  }
})

test('an isolated DSH_HOME is seeded from the chosen Web profile and used by the child', async () => {
  const home = await makeHome()
  const dataRoot = await makeDataHomeRoot()
  let controller: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'web')
    await addProfile(home, 'demo')
    const sourceDir = join(home, 'profiles', 'web')
    await writeFile(join(sourceDir, 'seed-marker.txt'), 'from-web')
    const report = join(home, 'child-report.json')
    const dataHome = join(dataRoot, '.dsh-demo')
    controller = makeController(home, install, {
      dataHomeRoot: dataRoot,
      env: { ...process.env, FAKE_DSH_REPORT: report },
    })
    const before = (await controller.list()).profiles.find(item => item.name === 'demo')!
    assert.equal(before.dshHome, null)

    await controller.update({
      name: 'demo', port: before.port, description: before.description,
      dshHome: { mode: 'isolated', definitionFrom: 'web' },
    })
    const isolated = (await controller.list()).profiles.find(item => item.name === 'demo')!
    assert.deepEqual(isolated.dshHome, { path: dataHome, displayPath: dataHome, definitionFrom: 'web' })
    assert.equal(await exists(join(dataHome, 'profiles', 'demo')), false)
    assert.equal(await exists(join(dataHome, 'sessions')), false)

    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'demo')!.state.kind === 'running', 6000)
    assert.equal(await readFile(join(dataHome, 'profiles', 'demo', 'seed-marker.txt'), 'utf8'), 'from-web')
    assert.equal(await exists(join(dataHome, 'profiles', 'demo', 'cordis.patch.yml')), true)
    const firstReport = JSON.parse(await readFile(report, 'utf8')) as { dshHome: string; cwd: string }
    assert.equal(firstReport.dshHome, dataHome)
    assert.equal(await realpath(firstReport.cwd), await realpath(dataHome))
    assert.equal((await readState(home, 'demo')).dshHome, dataHome)
    assert.equal(await exists(join(dataHome, 'sessions')), false)

    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'demo')!.state.kind === 'stopped', 6000)
    await writeFile(join(dataHome, 'profiles', 'demo', 'keep.txt'), 'kept')
    await writeFile(join(sourceDir, 'late.txt'), 'late')
    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'demo')!.state.kind === 'running', 6000)
    assert.equal(await readFile(join(dataHome, 'profiles', 'demo', 'keep.txt'), 'utf8'), 'kept')
    assert.equal(await exists(join(dataHome, 'profiles', 'demo', 'late.txt')), false)

    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'demo')!.state.kind === 'stopped', 6000)
    await controller.update({ name: 'demo', port: before.port, description: before.description, dshHome: { mode: 'shared' } })
    const shared = (await controller.list()).profiles.find(item => item.name === 'demo')!
    assert.equal(shared.dshHome, null)
    assert.equal(await exists(dataHome), true)
    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'demo')!.state.kind === 'running', 6000)
    assert.equal(JSON.parse(await readFile(report, 'utf8')).dshHome, home)
    await controller.stop('demo')
  } finally {
    if (controller !== undefined) { try { await controller.stop('demo') } catch {} }
    await cleanupHome(home)
    await rm(dataRoot, { recursive: true, force: true })
  }
})

test('creating an isolated profile without a source seeds the official Web template', async () => {
  const home = await makeHome()
  const dataRoot = await makeDataHomeRoot()
  let controller: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    controller = makeController(home, install, { dataHomeRoot: dataRoot })
    await controller.list()
    const port = await controller.suggestPort()
    const dataHome = join(dataRoot, '.dsh-fresh')
    await controller.create({ name: 'fresh', port, description: '', dshHome: { mode: 'isolated' } })
    const created = (await controller.list()).profiles.find(item => item.name === 'fresh')!
    assert.deepEqual(created.dshHome, { path: dataHome, displayPath: dataHome, definitionFrom: null })

    await controller.start('fresh')
    await waitFor(async () => (await controller!.list()).profiles
      .find(item => item.name === 'fresh')!.state.kind === 'running', 6000)
    const manifest = JSON.parse(await readFile(join(dataHome, 'profiles', 'fresh', 'package.json'), 'utf8')) as {
      dsh: { profile: { bundles: string[] } }
    }
    assert.ok(manifest.dsh.profile.bundles.includes('@deepseek-ai/dsh-web-app'))
    assert.equal(await exists(join(dataHome, 'profiles', 'fresh', 'cordis.patch.yml')), true)
    assert.equal(await exists(join(home, 'profiles', 'fresh', 'package.json')), true)
  } finally {
    if (controller !== undefined) { try { await controller.stop('fresh') } catch {} }
    await cleanupHome(home)
    await rm(dataRoot, { recursive: true, force: true })
  }
})

test('isolated DSH_HOME paths must not overlap the shared home or another profile home', async () => {
  const home = await makeHome()
  const dataRoot = await makeDataHomeRoot()
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    await addProfile(home, 'other')
    const controller = makeController(home, install, {
      dataHomeRoot: dataRoot,
      listAddresses: () => [], isPortListening: async () => false, isPortBindable: async () => true,
    })
    const listed = (await controller.list()).profiles
    const demo = listed.find(item => item.name === 'demo')!
    const other = listed.find(item => item.name === 'other')!
    const base = { name: 'demo', port: demo.port, description: '' }

    await assert.rejects(controller.update({ ...base, dshHome: { mode: 'isolated', path: home } }), /重叠/)
    await assert.rejects(controller.update({ ...base, dshHome: { mode: 'isolated', path: join(home, 'nested') } }), /重叠/)
    await assert.rejects(controller.update({ ...base, dshHome: { mode: 'isolated', path: 'relative-home' } }), /绝对路径/)
    await assert.rejects(controller.update({
      ...base, dshHome: { mode: 'isolated', path: join(dataRoot, 'demo'), definitionFrom: 'missing' },
    }), /定义来源/)
    await assert.rejects(controller.update({
      ...base, dshHome: { mode: 'isolated', path: join(dataRoot, 'demo'), definitionFrom: 'desktop' },
    }), /定义来源/)
    assert.equal((await controller.list()).profiles.find(item => item.name === 'demo')!.dshHome, null)

    await controller.update({
      name: 'other', port: other.port, description: '',
      dshHome: { mode: 'isolated', path: join(dataRoot, 'other') },
    })
    await assert.rejects(controller.update({
      ...base, dshHome: { mode: 'isolated', path: join(dataRoot, 'other') },
    }), /独立目录重叠/)
    await assert.rejects(controller.update({
      ...base, dshHome: { mode: 'isolated', path: join(dataRoot, 'other', 'inner') },
    }), /独立目录重叠/)
    await assert.rejects(controller.create({
      name: 'fresh', port: 45999, description: '',
      dshHome: { mode: 'isolated', path: join(dataRoot, 'other') },
    }), /独立目录重叠/)
  } finally {
    await cleanupHome(home)
    await rm(dataRoot, { recursive: true, force: true })
  }
})

test('deleting a profile keeps its isolated DSH_HOME unless deleteDshHome is asked', async () => {
  const home = await makeHome()
  const dataRoot = await makeDataHomeRoot()
  let controller: ReturnType<typeof makeController> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    controller = makeController(home, install, { dataHomeRoot: dataRoot })
    const port = (await controller.list()).profiles[0]!.port
    const dataHome = join(dataRoot, '.dsh-demo')
    await controller.update({ name: 'demo', port, description: '', dshHome: { mode: 'isolated' } })
    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'running', 6000)
    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'stopped', 6000)

    await controller.remove('demo')
    assert.equal(await exists(dataHome), true)
    assert.equal(await exists(join(home, 'profiles', 'demo')), false)
    assert.deepEqual((await controller.list()).profiles, [])

    const nextPort = await controller.suggestPort()
    await controller.create({ name: 'demo', port: nextPort, description: '', dshHome: { mode: 'isolated' } })
    await controller.start('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'running', 6000)
    await controller.stop('demo')
    await waitFor(async () => (await controller!.list()).profiles[0]!.state.kind === 'stopped', 6000)
    await controller.remove('demo', { deleteDshHome: true })
    assert.equal(await exists(dataHome), false)
    assert.equal(await exists(home), true)
  } finally {
    if (controller !== undefined) { try { await controller.stop('demo') } catch {} }
    await cleanupHome(home)
    await rm(dataRoot, { recursive: true, force: true })
  }
})

test('the copied command carries the isolated DSH_HOME and provisions the definition', async () => {
  const home = await makeHome()
  const dataRoot = await makeDataHomeRoot()
  let shell: ReturnType<typeof spawn> | undefined
  try {
    const install = await makeFakeInstall(home)
    await addProfile(home, 'demo')
    const report = join(home, 'child-report.json')
    const dataHome = join(dataRoot, '.dsh-demo')
    const controller = makeController(home, install, {
      dataHomeRoot: dataRoot,
      env: { ...process.env, FAKE_DSH_REPORT: report },
    })
    const port = (await controller.list()).profiles[0]!.port
    await controller.update({ name: 'demo', port, description: '', dshHome: { mode: 'isolated' } })
    const view = await controller.command('demo')
    assert.ok(view.command.includes('--dsh-home'))
    assert.ok(view.command.includes(dataHome))
    assert.equal(view.command.includes('token='), false)
    assert.equal(await exists(join(dataHome, 'profiles', 'demo', 'package.json')), true)

    shell = spawn('sh', ['-c', view.command], {
      cwd: home, env: { ...process.env, FAKE_DSH_REPORT: report }, stdio: 'ignore', detached: true,
    })
    await waitFor(async () => (await controller.list()).profiles[0]!.state.kind === 'running', 6000)
    assert.equal(JSON.parse(await readFile(report, 'utf8')).dshHome, dataHome)
    process.kill(-(shell.pid as number), 'SIGINT')
    await waitFor(async () => (await controller.list()).profiles[0]!.state.kind === 'stopped', 6000)
  } finally {
    if (shell?.pid !== undefined) {
      try { process.kill(-shell.pid, 'SIGKILL') } catch {}
    }
    await cleanupHome(home)
    await rm(dataRoot, { recursive: true, force: true })
  }
})
