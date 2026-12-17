const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export type LaunchUrlCheck =
  | { ok: true; url: string; token: string }
  | { ok: false; reason: string }

/** Validate the URL printed by `dsh web:` before it is written or returned. */
export function checkLaunchUrl(raw: string, expectedPort: number): LaunchUrlCheck {
  const text = raw.trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, reason: '登录地址格式无效' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: '登录地址不是 HTTP(S) 地址' }
  if (!LOOPBACK_HOSTS.has(url.hostname)) return { ok: false, reason: '登录地址不是本机回环地址' }
  if (url.port !== String(expectedPort)) return { ok: false, reason: '登录地址端口与配置不一致' }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: '登录地址不应包含用户名或密码' }
  const token = url.searchParams.get('token')
  if (token === null || token === '') return { ok: false, reason: '登录地址缺少 token' }
  return { ok: true, url: text, token }
}
