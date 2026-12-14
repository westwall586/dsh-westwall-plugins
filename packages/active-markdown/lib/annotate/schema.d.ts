/**
 * 批注草稿的存储结构。记录在 domain 打开的边界上用 zod 校验一次，Host 内部按
 * 推断出的类型使用。`pending` 是反馈附件加入输入框时冻结的待发送记录，发送或
 * 移除后由客户端清掉。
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
    pending: z.ZodOptional<z.ZodObject<{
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
    }, z.core.$strict>>;
    createdAt: z.ZodString;
    updatedAt: z.ZodString;
}, z.core.$strict>;
export type Annotation = z.infer<typeof annotationSchema>;
export type PendingReview = z.infer<typeof pendingReviewSchema>;
export type AnnotationDraft = z.infer<typeof annotationDraftSchema>;
