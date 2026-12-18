/** Open a user terminal and leave the resume command at its prompt. */
import type { ClientContext, TerminalView } from './context.ts'

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function waitForTerminal(view: TerminalView, timeoutMs: number): Promise<string | undefined> {
  const snapshot = view.state.getSnapshot()
  const ready = (state: typeof snapshot): boolean => state.writable && state.phase === 'connected'
  if (ready(snapshot)) return undefined
  if (snapshot.phase === 'failed') return snapshot.error ?? '终端启动失败。'
  return new Promise(resolve => {
    let finished = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let off: () => void = () => {}
    const finish = (error: string | undefined): void => {
      if (finished) return
      finished = true
      if (timer !== undefined) clearTimeout(timer)
      off()
      resolve(error)
    }
    timer = setTimeout(() => finish('终端没有在预期时间内准备好。'), timeoutMs)
    off = view.state.subscribe(() => {
      const state = view.state.getSnapshot()
      if (ready(state)) finish(undefined)
      else if (state.phase === 'failed') finish(state.error ?? '终端启动失败。')
    })
    const state = view.state.getSnapshot()
    if (ready(state)) finish(undefined)
    else if (state.phase === 'failed') finish(state.error ?? '终端启动失败。')
  })
}

/**
 * Type the command but do not press Enter. Returns an error message, or
 * undefined once the text has been written to the terminal.
 */
export async function openTerminalWithCommand(
  ctx: Pick<ClientContext, 'sidebarRight' | 'webTerminals'>,
  sessionId: string,
  command: string,
): Promise<string | undefined> {
  const sidebar = ctx.sidebarRight
  const terminals = ctx.webTerminals
  const before = new Set(sidebar.openTabs.getSnapshot().filter(tab => tab.sessionId === sessionId).map(tab => tab.tabId))
  try {
    if (typeof sidebar.openTabIn === 'function') sidebar.openTabIn(sessionId, 'terminal', {})
    else sidebar.openTab('terminal', {})
  } catch (error: unknown) {
    return errorText(error)
  }
  const deadline = Date.now() + 5000
  let opened: { readonly tabId: string; readonly contentId: string } | undefined
  while (Date.now() < deadline) {
    opened = sidebar.openTabs.getSnapshot()
      .find(tab => tab.sessionId === sessionId && tab.kind === 'terminal' && !before.has(tab.tabId))
    if (opened !== undefined) break
    await wait(20)
  }
  if (opened === undefined) return '已打开终端入口，但没有找到新的终端标签。'
  let view: TerminalView
  try {
    view = terminals.view(sessionId, opened.tabId, opened.contentId)
  } catch (error: unknown) {
    return errorText(error)
  }
  const notReady = await waitForTerminal(view, 20_000)
  if (notReady !== undefined) return notReady
  view.write(command)
  return undefined
}
