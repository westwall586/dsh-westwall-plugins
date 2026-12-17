import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readConfig, writeConfig, type ConsoleConfig } from '../src/config.ts'
import { storePaths } from '../src/paths.ts'

test('missing config reads empty and a written config round-trips privately', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wp-config-'))
  try {
    const paths = storePaths(home)
    assert.deepEqual(await readConfig(paths.configPath), { version: 1, profiles: {} })
    const config: ConsoleConfig = {
      version: 1,
      profiles: {
        web: { port: 3080, description: '默认' },
        notes: {
          port: 3085, description: '', host: '192.168.1.23',
          dshHome: '/srv/dsh-homes/notes', definitionFrom: 'web',
        },
      },
    }
    await writeConfig(paths.configPath, config)
    assert.deepEqual(await readConfig(paths.configPath), config)
    assert.equal((await stat(paths.configPath)).mode & 0o777, 0o600)
    assert.equal((await stat(paths.configDir)).mode & 0o777, 0o700)
    assert.ok((await readFile(paths.configPath, 'utf8')).endsWith('\n'))
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('malformed config is an explicit boundary error and invalid entries are ignored', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wp-config-'))
  try {
    const paths = storePaths(home)
    await mkdir(paths.configDir, { recursive: true })
    await writeFile(paths.configPath, '{ not json')
    await assert.rejects(readConfig(paths.configPath), /配置已损坏/)
    await writeFile(paths.configPath, JSON.stringify({
      version: 1,
      profiles: {
        ok: { port: 3080, description: 'x', host: '192.168.1.23' },
        bad: { port: 80 },
        odd: 'x',
        loop: { port: 3086, description: '', host: '127.0.0.1' },
        wildcard: { port: 3087, description: '', host: '0.0.0.0' },
        hyphen: { port: 3088, description: '', host: 'localhost' },
        relhome: { port: 3089, description: '', dshHome: 'relative/path' },
        defonly: { port: 3090, description: '', definitionFrom: 'web' },
        oracle: { port: 3091, description: '', dshHome: '/srv/oracle', definitionFrom: 'desktop' },
      },
    }))
    const config = await readConfig(paths.configPath)
    assert.deepEqual(Object.keys(config.profiles), ['ok', 'loop', 'wildcard', 'hyphen', 'relhome', 'defonly', 'oracle'])
    assert.equal(config.profiles.ok?.description, 'x')
    assert.equal(config.profiles.ok?.host, '192.168.1.23')
    assert.equal('host' in config.profiles.loop!, false)
    assert.equal('host' in config.profiles.wildcard!, false)
    assert.equal('host' in config.profiles.hyphen!, false)
    assert.equal('dshHome' in config.profiles.relhome!, false)
    assert.equal('definitionFrom' in config.profiles.defonly!, false)
    assert.equal(config.profiles.oracle?.dshHome, '/srv/oracle')
    assert.equal('definitionFrom' in config.profiles.oracle!, false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
