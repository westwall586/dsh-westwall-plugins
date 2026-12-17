import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canonicalizePath, copyProfileDefinition, pathsOverlap } from '../src/dsh-home.ts'

test('path overlap compares whole path segments', () => {
  assert.equal(pathsOverlap('/a/b', '/a/b'), true)
  assert.equal(pathsOverlap('/a/b', '/a/b/c'), true)
  assert.equal(pathsOverlap('/a/b/c', '/a/b'), true)
  assert.equal(pathsOverlap('/a/b', '/a/bc'), false)
  assert.equal(pathsOverlap('/a/b', '/a/c'), false)
})

test('canonicalizePath resolves the deepest existing ancestor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wp-iso-'))
  try {
    const real = await realpath(root)
    const link = join(root, 'link')
    await symlink(root, link)
    assert.equal(await canonicalizePath(join(link, 'missing', 'leaf')), join(real, 'missing', 'leaf'))
    assert.equal(await canonicalizePath(link), real)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('copyProfileDefinition copies files and mode, re-roots internal links and resolves external links', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wp-copy-'))
  try {
    const source = join(root, 'source')
    const target = join(root, 'target')
    const external = join(root, 'external')
    await mkdir(join(source, 'node_modules', '.bin'), { recursive: true })
    await mkdir(external, { recursive: true })
    await writeFile(join(source, 'package.json'), '{"name":"x"}')
    await writeFile(join(source, 'node_modules', 'tool.js'), '#!/usr/bin/env node\n', { mode: 0o755 })
    await writeFile(join(external, 'plugin.js'), 'export default 1')
    await symlink('../tool.js', join(source, 'node_modules', '.bin', 'tool'))
    await symlink(join(source, 'package.json'), join(source, 'abs-internal.json'))
    await symlink(join(external, 'plugin.js'), join(source, 'node_modules', 'external-plugin.js'))
    await symlink('../../../../Developer/DSH/gone', join(source, 'node_modules', 'gone'))

    await copyProfileDefinition(source, target)

    assert.equal(await readFile(join(target, 'package.json'), 'utf8'), '{"name":"x"}')
    assert.equal((await statMode(join(target, 'node_modules', 'tool.js'))) & 0o111, 0o111)
    const internal = join(target, 'node_modules', '.bin', 'tool')
    assert.equal(await realpath(internal), join(await realpath(target), 'node_modules', 'tool.js'))
    assert.equal(await readlink(join(target, 'abs-internal.json')), 'package.json')
    const externalLink = join(target, 'node_modules', 'external-plugin.js')
    assert.equal(await realpath(externalLink), join(await realpath(external), 'plugin.js'))
    const broken = join(target, 'node_modules', 'gone')
    assert.equal((await readlink(broken)).startsWith('/') || (await readlink(broken)).startsWith('..'), true)
    assert.equal(await readFile(await realpath(externalLink), 'utf8'), 'export default 1')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

async function statMode(path: string): Promise<number> {
  const { lstat } = await import('node:fs/promises')
  return (await lstat(path)).mode
}
