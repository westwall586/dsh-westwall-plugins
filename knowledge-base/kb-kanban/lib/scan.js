/** 扫描知识库的 wiki 目录，产出只含元数据的快照。 */
import { lstat, open, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { parseFrontmatter } from "./frontmatter.js";
/** frontmatter 只会出现在文件开头，读取超过这一段没有意义。 */
const HEAD_BYTES = 64 * 1024;
/**
 * 创建时间取 birthtime；不可用或为 0 时退回 mtime。
 * @param birthtimeMs 文件系统报告的创建时间。
 * @param mtimeMs 文件系统报告的修改时间。
 * @returns 毫秒时间戳。
 */
export function createdAtOf(birthtimeMs, mtimeMs) {
    if (Number.isFinite(birthtimeMs) && birthtimeMs > 0)
        return birthtimeMs;
    return Number.isFinite(mtimeMs) && mtimeMs > 0 ? mtimeMs : 0;
}
/** 按 createdAt 降序、id 升序排序，保证快照与搜索结果的顺序稳定。 */
export function sortNotes(notes) {
    return [...notes].sort((left, right) => right.createdAt - left.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
}
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
function failure(code, message) {
    return { status: 'error', code, message };
}
async function readHead(file) {
    const handle = await open(file, 'r');
    try {
        const buffer = Buffer.allocUnsafe(HEAD_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
        return buffer.toString('utf8', 0, bytesRead);
    }
    finally {
        await handle.close();
    }
}
async function noteOf(file, name, wiki) {
    const info = await stat(file);
    const head = await readHead(file);
    const frontmatter = parseFrontmatter(head);
    return {
        id: relative(wiki, file).split(sep).join('/'),
        path: file,
        title: name.replace(/\.md$/i, ''),
        type: frontmatter.type,
        domains: frontmatter.domains,
        aliases: frontmatter.aliases,
        description: frontmatter.description,
        createdAt: createdAtOf(info.birthtimeMs, info.mtimeMs),
    };
}
async function walk(dir, wiki, notes) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        // 不跟随符号链接：链接文件与链接目录都不进入结果。
        if (entry.isSymbolicLink())
            continue;
        const file = join(dir, entry.name);
        if (entry.isDirectory()) {
            await walk(file, wiki, notes);
            continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md'))
            continue;
        try {
            notes.push(await noteOf(file, entry.name, wiki));
        }
        catch {
            // 单篇读取失败不拖垮整次快照。
        }
    }
}
/**
 * 扫描一个知识库根目录下的 `wiki/**\/*.md`。
 * @param root 用户配置的知识库根目录，已 trim。
 * @returns 快照，或未配置 / 可预期的路径错误。
 */
export async function scanKnowledgeBase(root) {
    if (root === '')
        return { status: 'unconfigured' };
    if (!isAbsolute(root))
        return failure('invalid-path', `知识库目录必须是绝对路径：${root}`);
    try {
        const info = await stat(root);
        if (!info.isDirectory())
            return failure('invalid-path', `知识库目录不是目录：${root}`);
        await readdir(root);
    }
    catch (error) {
        return failure('invalid-path', `知识库目录不存在或不可读：${messageOf(error)}`);
    }
    const wiki = join(root, 'wiki');
    try {
        // wiki 是扫描根下的一个条目；它本身是符号链接时不跟随。
        const info = await lstat(wiki);
        if (!info.isDirectory())
            return failure('missing-wiki', `知识库目录缺少 wiki 目录：${wiki}`);
        await readdir(wiki);
    }
    catch (error) {
        return failure('missing-wiki', `知识库目录缺少可读的 wiki 目录：${messageOf(error)}`);
    }
    const notes = [];
    try {
        await walk(wiki, wiki, notes);
    }
    catch (error) {
        return failure('scan-failed', `扫描 wiki 目录失败：${messageOf(error)}`);
    }
    const sorted = sortNotes(notes);
    return {
        status: 'ok',
        snapshot: {
            generatedAt: Date.now(),
            scope: 'wiki',
            total: sorted.length,
            notes: sorted,
        },
    };
}
//# sourceMappingURL=scan.js.map