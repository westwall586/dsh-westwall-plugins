import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseArgs, UsageError } from '../src/format/cli/args.ts'
import { MAX_BYTES, ReadError, TooLargeError, readTarget } from '../src/format/cli/read.ts'
import { run, type RunDeps } from '../src/format/cli/run.ts'
import { validateErrorsSummary } from '../src/format/cli/report.ts'
import { USAGE_TEXT } from '../src/format/cli/usage.ts'
import { EXTENSIONS } from '../src/format/extensions.ts'
import type { Diagnostic } from '../src/format/validate/types.ts'

const DOCS: Readonly<Record<string, string>> = {
  callout: '# Callout\n',
  mermaid: '# Mermaid\n',
  markmap: '# Markmap\n',
  math: '# Math\n',
}

function deps(overrides: Partial<RunDeps> = {}): RunDeps {
  return {
    version: '0.0.1',
    registry: EXTENSIONS,
    readDoc: id => DOCS[id],
    readTarget: target => `内容:${target}`,
    isStdinTTY: false,
    validate: async () => [],
    ...overrides,
  }
}

const DIAGNOSTICS: readonly Diagnostic[] = [
  { severity: 'warning', code: 'mermaid/unsupported-diagram', line: 2, column: 3, message: '无法校验' },
  { severity: 'error', code: 'mermaid/parse-error', line: 5, column: null, message: 'Expecting B' },
]

test('--version 输出单行版本号', async () => {
  assert.deepEqual(await run(['--version'], deps()), { code: 0, stdout: '0.0.1\n', stderr: '' })
})

test('extensions 索引按注册表顺序输出', async () => {
  const result = await run(['extensions'], deps())
  assert.equal(result.code, 0)
  assert.equal(result.stderr, '')
  assert.equal(
    result.stdout,
    `${EXTENSIONS.map(extension => `${extension.id}\t${extension.title}\t${extension.summary}`).join('\n')}\n`,
  )
})

test('extensions 索引 JSON 只有 id、title 与 summary', async () => {
  const result = await run(['extensions', '--json'], deps())
  assert.equal(result.code, 0)
  assert.deepEqual(JSON.parse(result.stdout), {
    schema: 1,
    extensions: EXTENSIONS.map(extension => ({
      id: extension.id,
      title: extension.title,
      summary: extension.summary,
    })),
  })
})

test('extensions <id> 打印说明原文', async () => {
  const result = await run(['extensions', 'mermaid'], deps())
  assert.deepEqual(result, { code: 0, stdout: '# Mermaid\n', stderr: '' })
})

test('extensions <id> --json 带上 doc 原文', async () => {
  const result = await run(['extensions', 'math', '--json'], deps())
  assert.equal(result.code, 0)
  assert.deepEqual(JSON.parse(result.stdout), {
    schema: 1,
    id: 'math',
    title: 'Math',
    summary: '行内与行间公式',
    doc: '# Math\n',
  })
})

test('未知扩展是 usage，缺失说明文件是 io/read-error', async () => {
  const unknown = await run(['extensions', 'nope'], deps())
  assert.equal(unknown.code, 1)
  assert.equal(unknown.stdout, '')
  assert.equal(unknown.stderr.split('\n')[0], '[usage] 参数错误：未知扩展 nope')

  const missing = await run(['extensions', 'mermaid'], deps({ readDoc: () => undefined }))
  assert.equal(missing.code, 1)
  assert.equal(missing.stdout, '')
  assert.equal(missing.stderr, '[io/read-error] 读取失败：扩展说明文件缺失：mermaid.md，请重新安装\n')
})

test('validate 没有诊断时静默成功', async () => {
  assert.deepEqual(await run(['validate', 'doc.md'], deps()), { code: 0, stdout: '', stderr: '' })
})

test('validate --json 成功时为 ok true 且 diagnostics 为空数组', async () => {
  const result = await run(['validate', 'doc.md', '--json'], deps())
  assert.equal(result.code, 0)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout), { schema: 1, ok: true, diagnostics: [] })
})

test('只有 warning 时打印诊断行并退出 0', async () => {
  const result = await run(['validate', 'doc.md'], deps({ validate: async () => [DIAGNOSTICS[0]] }))
  assert.deepEqual(result, {
    code: 0,
    stdout: '2:3 warning mermaid/unsupported-diagram 无法校验\n',
    stderr: '',
  })
})

test('有 error 时打印全部诊断并追加固定摘要', async () => {
  const result = await run(['validate', 'doc.md'], deps({ validate: async () => [...DIAGNOSTICS] }))
  assert.deepEqual(result, {
    code: 1,
    stdout: '2:3 warning mermaid/unsupported-diagram 无法校验\n5:- error mermaid/parse-error Expecting B\n',
    stderr: `${validateErrorsSummary(1)}\n`,
  })
})

