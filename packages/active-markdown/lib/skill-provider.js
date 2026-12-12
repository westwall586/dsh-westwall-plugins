/** Register the bundled `active-markdown` skill without taking a dependency on dsh-skill. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
/** The skill name users type after `/`, and the provider name. */
export const SKILL_NAME = 'active-markdown';
/** Catalog description; the skill is user-invocable only, so the model never sees it. */
export const SKILL_DESCRIPTION = '安装或更新 active-markdown 命令，或创建调用它的场景技能。';
/**
 * Rank shared with DSH's bundled providers (lower wins duplicate names).
 * A user copy under `~/.agents/skills/active-markdown/` uses rank 500 and wins.
 */
export const BUNDLED_SKILL_RANK = 600;
const BODY_URL = new URL('../assets/skill/active-markdown.md', import.meta.url);
const RESOURCE_BASE = { kind: 'directory', path: fileURLToPath(new URL('../assets/skill/', import.meta.url)) };
const INVOCATION = { modelInvocable: false, userInvocable: true };
const CANDIDATE = {
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    invocation: INVOCATION,
    provider: SKILL_NAME,
    source: 'bundled',
    resourceBase: RESOURCE_BASE,
    rank: BUNDLED_SKILL_RANK,
    locator: BODY_URL,
};
/**
 * Build the provider. The body is read on every load so an updated asset shows
 * up without restarting the host.
 */
export function createSkillProvider() {
    return {
        name: SKILL_NAME,
        list: () => Promise.resolve([CANDIDATE]),
        get: async (candidate) => ({
            ...candidate,
            content: await readFile(candidate.locator, 'utf8'),
        }),
    };
}
/**
 * Register the provider once the `skills` service exists.
 *
 * Registration is intentionally optional: a profile without the service simply
 * never gets the skill, and the plugin keeps working.
 * @param ctx - the host context that can inject `skills`.
 */
export function registerSkillProvider(ctx) {
    ctx.inject(['skills'], (scoped) => {
        const skills = scoped.skills;
        if (skills === undefined)
            return;
        skills.registerProvider(() => createSkillProvider());
    });
}
//# sourceMappingURL=skill-provider.js.map