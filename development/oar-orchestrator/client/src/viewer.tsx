/** Read-only OAR transcript tab: live turn steps plus the native CLI entry point. */
import * as React from 'react'
import type {
  ConversationInput, SessionView, ViewMessage, ViewNotice, ViewPart, ViewSection, ViewTurn, ViewActivity,
} from '@botiverse/oar/observe'
import type { ClientContext, Translate } from './context.ts'
import type { TranscriptRegistry, TranscriptSnapshot } from './live.ts'
import type { HandleDetail } from './api.ts'
import { BrandMark, useColorScheme } from './brand.tsx'
import { activityStatus, handleRunning, resumeCommandFor, runtimeLabel } from './presentation.ts'
import { openTerminalWithCommand } from './terminal-open.ts'

interface ViewerParams {
  readonly handleId?: unknown
  readonly sessionId?: unknown
  readonly label?: unknown
}

interface TabInfo {
  readonly tab: {
    readonly navigation: { readonly params?: unknown }
    readonly actions: { close(): void }
  }
}

interface ViewerSlotBase {
  readonly useTabInfo: () => TabInfo
  readonly t: Translate
}

function paramsOf(info: TabInfo): ViewerParams {
  const params = info.tab.navigation?.params
  return params !== null && typeof params === 'object' ? params as ViewerParams : {}
}

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block): block is { readonly type: string; readonly text?: unknown } => block !== null && typeof block === 'object')
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text as string)
    .join('\n')
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function noticeText(notice: ViewNotice, t: Translate): string {
  switch (notice.cause) {
    case 'retry':
      return t('viewer.notice.retry', {
        attempt: String(notice.attempt),
        ...(notice.maxAttempts === undefined ? {} : { max: String(notice.maxAttempts) }),
        ...(notice.reason === undefined ? {} : { reason: notice.reason }),
      })
    case 'compaction_started':
      return t('viewer.notice.compactionStarted')
    case 'compaction_ended':
      return t('viewer.notice.compactionEnded', { outcome: notice.outcome })
    case 'control_rejected':
      return t('viewer.notice.controlRejected', { reason: notice.reason })
    case 'child_turn_ended':
      return t('viewer.notice.childTurnEnded')
    case 'exited':
      return t('viewer.notice.exited')
    case 'released':
      return t('viewer.notice.released')
  }
}

function ToolOutput({ content }: { readonly content: unknown }): React.ReactElement | null {
  if (!Array.isArray(content) || content.length === 0) return null
  return (
    <div className="doar-tool-output">
      {content.map((part, index) => {
        if (part === null || typeof part !== 'object') return null
        const item = part as { readonly type?: unknown; readonly text?: unknown; readonly value?: unknown; readonly mediaType?: unknown }
        if (item.type === 'text' && typeof item.text === 'string') {
          return <pre key={index}>{item.text}</pre>
        }
        if (item.type === 'image') return <div key={index} className="doar-muted">[image]</div>
        if (item.type === 'other') return <pre key={index}>{JSON.stringify(item.value, null, 2)}</pre>
        return null
      })}
    </div>
  )
}

const TOOL_RESULT_LABEL: Readonly<Record<string, string>> = {
  running: 'running',
  ok: 'done',
  failed: 'failed',
  ended: 'ended',
}

function ViewPartBlock({ part, t }: { readonly part: ViewPart; readonly t: Translate }): React.ReactElement | null {
  if (part.kind === 'text') {
    return <div className="doar-text">{part.text}</div>
  }
  if (part.kind === 'reasoning') {
    const content = part.content
    const text = content.kind === 'text' ? content.text : content.kind === 'redacted' ? t('viewer.reasoning.hidden') : ''
    if (text.length === 0) return null
    return (
      <details className="doar-reasoning">
        <summary>{t('viewer.reasoning')}</summary>
        <pre>{text}</pre>
      </details>
    )
  }
  if (part.kind === 'tool') {
    const stdout = Array.isArray(part.content) ? textOfContent(part.content) : undefined
    return (
      <details className={`doar-tool doar-tool--${part.result}`}>
        <summary>
          <span className="doar-tool-name">{part.tool}</span>
          <span className="doar-tool-result">{TOOL_RESULT_LABEL[part.result] ?? part.result}</span>
        </summary>
        {part.input !== undefined && part.input.length > 0 ? <pre className="doar-tool-input">{pretty(part.input)}</pre> : null}
        {part.content !== undefined ? <ToolOutput content={part.content} /> : null}
        {part.output !== undefined && stdout === undefined ? <pre>{part.output}</pre> : null}
        {part.elided === true ? <div className="doar-muted">{t('viewer.tool.elided')}</div> : null}
      </details>
    )
  }
  if (part.kind === 'notice') {
    return <div className="doar-notice">{noticeText(part.notice, t)}</div>
  }
  if (part.kind === 'app_request') {
    return <div className="doar-notice">{t('viewer.notice.appRequest')} · {part.type}</div>
  }
  return null
}

