import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initProfile } from '@deepseek-ai/dsh-app-boot'
import { WebProfilesController, type ControllerOptions } from '../src/controller.ts'
import { storePaths } from '../src/paths.ts'

export const RUNNER_PATH = fileURLToPath(new URL('../src/runner.ts', import.meta.url))
export const WEB_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']

export async function makeHome(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'dsh-web-profiles-test-'))
}

export async function addProfile(home: string, name: string, bundles: readonly string[] = WEB_BUNDLES): Promise<string> {
  const dir = join(home, 'profiles', name)
  await mkdir(dirname(dir), { recursive: true })
  initProfile(dir, bundles)
  return dir
}

const FAKE_CLI = String.raw`import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const at = (flag) => { const index = args.indexOf(flag); return index < 0 ? undefined : args[index + 1] }
const port = Number(at('--port'))
const host = at('--host') ?? '127.0.0.1'
const mode = process.env.FAKE_DSH_MODE ?? 'ok'
if (process.env.FAKE_DSH_REPORT) {
  writeFileSync(process.env.FAKE_DSH_REPORT, JSON.stringify({
    dshHome: process.env.DSH_HOME, cwd: process.cwd(),
  }))
}

if (mode === 'crash') {
  console.error('fake dsh could not start')
  process.exit(42)
}
if (mode === 'exit-zero') process.exit(0)
if (mode === 'never-ready') {
  setInterval(() => {}, 1000)
} else {
  const server = createServer((_req, res) => { res.end('ok') })
  server.listen(port, '127.0.0.1', () => {
    const token = process.env.FAKE_DSH_TOKEN ?? 'fake-token-123456'
    console.log('fake dsh ready')
    if (mode === 'bad-port') console.log('dsh web: http://' + host + ':' + (port + 1) + '/?token=' + token)
    else if (mode === 'no-token') console.log('dsh web: http://' + host + ':' + port + '/?other=1')
    else if (mode === 'bad-host') console.log('dsh web: http://127.0.0.1:' + port + '/?token=' + token)
    else console.log('dsh web: http://' + host + ':' + port + '/?token=' + token)
  })
  process.on('SIGTERM', () => {
    if (mode === 'ignore-term') return
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 500).unref()
  })
}
`

export interface FakeInstall {
  installAnchor: string
  cli: string
  root: string
}

/** Build a throwaway installation layout whose CLI entry is the fake DSH. */
export async function makeFakeInstall(root: string, script = FAKE_CLI): Promise<FakeInstall> {
  const scope = join(root, 'fake-install', 'node_modules', '@deepseek-ai')
  const dsh = join(scope, 'dsh')
  const cli = join(scope, 'dsh-desktop-host', 'lib', 'cli.js')
  await mkdir(dsh, { recursive: true })
  await mkdir(dirname(cli), { recursive: true })
  await writeFile(join(dsh, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-test' }))
  await writeFile(cli, script)
  return { installAnchor: join(dsh, 'package.json'), cli, root: join(root, 'fake-install') }
}

export function makeController(home: string, install: FakeInstall, options: Partial<ControllerOptions> = {}): WebProfilesController {
  return new WebProfilesController({
    home,
    installAnchor: install.installAnchor,
    runnerPath: RUNNER_PATH,
    ...options,
  })
}

export async function waitFor<T>(
  check: () => Promise<T | undefined | null | false>,
  timeoutMs = 5000,
  intervalMs = 50,
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value) return value
    } catch (error) { lastError = error }
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
  throw new Error(`waitFor timed out${lastError instanceof Error ? `: ${lastError.message}` : ''}`)
}

export async function readState(home: string, name: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(storePaths(home).statePath(name), 'utf8')) as Record<string, unknown>
}

export async function writeRunRecord(home: string, name: string, record: Record<string, unknown>): Promise<void> {
  const paths = storePaths(home)
  await mkdir(paths.runDir(name), { recursive: true, mode: 0o700 })
  await writeFile(paths.statePath(name), JSON.stringify(record))
}

export async function writeLockRecord(home: string, name: string, record: Record<string, unknown>): Promise<void> {
  const paths = storePaths(home)
  await mkdir(paths.locksDir, { recursive: true, mode: 0o700 })
  await writeFile(paths.lockPath(name), JSON.stringify(record))
}

export function runRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    version: 1,
    runId: 'run-1',
    profile: 'demo',
    port: 39999,
    phase: 'running',
    source: 'panel',
    runnerPid: 123,
    childPid: 456,
    startedAt: now,
    heartbeatAt: now,
    logPath: '/tmp/demo.log',
    lastError: null,
    exitCode: null,
    exitSignal: null,
    ...overrides,
  }
}

/** Kill anything a failed test may have left behind, then remove its home. */
export async function cleanupHome(home: string): Promise<void> {
  try {
    const { readdir } = await import('node:fs/promises')
    const runsDir = storePaths(home).runsDir
    let names: string[] = []
    try { names = await readdir(runsDir) } catch { names = [] }
    for (const name of names) {
      try {
        const raw = JSON.parse(await readFile(storePaths(home).statePath(name), 'utf8')) as {
          runId?: string; runnerPid?: number; childPid?: number
        }
        // Only real Runner records carry a UUID run id. Synthetic fixtures in
        // tests use readable ids, so cleanup can never signal an unrelated PID.
        if (typeof raw.runId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.runId)) continue
        if (typeof raw.runnerPid === 'number') { try { process.kill(raw.runnerPid, 'SIGKILL') } catch {} }
        if (typeof raw.childPid === 'number') { try { process.kill(-raw.childPid, 'SIGKILL') } catch {} }
      } catch { /* nothing to clean */ }
    }
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}
