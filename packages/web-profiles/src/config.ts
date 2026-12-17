import { chmod, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute } from 'node:path'
import { isListenHostLiteral, LOOPBACK_HOST } from './network.ts'
import { isSafeExistingName } from './validate.ts'

export interface ProfileConfig {
  port: number
  description: string
  /** Optional IPv4 listen address; omitted means `127.0.0.1`. */
  host?: string
  /** Absolute DSH_HOME used only by this profile; omitted means the console's shared home. */
  dshHome?: string
  /** Shared Web profile copied into a new dshHome; omitted means the official Web template. */
  definitionFrom?: string
}

export interface ConsoleConfig {
  version: 1
  profiles: Record<string, ProfileConfig>
}

export function emptyConfig(): ConsoleConfig {
  return { version: 1, profiles: {} }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read the console config. Missing is empty; malformed external data is rejected at this boundary. */
export async function readConfig(path: string): Promise<ConsoleConfig> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyConfig()
    throw new Error(`无法读取 Web Profiles 配置：${(error as Error).message}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(`Web Profiles 配置已损坏：${path}`)
  }
  if (!isPlainObject(raw) || raw.version !== 1 || !isPlainObject(raw.profiles)) {
    throw new Error(`Web Profiles 配置格式无效：${path}`)
  }
  const profiles: Record<string, ProfileConfig> = {}
  for (const [name, entry] of Object.entries(raw.profiles)) {
    if (!isPlainObject(entry)) continue
    const port = entry.port
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) continue
    const description = typeof entry.description === 'string' ? entry.description : ''
    const host = typeof entry.host === 'string' && isListenHostLiteral(entry.host) && entry.host !== LOOPBACK_HOST
      ? entry.host
      : undefined
    const dshHome = typeof entry.dshHome === 'string' && isAbsolute(entry.dshHome) && entry.dshHome !== ''
      ? entry.dshHome
      : undefined
    const definitionFrom = dshHome !== undefined
      && typeof entry.definitionFrom === 'string' && isSafeExistingName(entry.definitionFrom)
      ? entry.definitionFrom
      : undefined
    profiles[name] = {
      port,
      description,
      ...(host === undefined ? {} : { host }),
      ...(dshHome === undefined ? {} : { dshHome }),
      ...(definitionFrom === undefined ? {} : { definitionFrom }),
    }
  }
  return { version: 1, profiles }
}

/** Replace the config atomically. Temp file and final file stay 0600. */
export async function writeConfig(path: string, config: ConsoleConfig): Promise<void> {
  const directory = dirname(path)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writePrivateFile(temp, `${JSON.stringify(config, undefined, 2)}\n`)
  try {
    await rename(temp, path)
    await chmod(path, 0o600).catch(() => {})
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

export async function writePrivateFile(path: string, text: string): Promise<void> {
  const handle = await open(path, 'wx', 0o600)
  try {
    await handle.writeFile(text, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  await chmod(path, 0o600).catch(() => {})
}
