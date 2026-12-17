/** Boundary parsing for names, ports and descriptions coming from Remote input. */
export declare const PROFILE_NAME_PATTERN: RegExp;
/** A name of an existing profile directory, safe to join under the profiles root. */
export declare function isSafeExistingName(value: unknown): value is string;
export declare function normalizeProfileName(raw: unknown): string;
/** Parse an integer port from JSON input; numeric strings are accepted for form fallbacks. */
export declare function parsePort(raw: unknown): number;
export declare function normalizeDescription(raw: unknown): string;
/**
 * Parse the configured listen address. Missing or empty input means the
 * fallback (the current host when editing, loopback when creating).
 */
export declare function normalizeListenHost(raw: unknown, fallback?: string): string;
/** Expand `~` and require an absolute DSH_HOME path. */
export declare function normalizeDshHome(raw: unknown, userHome?: string): string;
