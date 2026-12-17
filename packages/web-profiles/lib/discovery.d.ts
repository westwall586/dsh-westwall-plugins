export declare const WEB_PROFILE_BUNDLE = "@deepseek-ai/dsh-web-app";
export type ProfileTemplates = Readonly<Record<string, {
    readonly bundles: readonly string[];
}>>;
export interface WebProfileInfo {
    name: string;
    dir: string;
    builtin: boolean;
}
export declare function builtinWebNames(templates?: ProfileTemplates): Set<string>;
export declare function reservedProfileNames(templates?: ProfileTemplates): Set<string>;
/** Names of every profile directory, including non-Web profiles, for collision checks. */
export declare function listExistingProfileNames(profilesDir: string): Promise<string[]>;
/** Read one profile's manifest and report whether it selects the official Web app. */
export declare function isWebProfileDirectory(dir: string): Promise<boolean>;
export interface DiscoveryOptions {
    templates?: ProfileTemplates;
}
/** Every manageable Web profile under the profiles root, in display order. */
export declare function discoverWebProfiles(profilesDir: string, options?: DiscoveryOptions): Promise<WebProfileInfo[]>;
