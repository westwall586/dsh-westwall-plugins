/**
 * The per-turn change record is this plugin's only source of "updated" lines:
 * the newest `workspace/changes` event that lists the document, turned into the
 * line numbers the turn added or rewrote. DSH stays behind a narrow port, so the
 * choice between turns and sessions and the hunk arithmetic stay pure and
 * testable without a Host.
 */
import { realpath } from 'node:fs/promises'
import { isAbsolute, resolve, sep } from 'node:path'

/** The slice of one Session event the change record needs. */
export interface ChangeEventLike {
  readonly seq: number
  readonly type: string
  readonly time: number
  readonly data: { readonly turn: number }
}

/** One file listed by a turn summary. */
export interface ChangedFileLike {
  readonly path: string
}

/** The summary announced by one `workspace/changes` event. */
export interface ChangeSummaryLike {
  readonly turn: number
  readonly cwd: string
  readonly files: readonly ChangedFileLike[]
}

/** One unified-diff hunk; every body line keeps its `+`, `-`, or space prefix. */
export interface ChangeHunkLike {
  readonly newStart: number
  readonly newLines: number
  readonly lines: readonly string[]
}

/** One listed file's comparison, narrowed to what decides the marks. */
export type ChangeDiffLike =
  | {
    readonly kind: 'text'
    readonly hunks: readonly ChangeHunkLike[]
    readonly coarse: boolean
    /** Whether the file existed at turn start; false means this turn created it. */
    readonly before: boolean
    /** Whether the file existed at turn end. */
    readonly after: boolean
  }
  | { readonly kind: 'binary' }
  | { readonly kind: 'oversized' }

/** The live services behind the probe, one method per fact it needs. */
export interface ChangeMarksSources {
  events(sessionId: string): readonly ChangeEventLike[]
  summary(sessionId: string, seq: number): ChangeSummaryLike | undefined
  diff(sessionId: string, seq: number, index: number, signal: AbortSignal): Promise<ChangeDiffLike | undefined>
}

/** 1-based line numbers in the turn-end file that the turn added or rewrote, ascending, unique. */
export interface ChangeMarksView {
  readonly turn: number
  readonly lines: readonly number[]
  readonly coarse: boolean
  /**
   * The turn created the file. Its whole content is "added", so marking every
   * block would describe the file's birth as an update; the client renders no
   * marks at all for this view.
   */
  readonly created: boolean
}

/**
 * The turn-end lines a hunk set added or rewrote. A context line advances the
 * counter without marking it, and a removed line does not advance at all.
 * @param hunks - unified-diff hunks in file order.
 * @returns ascending unique 1-based line numbers.
 */
export function changedLinesOf(hunks: readonly ChangeHunkLike[]): number[] {
  const lines = new Set<number>()
  for (const hunk of hunks) {
    let line = hunk.newStart
    for (const body of hunk.lines) {
      if (body.startsWith('+')) {
        lines.add(line)
        line += 1
      } else if (body.startsWith(' ')) {
        line += 1
      }
    }
  }
  return [...lines].sort((left, right) => left - right)
}

/** A `\` separator from another platform is a separator here too. */
function portable(path: string): string {
  return sep === '\\' ? path : path.split('\\').join('/')
}

/** Symlink-resolved spelling when the file exists, the lexical one when it does not. */
async function canonical(path: string): Promise<string> {
  const lexical = resolve(portable(path))
  try {
    return await realpath(lexical)
  } catch {
    return lexical
  }
}

/** Whether one listed file names the document, relative to the summary's cwd or absolute. */
async function matches(file: string, cwd: string, canonicalTarget: string): Promise<boolean> {
  const listed = portable(file)
  const absolute = isAbsolute(listed) ? listed : resolve(portable(cwd), listed)
  return await canonical(absolute) === canonicalTarget
}

/** The index of the first listed file that names the document, or -1. */
async function indexOf(summary: ChangeSummaryLike, path: string): Promise<number> {
  // One target stat for the whole listing: a summary may name hundreds of files.
  const canonicalTarget = await canonical(path)
  for (let index = 0; index < summary.files.length; index += 1) {
    if (await matches(summary.files[index]!.path, summary.cwd, canonicalTarget)) return index
  }
  return -1
}

/**
 * The marks of the most recent top-level turn that touched one document,
 * chosen across the given sessions by event time. A turn listed the document
 * but has no usable comparison (gone, binary, oversized) yields null rather
 * than an older turn: the user is looking at the latest state.
 * @param sources - the live change record.
 * @param sessionIds - the document's session and the composer's session.
 * @param path - the document's canonical absolute path.
 * @param signal - cancels the comparison.
 * @returns the marks, or null when no turn can describe this document.
 */
export async function newestChangeMarks(
  sources: ChangeMarksSources,
  sessionIds: readonly string[],
  path: string,
  signal: AbortSignal,
): Promise<ChangeMarksView | null> {
  if (signal.aborted) return null
  const ids = [...new Set(sessionIds.filter(id => typeof id === 'string' && id !== ''))]
  if (ids.length === 0) return null

  let best: { sessionId: string, seq: number, index: number, turn: number, time: number } | null = null
  for (const sessionId of ids) {
    const events = sources.events(sessionId)
      .filter(event => event.type === 'workspace/changes')
      .sort((left, right) => right.seq - left.seq)
    for (const event of events) {
      const summary = sources.summary(sessionId, event.seq)
      if (summary === undefined) continue
      const index = await indexOf(summary, path)
      if (index < 0) continue
      if (best === null || event.time > best.time) {
        best = { sessionId, seq: event.seq, index, turn: summary.turn, time: event.time }
      }
      // Only the newest matching turn of one session can describe it.
      break
    }
  }
  if (best === null) return null

  const diff = await sources.diff(best.sessionId, best.seq, best.index, signal)
  if (signal.aborted || diff === undefined) return null
  if (diff.kind === 'binary' || diff.kind === 'oversized') return null
  const created = diff.before === false && diff.after === true
  if (diff.coarse) return { turn: best.turn, lines: [], coarse: true, created }
  return { turn: best.turn, lines: changedLinesOf(diff.hunks), coarse: false, created }
}
