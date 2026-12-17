/** Settings section: per-runtime enable switch, permission mode, and probe status. */
import * as React from 'react'
import type { ConfigForm, Translate } from './context.ts'

export interface RuntimeStatus {
  readonly runtime: 'codex' | 'claude'
  readonly kind: 'available' | 'not_found' | 'unsupported'
  readonly version?: string
  readonly command?: string
  readonly reason?: string
}

export interface RuntimeApi {
  status(): Promise<{ readonly runtimes: readonly RuntimeStatus[] }>
  refresh(): Promise<{ readonly runtimes: readonly RuntimeStatus[] }>
}

interface StoredSettings {
  readonly codexEnabled: boolean
  readonly codexPermission: string
  readonly claudeEnabled: boolean
  readonly claudePermission: string
}

const CODEX_MODES = ['inherit', 'read-only', 'workspace-write', 'danger-full-access'] as const
const CLAUDE_MODES = ['default', 'dontAsk', 'acceptEdits', 'plan'] as const

function readStored(value: unknown): StoredSettings {
  const raw = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  return {
    codexEnabled: raw.codexEnabled !== false,
    codexPermission: typeof raw.codexPermission === 'string' && (CODEX_MODES as readonly string[]).includes(raw.codexPermission)
      ? raw.codexPermission : 'inherit',
    claudeEnabled: raw.claudeEnabled !== false,
    claudePermission: typeof raw.claudePermission === 'string' && (CLAUDE_MODES as readonly string[]).includes(raw.claudePermission)
      ? raw.claudePermission : 'dontAsk',
  }
}

function same(a: StoredSettings, b: StoredSettings): boolean {
  return a.codexEnabled === b.codexEnabled && a.codexPermission === b.codexPermission
    && a.claudeEnabled === b.claudeEnabled && a.claudePermission === b.claudePermission
}

interface PageProps {
  readonly t: Translate
}

interface PageOptions {
  readonly form: ConfigForm
  readonly remote: RuntimeApi | undefined
}

