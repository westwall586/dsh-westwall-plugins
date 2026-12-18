/** Open a user terminal and leave the resume command at its prompt. */
import type { ClientContext, TerminalView } from './context.ts'

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export type TerminalOpenProblem = 'open-failed' | 'no-tab' | 'unavailable' | 'timeout' | 'failed' | 'not-writable'

export type TerminalOpenResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: TerminalOpenProblem; readonly detail?: string }

function ready(state: ReturnType<TerminalView['state']['getSnapshot']>): boolean {
  return state.writable && state.phase === 'connected'
}

/** The view is writable before a new shell has drawn its prompt. */
const PROMPT_READY_MARKER = '\u001b[?2004h'
const MARKER_SETTLE_MS = 80
const FALLBACK_SETTLE_MS = 400
const ANSI_CSI = /\u001b\[[0-?]*[ -/]*[@-~]/g
const ANSI_OSC = /\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g
const ANSI_CHARSET = /\u001b[()][0-9A-Za-z]/g
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f]/g
const OBSERVE_TAIL = 128

function hasVisibleText(text: string): boolean {
  return text.replace(ANSI_CSI, '').replace(ANSI_OSC, '').replace(ANSI_CHARSET, '').replace(CONTROL_CHARS, '').trim().length > 0
}

async function waitForTerminal(view: TerminalView, timeoutMs: number): Promise<TerminalOpenResult> {
  return new Promise(resolve => {
    let finished = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let settle: ReturnType<typeof setTimeout> | undefined
    let tail = ''
    let sawVisibleOutput = false
    let sawPromptReady = false
    let off: () => void = () => {}
    const finish = (result: TerminalOpenResult): void => {
      if (finished) return
      finished = true
      if (timer !== undefined) clearTimeout(timer)
      if (settle !== undefined) clearTimeout(settle)
      off()
      resolve(result)
    }
    timer = setTimeout(() => finish({ ok: false, problem: 'timeout' }), timeoutMs)
    const observe = (): void => {
      if (finished) return
      const state = view.state.getSnapshot()
      if (state.phase === 'failed') {
        finish({ ok: false, problem: 'failed', ...(state.error === undefined ? {} : { detail: state.error }) })
        return
      }
      if (state.phase !== 'connected' || state.render === undefined) {
        tail = ''
        sawVisibleOutput = false
        sawPromptReady = false
        if (settle !== undefined) {
          clearTimeout(settle)
          settle = undefined
        }
        return
      }
      const frame = state.render.frame
      const text = frame.type === 'snapshot' ? frame.screen : frame.data
      const combined = tail + text
      tail = combined.slice(-OBSERVE_TAIL)
      if (hasVisibleText(tail)) sawVisibleOutput = true
      if (sawVisibleOutput && combined.includes(PROMPT_READY_MARKER)) sawPromptReady = true
      if (!ready(state) || !sawVisibleOutput) {
        if (settle !== undefined) {
          clearTimeout(settle)
          settle = undefined
        }
        return
      }
      if (settle !== undefined) clearTimeout(settle)
      settle = setTimeout(() => {
        settle = undefined
        const current = view.state.getSnapshot()
        if (ready(current)) finish({ ok: true })
        else observe()
      }, sawPromptReady ? MARKER_SETTLE_MS : FALLBACK_SETTLE_MS)
    }
    off = view.state.subscribe(observe)
    observe()
  })
}

/**
 * Type the command but do not press Enter. A failure carries a stable code;
 * the caller owns its language and may log the optional detail.
 */
export async function openTerminalWithCommand(
  ctx: Pick<ClientContext, 'sidebarRight' | 'webTerminals'>,
  sessionId: string,
  command: string,
): Promise<TerminalOpenResult> {
  const sidebar = ctx.sidebarRight
  const terminals = ctx.webTerminals
  const before = new Set(sidebar.openTabs.getSnapshot().filter(tab => tab.sessionId === sessionId).map(tab => tab.tabId))
  try {
    if (typeof sidebar.openTabIn === 'function') sidebar.openTabIn(sessionId, 'terminal', {})
    else sidebar.openTab('terminal', {})
  } catch (error: unknown) {
    return { ok: false, problem: 'open-failed', detail: errorText(error) }
  }
  const deadline = Date.now() + 5000
  let opened: { readonly tabId: string; readonly contentId: string } | undefined
  while (Date.now() < deadline) {
    opened = sidebar.openTabs.getSnapshot()
      .find(tab => tab.sessionId === sessionId && tab.kind === 'terminal' && !before.has(tab.tabId))
    if (opened !== undefined) break
    await wait(20)
  }
  if (opened === undefined) return { ok: false, problem: 'no-tab' }
  let view: TerminalView
  try {
    view = terminals.view(sessionId, opened.tabId, opened.contentId)
  } catch (error: unknown) {
    return { ok: false, problem: 'unavailable', detail: errorText(error) }
  }
  const notReady = await waitForTerminal(view, 20_000)
  if (!notReady.ok) return notReady
  // TerminalView.write silently drops input when the attachment lost input
  // control between the readiness notification and this call.
  if (!ready(view.state.getSnapshot())) return { ok: false, problem: 'not-writable' }
  view.write(command)
  return { ok: true }
}
