/**
 * 批注草稿的存储结构。记录在 domain 打开的边界上用 zod 校验一次，Host 内部按
 * 推断出的类型使用。`pending` 是「加入对话」时冻结的待发送记录，发送或撤销引用
 * 后由客户端清掉；引用文本本身不落盘。
 */
import { z } from 'zod'

export const annotationKindSchema = z.enum(['text', 'block'])

export const annotationSchema = z.object({
  id: z.string().min(1),
  seq: z.number().int().positive(),
  kind: annotationKindSchema,
  body: z.string().min(1),
  quote: z.string().min(1),
  prefix: z.string(),
  suffix: z.string(),
  startOffset: z.number().int().nonnegative(),
  blockStartId: z.string().min(1),
  blockEndId: z.string().min(1),
  blockSignature: z.string(),
  section: z.string(),
  lineStart: z.number().int().positive(),
  lineEnd: z.number().int().positive(),
  createdAt: z.string(),
}).strict()

export const pendingReviewSchema = z.object({
  roundId: z.string().min(1),
  annotations: z.array(annotationSchema),
  createdAt: z.string(),
}).strict()

/**
 * 旧版把反馈存成文件附件，pending 里还带着文件名、哈希与反馈正文。旧记录不能让
 * 整份草稿作废：校验时接受这个形状，读取后丢掉 pending，批注照常留下。
 */
export const legacyPendingReviewSchema = z.object({
  roundId: z.string().min(1),
  draftAttachmentId: z.string(),
  fileName: z.string(),
  fileBytes: z.number().int().nonnegative(),
  fileHash: z.string(),
  sourceHash: z.string(),
  annotations: z.array(annotationSchema),
  feedback: z.string(),
  createdAt: z.string(),
}).strict()

export const storedPendingReviewSchema = z.union([pendingReviewSchema, legacyPendingReviewSchema])

export const annotationDraftSchema = z.object({
  sessionId: z.string().min(1),
  /** 文档的规范绝对路径，不是资源地址或工作区相对路径。 */
  path: z.string().min(1),
  annotations: z.array(annotationSchema),
  /** 已用过的最大编号 + 1，保证删掉的编号不回收。 */
  nextSeq: z.number().int().positive(),
  pending: storedPendingReviewSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
}).strict()

export type Annotation = z.infer<typeof annotationSchema>
export type PendingReview = z.infer<typeof pendingReviewSchema>
export type LegacyPendingReview = z.infer<typeof legacyPendingReviewSchema>
export type StoredAnnotationDraft = z.infer<typeof annotationDraftSchema>

/** 记录里的当前 pending；旧版附件记录在读边界上丢掉。 */
export function pendingReviewOf(pending: StoredAnnotationDraft['pending']): PendingReview | undefined {
  return pending === undefined || 'feedback' in pending ? undefined : pending
}

/** 应用层形状：读出来的记录只带当前 pending。 */
export type AnnotationDraft = Omit<StoredAnnotationDraft, 'pending'> & { pending?: PendingReview }
