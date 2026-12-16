import type { KbNote, KbSnapshotResult } from './contract.ts';
/**
 * 创建时间取 birthtime；不可用或为 0 时退回 mtime。
 * @param birthtimeMs 文件系统报告的创建时间。
 * @param mtimeMs 文件系统报告的修改时间。
 * @returns 毫秒时间戳。
 */
export declare function createdAtOf(birthtimeMs: number, mtimeMs: number): number;
/** 按 createdAt 降序、id 升序排序，保证快照与搜索结果的顺序稳定。 */
export declare function sortNotes(notes: readonly KbNote[]): KbNote[];
/**
 * 扫描一个知识库根目录下的 `wiki/**\/*.md`。
 * @param root 用户配置的知识库根目录，已 trim。
 * @returns 快照，或未配置 / 可预期的路径错误。
 */
export declare function scanKnowledgeBase(root: string): Promise<KbSnapshotResult>;
