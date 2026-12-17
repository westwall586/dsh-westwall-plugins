/** Production OarPort over the bundled OAR runtime registry. */
import { type SessionOptions } from '@botiverse/oar';
import type { PolicySnapshot, RuntimeId } from '../types.ts';
import type { OarInstallation, OarOpenRequest, OarPort, OarSession } from './types.ts';
/**
 * Translate DSH's credential scrub into OAR's inherited-environment overlay.
 * Mirrors the experimental OAR provider: OAR merges `env` over the parent
 * process, so every scrubbed-away name must be explicitly removed and changed
 * proxy values restated.
 */
export declare function oarEnvironment(extra?: Readonly<Record<string, string | null>>): Record<string, string | null>;
/**
 * SessionOptions that are not persisted by native runtimes. Re-supplied on
 * every open/resume from the handle's stored snapshot.
 */
export declare function buildSessionOptions(request: OarOpenRequest): SessionOptions;
/**
 * Select the final assistant text from OAR text deltas.
 * Codex: last non-empty final_answer, then partial_answer, then unphased;
 * commentary is excluded. Claude: last non-empty message in stream order.
 * Deltas without a message id share one part.
 */
export declare function foldOarOutput(runtime: RuntimeId, parts: readonly {
    readonly messageId?: string;
    readonly phase?: string;
    readonly text: string;
}[]): string | undefined;
/** OarPort backed by the real `@botiverse/oar` package and local CLIs. */
export declare class OarRuntimePort implements OarPort {
    probe(runtimeId: RuntimeId): Promise<OarInstallation>;
    open(request: OarOpenRequest): Promise<OarSession>;
}
/** Current policy for one runtime, from user-facing settings. */
export declare function defaultPolicy(runtime: RuntimeId): PolicySnapshot;
