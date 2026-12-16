import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createdAtOf, scanKnowledgeBase, sortNotes } from '../src/scan.ts'

const permissionTests = process.platform !== 'win32'
  && typeof process.getuid === 'function'
  && process.getuid() !== 0

async function withVault(prepare: (root: string) => Promise<void>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-kanban-'))
  try {
    await prepare(root)
    return root
  } catch (error) {
    await rm(root, { recursive: true, force: true })
    throw error
  }
}

test('只收集 wiki 下的 Markdown，标题与元数据正确', async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki', 'opensource'), { recursive: true })
    await mkdir(join(dir, 'wiki', 'practice'), { recursive: true })
    await writeFile(join(dir, 'wiki', 'opensource', 'demo.md'), [
      '---',
      'type: opensource',
      'domains:',
      '  - AI-Agent',
      'aliases:',
      '  - 演示',
      'description: 一篇演示笔记',
      '---',
      '正文',
    ].join('\n'))
    await writeFile(join(dir, 'wiki', 'practice', 'plain.md'), '没有 frontmatter')
    await writeFile(join(dir, 'wiki', 'practice', 'ignored.txt'), '---\ntype: x\n---\n')
    await writeFile(join(dir, 'outside.md'), '---\ntype: outside\n---\n')
  })
  try {
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'ok')
    if (result.status !== 'ok') return
    assert.equal(result.snapshot.scope, 'wiki')
    assert.equal(result.snapshot.total, 2)
    const demo = result.snapshot.notes.find(note => note.id === 'opensource/demo.md')
    assert.ok(demo)
    assert.equal(demo.title, 'demo')
    assert.equal(demo.type, 'opensource')
    assert.deepEqual(demo.domains, ['AI-Agent'])
    assert.deepEqual(demo.aliases, ['演示'])
    assert.equal(demo.description, '一篇演示笔记')
    assert.ok(demo.path.endsWith('opensource/demo.md'))
    assert.ok(demo.createdAt > 0)
    const plain = result.snapshot.notes.find(note => note.id === 'practice/plain.md')
    assert.ok(plain)
    assert.equal(plain.type, '')
    assert.deepEqual(plain.domains, [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('不跟随符号链接', async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki'), { recursive: true })
    await mkdir(join(dir, 'outside'), { recursive: true })
    await writeFile(join(dir, 'outside', 'linked.md'), '---\ntype: topic\n---\n')
    await symlink(join(dir, 'outside', 'linked.md'), join(dir, 'wiki', 'linked.md'))
    await symlink(join(dir, 'outside'), join(dir, 'wiki', 'linked-dir'))
    await writeFile(join(dir, 'wiki', 'real.md'), '---\ntype: topic\n---\n')
  })
  try {
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'ok')
    if (result.status !== 'ok') return
    assert.deepEqual(result.snapshot.notes.map(note => note.id), ['real.md'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('wiki 目录本身是符号链接时不跟随', async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'real-wiki'), { recursive: true })
    await writeFile(join(dir, 'real-wiki', 'note.md'), '---\ntype: topic\n---\n')
    await symlink(join(dir, 'real-wiki'), join(dir, 'wiki'))
  })
  try {
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'missing-wiki')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('未配置与三种读取状态', async () => {
  assert.deepEqual(await scanKnowledgeBase(''), { status: 'unconfigured' })
  const relative = await scanKnowledgeBase('relative/knowledge-base')
  assert.equal(relative.status, 'error')
  if (relative.status !== 'error') return
  assert.equal(relative.code, 'invalid-path')

  const missing = await withVault(async () => {})
  try {
    const result = await scanKnowledgeBase(join(missing, 'does-not-exist'))
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'invalid-path')
  } finally {
    await rm(missing, { recursive: true, force: true })
  }

  const file = await withVault(async (dir) => {
    await writeFile(join(dir, 'not-a-dir'), 'x')
  })
  try {
    const result = await scanKnowledgeBase(join(file, 'not-a-dir'))
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'invalid-path')
  } finally {
    await rm(file, { recursive: true, force: true })
  }

  const noWiki = await withVault(async () => {})
  try {
    const result = await scanKnowledgeBase(noWiki)
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'missing-wiki')
  } finally {
    await rm(noWiki, { recursive: true, force: true })
  }

  const empty = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki'), { recursive: true })
  })
  try {
    const result = await scanKnowledgeBase(empty)
    assert.deepEqual(result.status, 'ok')
    if (result.status !== 'ok') return
    assert.equal(result.snapshot.total, 0)
    assert.deepEqual(result.snapshot.notes, [])
  } finally {
    await rm(empty, { recursive: true, force: true })
  }
})

test('创建时间优先 birthtime，缺失时退回 mtime', () => {
  assert.equal(createdAtOf(1000, 2000), 1000)
  assert.equal(createdAtOf(0, 2000), 2000)
  assert.equal(createdAtOf(Number.NaN, 2000), 2000)
  assert.equal(createdAtOf(0, 0), 0)
})

test('排序按创建时间倒序，再按 id 升序', () => {
  const notes = [
    { id: 'b.md', createdAt: 100 },
    { id: 'a.md', createdAt: 100 },
    { id: 'c.md', createdAt: 300 },
    { id: 'd.md', createdAt: 200 },
  ]
  assert.deepEqual(sortNotes(notes).map(note => note.id), ['c.md', 'd.md', 'a.md', 'b.md'])
  assert.deepEqual(notes.map(note => note.id), ['b.md', 'a.md', 'c.md', 'd.md'])
})

test('不可读的根目录落到 invalid-path', { skip: !permissionTests }, async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki'), { recursive: true })
  })
  try {
    await chmod(root, 0o000)
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'invalid-path')
  } finally {
    await chmod(root, 0o755)
    await rm(root, { recursive: true, force: true })
  }
})

test('不可读的 wiki 目录落到 missing-wiki', { skip: !permissionTests }, async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki'), { recursive: true })
  })
  try {
    await chmod(join(root, 'wiki'), 0o000)
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'error')
    if (result.status !== 'error') return
    assert.equal(result.code, 'missing-wiki')
  } finally {
    await chmod(join(root, 'wiki'), 0o755)
    await rm(root, { recursive: true, force: true })
  }
})

test('单篇文件读取失败时跳过该篇，其余笔记仍返回', { skip: !permissionTests }, async () => {
  const root = await withVault(async (dir) => {
    await mkdir(join(dir, 'wiki'), { recursive: true })
    await writeFile(join(dir, 'wiki', 'good.md'), '---\ntype: topic\n---\n')
    await writeFile(join(dir, 'wiki', 'bad.md'), '---\ntype: topic\n---\n')
  })
  try {
    await chmod(join(root, 'wiki', 'bad.md'), 0o000)
    const result = await scanKnowledgeBase(root)
    assert.equal(result.status, 'ok')
    if (result.status !== 'ok') return
    assert.equal(result.snapshot.total, 1)
    assert.deepEqual(result.snapshot.notes.map(note => note.id), ['good.md'])
  } finally {
    await chmod(join(root, 'wiki', 'bad.md'), 0o600)
    await rm(root, { recursive: true, force: true })
  }
})
