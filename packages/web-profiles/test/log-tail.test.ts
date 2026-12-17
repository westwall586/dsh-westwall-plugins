import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readTailLines } from '../src/log-tail.ts'

test('log tail returns only the last N lines and tolerates missing files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wp-log-'))
  try {
    const path = join(dir, 'server.log')
    assert.deepEqual(await readTailLines(path), [])
    await writeFile(path, Array.from({ length: 250 }, (_, i) => `line-${i + 1}`).join('\n') + '\n')
    const lines = await readTailLines(path, 200)
    assert.equal(lines.length, 200)
    assert.equal(lines[0], 'line-51')
    assert.equal(lines[199], 'line-250')
    await writeFile(path, '')
    assert.deepEqual(await readTailLines(path), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a huge log is read from the end without loading all of it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wp-log-'))
  try {
    const path = join(dir, 'server.log')
    const lines = Array.from({ length: 5000 }, (_, i) => `${i}: ${'x'.repeat(120)}`)
    await writeFile(path, lines.join('\n') + '\n')
    const tail = await readTailLines(path, 200, 32 * 1024)
    assert.ok(tail.length <= 200)
    assert.ok(tail.length > 0)
    assert.ok((tail[tail.length - 1] as string).startsWith('4999:'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
