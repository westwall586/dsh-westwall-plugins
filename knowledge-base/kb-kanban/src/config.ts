import z from '@deepseek-ai/schemastery'

// 推断出的 builder 类型指向一个本包未直接依赖的 cosmokit 辅助类型；用 unknown 保持产物
// 声明可移植。loader 使用运行时 schema，读取则由 knowledgeBasePathOf 完成。
export const Config: unknown = z.object({
  knowledgeBasePath: z.string().default('').volatile(),
})

function deref(value: unknown): unknown {
  if (typeof value === 'object' && value !== null) {
    const candidate = value as { get?: unknown }
    if (typeof candidate.get === 'function') return (candidate.get as () => unknown)()
  }
  return value
}

/** 读取当前配置的知识库目录；首尾空白总是先去掉。 */
export function knowledgeBasePathOf(raw: unknown): string {
  const node = deref(raw)
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return ''
  const path = deref((node as Record<string, unknown>).knowledgeBasePath)
  return typeof path === 'string' ? path.trim() : ''
}
