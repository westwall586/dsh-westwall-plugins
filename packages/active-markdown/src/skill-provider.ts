/** Register the bundled `active-markdown` skill without taking a dependency on dsh-skill. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

/** Provider name. The SKILL.md frontmatter carries the skill name; a test keeps them equal. */
export const SKILL_NAME = 'active-markdown'

/**
 * Rank shared with DSH's bundled providers (lower wins duplicate names).
 * A user copy under `~/.agents/skills/active-markdown/` uses rank 500 and wins.
 */
export const BUNDLED_SKILL_RANK = 600

const SKILL_URL = new URL('../assets/skill/active-markdown/SKILL.md', import.meta.url)
const RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('../assets/skill/active-markdown/', import.meta.url)),
} as const

/** The frontmatter keys this provider reads; everything else is ignored. */
export interface SkillFrontmatter {
  name: string
  description: string
  disableModelInvocation: boolean
}

/** The parts of `SkillCandidate` and `SkillDefinition` this provider fills. */
export interface SkillEntry {
  name: string
  description: string
  invocation: { modelInvocable: boolean, userInvocable: boolean }
  provider: string
  source: 'bundled'
  resourceBase: { kind: 'directory', path: string }
  rank: number
  locator: URL
  content?: string
}

/** The parts of the `skills` service this plugin calls. */
export interface SkillsServiceLike {
  registerProvider(create: () => SkillProviderLike): unknown
}

export interface SkillProviderLike {
  name: string
  list(): Promise<SkillEntry[]>
  get(candidate: SkillEntry): Promise<SkillEntry | undefined>
}

/** The context surface registration needs; a real Cordis context satisfies it. */
export interface SkillHostContext {
  inject(deps: readonly string[], callback: (scoped: unknown) => void): unknown
}

/**
 * Read the `key: value` frontmatter a SKILL.md needs, and return the body
 * without it. The bundled provider must strip it: a filesystem skill's parser
 * consumes those lines, while the model would otherwise see raw YAML.
 * @param text - the whole SKILL.md file.
 * @returns the keys this provider uses and the instructions body.
 */
export function parseSkillFile(text: string): { frontmatter: SkillFrontmatter, content: string } {
  if (!text.startsWith('---\n')) throw new Error('SKILL.md 缺少 frontmatter')
  const end = text.indexOf('\n---\n', 4)
  if (end === -1) throw new Error('SKILL.md 的 frontmatter 没有结束标记')
  const fields: Record<string, string> = {}
  for (const line of text.slice(4, end).split('\n')) {
    const match = /^([A-Za-z][A-Za-z-]*):\s*(.*)$/.exec(line)
    if (match !== null) fields[match[1]!] = match[2]!.trim()
  }
  const name = fields.name
  const description = fields.description
  if (name === undefined || name === '') throw new Error('SKILL.md 缺少 name')
  if (description === undefined || description === '') throw new Error('SKILL.md 缺少 description')
  return {
    frontmatter: {
      name,
      description,
      disableModelInvocation: fields['disable-model-invocation'] === 'true',
    },
    content: text.slice(end + 5),
  }
}

function entryOf(frontmatter: SkillFrontmatter): SkillEntry {
  return {
    name: frontmatter.name,
    description: frontmatter.description,
    invocation: {
      modelInvocable: !frontmatter.disableModelInvocation,
      userInvocable: true,
    },
    provider: SKILL_NAME,
    source: 'bundled',
    resourceBase: RESOURCE_BASE,
    rank: BUNDLED_SKILL_RANK,
    locator: SKILL_URL,
  }
}

async function readSkill(): Promise<{ frontmatter: SkillFrontmatter, content: string }> {
  return parseSkillFile(await readFile(SKILL_URL, 'utf8'))
}

/**
 * Build the provider. The body and its frontmatter are read on every call so an
 * updated asset shows up without restarting the host. An unreadable or invalid
 * file yields no candidates rather than breaking the whole skill catalog.
 */
export function createSkillProvider(): SkillProviderLike {
  return {
    name: SKILL_NAME,
    list: async () => {
      try {
        return [entryOf((await readSkill()).frontmatter)]
      } catch {
        return []
      }
    },
    get: async () => {
      try {
        const { frontmatter, content } = await readSkill()
        return { ...entryOf(frontmatter), content }
      } catch {
        return undefined
      }
    },
  }
}

/**
 * Register the provider once the `skills` service exists.
 *
 * Registration is intentionally optional: a profile without the service simply
 * never gets the skill, and the plugin keeps working.
 * @param ctx - the host context that can inject `skills`.
 */
export function registerSkillProvider(ctx: SkillHostContext): void {
  ctx.inject(['skills'], (scoped) => {
    const skills = (scoped as { skills?: SkillsServiceLike }).skills
    if (skills === undefined) return
    skills.registerProvider(() => createSkillProvider())
  })
}
