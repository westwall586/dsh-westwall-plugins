/** Durable per-handle records through DSH's storageDomain. */
import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { ExternalRecord } from './types.ts'

const inputRecordSchema = z.object({
  inputId: z.string().min(1),
  kind: z.enum(['prompt', 'steer']),
  state: z.enum(['requested', 'accepted', 'consumed', 'dropped', 'unknown']),
  seq: z.number().int().nonnegative().optional(),
  landed: z.enum(['prompt', 'steer']).optional(),
  reason: z.string().optional(),
  at: z.number().int().nonnegative(),
}).strict()

const policySchema = z.discriminatedUnion('runtime', [
  z.object({
    runtime: z.literal('codex'),
    nativePermissions: z.literal('inherit').optional(),
    sandbox: z.enum(['read-only', 'workspace-write', 'danger-full-access']).optional(),
  }).strict(),
  z.object({
    runtime: z.literal('claude'),
    permissionMode: z.enum(['default', 'dontAsk', 'acceptEdits', 'plan']),
  }).strict(),
])

/** Zod schema stored by the `subagent_external` domain. */
export const externalRecordSchema = z.object({
  handleId: z.string().min(1),
  runtime: z.enum(['codex', 'claude']),
  runtimeVersion: z.string().optional(),
  nativeSessionId: z.string().optional(),
  name: z.string().min(1),
  path: z.string().min(1),
  description: z.string(),
  creatorSessionId: z.string().min(1),
  creatorPath: z.string().min(1),
  rootSessionId: z.string().min(1),
  cwd: z.string().min(1),
  policy: policySchema,
  phase: z.enum(['starting', 'running', 'idle', 'interrupted', 'unknown', 'abandoned']),
  publishedAt: z.number().int().nonnegative().optional(),
  active: z.object({
    turnSeq: z.number().int().nonnegative(),
    inputId: z.string().min(1),
    startedAt: z.number().int().nonnegative(),
  }).strict().optional(),
  inputs: z.record(z.string(), inputRecordSchema),
  lastOutcome: z.object({
    settlementId: z.string().min(1),
    stopReason: z.enum(['completed', 'aborted', 'max-tokens', 'refusal', 'error']),
    text: z.string().optional(),
    diagnostic: z.string().optional(),
    endedAt: z.number().int().nonnegative(),
  }).strict().optional(),
  notice: z.object({
    settlementId: z.string().min(1),
    state: z.enum(['pending', 'delivered', 'superseded']),
    attempts: z.number().int().nonnegative(),
    lastAttemptAt: z.number().int().nonnegative().optional(),
  }).strict().optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

export const externalDomain = defineDomain({
  name: 'subagent_external',
  version: 1,
  layout: 'per-record',
  tables: {
    handles: domainTable<string, ExternalRecord>(externalRecordSchema),
  },
})

interface DomainTable {
  get(key: string): ExternalRecord | undefined
  entries(): IterableIterator<[string, ExternalRecord]>
  put(key: string, value: ExternalRecord): Promise<void>
}

interface DomainHandle {
  table(name: 'handles'): DomainTable
  close(): Promise<void>
}

/** Minimal structural view of the DSH storageDomain service used here. */
export interface StorageDomainFacility {
  open(spec: typeof externalDomain): Promise<DomainHandle>
}

export interface RecordStore {
  load(): Promise<ExternalRecord[]>
  put(record: ExternalRecord): Promise<void>
  close?(): Promise<void>
}

/** An in-memory store for pure state-machine tests and for explicit fallback-free unit tests. */
export class MemoryRecordStore implements RecordStore {
  readonly records = new Map<string, ExternalRecord>()

  async load(): Promise<ExternalRecord[]> {
    return [...this.records.values()]
  }

  async put(record: ExternalRecord): Promise<void> {
    this.records.set(record.handleId, record)
  }
}

export async function openDomainStore(facility: StorageDomainFacility): Promise<RecordStore> {
  const domain = await facility.open(externalDomain)
  const table = domain.table('handles')
  return {
    async load() {
      const records: ExternalRecord[] = []
      for (const [, record] of table.entries()) records.push(record)
      return records
    },
    async put(record) {
      await table.put(record.handleId, record)
    },
    async close() {
      await domain.close()
    },
  }
}
