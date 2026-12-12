/** Parse one argv array into a command, rejecting everything the contract does not allow. */

/** A rejected command line; the runner maps it to `[usage]`. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UsageError'
  }
}

export type Command =
  | { kind: 'extensions', id?: string, json: boolean }
  | { kind: 'validate', target: string, json: boolean }
  | { kind: 'version' }

function extensionsCommand(rest: readonly string[]): Command {
  let id: string | undefined
  let json = false
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg.startsWith('-')) throw new UsageError(`未知选项 ${arg}`)
    if (json) throw new UsageError('--json 必须跟在操作数之后')
    if (id !== undefined) throw new UsageError('操作数至多一个')
    id = arg
  }
  return id === undefined ? { kind: 'extensions', json } : { kind: 'extensions', id, json }
}

function validateCommand(rest: readonly string[]): Command {
  let target: string | undefined
  let json = false
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (target === undefined) {
      if (arg.startsWith('-') && arg !== '-') throw new UsageError(`未知选项 ${arg}`)
      if (json) throw new UsageError('--json 必须跟在操作数之后')
      target = arg
      continue
    }
    if (arg.startsWith('-')) throw new UsageError(`未知选项 ${arg}`)
    throw new UsageError('操作数至多一个')
  }
  if (target === undefined) throw new UsageError('validate 需要一个文件路径或 -')
  return { kind: 'validate', target, json }
}

/**
 * Parse a command line.
 * @param argv - the arguments after the program name.
 * @returns the command.
 * @throws UsageError when the line violates the contract.
 */
export function parseArgs(argv: readonly string[]): Command {
  const head = argv[0]
  if (head === undefined) throw new UsageError('缺少子命令')
  const rest = argv.slice(1)
  if (head === '--version') {
    if (rest.length > 0) throw new UsageError('--version 不接受其他参数')
    return { kind: 'version' }
  }
  if (head === 'extensions') return extensionsCommand(rest)
  if (head === 'validate') return validateCommand(rest)
  throw new UsageError(`未知子命令 ${head}`)
}
