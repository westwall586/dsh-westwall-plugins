/** The skill name users type after `/`, and the provider name. */
export declare const SKILL_NAME = "active-markdown";
/** Catalog description; the skill is user-invocable only, so the model never sees it. */
export declare const SKILL_DESCRIPTION = "\u5B89\u88C5\u6216\u66F4\u65B0 active-markdown \u547D\u4EE4\uFF0C\u6216\u521B\u5EFA\u8C03\u7528\u5B83\u7684\u573A\u666F\u6280\u80FD\u3002";
/**
 * Rank shared with DSH's bundled providers (lower wins duplicate names).
 * A user copy under `~/.agents/skills/active-markdown/` uses rank 500 and wins.
 */
export declare const BUNDLED_SKILL_RANK = 600;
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
    get(candidate: SkillEntry): Promise<SkillEntry>;
}
/** The context surface registration needs; a real Cordis context satisfies it. */
export interface SkillHostContext {
    inject(deps: readonly string[], callback: (scoped: unknown) => void): unknown;
}
/**
 * Build the provider. The body is read on every load so an updated asset shows
 * up without restarting the host.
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
