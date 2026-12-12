/** Run one command without touching the process, so every branch is testable. */
import type { Extension } from '../extensions.ts'
import type { Diagnostic } from '../validate/types.ts'
import { parseArgs, UsageError } from './args.ts'
import { ReadError, TooLargeError } from './read.ts'
import {
  failureLine,
  renderDiagnostics,
  renderExtensionJson,
  renderIndex,
  renderIndexJson,
  renderValidateJson,
  usageFailure,
  validateErrorsSummary,
} from './report.ts'

export interface RunDeps {
  version: string
  registry: readonly Extension[]
  /** The installed documentation for one extension id, or undefined when absent. */
  readDoc(id: string): string | undefined
  /** The resolved validate target, read once. */
  readTarget(target: string): string
  isStdinTTY: boolean
  validate(text: string): Promise<Diagnostic[]>
}

export interface RunResult {
  code: 0 | 1
  stdout: string
  stderr: string
}

function messageOf(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw.split('\n')[0] ?? ''
}

/** Map any failure to its contract code and channel rules. */
export function failureResult(error: unknown): RunResult {
  if (error instanceof UsageError) {
    return { code: 1, stdout: '', stderr: usageFailure(error.message) }
  }
  if (error instanceof TooLargeError) {
    return { code: 1, stdout: '', stderr: `${failureLine('target/too-large', '输入过大', error.message)}\n` }
  }
  if (error instanceof ReadError) {
    return { code: 1, stdout: '', stderr: `${failureLine('io/read-error', '读取失败', error.message)}\n` }
  }
  return { code: 1, stdout: '', stderr: `${failureLine('internal', '内部错误', messageOf(error))}\n` }
}

function runExtensions(command: { id?: string, json: boolean }, deps: RunDeps): RunResult {
  if (command.id === undefined) {
    return { code: 0, stdout: command.json ? renderIndexJson(deps.registry) : renderIndex(deps.registry), stderr: '' }
  }
  const extension = deps.registry.find(entry => entry.id === command.id)
  if (extension === undefined) throw new UsageError(`未知扩展 ${command.id}`)
  const doc = deps.readDoc(extension.id)
  if (doc === undefined) throw new ReadError(`扩展说明文件缺失：${extension.id}.md，请重新安装`)
  return { code: 0, stdout: command.json ? renderExtensionJson(extension, doc) : doc, stderr: '' }
}

async function runValidate(command: { target: string, json: boolean }, deps: RunDeps): Promise<RunResult> {
  if (command.target === '-' && deps.isStdinTTY) throw new UsageError('validate - 需要标准输入，但当前是终端')
  const diagnostics = await deps.validate(deps.readTarget(command.target))
  const errors = diagnostics.filter(diagnostic => diagnostic.severity === 'error').length
  return {
    code: errors > 0 ? 1 : 0,
    stdout: command.json ? renderValidateJson(diagnostics) : renderDiagnostics(diagnostics),
    stderr: errors > 0 ? `${validateErrorsSummary(errors)}\n` : '',
  }
}

/**
 * Run one command line.
 * @param argv - the arguments after the program name.
 * @param deps - everything the run needs from the process and the engines.
 * @returns the exit code and both output channels.
 */
export async function run(argv: readonly string[], deps: RunDeps): Promise<RunResult> {
  try {
    const command = parseArgs(argv)
    switch (command.kind) {
      case 'version':
        return { code: 0, stdout: `${deps.version}\n`, stderr: '' }
      case 'extensions':
        return runExtensions(command, deps)
      case 'validate':
        return await runValidate(command, deps)
    }
  } catch (error) {
    return failureResult(error)
  }
}
