/** Deterministic renderings of reports, failures, and JSON payloads. */
import type { Extension } from '../extensions.ts'
import type { Diagnostic } from '../validate/types.ts'
import { USAGE_TEXT } from './usage.ts'

/** One failure line: `[code] what happened: cause (position)`. */
export function failureLine(code: string, what: string, cause: string, position?: string): string {
  const where = position === undefined ? '' : `（${position}）`
  return `[${code}] ${what}：${cause}${where}`
}

/** A usage failure followed by the fixed usage text. */
export function usageFailure(message: string): string {
  return `${failureLine('usage', '参数错误', message)}\n${USAGE_TEXT}\n`
}

/** Human diagnostics, one per line, with `-` for an unknown column. */
export function renderDiagnostics(diagnostics: readonly Diagnostic[]): string {
  if (diagnostics.length === 0) return ''
  const lines = diagnostics.map(diagnostic =>
    `${diagnostic.line}:${diagnostic.column ?? '-'} ${diagnostic.severity} ${diagnostic.code} ${diagnostic.message}`,
  )
  return `${lines.join('\n')}\n`
}

/** The `validate --json` payload. */
export function renderValidateJson(diagnostics: readonly Diagnostic[]): string {
  const ok = diagnostics.every(diagnostic => diagnostic.severity !== 'error')
  return `${JSON.stringify({
    schema: 1,
    ok,
    diagnostics: diagnostics.map(diagnostic => ({
      severity: diagnostic.severity,
      code: diagnostic.code,
      line: diagnostic.line,
      column: diagnostic.column,
      message: diagnostic.message,
    })),
  }, null, 2)}\n`
}

/** The `extensions` index as text, in registry order. */
export function renderIndex(registry: readonly Extension[]): string {
  return `${registry.map(extension => `${extension.id}\t${extension.title}\t${extension.summary}`).join('\n')}\n`
}

/** The `extensions --json` index payload. */
export function renderIndexJson(registry: readonly Extension[]): string {
  return `${JSON.stringify({
    schema: 1,
    extensions: registry.map(extension => ({
      id: extension.id,
      title: extension.title,
      summary: extension.summary,
    })),
  }, null, 2)}\n`
}

/** The `extensions <id> --json` payload, doc included verbatim. */
export function renderExtensionJson(extension: Extension, doc: string): string {
  return `${JSON.stringify({
    schema: 1,
    id: extension.id,
    title: extension.title,
    summary: extension.summary,
    doc,
  }, null, 2)}\n`
}

/** The fixed summary that accompanies a report containing at least one error. */
export function validateErrorsSummary(errors: number): string {
  return `[validate/errors] 校验失败：${errors} 个 error（报告已在 stdout）`
}
