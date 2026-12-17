/** Durable per-handle records through DSH's storageDomain. */
import { z } from 'zod';
import type { ExternalRecord } from './types.ts';
/** Zod schema stored by the `subagent_external` domain. */
export declare const externalRecordSchema: z.ZodObject<{
    handleId: z.ZodString;
    runtime: z.ZodEnum<{
        codex: "codex";
        claude: "claude";
    }>;
    runtimeVersion: z.ZodOptional<z.ZodString>;
    nativeSessionId: z.ZodOptional<z.ZodString>;
    name: z.ZodString;
    path: z.ZodString;
    description: z.ZodString;
    creatorSessionId: z.ZodString;
    creatorPath: z.ZodString;
    rootSessionId: z.ZodString;
    cwd: z.ZodString;
    policy: z.ZodDiscriminatedUnion<[z.ZodObject<{
        runtime: z.ZodLiteral<"codex">;
        nativePermissions: z.ZodOptional<z.ZodLiteral<"inherit">>;
        sandbox: z.ZodOptional<z.ZodEnum<{
            "read-only": "read-only";
            "workspace-write": "workspace-write";
            "danger-full-access": "danger-full-access";
        }>>;
    }, z.core.$strict>, z.ZodObject<{
        runtime: z.ZodLiteral<"claude">;
        permissionMode: z.ZodEnum<{
            default: "default";
            dontAsk: "dontAsk";
            acceptEdits: "acceptEdits";
            plan: "plan";
        }>;
    }, z.core.$strict>], "runtime">;
    phase: z.ZodEnum<{
        starting: "starting";
        running: "running";
        idle: "idle";
        interrupted: "interrupted";
        unknown: "unknown";
        abandoned: "abandoned";
    }>;
    publishedAt: z.ZodOptional<z.ZodNumber>;
    active: z.ZodOptional<z.ZodObject<{
        turnSeq: z.ZodNumber;
        inputId: z.ZodString;
        startedAt: z.ZodNumber;
    }, z.core.$strict>>;
    inputs: z.ZodRecord<z.ZodString, z.ZodObject<{
        inputId: z.ZodString;
        kind: z.ZodEnum<{
            prompt: "prompt";
            steer: "steer";
        }>;
        state: z.ZodEnum<{
            unknown: "unknown";
            requested: "requested";
            accepted: "accepted";
            consumed: "consumed";
            dropped: "dropped";
        }>;
        seq: z.ZodOptional<z.ZodNumber>;
        landed: z.ZodOptional<z.ZodEnum<{
            prompt: "prompt";
            steer: "steer";
        }>>;
        reason: z.ZodOptional<z.ZodString>;
        at: z.ZodNumber;
    }, z.core.$strict>>;
    lastOutcome: z.ZodOptional<z.ZodObject<{
        settlementId: z.ZodString;
        stopReason: z.ZodEnum<{
            completed: "completed";
            aborted: "aborted";
            "max-tokens": "max-tokens";
            refusal: "refusal";
            error: "error";
        }>;
        text: z.ZodOptional<z.ZodString>;
        diagnostic: z.ZodOptional<z.ZodString>;
        endedAt: z.ZodNumber;
    }, z.core.$strict>>;
    notice: z.ZodOptional<z.ZodObject<{
        settlementId: z.ZodString;
        state: z.ZodEnum<{
            pending: "pending";
            delivered: "delivered";
            superseded: "superseded";
        }>;
        attempts: z.ZodNumber;
        lastAttemptAt: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>;
    createdAt: z.ZodNumber;
    updatedAt: z.ZodNumber;
}, z.core.$strict>;
export declare const externalDomain: {
    name: string;
    version: number;
    layout: "per-record";
    tables: {
        handles: import("@deepseek-ai/dsh-storage-domain").DomainTableSpec<string, ExternalRecord>;
    };
};
interface DomainTable {
    get(key: string): ExternalRecord | undefined;
    entries(): IterableIterator<[string, ExternalRecord]>;
    put(key: string, value: ExternalRecord): Promise<void>;
}
interface DomainHandle {
    table(name: 'handles'): DomainTable;
    close(): Promise<void>;
}
/** Minimal structural view of the DSH storageDomain service used here. */
export interface StorageDomainFacility {
    open(spec: typeof externalDomain): Promise<DomainHandle>;
}
export interface RecordStore {
    load(): Promise<ExternalRecord[]>;
    put(record: ExternalRecord): Promise<void>;
    close?(): Promise<void>;
}
/** An in-memory store for pure state-machine tests and for explicit fallback-free unit tests. */
export declare class MemoryRecordStore implements RecordStore {
    readonly records: Map<string, ExternalRecord>;
    load(): Promise<ExternalRecord[]>;
    put(record: ExternalRecord): Promise<void>;
}
export declare function openDomainStore(facility: StorageDomainFacility): Promise<RecordStore>;
export {};
