/** Resolve one validate target: a file or one read of standard input. */
import { readFileSync, statSync } from 'node:fs'
import { UsageError } from './args.ts'

/** UTF-8 byte ceiling for both files and standard input. */
export const MAX_BYTES = 2 * 1024 * 1024

/** A target that cannot be read. */
export class ReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReadError'
  }
}

/** A target larger than {@link MAX_BYTES}. */
export class TooLargeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TooLargeError'
  }
}

export interface ReadOptions {
  isStdinTTY: boolean
  /** Test seam; defaults to one read of file descriptor 0. */
  readStdin?: () => string | Uint8Array
}

function errnoOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function decode(input: string | Uint8Array): string {
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input)
  // A leading BOM is not content and must not shift line numbers.
  return text.startsWith('\uFEFF') ? text.slice(1) : text
}

function assertSize(bytes: number): void {
  if (bytes > MAX_BYTES) throw new TooLargeError(`${bytes} 字节超过上限 ${MAX_BYTES} 字节`)
}

/**
 * Read one validate target.
 * @param target - a path, or `-` for standard input.
 * @param options - TTY detection and the stdin seam.
 * @returns the decoded text without a leading BOM.
 * @throws UsageError for `-` on a TTY, ReadError for an unreadable target, TooLargeError over the limit.
 */
export function readTarget(target: string, options: ReadOptions): string {
  if (target === '-') {
    if (options.isStdinTTY) throw new UsageError('validate - 需要标准输入，但当前是终端')
    let input: string | Uint8Array
    try {
      input = options.readStdin === undefined ? readFileSync(0) : options.readStdin()
    } catch {
      throw new ReadError('无法读取标准输入')
    }
    assertSize(typeof input === 'string' ? Buffer.byteLength(input, 'utf8') : input.byteLength)
    return decode(input)
  }

  let size: number
  try {
    const stats = statSync(target)
    if (!stats.isFile()) throw new ReadError(`${target} 不是普通文件`)
    size = stats.size
  } catch (error) {
    if (error instanceof ReadError) throw error
    const code = errnoOf(error)
    if (code === 'ENOENT') throw new ReadError(`找不到文件 ${target}`)
    if (code === 'EACCES' || code === 'EPERM') throw new ReadError(`没有读取权限 ${target}`)
    throw new ReadError(`无法读取 ${target}`)
  }
  assertSize(size)

  try {
    const data = readFileSync(target)
    // The stat above can be stale if the file changes between the calls.
    assertSize(data.byteLength)
    return decode(data)
  } catch (error) {
    if (error instanceof TooLargeError) throw error
    throw new ReadError(`无法读取 ${target}`)
  }
}
