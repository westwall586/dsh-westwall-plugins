/** 只读取 wiki 笔记 frontmatter 中看板需要的四个字段。 */
/** 缺失字段使用的默认值。 */
export function emptyFrontmatter() {
    return { type: '', domains: [], aliases: [], description: '' };
}
/** 去掉 YAML 单行标量外层成对的引号；内部引号按原样保留。 */
function unquote(raw) {
    const text = raw.trim();
    if (text.length < 2)
        return text;
    const first = text[0];
    const last = text[text.length - 1];
    if (first === last && (first === '"' || first === "'")) {
        const inner = text.slice(1, -1);
        return first === '"' ? inner.replace(/\\"/g, '"') : inner.replace(/''/g, "'");
    }
    return text;
}
/** 解析一个简单行内列表 `[a, b]`。 */
function inlineList(value) {
    const inner = value.slice(1, -1).trim();
    if (inner === '')
        return [];
    // 真实数据不依赖带逗号的引号项；这里按逗号切分足够，且不会引入 YAML 依赖。
    return inner.split(',').map(part => unquote(part)).filter(part => part !== '');
}
/**
 * 解析文件开头的 frontmatter 块。
 * @param head 文件开头的一段文本；只需包含 frontmatter。
 * @returns 四个字段的解析结果；缺失或无法解析时返回默认值。
 */
export function parseFrontmatter(head) {
    const result = emptyFrontmatter();
    const lines = head.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (lines[0]?.trim() !== '---')
        return result;
    let end = -1;
    for (let index = 1; index < lines.length; index++) {
        if (lines[index].trim() === '---') {
            end = index;
            break;
        }
    }
    if (end === -1)
        return result;
    let arrayKey = null;
    for (const line of lines.slice(1, end)) {
        const item = /^\s*-\s+(.*)$/.exec(line);
        if (item !== null && arrayKey !== null) {
            const value = unquote(item[1]);
            if (value !== '')
                result[arrayKey].push(value);
            continue;
        }
        const field = /^([A-Za-z0-9_-]+):(?:[ \t]*(.*))?$/.exec(line);
        if (field === null) {
            arrayKey = null;
            continue;
        }
        const [, key, inline = ''] = field;
        arrayKey = null;
        if (key === 'domains' || key === 'aliases') {
            const value = inline.trim();
            if (value === '')
                arrayKey = key;
            else if (value === '[]')
                result[key] = [];
            else if (value.startsWith('[') && value.endsWith(']'))
                result[key] = inlineList(value);
            else {
                const single = unquote(value);
                result[key] = single === '' ? [] : [single];
            }
        }
        else if (key === 'type') {
            result.type = unquote(inline);
        }
        else if (key === 'description') {
            result.description = unquote(inline);
        }
    }
    return result;
}
//# sourceMappingURL=frontmatter.js.map