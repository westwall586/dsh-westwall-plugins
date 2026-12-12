#!/usr/bin/env node
import { chmod, cp, lstat, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCE = fileURLToPath(new URL('./cli/', import.meta.url))
const USAGE = 'node install.mjs [install|remove|--status] [--target <目录>]'

class InstallError extends Error {}

function defaultTarget() {
  const configured = process.env.DSH_ACTIVE_MARKDOWN_HOME
  return configured === undefined || configured === '' ? join(homedir(), '.dsh-active-markdown') : configured
}

/** @returns {{ command: string, target: string } | { error: string }} */
function parseArgs(argv) {
  let command = null
  let status = false
  let target = null

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--status') {
      if (status) return { error: '--status 重复' }
      status = true
    } else if (arg === '--target') {
      const value = argv[index + 1]
      if (value === undefined || value === '') return { error: '--target 缺少目录' }
      target = value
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
  return { command: status ? 'status' : (command ?? 'install'), target: target ?? defaultTarget() }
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

async function install(target) {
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
}

async function remove(target) {
  await assertReplaceable(target)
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
    else if (parsed.command === 'remove') await remove(target)
    else await install(target)
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s*\n\s*/g, ' ')
    console.error(`[install/failed] ${message}`)
    process.exitCode = 1
  }
}
