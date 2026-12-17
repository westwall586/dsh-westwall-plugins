import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { RunSource } from './contract.ts'

/** How the real DSH process is reached from this installation. */
export interface LaunchRuntime {
  /** Executable that runs JavaScript. Electron needs ELECTRON_RUN_AS_NODE=1. */
  readonly node: string
  readonly electron: boolean
  readonly cli: string
  readonly installAnchor: string
}

export interface RuntimeOptions {
  installAnchor: string
  execPath?: string
  electron?: boolean
}

/** Locate the CLI that belongs to the running DSH installation. */
export function resolveCli(installAnchor: string): string {
  const packageDir = dirname(installAnchor)
  const scopeDir = dirname(packageDir)
  const desktopCli = resolve(scopeDir, 'dsh-desktop-host', 'lib', 'cli.js')
  if (existsSync(desktopCli)) return desktopCli
  const bin = resolve(packageDir, 'lib', 'bin.js')
  if (existsSync(bin)) return bin
  throw new Error('找不到当前 DSH 安装的 CLI 入口')
}

export function resolveLaunchRuntime(options: RuntimeOptions): LaunchRuntime {
  const installAnchor = options.installAnchor
  if (typeof installAnchor !== 'string' || installAnchor === '') throw new Error('缺少 DSH 安装位置')
  return {
    node: options.execPath ?? process.execPath,
    electron: options.electron ?? (process.versions.electron !== undefined || process.env.ELECTRON_RUN_AS_NODE === '1'),
    cli: resolveCli(installAnchor),
    installAnchor,
  }
}

export interface RunnerParams {
  home: string
  profile: string
  port: number
  /** IPv4 listen address passed to the Web host's `--host` flag. */
  host: string
  /** DSH_HOME for the DSH child process; the shared home when isolation is off. */
  dshHome: string
  source: RunSource
  installAnchor: string
  runId?: string
}

export function runnerFlags(params: RunnerParams): string[] {
  const flags = [
    '--home', params.home,
    '--profile', params.profile,
    '--port', String(params.port),
    '--host', params.host,
    '--dsh-home', params.dshHome,
    '--source', params.source,
    '--install-anchor', params.installAnchor,
  ]
  if (params.runId !== undefined) flags.push('--run-id', params.runId)
  return flags
}

/** Environment for a Runner and its DSH child. Desktop markers are removed; DSH_HOME is explicit. */
export function childEnvironment(base: NodeJS.ProcessEnv, home: string, runtime: LaunchRuntime): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base }
  for (const key of Object.keys(env)) {
    if (key.startsWith('DSH_') && key !== 'DSH_HOME') delete env[key]
  }
  env.DSH_HOME = home
  if (runtime.electron) env.ELECTRON_RUN_AS_NODE = '1'
  else delete env.ELECTRON_RUN_AS_NODE
  return env
}

function quotePosix(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function quoteCmd(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

/**
 * Render the complete shell command for foreground (command) mode. It embeds
 * absolute paths only and never carries a launch token.
 */
export function buildRunnerCommand(runtime: Pick<LaunchRuntime, 'node' | 'electron'>, runnerPath: string, params: Omit<RunnerParams, 'runId'>): string {
  const flags = runnerFlags({ ...params, source: 'command' })
  if (process.platform === 'win32') {
    const prefix = runtime.electron ? 'set "ELECTRON_RUN_AS_NODE=1" && ' : ''
    return `${prefix}${quoteCmd(runtime.node)} ${quoteCmd(runnerPath)} ${flags.map(quoteCmd).join(' ')}`
  }
  const prefix = runtime.electron ? 'ELECTRON_RUN_AS_NODE=1 ' : ''
  return `${prefix}${quotePosix(runtime.node)} ${quotePosix(runnerPath)} ${flags.map(quotePosix).join(' ')}`
}
