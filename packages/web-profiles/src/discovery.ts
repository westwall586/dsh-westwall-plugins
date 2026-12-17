import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { PROFILE_TEMPLATES } from '@deepseek-ai/dsh-official-bundles'
import { isSafeExistingName } from './validate.ts'

export const WEB_PROFILE_BUNDLE = '@deepseek-ai/dsh-web-app'

export type ProfileTemplates = Readonly<Record<string, { readonly bundles: readonly string[] }>>

export interface WebProfileInfo {
  name: string
  dir: string
  builtin: boolean
}

export function builtinWebNames(templates: ProfileTemplates = PROFILE_TEMPLATES): Set<string> {
  const names = new Set<string>()
  for (const [name, template] of Object.entries(templates)) {
    if (name !== 'desktop' && template.bundles.includes(WEB_PROFILE_BUNDLE)) names.add(name)
  }
  return names
}

export function reservedProfileNames(templates: ProfileTemplates = PROFILE_TEMPLATES): Set<string> {
  const names = new Set<string>(['desktop'])
  for (const name of Object.keys(templates)) names.add(name.toLowerCase())
  return names
}

/** Names of every profile directory, including non-Web profiles, for collision checks. */
export async function listExistingProfileNames(profilesDir: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(profilesDir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return entries.filter(entry => entry.isDirectory() || entry.isSymbolicLink()).map(entry => entry.name)
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/** Read one profile's manifest and report whether it selects the official Web app. */
export async function isWebProfileDirectory(dir: string): Promise<boolean> {
  if (!await isDirectory(dir)) return false
  let text: string
  try {
    text = await readFile(join(dir, 'package.json'), 'utf8')
  } catch {
    return false
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return false
  }
  if (typeof raw !== 'object' || raw === null) return false
  const dsh = (raw as { dsh?: unknown }).dsh
  if (typeof dsh !== 'object' || dsh === null) return false
  const profile = (dsh as { profile?: unknown }).profile
  if (typeof profile !== 'object' || profile === null) return false
  const bundles = (profile as { bundles?: unknown }).bundles
  return Array.isArray(bundles) && bundles.includes(WEB_PROFILE_BUNDLE)
}

export interface DiscoveryOptions {
  templates?: ProfileTemplates
}

/** Every manageable Web profile under the profiles root, in display order. */
export async function discoverWebProfiles(
  profilesDir: string,
  options: DiscoveryOptions = {},
): Promise<WebProfileInfo[]> {
  const builtin = builtinWebNames(options.templates)
  let entries
  try {
    entries = await readdir(profilesDir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const profiles: WebProfileInfo[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    const name = entry.name
    if (!isSafeExistingName(name)) continue
    const dir = join(profilesDir, name)
    if (!await isWebProfileDirectory(dir)) continue
    profiles.push({ name, dir, builtin: builtin.has(name) })
  }
  profiles.sort((left, right) => {
    if (left.builtin !== right.builtin) return left.builtin ? -1 : 1
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  })
  return profiles
}
