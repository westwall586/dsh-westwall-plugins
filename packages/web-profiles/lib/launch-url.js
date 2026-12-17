/** Validate the URL printed by `dsh web:` before it is written or returned. */
export function checkLaunchUrl(raw, expectedHost, expectedPort) {
    const text = raw.trim();
    let url;
    try {
        url = new URL(text);
    }
    catch {
        return { ok: false, reason: '登录地址格式无效' };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
        return { ok: false, reason: '登录地址不是 HTTP(S) 地址' };
    if (url.hostname !== expectedHost)
        return { ok: false, reason: '登录地址的主机与监听地址不一致' };
    if (url.port !== String(expectedPort))
        return { ok: false, reason: '登录地址端口与配置不一致' };
    if (url.username !== '' || url.password !== '')
        return { ok: false, reason: '登录地址不应包含用户名或密码' };
    const token = url.searchParams.get('token');
    if (token === null || token === '')
        return { ok: false, reason: '登录地址缺少 token' };
    return { ok: true, url: text, token };
}
//# sourceMappingURL=launch-url.js.map