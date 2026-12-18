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

async function waitForTerminal(view: TerminalView, timeoutMs: number): Promise<TerminalOpenResult> {
  const snapshot = view.state.getSnapshot()
  if (ready(snapshot)) return { ok: true }
  if (snapshot.phase === 'failed') return { ok: false, problem: 'failed', ...(snapshot.error === undefined ? {} : { detail: snapshot.error }) }
  return new Promise(resolve => {
    let finished = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let off: () => void = () => {}
    const finish = (result: TerminalOpenResult): void => {
      if (finished) return
      finished = true
      if (timer !== undefined) clearTimeout(timer)
      off()
      resolve(result)
    }
    timer = setTimeout(() => finish({ ok: false, problem: 'timeout' }), timeoutMs)
    off = view.state.subscribe(() => {
      const state = view.state.getSnapshot()
      if (ready(state)) finish({ ok: true })
      else if (state.phase === 'failed') {
        finish({ ok: false, problem: 'failed', ...(state.error === undefined ? {} : { detail: state.error }) })
      }
    })
    const state = view.state.getSnapshot()
    if (ready(state)) finish({ ok: true })
    else if (state.phase === 'failed') {
      finish({ ok: false, problem: 'failed', ...(state.error === undefined ? {} : { detail: state.error }) })
    }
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
