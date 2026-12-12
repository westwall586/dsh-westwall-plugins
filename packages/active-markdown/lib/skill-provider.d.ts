/** Provider name. The SKILL.md frontmatter carries the skill name; a test keeps them equal. */
export declare const SKILL_NAME = "active-markdown";
/**
 * Rank shared with DSH's bundled providers (lower wins duplicate names).
 * A user copy under `~/.agents/skills/active-markdown/` uses rank 500 and wins.
 */
export declare const BUNDLED_SKILL_RANK = 600;
/** The frontmatter keys this provider reads; everything else is ignored. */
export interface SkillFrontmatter {
    name: string;
    description: string;
    disableModelInvocation: boolean;
}
/** The parts of `SkillCandidate` and `SkillDefinition` this provider fills. */
export interface SkillEntry {
    name: string;
    description: string;
    invocation: {
        modelInvocable: boolean;
        userInvocable: boolean;
    };
    provider: string;
    source: 'bundled';
    resourceBase: {
        kind: 'directory';
        path: string;
    };
    rank: number;
    locator: URL;
    content?: string;
}
/** The parts of the `skills` service this plugin calls. */
export interface SkillsServiceLike {
    registerProvider(create: () => SkillProviderLike): unknown;
}
export interface SkillProviderLike {
    name: string;
    list(): Promise<SkillEntry[]>;
    get(candidate: SkillEntry): Promise<SkillEntry | undefined>;
}
/** The context surface registration needs; a real Cordis context satisfies it. */
export interface SkillHostContext {
    inject(deps: readonly string[], callback: (scoped: unknown) => void): unknown;
}
/**
 * Read the `key: value` frontmatter a SKILL.md needs, and return the body
 * without it. The bundled provider must strip it: a filesystem skill's parser
 * consumes those lines, while the model would otherwise see raw YAML.
 * @param text - the whole SKILL.md file.
 * @returns the keys this provider uses and the instructions body.
 */
export declare function parseSkillFile(text: string): {
    frontmatter: SkillFrontmatter;
    content: string;
};
/**
 * Build the provider. The body and its frontmatter are read on every call so an
 * updated asset shows up without restarting the host. An unreadable or invalid
 * file yields no candidates rather than breaking the whole skill catalog.
 */
export declare function createSkillProvider(): SkillProviderLike;
/**
 * Register the provider once the `skills` service exists.
 *
 * Registration is intentionally optional: a profile without the service simply
 * never gets the skill, and the plugin keeps working.
 * @param ctx - the host context that can inject `skills`.
 */
export declare function registerSkillProvider(ctx: SkillHostContext): void;
