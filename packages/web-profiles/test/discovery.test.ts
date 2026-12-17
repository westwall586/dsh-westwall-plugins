import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initProfile } from '@deepseek-ai/dsh-app-boot'
import { builtinWebNames, discoverWebProfiles, listExistingProfileNames, reservedProfileNames } from '../src/discovery.ts'

test('only Web profiles are listed; builtin web leads and the rest sort by name', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wp-discovery-'))
  try {
    const profiles = join(home, 'profiles')
    await mkdir(profiles, { recursive: true })
    initProfile(join(profiles, 'web'), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    initProfile(join(profiles, 'zeta'), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    initProfile(join(profiles, 'alpha'), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    initProfile(join(profiles, 'desktop'), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    initProfile(join(profiles, 'headless'), ['@deepseek-ai/dsh-base'])
    await mkdir(join(profiles, 'broken'))
    await writeFile(join(profiles, 'broken', 'package.json'), '{ nope')
    await mkdir(join(profiles, '.hidden'))
    await writeFile(join(profiles, '.hidden', 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app'] } } }))

    const found = await discoverWebProfiles(profiles)
    assert.deepEqual(found.map(item => [item.name, item.builtin]), [['web', true], ['alpha', false], ['zeta', false]])
    assert.deepEqual((await listExistingProfileNames(profiles)).filter(name => ['desktop', 'headless', 'broken'].includes(name)).sort(), ['broken', 'desktop', 'headless'])
    assert.equal(builtinWebNames().has('web'), true)
    assert.equal(builtinWebNames().has('desktop'), false)
    assert.equal(reservedProfileNames().has('desktop'), true)
    assert.equal(reservedProfileNames().has('headless'), true)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('missing profiles directory is an empty list, not an error', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wp-discovery-'))
  try {
    assert.deepEqual(await discoverWebProfiles(join(home, 'profiles')), [])
    assert.deepEqual(await listExistingProfileNames(join(home, 'profiles')), [])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
