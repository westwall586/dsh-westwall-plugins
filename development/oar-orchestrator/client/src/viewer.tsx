/** Read-only OAR transcript tab: foldable rounds, live reasoning, and the native CLI entry point. */
import * as React from 'react'
import type {
  ConversationInput, SessionView, ViewMessage, ViewNotice, ViewPart, ViewSection, ViewTurn, ViewActivity,
} from '@botiverse/oar/observe'
import type { ClientContext, Translate } from './context.ts'
import type { TranscriptRegistry, TranscriptSnapshot } from './live.ts'
import type { HandleDetail } from './api.ts'
import { BrandMark, useColorScheme, type ColorScheme } from './brand.tsx'
import { activityStatus, handleRunning, resumeCommandFor, runtimeLabel, type RuntimeId } from './presentation.ts'
import { openTerminalWithCommand, type TerminalOpenProblem } from './terminal-open.ts'
import { markdownToHtml } from './markdown.ts'
import {
  effectiveOpen, groupRounds, isLongInput, reasoningOpenByDefault, reasoningPartKey, roundExcerpt,
  roundStatus, type RoundStatus, type ToggleOverrides, type TranscriptRound,
} from './rounds.ts'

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

function Chevron(): React.ReactElement {
  return (
    <svg className="doar-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="m4.2 2.4 3.6 3.6-3.6 3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TerminalIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3" width="12" height="10" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="m5 6.4 1.8 1.6L5 9.6M8.4 10h2.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SendIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3 9 9 3M4 3h5v5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CopyIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.2" y="5.2" width="7.6" height="7.6" rx="1.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.5 10.4V4.2c0-.7.5-1.2 1.2-1.2h6.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function CheckIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m3.5 8.5 2.8 2.8 6.2-6.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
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

interface RoundContext {
  readonly t: Translate
  readonly round: TranscriptRound
  readonly defaultReasoningOpen: boolean
  readonly liveReasoning: boolean
  readonly reasoningOverrides: ToggleOverrides
  readonly onToggleReasoning: (key: string, current: boolean) => void
}

interface PartBlockProps {
  readonly part: ViewPart
  readonly messageIndex: number
  readonly sectionIndex: number
  readonly partIndex: number
  readonly context: RoundContext
}

const MarkdownBlock = React.memo(function MarkdownBlock({ source }: { readonly source: string }): React.ReactElement {
  const html = React.useMemo(() => markdownToHtml(source), [source])
  return <div className="doar-md" dangerouslySetInnerHTML={{ __html: html }} />
})

function ViewPartBlock({ part, messageIndex, sectionIndex, partIndex, context }: PartBlockProps): React.ReactElement | null {
  const { t } = context
  if (part.kind === 'text') {
    return <MarkdownBlock source={part.text} />
  }
  if (part.kind === 'reasoning') {
    const content = part.content
    const text = content.kind === 'text' ? content.text : content.kind === 'redacted' ? t('viewer.reasoning.hidden') : ''
    if (text.length === 0) return null
    const key = reasoningPartKey(context.round.id, messageIndex, sectionIndex, partIndex)
    const open = effectiveOpen(context.defaultReasoningOpen, key, context.reasoningOverrides)
    const live = context.liveReasoning && open
    return (
      <div className={`doar-reasoning${open ? ' doar-reasoning--open' : ''}`}>
        <button
          type="button"
          className="doar-reasoning-head"
          aria-expanded={open}
          onClick={() => context.onToggleReasoning(key, open)}
        >
          <Chevron />
          <span className="doar-reasoning-label">{t('viewer.reasoning')}</span>
          <span className="doar-reasoning-count">{t('viewer.reasoning.chars', { count: text.length.toLocaleString() })}</span>
          <span className="doar-reasoning-state">
            {open ? t('viewer.reasoning.expanded') : t('viewer.reasoning.collapsed')}
          </span>
          {live
            ? <span className="doar-reasoning-live"><span className="doar-pulse" aria-hidden="true" />{t('viewer.reasoning.live')}</span>
            : null}
        </button>
        {open ? <pre className="doar-reasoning-text">{text}</pre> : null}
      </div>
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

function ViewSectionBlock({ section, messageIndex, sectionIndex, context }: {
  readonly section: ViewSection
  readonly messageIndex: number
  readonly sectionIndex: number
  readonly context: RoundContext
}): React.ReactElement {
  return (
    <div className="doar-section">
      {section.agentPath.length > 0 ? <div className="doar-section-agent">{section.agentPath.join('/')}</div> : null}
      {section.parts.map((part, index) => (
        <ViewPartBlock
          key={index}
          part={part}
          messageIndex={messageIndex}
          sectionIndex={sectionIndex}
          partIndex={index}
          context={context}
        />
      ))}
    </div>
  )
}

function outcomeText(outcome: ViewTurn['outcome'], t: Translate): string {
  if (outcome === undefined) return ''
  if (outcome.kind === 'completed') return t('viewer.outcome.completed')
  if (outcome.kind === 'aborted') return t('viewer.outcome.aborted')
  return `${t('viewer.outcome.failed')} · ${outcome.failure}`
}

function ViewTurnBlock({ turn, runtime, scheme, messageIndex, context }: {
  readonly turn: ViewTurn
  readonly runtime: RuntimeId
  readonly scheme: ColorScheme
  readonly messageIndex: number
  readonly context: RoundContext
}): React.ReactElement {
  const outcome = outcomeText(turn.outcome, context.t)
  return (
    <div className="doar-turn">
      <div className="doar-agent-head">
        <BrandMark runtime={runtime} scheme={scheme} className="doar-agent-brand" />
        <span className="doar-agent-name">{runtimeLabel(runtime)}</span>
        <span className="doar-agent-tag">{context.t('viewer.reply')}</span>
      </div>
      <div className="doar-turn-sections">
        {turn.sections.map((section, index) => (
          <ViewSectionBlock key={index} section={section} messageIndex={messageIndex} sectionIndex={index} context={context} />
        ))}
      </div>
      {outcome.length > 0 ? <div className="doar-outcome">{outcome}</div> : null}
    </div>
  )
}

function ViewActivityBlock({ activity, messageIndex, context }: {
  readonly activity: ViewActivity
  readonly messageIndex: number
  readonly context: RoundContext
}): React.ReactElement {
  return (
    <div className="doar-turn doar-activity">
      {activity.sections.map((section, index) => (
        <ViewSectionBlock key={index} section={section} messageIndex={messageIndex} sectionIndex={index} context={context} />
      ))}
    </div>
  )
}

function SentMessage({ input, runtime, t }: {
  readonly input: ConversationInput
  readonly runtime: RuntimeId
  readonly t: Translate
}): React.ReactElement {
  const [expanded, setExpanded] = React.useState(false)
  const long = isLongInput(input.input)
  return (
    <div className="doar-sent">
      <div className="doar-sent-head">
        <span className="doar-sent-glyph" aria-hidden="true"><SendIcon /></span>
        <span className="doar-sent-label">{t('viewer.sent.label')}</span>
        <span className="doar-sent-to">{t('viewer.sent.to', { runtime: runtimeLabel(runtime) })}</span>
        {input.state === 'accepted' ? null : <span className="doar-input-state">{input.state}</span>}
      </div>
      <div className={`doar-sent-text${long && !expanded ? ' is-clamped' : ''}`}>{input.input}</div>
      {long
        ? (
          <button
            type="button"
            className="doar-sent-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
          >
            {expanded ? t('viewer.sent.collapse') : t('viewer.sent.expand')}
          </button>
        )
        : null}
    </div>
  )
}

function RoundStatusBadge({ status, t }: { readonly status: RoundStatus; readonly t: Translate }): React.ReactElement {
  return (
    <span className={`doar-round-status doar-round-status--${status}`}>
      {t(`viewer.status.${status}`)}
    </span>
  )
}

interface TranscriptProps {
  readonly view: SessionView
  readonly runtime: RuntimeId
  readonly scheme: ColorScheme
  readonly running: boolean
  readonly t: Translate
  readonly roundOverrides: ToggleOverrides
  readonly reasoningOverrides: ToggleOverrides
  readonly onToggleRound: (key: string, current: boolean) => void
  readonly onToggleReasoning: (key: string, current: boolean) => void
}

function Transcript({
  view, runtime, scheme, running, t, roundOverrides, reasoningOverrides, onToggleRound, onToggleReasoning,
}: TranscriptProps): React.ReactElement {
  const rounds = React.useMemo(() => groupRounds(view.messages), [view.messages])
  const latestIndex = rounds.length - 1
  return (
    <div className="doar-transcript">
      {rounds.map((round, index) => {
        const isLatest = index === latestIndex
        const open = effectiveOpen(isLatest, round.id, roundOverrides)
        const status = roundStatus(round, isLatest, running)
        const excerpt = roundExcerpt(round)
        const defaultReasoningOpen = reasoningOpenByDefault(round, isLatest, running)
        const context: RoundContext = {
          t,
          round,
          defaultReasoningOpen,
          liveReasoning: defaultReasoningOpen,
          reasoningOverrides,
          onToggleReasoning,
        }
        return (
          <section key={round.id} className={`doar-round${open ? ' doar-round--open' : ''}`}>
            <button
              type="button"
              className="doar-round-head"
              aria-expanded={open}
              onClick={() => onToggleRound(round.id, open)}
            >
              <span className="doar-round-top">
                <Chevron />
                <span className="doar-round-title">{t('viewer.round', { number: String(round.number) })}</span>
                {status === undefined ? null : <RoundStatusBadge status={status} t={t} />}
              </span>
              {open || excerpt.length === 0 ? null : <span className="doar-round-excerpt">{excerpt}</span>}
            </button>
            {open
              ? (
                <div className="doar-round-body">
                  {round.messages.map((message: ViewMessage, messageIndex: number) => {
                    if (message.kind === 'input') {
                      return <SentMessage key={`input-${message.id}`} input={message.input} runtime={runtime} t={t} />
                    }
                    if (message.kind === 'turn') {
                      return (
                        <ViewTurnBlock
                          key={`turn-${message.id}`}
                          turn={message}
                          runtime={runtime}
                          scheme={scheme}
                          messageIndex={messageIndex}
                          context={context}
                        />
                      )
                    }
                    if (message.kind === 'activity') {
                      return (
                        <ViewActivityBlock
                          key={`activity-${message.id}`}
                          activity={message}
                          messageIndex={messageIndex}
                          context={context}
                        />
                      )
                    }
                    return <div key={`notice-${message.id}`} className="doar-notice">{noticeText(message.notice, t)}</div>
                  })}
                </div>
              )
              : null}
          </section>
        )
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

const TERMINAL_ERROR_KEYS: Readonly<Record<TerminalOpenProblem, string>> = {
  'open-failed': 'viewer.cli.error.openFailed',
  'no-tab': 'viewer.cli.error.noTab',
  unavailable: 'viewer.cli.error.unavailable',
  timeout: 'viewer.cli.error.timeout',
  failed: 'viewer.cli.error.failed',
  'not-writable': 'viewer.cli.error.notWritable',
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
  const [copied, setCopied] = React.useState(false)
  const copyTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [roundOverrides, setRoundOverrides] = React.useState<ToggleOverrides>({})
  const [reasoningOverrides, setReasoningOverrides] = React.useState<ToggleOverrides>({})

  React.useEffect(() => () => {
    if (copyTimer.current !== undefined) clearTimeout(copyTimer.current)
  }, [])

  const toggleRound = React.useCallback((key: string, current: boolean): void => {
    setRoundOverrides(previous => ({ ...previous, [key]: !current }))
  }, [])
  const toggleReasoning = React.useCallback((key: string, current: boolean): void => {
    setReasoningOverrides(previous => ({ ...previous, [key]: !current }))
  }, [])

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
    if (command === undefined) return
    setFeedback(undefined)
    if (copyTimer.current !== undefined) {
      clearTimeout(copyTimer.current)
      copyTimer.current = undefined
    }
    setCopied(false)
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (clipboard === undefined) {
      setFeedback({ kind: 'error', text: t('viewer.cli.copyFailed') })
      return
    }
    void clipboard.writeText(command).then(
      () => {
        setCopied(true)
        copyTimer.current = setTimeout(() => {
          setCopied(false)
          copyTimer.current = undefined
        }, 1500)
      },
      () => {
        setCopied(false)
        setFeedback({ kind: 'error', text: t('viewer.cli.copyFailed') })
      },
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
        setFeedback({ kind: 'error', text: t(TERMINAL_ERROR_KEYS[result.problem]) })
      },
      (error: unknown) => {
        setBusy(false)
        console.warn('[dsh-oar-orchestrator] terminal open failed:', error)
        setFeedback({ kind: 'error', text: t('viewer.cli.error.unavailable') })
      },
    )
  }

  const heading = handle.description.length > 0 ? handle.description : handle.path
  const noteError = feedback?.kind === 'error' ? feedback.text : undefined
  const noteText = noteError !== undefined
    ? noteError
    : running
      ? t('viewer.cli.running')
      : feedback?.text ?? t('viewer.cli.hint')
  return (
    <div className="doar-viewer">
      <header className="doar-viewer-head">
        <div className="doar-viewer-title">
          <BrandMark runtime={handle.runtime} scheme={scheme} className="doar-viewer-brand" />
          <div className="doar-viewer-title-text">
            <div className="doar-viewer-name">{heading}</div>
            <div className="doar-viewer-meta">{metaLine(handle)}</div>
          </div>
        </div>
        <span className={`doar-status doar-status--${activityStatus(handle)}`}>{statusText(activityStatus(handle), t)}</span>
      </header>

      {command === undefined ? null : (
        <section className="doar-cli">
          <div className="doar-cli-head">
            <span className="doar-cli-title"><TerminalIcon /><span>{t('viewer.cli.title')}</span></span>
            <button
              type="button"
              className="doar-cli-open"
              onClick={openTerminal}
              disabled={busy || running}
              title={t('viewer.cli.open')}
              aria-label={busy ? t('viewer.cli.opening') : t('viewer.cli.open')}
            >
              <TerminalIcon />
              <span>{busy ? t('viewer.cli.opening') : t('viewer.cli.openShort')}</span>
            </button>
          </div>
          <div className="doar-cli-command-row">
            <code className="doar-cli-command" title={command}>{command}</code>
            <button
              type="button"
              className={`doar-cli-copy${copied ? ' is-copied' : ''}`}
              onClick={copyCommand}
              aria-label={copied ? t('viewer.cli.copiedAria') : t('viewer.cli.copy')}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              <span>{copied ? t('viewer.cli.copied') : t('viewer.cli.copyShort')}</span>
            </button>
            <span className="doar-sr-only" role="status" aria-live="polite">
              {copied ? t('viewer.cli.copied') : ''}
            </span>
          </div>
          <div
            className={`doar-cli-note${noteError !== undefined ? ' doar-cli-note--error' : ''}${feedback?.kind === 'ok' && !running ? ' doar-cli-note--ok' : ''}`}
            role="status"
            aria-live="polite"
          >
            {noteText}
          </div>
        </section>
      )}

      <div className="doar-viewer-body">
        {view !== undefined && view.messages.length > 0
          ? (
            <Transcript
              view={view}
              runtime={handle.runtime}
              scheme={scheme}
              running={running}
              t={t}
              roundOverrides={roundOverrides}
              reasoningOverrides={reasoningOverrides}
              onToggleRound={toggleRound}
              onToggleReasoning={toggleReasoning}
            />
          )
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
