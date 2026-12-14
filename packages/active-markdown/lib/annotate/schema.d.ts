/**
 * 批注草稿的存储结构。记录在 domain 打开的边界上用 zod 校验一次，Host 内部按
 * 推断出的类型使用。`pending` 是「加入对话」时冻结的待发送记录，发送或撤销引用
 * 后由客户端清掉；引用文本本身不落盘。
 */
import { z } from 'zod';
export declare const annotationKindSchema: z.ZodEnum<{
    text: "text";
    block: "block";
}>;
export declare const annotationSchema: z.ZodObject<{
    id: z.ZodString;
    seq: z.ZodNumber;
    kind: z.ZodEnum<{
        text: "text";
        block: "block";
    }>;
    body: z.ZodString;
    quote: z.ZodString;
    prefix: z.ZodString;
    suffix: z.ZodString;
    startOffset: z.ZodNumber;
    blockStartId: z.ZodString;
    blockEndId: z.ZodString;
    blockSignature: z.ZodString;
    section: z.ZodString;
    lineStart: z.ZodNumber;
    lineEnd: z.ZodNumber;
    createdAt: z.ZodString;
}, z.core.$strict>;
export declare const pendingReviewSchema: z.ZodObject<{
    roundId: z.ZodString;
    annotations: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        seq: z.ZodNumber;
        kind: z.ZodEnum<{
            text: "text";
            block: "block";
        }>;
        body: z.ZodString;
        quote: z.ZodString;
        prefix: z.ZodString;
        suffix: z.ZodString;
        startOffset: z.ZodNumber;
        blockStartId: z.ZodString;
        blockEndId: z.ZodString;
        blockSignature: z.ZodString;
        section: z.ZodString;
        lineStart: z.ZodNumber;
        lineEnd: z.ZodNumber;
        createdAt: z.ZodString;
    }, z.core.$strict>>;
    createdAt: z.ZodString;
}, z.core.$strict>;
/**
 * 旧版把反馈存成文件附件，pending 里还带着文件名、哈希与反馈正文。旧记录不能让
 * 整份草稿作废：校验时接受这个形状，读取后丢掉 pending，批注照常留下。
 */
