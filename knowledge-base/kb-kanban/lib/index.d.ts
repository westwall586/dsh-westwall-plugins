/** 知识库看板的宿主半体：暴露只读的 wiki 快照。 */
import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { KbSnapshotResult } from './contract.ts';
export type { KbNote, KbSnapshot, KbSnapshotErrorCode, KbSnapshotResult } from './contract.ts';
export { Config } from './config.ts';
export default class KbKanban extends TypertRemoteService {
    static Config: unknown;
    /** 构造时的插件上下文；Remote 调用时 this.ctx 会指向调用方，不能用来读本插件配置。 */
    private readonly owner;
    constructor(ctx: Context);
    /** 每次调用都重新扫描磁盘；配置从 loader 的当前文档读取，不缓存旧路径。 */
    snapshot(): Promise<KbSnapshotResult>;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        /** 知识库看板的宿主服务，由插件行注册。 */
        kbKanban: KbKanban;
    }
}