test('validate --json 的字段与 ok', async () => {
  const result = await run(['validate', 'doc.md', '--json'], deps({ validate: async () => [...DIAGNOSTICS] }))
  assert.equal(result.code, 1)
  assert.deepEqual(JSON.parse(result.stdout), {
    schema: 1,
    ok: false,
    diagnostics: [
      { severity: 'warning', code: 'mermaid/unsupported-diagram', line: 2, column: 3, message: '无法校验' },
      { severity: 'error', code: 'mermaid/parse-error', line: 5, column: null, message: 'Expecting B' },
    ],
  })
  assert.equal(result.stderr, `${validateErrorsSummary(1)}\n`)
})

test('validate - 在 TTY 上直接失败且不读标准输入', async () => {
  let read = false
  const result = await run(['validate', '-'], deps({
    isStdinTTY: true,
    readTarget: () => {
      read = true
      return ''
    },
  }))
  assert.equal(result.code, 1)
  assert.equal(read, false)
  assert.equal(result.stderr.split('\n')[0], '[usage] 参数错误：validate - 需要标准输入，但当前是终端')
})

test('validate - 在非 TTY 上把 - 交给读取器', async () => {
  const targets: string[] = []
  const result = await run(['validate', '-'], deps({
    readTarget: target => {
      targets.push(target)
      return '输入'
    },
    validate: async () => [],
  }))
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' })
  assert.deepEqual(targets, ['-'])
})

test('读取与内部失败映射到固定 code', async () => {
  const tooLarge = await run(['validate', 'big.md'], deps({
    readTarget: () => { throw new TooLargeError('3000000 字节超过上限 2097152 字节') },
  }))
  assert.equal(tooLarge.stdout, '')
  assert.equal(tooLarge.stderr, '[target/too-large] 输入过大：3000000 字节超过上限 2097152 字节\n')

  const unreadable = await run(['validate', 'gone.md'], deps({
    readTarget: () => { throw new ReadError('找不到文件 gone.md') },
  }))
  assert.equal(unreadable.stdout, '')
  assert.equal(unreadable.stderr, '[io/read-error] 读取失败：找不到文件 gone.md\n')

  const internal = await run(['validate', 'doc.md'], deps({
    validate: async () => { throw new Error('爆炸\n第二行') },
  }))
  assert.equal(internal.stdout, '')
  assert.equal(internal.stderr, '[internal] 内部错误：爆炸\n')
})

test('用法错误统一输出 [usage] 与固定用法', async () => {
  const cases: { argv: string[], message: string }[] = [
    { argv: [], message: '缺少子命令' },
    { argv: ['unknown'], message: '未知子命令 unknown' },
    { argv: ['--help'], message: '未知子命令 --help' },
    { argv: ['--version', 'x'], message: '--version 不接受其他参数' },
    { argv: ['extensions', 'a', 'b'], message: '操作数至多一个' },
    { argv: ['extensions', '--wat'], message: '未知选项 --wat' },
    { argv: ['extensions', '--json', 'mermaid'], message: '--json 必须跟在操作数之后' },
    { argv: ['validate'], message: 'validate 需要一个文件路径或 -' },
    { argv: ['validate', '--json', 'doc.md'], message: '--json 必须跟在操作数之后' },
    { argv: ['validate', 'doc.md', 'extra'], message: '操作数至多一个' },
  ]
  for (const { argv, message } of cases) {
    const result = await run(argv, deps())
    assert.equal(result.code, 1, argv.join(' '))
    assert.equal(result.stdout, '', argv.join(' '))
    assert.equal(result.stderr.split('\n')[0], `[usage] 参数错误：${message}`, argv.join(' '))
    assert.ok(result.stderr.endsWith(`${USAGE_TEXT}\n`), argv.join(' '))
  }
})

test('parseArgs 只接受契约里的形状', () => {
  assert.deepEqual(parseArgs(['extensions']), { kind: 'extensions', json: false })
  assert.deepEqual(parseArgs(['extensions', 'mermaid', '--json']), { kind: 'extensions', id: 'mermaid', json: true })
  assert.deepEqual(parseArgs(['validate', '-', '--json']), { kind: 'validate', target: '-', json: true })
  assert.deepEqual(parseArgs(['--version']), { kind: 'version' })
  for (const argv of [['--help'], ['extensions', 'a', 'b'], ['validate'], ['--version', 'x']]) {
    assert.throws(() => parseArgs(argv), UsageError, argv.join(' '))
  }
})

