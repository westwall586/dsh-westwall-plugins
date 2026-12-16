/** 知识库看板的 Host / Client 共享数据契约。 */
/** 无法读取知识库时的错误码。 */
export type KbSnapshotErrorCode = 'invalid-path' | 'missing-wiki' | 'scan-failed';
/** 一篇 wiki 笔记的元数据，不含正文。 */
export interface KbNote {
    /** 相对 `wiki/` 的 POSIX 路径，例如 `opensource/foo.md`。 */
    id: string;
    /** 可直接打开的绝对路径。 */
    path: string;
    /** 文件名去掉末尾 `.md`。 */
    title: string;
    /** 缺失时为空字符串。 */
    type: string;
    domains: string[];
    aliases: string[];
    description: string;
    /** 文件系统创建时间，毫秒时间戳；无法取得时退回修改时间。 */
    createdAt: number;
}
/** 一次扫描得到的 wiki 范围快照。 */
export interface KbSnapshot {
    generatedAt: number;
    scope: 'wiki';
    total: number;
    /** 按 createdAt 降序，再按 id 升序。 */
    notes: KbNote[];
}
/** Host 快照请求的预期结果，不用异常表达未配置或路径错误。 */
export type KbSnapshotResult = {
    status: 'ok';
    snapshot: KbSnapshot;
} | {
    status: 'unconfigured';
} | {
    status: 'error';
    code: KbSnapshotErrorCode;
    message: string;
};