/** Page mounted in the Settings sidebar for the oar-orchestrator entry. */
export function createSettingsPage(options: PageOptions): React.ComponentType<PageProps> {
  return function OarOrchestratorSettings({ t }: PageProps): React.ReactElement {
    const subscribe = React.useCallback((listener: () => void) => options.form.subscribe(listener), [])
    const readSnapshot = React.useCallback(() => options.form.getSnapshot(), [])
    const snapshot = React.useSyncExternalStore(subscribe, readSnapshot, readSnapshot)
    const stored = readStored(snapshot.value)
    const [draft, setDraft] = React.useState<StoredSettings>(stored)
    const [saving, setSaving] = React.useState(false)
    const [message, setMessage] = React.useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
    const [runtimes, setRuntimes] = React.useState<readonly RuntimeStatus[] | null>(null)
    const [probeError, setProbeError] = React.useState<string | null>(null)
    const [refreshing, setRefreshing] = React.useState(false)

    React.useEffect(() => { setDraft(readStored(snapshot.value)) }, [snapshot.value])

    const loadStatus = React.useCallback(async (): Promise<void> => {
      if (options.remote === undefined) return
      try {
        const view = await options.remote.status()
        setRuntimes(view.runtimes)
        setProbeError(null)
      } catch (error) {
        setProbeError(error instanceof Error ? error.message : String(error))
      }
    }, [])

    React.useEffect(() => { void loadStatus() }, [loadStatus])

    const writable = snapshot.status === 'ready' && snapshot.writable !== false
    const changed = !same(draft, stored)
    const state = (runtime: 'codex' | 'claude'): RuntimeStatus | undefined =>
      runtimes?.find(entry => entry.runtime === runtime)

    const save = async (): Promise<void> => {
      if (!writable || !changed || saving) return
      setSaving(true)
      setMessage(null)
      try {
        const ops = [
          { op: 'set' as const, path: ['codexEnabled'], value: draft.codexEnabled },
          { op: 'set' as const, path: ['codexPermission'], value: draft.codexPermission },
          { op: 'set' as const, path: ['claudeEnabled'], value: draft.claudeEnabled },
          { op: 'set' as const, path: ['claudePermission'], value: draft.claudePermission },
        ]
        const accepted = await options.form.mutate(ops)
        setMessage(accepted
          ? { kind: 'ok', text: t('settings.saved') }
          : { kind: 'error', text: t('settings.saveFailed') })
        if (accepted) await loadStatus()
      } catch (error) {
        setMessage({ kind: 'error', text: error instanceof Error ? error.message : String(error) })
      } finally {
        setSaving(false)
      }
    }

    const refreshProbe = async (): Promise<void> => {
      if (options.remote === undefined || refreshing) return
      setRefreshing(true)
      setProbeError(null)
      try {
        const view = await options.remote.refresh()
        setRuntimes(view.runtimes)
      } catch (error) {
        setProbeError(error instanceof Error ? error.message : String(error))
      } finally {
        setRefreshing(false)
      }
    }

    const probeLabel = (runtime: 'codex' | 'claude'): string => {
      const entry = state(runtime)
      if (entry === undefined) return t('settings.probe.unknown')
      if (entry.kind === 'available') return t('settings.probe.available', { version: entry.version ?? '' }).trim()
      if (entry.kind === 'not_found') return t('settings.probe.notFound')
      return t('settings.probe.unsupported')
    }

    return (
      <section className="doar-settings">
        <h1>{t('settings.title')}</h1>
        <p>{t('settings.subtitle')}</p>

        <div className="doar-card">
          <h2>Codex</h2>
          <p className="doar-status">{probeLabel('codex')}</p>
          <label className="doar-row">
            <input
              type="checkbox"
              checked={draft.codexEnabled}
              disabled={!writable || saving}
              onChange={(event) => setDraft({ ...draft, codexEnabled: event.target.checked })}
            />
            <span>{t('settings.enable')}</span>
          </label>
          <label className="doar-row">
            <span>{t('settings.permission')}</span>
            <select
              value={draft.codexPermission}
              disabled={!writable || saving}
              onChange={(event) => setDraft({ ...draft, codexPermission: event.target.value })}
            >
              {CODEX_MODES.map(mode => <option key={mode} value={mode}>{t(`settings.codex.${mode}`)}</option>)}
            </select>
          </label>
          <p className="doar-hint">{t('settings.codex.hint')}</p>
        </div>

        <div className="doar-card">
          <h2>Claude Code</h2>
          <p className="doar-status">{probeLabel('claude')}</p>
          <label className="doar-row">
            <input
              type="checkbox"
              checked={draft.claudeEnabled}
              disabled={!writable || saving}
              onChange={(event) => setDraft({ ...draft, claudeEnabled: event.target.checked })}
            />
            <span>{t('settings.enable')}</span>
          </label>
          <label className="doar-row">
            <span>{t('settings.permission')}</span>
            <select
              value={draft.claudePermission}
              disabled={!writable || saving}
              onChange={(event) => setDraft({ ...draft, claudePermission: event.target.value })}
            >
              {CLAUDE_MODES.map(mode => <option key={mode} value={mode}>{t(`settings.claude.${mode}`)}</option>)}
            </select>
          </label>
          <p className="doar-hint">{t('settings.claude.hint')}</p>
        </div>

        {probeError === null ? null : <p className="doar-error" role="alert">{probeError}</p>}
        {message === null ? null : (
          <p className={message.kind === 'ok' ? 'doar-ok' : 'doar-error'} role={message.kind === 'ok' ? 'status' : 'alert'}>{message.text}</p>
        )}

        <div className="doar-actions">
          <button type="button" disabled={!writable || !changed || saving} onClick={() => { void save() }}>
            {saving ? t('settings.saving') : t('settings.save')}
          </button>
          <button type="button" disabled={options.remote === undefined || refreshing} onClick={() => { void refreshProbe() }}>
            {refreshing ? t('settings.refreshing') : t('settings.refresh')}
          </button>
        </div>
        {snapshot.status === 'loading' ? <p>{t('settings.loading')}</p> : null}
        {snapshot.status === 'unavailable' ? <p>{t('settings.unavailable')}</p> : null}
        {snapshot.status === 'ready' && snapshot.writable === false ? <p>{t('settings.readonly')}</p> : null}
        <p className="doar-hint">{t('settings.note')}</p>
      </section>
    )
  }
}
