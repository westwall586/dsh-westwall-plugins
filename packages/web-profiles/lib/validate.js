/** Boundary parsing for names, ports and descriptions coming from Remote input. */
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { isListenHostLiteral, LOOPBACK_HOST } from "./network.js";
export const PROFILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;
const RESERVED_STRUCTURAL = new Set(['.', '..', 'node_modules']);
/** A name of an existing profile directory, safe to join under the profiles root. */
export function isSafeExistingName(value) {
    return typeof value === 'string'
        && value.length > 0
        && value.length <= 255
        && !value.startsWith('.')
        && !/[\\/\0]/.test(value)
        && !RESERVED_STRUCTURAL.has(value)
        && value !== 'desktop';
}
export function normalizeProfileName(raw) {
    if (typeof raw !== 'string')
        throw new Error('请输入英文名');
    const name = raw.trim();
    if (name === '')
        throw new Error('请输入英文名');
    if (!PROFILE_NAME_PATTERN.test(name)) {
        throw new Error('英文名只能包含字母、数字、点、下划线和连字符，以字母或数字开头，最长 48 个字符');
    }
    if (RESERVED_STRUCTURAL.has(name))
        throw new Error(`「${name}」是保留名称，不能用作 Profile 名称`);
    return name;
}
/** Parse an integer port from JSON input; numeric strings are accepted for form fallbacks. */
export function parsePort(raw) {
    const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : raw;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1024 || value > 65535) {
        throw new Error('端口必须是 1024–65535 的整数');
    }
    return value;
}
export function normalizeDescription(raw) {
    if (raw === undefined || raw === null)
        return '';
    if (typeof raw !== 'string')
        throw new Error('描述必须是一行文本');
    if (/[\r\n]/.test(raw))
        throw new Error('描述只能是一行，最长 80 个字符');
    const description = raw.trim();
    if ([...description].length > 80)
        throw new Error('描述最长 80 个字符');
    return description;
}
/**
 * Parse the configured listen address. Missing or empty input means the
 * fallback (the current host when editing, loopback when creating).
 */
export function normalizeListenHost(raw, fallback = LOOPBACK_HOST) {
    if (raw === undefined || raw === null)
        return fallback;
    if (typeof raw !== 'string')
        throw new Error('监听地址无效');
    const host = raw.trim();
    if (host === '')
        return fallback;
    if (host === '0.0.0.0' || host === '::') {
        throw new Error('不能用通配地址监听，请选择本机的一个 IPv4 地址');
    }
    if (!isListenHostLiteral(host))
        throw new Error('监听地址必须是本机的 IPv4 地址');
    return host;
}
/** Expand `~` and require an absolute DSH_HOME path. */
export function normalizeDshHome(raw, userHome = homedir()) {
    if (typeof raw !== 'string')
        throw new Error('DSH_HOME 必须是目录路径');
    let text = raw.trim();
    if (text === '')
        throw new Error('请输入 DSH_HOME 目录');
    if (text === '~')
        text = userHome;
    else if (text.startsWith('~/') || text.startsWith('~\\'))
        text = join(userHome, text.slice(2));
    if (!isAbsolute(text))
        throw new Error('DSH_HOME 必须是绝对路径或以 ~/ 开头');
    return resolve(text);
}
//# sourceMappingURL=validate.js.map