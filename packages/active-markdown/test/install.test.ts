import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = fileURLToPath(new URL('../', import.meta.url))
const installer = join(packageRoot, 'assets/install.mjs')
const cliDir = join(packageRoot, 'assets/cli')
const BUNDLED = JSON.parse(readFileSync(join(cliDir, 'versions.json'), 'utf8')).plugin as string

const TREE = [
  'active-markdown.mjs',
  'bin',
  'bin/active-markdown',
  'extensions',
  'extensions/callout.md',
  'extensions/markmap.md',
  'extensions/math.md',
  'extensions/mermaid.md',
  'mermaid-check.mjs',
  'versions.json',
]

const TREE_FILES = TREE.filter(path => path !== 'bin' && path !== 'extensions')

interface InstallerResult {
  status: number | null
  stdout: string
  stderr: string
}

function runInstaller(args: readonly string[]): InstallerResult {
  const result = spawnSync(process.execPath, [installer, ...args], {
    cwd: packageRoot,
    encoding: 'utf8',
  })
  return { status: result.status, stdout: String(result.stdout), stderr: String(result.stderr) }
}

function statusOf(target: string) {
  const result = runInstaller(['--status', '--target', target])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  return JSON.parse(result.stdout) as { installed: string | null; bundled: string; target: string }
}

async function snapshot(target: string) {
  const files: Record<string, string> = {}
  for (const file of TREE_FILES) files[file] = (await readFile(join(target, file))).toString('base64')
  const mode = (await stat(join(target, 'bin/active-markdown'))).mode & 0o777
  return { files, mode }
}

test('--status 在空目标上报告未安装并给出内置版本', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    assert.deepEqual(statusOf(target), { installed: null, bundled: BUNDLED, target })

    const installed = runInstaller(['install', '--target', target])
    assert.equal(installed.status, 0, installed.stderr)
    assert.deepEqual(statusOf(target), { installed: BUNDLED, bundled: BUNDLED, target })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('install 产出的目录树与源一致且启动器为 755', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    const result = runInstaller(['install', '--target', target])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, `installed ${BUNDLED} -> ${target}\n`)
    assert.equal(result.stderr, '')

    const tree = (await readdir(target, { recursive: true })).map(String).sort()
    assert.deepEqual(tree, TREE)
    for (const file of TREE_FILES) {
      assert.deepEqual(await readFile(join(target, file)), await readFile(join(cliDir, file)), file)
    }
    assert.equal((await stat(join(target, 'bin/active-markdown'))).mode & 0o777, 0o755)
    for (const id of ['callout', 'mermaid', 'markmap', 'math']) {
      assert.ok((await readFile(join(target, 'extensions', `${id}.md`), 'utf8')).length > 0, id)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('重复 install 内容一致且不留临时目录', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    const first = runInstaller(['install', '--target', target])
    assert.equal(first.status, 0, first.stderr)
    const before = await snapshot(target)

    const second = runInstaller(['install', '--target', target])
    assert.equal(second.status, 0, second.stderr)
    assert.equal(second.stdout, first.stdout)
    assert.equal(second.stderr, '')
    assert.deepEqual(await snapshot(target), before)
    assert.deepEqual((await readdir(root)).sort(), ['active-markdown'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('install 整体替换旧版本目标', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    await mkdir(target)
    await writeFile(join(target, 'versions.json'), '{"schema":1,"plugin":"0.0.0"}\n')
    await writeFile(join(target, 'stale.txt'), 'old\n')
    assert.equal(statusOf(target).installed, '0.0.0')

    const result = runInstaller(['install', '--target', target])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(statusOf(target).installed, BUNDLED)
    await assert.rejects(stat(join(target, 'stale.txt')), { code: 'ENOENT' })
    assert.deepEqual((await readdir(root)).sort(), ['active-markdown'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('remove 删除目标且重复 remove 仍成功', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    assert.equal(runInstaller(['install', '--target', target]).status, 0)

    const removed = runInstaller(['remove', '--target', target])
    assert.equal(removed.status, 0, removed.stderr)
    assert.equal(removed.stdout, `removed ${target}\n`)
    assert.equal(removed.stderr, '')
    await assert.rejects(stat(target), { code: 'ENOENT' })

    const again = runInstaller(['remove', '--target', target])
    assert.equal(again.status, 0, again.stderr)
    assert.equal(again.stdout, `removed ${target}\n`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('未知命令以 [usage] 失败', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'active-markdown')
  try {
    const result = runInstaller(['bogus', '--target', target])
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr.split('\n')[0], '[usage] 未知命令：bogus')
    assert.match(result.stderr, /^\[usage\][^\n]*\nnode install\.mjs /)
    await assert.rejects(stat(target), { code: 'ENOENT' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('目标是普通文件时以 [install/failed] 失败', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-active-markdown-install-'))
  const target = join(root, 'not-a-dir')
  try {
    await writeFile(target, 'x\n')
    const result = runInstaller(['install', '--target', target])
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /^\[install\/failed\] [^\n]+\n$/)
    assert.equal((await readFile(target, 'utf8')), 'x\n')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
