/** 与 DSH 的 sessionFileAddress 相同的文件地址拼法。 */

function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ':')
}

/**
 * 构造可交给右侧栏文件查看器的地址。路径逐段编码，保留 `/` 与冒号。
 * @param sessionId 当前 Session id。
 * @param path 笔记的绝对路径。
 */
export function sessionFileAddress(sessionId: string, path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  return `dsh-resource://file/session/${encodeSegment(sessionId)}/${normalized.split('/').map(encodeSegment).join('/')}`
}