function ViewSectionBlock({ section, t }: { readonly section: ViewSection; readonly t: Translate }): React.ReactElement {
  return (
    <div className="doar-section">
      {section.agentPath.length > 0 ? <div className="doar-section-agent">{section.agentPath.join('/')}</div> : null}
      {section.parts.map((part, index) => <ViewPartBlock key={index} part={part} t={t} />)}
    </div>
  )
}

function outcomeText(outcome: ViewTurn['outcome'], t: Translate): string {
  if (outcome === undefined) return ''
  if (outcome.kind === 'completed') return t('viewer.outcome.completed')
  if (outcome.kind === 'aborted') return t('viewer.outcome.aborted')
  return `${t('viewer.outcome.failed')} · ${outcome.failure}`
}

function ViewTurnBlock({ turn, number, t }: { readonly turn: ViewTurn; readonly number: number; readonly t: Translate }): React.ReactElement {
  const outcome = outcomeText(turn.outcome, t)
  return (
    <div className="doar-turn">
      <div className="doar-turn-number">{t('viewer.turn', { number: String(number) })}</div>
      <div className="doar-turn-sections">
        {turn.sections.map((section, index) => <ViewSectionBlock key={index} section={section} t={t} />)}
      </div>
      {outcome.length > 0 ? <div className="doar-outcome">{outcome}</div> : null}
    </div>
  )
}

function ViewActivityBlock({ activity, t }: { readonly activity: ViewActivity; readonly t: Translate }): React.ReactElement {
  return (
    <div className="doar-turn doar-activity">
      {activity.sections.map((section, index) => <ViewSectionBlock key={index} section={section} t={t} />)}
    </div>
  )
}

function InputBlock({ input, t }: { readonly input: ConversationInput; readonly t: Translate }): React.ReactElement {
  const state = input.state === 'accepted' ? undefined : <span className="doar-input-state">{input.state}</span>
  return (
    <div className="doar-input">
      <div className="doar-role">{t('viewer.role.prompt')} {state}</div>
      <div className="doar-text">{input.input}</div>
    </div>
  )
}

function Transcript({ view, t }: { readonly view: SessionView; readonly t: Translate }): React.ReactElement {
  let turns = 0
  return (
    <div className="doar-transcript">
      {view.messages.map((message: ViewMessage, index: number) => {
        if (message.kind === 'input') return <InputBlock key={`${message.kind}-${message.id}-${index}`} input={message.input} t={t} />
        if (message.kind === 'turn') {
          turns += 1
          return <ViewTurnBlock key={`turn-${message.id}-${index}`} turn={message} number={turns} t={t} />
        }
        if (message.kind === 'activity') {
          return <ViewActivityBlock key={`activity-${message.id}-${index}`} activity={message} t={t} />
        }
        return <div key={`notice-${message.id}-${index}`} className="doar-notice">{noticeText(message.notice, t)}</div>
      })}
    </div>
  )
}

function statusText(status: ReturnType<typeof activityStatus>, t: Translate): string {
  return t(`viewer.status.${status}`)
}

function metaLine(handle: HandleDetail): string {
  return `${runtimeLabel(handle.runtime)} · ${handle.path}`
}

interface ViewerInnerProps {
  readonly handleId: string
  readonly sessionId: string
  readonly ctx: ClientContext
  readonly transcripts: TranscriptRegistry
  readonly t: Translate
}

