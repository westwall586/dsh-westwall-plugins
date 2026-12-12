#!/usr/bin/env node
/**
 * Install, update, remove or report the active-markdown command.
 *
 * Layout beside this script: `cli/` is the command bundle, `install.mjs` is this
 * installer. On POSIX a marked PATH block goes into the user's shell rc file so
 * an interactive terminal resolves the bare name; DSH's own child processes get
 * the directory from the host half instead of the rc file.
 */
import { chmod, cp, lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCE = fileURLToPath(new URL('./cli/', import.meta.url))
const USAGE = 'node install.mjs [install|remove|--status] [--target <目录>] [--rc <文件>]'
const MARKER_BEGIN = '# >>> active-markdown >>>'
const MARKER_END = '# <<< active-markdown <<<'

class InstallError extends Error {}

function defaultTarget() {
  const configured = process.env.DSH_ACTIVE_MARKDOWN_HOME
  return configured === undefined || configured === '' ? join(homedir(), '.dsh-active-markdown') : configured
}

/** @returns {{ command: string, target: string, rc: string | undefined } | { error: string }} */
function parseArgs(argv) {
  let command = null
  let status = false
  let target = null
  let rc = null

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--status') {
      if (status) return { error: '--status 重复' }
      status = true
    } else if (arg === '--target' || arg === '--rc') {
      const value = argv[index + 1]
      if (value === undefined || value === '') return { error: `${arg} 缺少值` }
      if (arg === '--target') {
        if (target !== null) return { error: '--target 重复' }
        target = value
      } else {
        if (rc !== null) return { error: '--rc 重复' }
        rc = value
      }
      index += 1
    } else if (arg.startsWith('-')) {
      return { error: `未知选项：${arg}` }
    } else if (command === null && (arg === 'install' || arg === 'remove')) {
      command = arg
    } else {
      return { error: `未知命令：${arg}` }
    }
  }

  if (status && command !== null) return { error: '--status 不能与其他命令同时使用' }
  return {
    command: status ? 'status' : (command ?? 'install'),
    target: target ?? defaultTarget(),
    rc: rc ?? undefined,
  }
}

async function readPluginVersion(file) {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    return typeof parsed?.plugin === 'string' ? parsed.plugin : null
  } catch {
    return null
  }
}

async function pathExists(path) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function assertReplaceable(target) {
  let info
  try {
    info = await lstat(target)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  if (info.isSymbolicLink()) throw new InstallError(`目标是符号链接，拒绝操作：${target}`)
  if (!info.isDirectory()) throw new InstallError(`目标不是目录，拒绝操作：${target}`)
}

/**
 * The shell rc file whose PATH entry makes the short name work in a terminal.
 * Windows has no single rc file, so it returns undefined and the caller prints
 * the manual step instead of writing the registry.
 * @param explicit - a `--rc` override, used by tests and custom setups.
 * @returns the rc file path, or undefined when there is nowhere safe to write.
 */
function rcFile(explicit) {
  if (explicit !== undefined) return explicit
  if (process.platform === 'win32') return undefined
  const shell = basename(process.env.SHELL ?? '')
  if (shell === 'zsh') return join(homedir(), '.zshrc')
  if (shell === 'bash') return join(homedir(), '.bashrc')
  if (shell === 'fish') return join(homedir(), '.config', 'fish', 'config.fish')
  return undefined
}

function blockFor(rc, target) {
  const line = rc.endsWith('.fish')
    ? `set -gx PATH "${target}/bin" $PATH`
    : `export PATH="${target}/bin:$PATH"`
  return `${MARKER_BEGIN}\n${line}\n${MARKER_END}`
}

async function writeRc(rc, target) {
  let text = ''
  try {
    text = await readFile(rc, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const block = blockFor(rc, target)
  const start = text.indexOf(MARKER_BEGIN)
  if (start !== -1) {
    const end = text.indexOf(MARKER_END, start)
    if (end === -1) throw new InstallError(`标记块不完整：${rc}`)
    const rest = text.slice(end + MARKER_END.length).replace(/^\n/, '')
    text = `${text.slice(0, start)}${block}${rest === '' ? '\n' : `\n${rest}`}`
  } else {
    const separator = text === '' || text.endsWith('\n') ? '' : '\n'
    text = `${text}${separator}${block}\n`
  }
  await mkdir(dirname(rc), { recursive: true })
  await writeFile(rc, text)
}

async function removeRc(rc) {
  let text
  try {
    text = await readFile(rc, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  const start = text.indexOf(MARKER_BEGIN)
  if (start === -1) return
  const end = text.indexOf(MARKER_END, start)
  const rest = (end === -1 ? '' : text.slice(end + MARKER_END.length)).replace(/^\n/, '')
  const head = text.slice(0, start)
  const joined = head === '' || head.endsWith('\n') ? `${head}${rest}` : `${head}\n${rest}`
  await writeFile(rc, joined)
}

async function install(target, rcOption) {
  const source = await stat(SOURCE).catch(() => null)
  if (source === null || !source.isDirectory()) throw new InstallError(`缺少命令源目录：${SOURCE}`)
  const version = await readPluginVersion(join(SOURCE, 'versions.json'))
  if (version === null) throw new InstallError(`源缺少可读的 versions.json：${SOURCE}`)
  await assertReplaceable(target)

  const temp = `${target}.installing-${process.pid}`
  const backup = `${target}.old-${process.pid}`
  let movedAside = false

  try {
    await rm(temp, { recursive: true, force: true })
    await cp(SOURCE, temp, { recursive: true })
    await chmod(join(temp, 'bin', 'active-markdown'), 0o755)
    await rm(backup, { recursive: true, force: true })
    if (await pathExists(target)) {
      await rename(target, backup)
      movedAside = true
    }
    await rename(temp, target)
    movedAside = false
    await rm(backup, { recursive: true, force: true })
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => {})
    if (movedAside) await rename(backup, target).catch(() => {})
    throw error
  }

  console.log(`installed ${version} -> ${target}`)
  await writePathHint(target, rcOption)
}

/** Write the PATH block when the platform has one; otherwise say what to do. */
async function writePathHint(target, rcOption) {
  const rc = rcFile(rcOption)
  if (rc === undefined) {
    if (process.platform === 'win32') console.log(`path: 未自动修改，请把 ${join(target, 'bin')} 加入 PATH`)
    return
  }
  try {
    await writeRc(rc, target)
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s*\n\s*/g, ' ')
    console.error(`[install/warn] 未更新 shell 配置：${message}`)
  }
}

async function remove(target, rcOption) {
  await assertReplaceable(target)
  const rc = rcFile(rcOption)
  if (rc !== undefined) await removeRc(rc)
  await rm(target, { recursive: true, force: true })
  console.log(`removed ${target}`)
}

async function status(target) {
  const installed = await readPluginVersion(join(target, 'versions.json'))
  const bundled = await readPluginVersion(join(SOURCE, 'versions.json'))
  console.log(JSON.stringify({ installed, bundled, target }))
}

const parsed = parseArgs(process.argv.slice(2))
if ('error' in parsed) {
  console.error(`[usage] ${parsed.error}`)
  console.error(USAGE)
  process.exitCode = 1
} else {
  const target = resolve(parsed.target)
  try {
    if (parsed.command === 'status') await status(target)
    else if (parsed.command === 'remove') await remove(target, parsed.rc)
    else await install(target, parsed.rc)
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s*\n\s*/g, ' ')
    console.error(`[install/failed] ${message}`)
    process.exitCode = 1
  }
}
