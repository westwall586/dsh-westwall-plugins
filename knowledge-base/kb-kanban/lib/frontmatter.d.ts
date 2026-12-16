/** 只读取 wiki 笔记 frontmatter 中看板需要的四个字段。 */
export interface KbFrontmatter {
    type: string;
    domains: string[];
    aliases: string[];
    description: string;
}
/** 缺失字段使用的默认值。 */
export declare function emptyFrontmatter(): KbFrontmatter;
/**
 * 解析文件开头的 frontmatter 块。
 * @param head 文件开头的一段文本；只需包含 frontmatter。
 * @returns 四个字段的解析结果；缺失或无法解析时返回默认值。
 */
export declare function parseFrontmatter(head: string): KbFrontmatter;