export declare const legacyPendingReviewSchema: z.ZodObject<{
    roundId: z.ZodString;
    draftAttachmentId: z.ZodString;
    fileName: z.ZodString;
    fileBytes: z.ZodNumber;
    fileHash: z.ZodString;
    sourceHash: z.ZodString;
    annotations: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        seq: z.ZodNumber;
        kind: z.ZodEnum<{
            text: "text";
            block: "block";
        }>;
        body: z.ZodString;
        quote: z.ZodString;
        prefix: z.ZodString;
        suffix: z.ZodString;
        startOffset: z.ZodNumber;
        blockStartId: z.ZodString;
        blockEndId: z.ZodString;
        blockSignature: z.ZodString;
        section: z.ZodString;
        lineStart: z.ZodNumber;
        lineEnd: z.ZodNumber;
        createdAt: z.ZodString;
    }, z.core.$strict>>;
    feedback: z.ZodString;
    createdAt: z.ZodString;
}, z.core.$strict>;
export declare const storedPendingReviewSchema: z.ZodUnion<readonly [z.ZodObject<{
    roundId: z.ZodString;
    annotations: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        seq: z.ZodNumber;
        kind: z.ZodEnum<{
            text: "text";
            block: "block";
        }>;
        body: z.ZodString;
        quote: z.ZodString;
        prefix: z.ZodString;
        suffix: z.ZodString;
        startOffset: z.ZodNumber;
        blockStartId: z.ZodString;
        blockEndId: z.ZodString;
        blockSignature: z.ZodString;
        section: z.ZodString;
        lineStart: z.ZodNumber;
        lineEnd: z.ZodNumber;
        createdAt: z.ZodString;
    }, z.core.$strict>>;
    createdAt: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    roundId: z.ZodString;
    draftAttachmentId: z.ZodString;
    fileName: z.ZodString;
    fileBytes: z.ZodNumber;
    fileHash: z.ZodString;
    sourceHash: z.ZodString;
    annotations: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        seq: z.ZodNumber;
        kind: z.ZodEnum<{
            text: "text";
            block: "block";
        }>;
        body: z.ZodString;
        quote: z.ZodString;
        prefix: z.ZodString;
        suffix: z.ZodString;
        startOffset: z.ZodNumber;
        blockStartId: z.ZodString;
        blockEndId: z.ZodString;
        blockSignature: z.ZodString;
        section: z.ZodString;
        lineStart: z.ZodNumber;
        lineEnd: z.ZodNumber;
        createdAt: z.ZodString;
    }, z.core.$strict>>;
    feedback: z.ZodString;
    createdAt: z.ZodString;
}, z.core.$strict>]>;
export declare const annotationDraftSchema: z.ZodObject<{
    sessionId: z.ZodString;
    path: z.ZodString;
    annotations: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        seq: z.ZodNumber;
        kind: z.ZodEnum<{
            text: "text";
            block: "block";
        }>;
        body: z.ZodString;
        quote: z.ZodString;
        prefix: z.ZodString;
        suffix: z.ZodString;
        startOffset: z.ZodNumber;
        blockStartId: z.ZodString;
        blockEndId: z.ZodString;
        blockSignature: z.ZodString;
        section: z.ZodString;
        lineStart: z.ZodNumber;
        lineEnd: z.ZodNumber;
        createdAt: z.ZodString;
    }, z.core.$strict>>;
    nextSeq: z.ZodNumber;
    pending: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        roundId: z.ZodString;
        annotations: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            seq: z.ZodNumber;
            kind: z.ZodEnum<{
                text: "text";
                block: "block";
            }>;
            body: z.ZodString;
            quote: z.ZodString;
            prefix: z.ZodString;
            suffix: z.ZodString;
            startOffset: z.ZodNumber;
            blockStartId: z.ZodString;
            blockEndId: z.ZodString;
            blockSignature: z.ZodString;
            section: z.ZodString;
            lineStart: z.ZodNumber;
            lineEnd: z.ZodNumber;
            createdAt: z.ZodString;
        }, z.core.$strict>>;
        createdAt: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        roundId: z.ZodString;
        draftAttachmentId: z.ZodString;
        fileName: z.ZodString;
        fileBytes: z.ZodNumber;
        fileHash: z.ZodString;
        sourceHash: z.ZodString;
        annotations: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            seq: z.ZodNumber;
            kind: z.ZodEnum<{
                text: "text";
                block: "block";
            }>;
            body: z.ZodString;
            quote: z.ZodString;
            prefix: z.ZodString;
            suffix: z.ZodString;
            startOffset: z.ZodNumber;
            blockStartId: z.ZodString;
            blockEndId: z.ZodString;
            blockSignature: z.ZodString;
            section: z.ZodString;
            lineStart: z.ZodNumber;
            lineEnd: z.ZodNumber;
            createdAt: z.ZodString;
        }, z.core.$strict>>;
        feedback: z.ZodString;
        createdAt: z.ZodString;
    }, z.core.$strict>]>>;
    createdAt: z.ZodString;
    updatedAt: z.ZodString;
}, z.core.$strict>;
export type Annotation = z.infer<typeof annotationSchema>;
export type PendingReview = z.infer<typeof pendingReviewSchema>;
export type LegacyPendingReview = z.infer<typeof legacyPendingReviewSchema>;
export type StoredAnnotationDraft = z.infer<typeof annotationDraftSchema>;
/** 记录里的当前 pending；旧版附件记录在读边界上丢掉。 */
export declare function pendingReviewOf(pending: StoredAnnotationDraft['pending']): PendingReview | undefined;
/** 应用层形状：读出来的记录只带当前 pending。 */
export type AnnotationDraft = Omit<StoredAnnotationDraft, 'pending'> & {
    pending?: PendingReview;
};
