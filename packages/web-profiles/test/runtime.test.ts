import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRunnerCommand, childEnvironment, resolveCli } from '../src/runtime.ts'

test('the copied command quotes every argument and survives spaces and apostrophes', async () => {
  const dir = await mkdtemp(join(tmpdir(), "wp runtime's-"))
  try {
    const script = join(dir, 'echo args.mjs')
    await writeFile(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    const home = join(dir, "home with ' quote")
    await mkdir(home, { recursive: true })
    const command = buildRunnerCommand(
      { node: process.execPath, electron: false }, script,
      {
        home, profile: 'notes', port: 3085, host: '192.168.1.23', dshHome: '/tmp/notes-home',
        source: 'command',
        installAnchor: join(dir, 'install package.json'),
      },
    )
    assert.equal(command.includes('token='), false)
    const output = execFileSync('sh', ['-c', command], { encoding: 'utf8' })
    const argv = JSON.parse(output) as string[]
    assert.deepEqual(argv, [
      '--home', home, '--profile', 'notes', '--port', '3085', '--host', '192.168.1.23',
      '--dsh-home', '/tmp/notes-home', '--source', 'command',
      '--install-anchor', join(dir, 'install package.json'),
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('child environment drops Desktop DSH markers but keeps an explicit home', () => {
  const base = { DSH_HOME: '/old', DSH_PRIMARY_RUNTIME: '/x', DSH_DESKTOP_THING: '1', KEEP: 'yes', ELECTRON_RUN_AS_NODE: '1' }
  const plain = childEnvironment(base, '/new', { node: '/node', electron: false, cli: '/cli', installAnchor: '/anchor' })
  assert.equal(plain.DSH_HOME, '/new')
  assert.equal(plain.DSH_PRIMARY_RUNTIME, undefined)
  assert.equal(plain.DSH_DESKTOP_THING, undefined)
  assert.equal(plain.KEEP, 'yes')
  assert.equal(plain.ELECTRON_RUN_AS_NODE, undefined)
  const electron = childEnvironment(base, '/new', { node: '/electron', electron: true, cli: '/cli', installAnchor: '/anchor' })
  assert.equal(electron.ELECTRON_RUN_AS_NODE, '1')
})

test('CLI resolution prefers the Desktop host CLI and falls back to the DSH bin', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wp-cli-'))
  try {
    const scope = join(dir, 'node_modules', '@deepseek-ai')
    const dshPackage = join(scope, 'dsh')
    await mkdir(join(dshPackage, 'lib'), { recursive: true })
    await writeFile(join(dshPackage, 'package.json'), '{}')
    await writeFile(join(dshPackage, 'lib', 'bin.js'), '')
    const installAnchor = join(dshPackage, 'package.json')
    assert.equal(resolveCli(installAnchor), join(dshPackage, 'lib', 'bin.js'))
    await mkdir(join(scope, 'dsh-desktop-host', 'lib'), { recursive: true })
    const desktopCli = join(scope, 'dsh-desktop-host', 'lib', 'cli.js')
    await writeFile(desktopCli, '')
    assert.equal(resolveCli(installAnchor), desktopCli)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