test('相同输入产生相同输出，且没有颜色控制符', async () => {
  const first = await run(['validate', 'doc.md'], deps({ validate: async () => [...DIAGNOSTICS] }))
  const second = await run(['validate', 'doc.md'], deps({ validate: async () => [...DIAGNOSTICS] }))
  assert.deepEqual(first, second)
  assert.equal(`${first.stdout}${first.stderr}`.includes('\u001b'), false)
})

test('readTarget 去掉 BOM，CRLF 原样保留', () => {
  assert.equal(readTarget('-', { isStdinTTY: false, readStdin: () => '\uFEFFa\r\nb' }), 'a\r\nb')
})

test('readTarget 拒绝 TTY 与超限输入', () => {
  assert.throws(() => readTarget('-', { isStdinTTY: true }), UsageError)
  assert.throws(
    () => readTarget('-', { isStdinTTY: false, readStdin: () => 'x'.repeat(MAX_BYTES + 1) }),
    TooLargeError,
  )
})

test('readTarget 读取普通文件，拒绝目录与不存在的路径', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-active-markdown-'))
  try {
    const file = join(directory, 'doc.md')
    writeFileSync(file, '\uFEFF# 标题\r\n正文\n')
    assert.equal(readTarget(file, { isStdinTTY: false }), '# 标题\r\n正文\n')
    assert.throws(() => readTarget(directory, { isStdinTTY: false }), ReadError)
    assert.throws(() => readTarget(join(directory, 'missing.md'), { isStdinTTY: false }), ReadError)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

const packageRoot = fileURLToPath(new URL('../', import.meta.url))

interface CliResult {
  status: number | null
  stdout: string
  stderr: string
}

function cli(args: readonly string[]): CliResult {
  const result = spawnSync(process.execPath, ['assets/cli/active-markdown.mjs', ...args], {
    cwd: packageRoot,
    encoding: 'utf8',
  })
  return { status: result.status, stdout: String(result.stdout), stderr: String(result.stderr) }
}

test('构建产物端到端校验正反 fixture', () => {
  const bad = cli(['validate', 'test/fixtures/validate/mermaid/bad.md'])
  assert.equal(bad.status, 1)
  assert.equal(bad.stderr.split('\n')[0], '[validate/errors] 校验失败：1 个 error（报告已在 stdout）')
  assert.equal(
    bad.stdout,
    "5:- error mermaid/parse-error Expecting 'STR', 'MD_STR', 'UNICODE_TEXT', 'EDGE_TEXT', got '1'\n",
  )

  const ok = cli(['validate', 'test/fixtures/validate/mermaid/ok.md'])
  assert.equal(ok.status, 0)
  assert.equal(ok.stdout, '')
  assert.equal(ok.stderr, '')

  const version = cli(['--version'])
  assert.equal(version.status, 0)
  assert.equal(version.stdout, '0.0.1\n')
})

test('构建产物校验 callout 结构诊断', () => {
  const warn = cli(['validate', 'test/fixtures/validate/callout/warn.md'])
  assert.equal(warn.status, 0)
  assert.equal(warn.stderr, '')
  assert.equal(
    warn.stdout,
    '3:3 warning callout/empty-body callout 没有正文，正文应另起一行写 ">"\n'
      + '6:3 warning callout/marker-not-first callout 标记必须在引用块首行，整块按普通引用渲染\n'
      + '11:5 warning callout/not-top-level callout 只支持顶层引用块，这里的标记按普通引用渲染\n',
  )

  const ok = cli(['validate', 'test/fixtures/validate/callout/ok.md'])
  assert.equal(ok.status, 0)
  assert.equal(ok.stdout, '')
  assert.equal(ok.stderr, '')

  const json = cli(['validate', 'test/fixtures/validate/callout/warn.md', '--json'])
  assert.equal(json.status, 0)
  assert.equal(json.stderr, '')
  assert.deepEqual(JSON.parse(json.stdout), {
    schema: 1,
    ok: true,
    diagnostics: [
      { severity: 'warning', code: 'callout/empty-body', line: 3, column: 3, message: 'callout 没有正文，正文应另起一行写 ">"' },
      {
        severity: 'warning',
        code: 'callout/marker-not-first',
        line: 6,
        column: 3,
        message: 'callout 标记必须在引用块首行，整块按普通引用渲染',
      },
      {
        severity: 'warning',
        code: 'callout/not-top-level',
        line: 11,
        column: 5,
        message: 'callout 只支持顶层引用块，这里的标记按普通引用渲染',
      },
    ],
  })
})