function ViewerInner({ handleId, sessionId, ctx, transcripts, t }: ViewerInnerProps): React.ReactElement {
  const store = transcripts.watch(handleId)
  const snapshot: TranscriptSnapshot = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const scheme = useColorScheme(ctx)
  const [busy, setBusy] = React.useState(false)
  const [feedback, setFeedback] = React.useState<{ readonly kind: 'ok' | 'error'; readonly text: string } | undefined>(undefined)

  const handle = snapshot.handle
  const view = snapshot.view
  const command = handle === undefined ? undefined : resumeCommandFor(handle)
  const running = handle !== undefined && handleRunning(handle)

  if (snapshot.error !== undefined) {
    return <div className="doar-viewer"><p className="doar-error">{snapshot.error}</p></div>
  }
  if (!snapshot.loaded || handle === undefined) {
    return <div className="doar-viewer"><p className="doar-muted">{t('viewer.loading')}</p></div>
  }

  const copyCommand = (): void => {
    if (command === undefined || typeof navigator === 'undefined' || navigator.clipboard === undefined) return
    void navigator.clipboard.writeText(command).then(
      () => setFeedback({ kind: 'ok', text: t('viewer.cli.copied') }),
      () => setFeedback({ kind: 'error', text: t('viewer.cli.copyFailed') }),
    )
  }
  const openTerminal = (): void => {
    if (command === undefined || busy || running) return
    setBusy(true)
    setFeedback(undefined)
    void openTerminalWithCommand(ctx, sessionId, command).then(
      result => {
        setBusy(false)
        if (result.ok) {
          setFeedback({ kind: 'ok', text: t('viewer.cli.filled') })
          return
        }
        if (result.detail !== undefined) console.warn('[dsh-oar-orchestrator] terminal open failed:', result.detail)
        setFeedback({ kind: 'error', text: t(`viewer.cli.error.${result.problem}`) })
      },
      (error: unknown) => {
        setBusy(false)
        console.warn('[dsh-oar-orchestrator] terminal open failed:', error)
        setFeedback({ kind: 'error', text: t('viewer.cli.error.unavailable') })
      },
    )
  }

  const heading = handle.description.length > 0 ? handle.description : handle.path
  return (
    <div className="doar-viewer">
      <header className="doar-viewer-head">
        <div className="doar-viewer-title">
          <BrandMark runtime={handle.runtime} scheme={scheme} className="doar-viewer-brand" />
          <div className="doar-viewer-title-text">
            <div className="doar-viewer-name">{heading}</div>
            <div className="doar-viewer-meta">
              <span>{metaLine(handle)}</span>
              <span className={`doar-status doar-status--${activityStatus(handle)}`}>{statusText(activityStatus(handle), t)}</span>
              <span className="doar-readonly">{t('viewer.readonly')}</span>
            </div>
          </div>
        </div>
      </header>

      {command === undefined ? null : (
        <section className="doar-cli">
          <div className="doar-cli-head">
            <span className="doar-cli-title">{t('viewer.cli.title')}</span>
            <div className="doar-cli-actions">
              <button type="button" onClick={copyCommand}>{t('viewer.cli.copy')}</button>
              <button type="button" onClick={openTerminal} disabled={busy || running}>
                {busy ? t('viewer.cli.opening') : t('viewer.cli.open')}
              </button>
            </div>
          </div>
          <code className="doar-cli-command">{command}</code>
          <div className="doar-cli-hint">{running ? t('viewer.cli.running') : t('viewer.cli.hint')}</div>
          {feedback === undefined ? null : <div className={feedback.kind === 'error' ? 'doar-error' : 'doar-ok'}>{feedback.text}</div>}
        </section>
      )}

      <div className="doar-viewer-body">
        {view !== undefined && view.messages.length > 0
          ? <Transcript view={view} t={t} />
          : (
            <div className="doar-empty">
              <p>{t('viewer.empty')}</p>
              {handle.lastOutcomeText === undefined ? null : (
                <details className="doar-last-outcome">
                  <summary>{t('viewer.lastOutcome')}</summary>
                  <pre>{handle.lastOutcomeText}</pre>
                </details>
              )}
            </div>
          )}
      </div>
    </div>
  )
}

/** Components the sidebar registers under its own document-owned tab kind. */
export function createViewerComponents(
  ctx: ClientContext,
  t: Translate,
  transcripts: TranscriptRegistry,
): {
  readonly Body: React.ComponentType<any>
  readonly Title: React.ComponentType<any>
} {
  function ViewerBody(props: ViewerSlotBase & { readonly sessionId?: string }): React.ReactElement {
    const params = paramsOf(props.useTabInfo())
    const handleId = typeof params.handleId === 'string' ? params.handleId : ''
    const sessionId = typeof params.sessionId === 'string' ? params.sessionId : (props.sessionId ?? '')
    if (handleId.length === 0 || sessionId.length === 0) {
      return <div className="doar-viewer"><p className="doar-muted">{t('viewer.missing')}</p></div>
    }
    return <ViewerInner handleId={handleId} sessionId={sessionId} ctx={ctx} transcripts={transcripts} t={t} />
  }
  function ViewerTitle(props: ViewerSlotBase): React.ReactElement {
    const params = paramsOf(props.useTabInfo())
    return <>{typeof params.label === 'string' && params.label.length > 0 ? params.label : t('viewer.title')}</>
  }
  return { Body: ViewerBody, Title: ViewerTitle }
}
