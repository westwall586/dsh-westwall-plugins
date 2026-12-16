/** 插件页设置：只读写知识库目录，不在设置页预览或校验目录内容。 */
import * as React from 'react'
import type { ConfigFormLike, ConfigFormSnapshotLike, Translate } from './context.ts'

interface SettingsPageOptions {
  form: ConfigFormLike
  t: Translate
}

function readPath(value: Record<string, unknown> | undefined): string {
  return typeof value?.knowledgeBasePath === 'string' ? value.knowledgeBasePath : ''
}

export function createSettingsPage({ form, t }: SettingsPageOptions): React.ComponentType<{ view?: string }> {
  return function KbKanbanSettings({ view }: { view?: string }): React.ReactNode {
    if (view !== undefined && view !== 'page') return null
    return <SettingsForm form={form} t={t} />
  }
}

function SettingsForm({ form, t }: SettingsPageOptions): React.ReactElement {
  const subscribe = React.useCallback((listener: () => void) => form.subscribe(listener), [form])
  const snapshot = React.useSyncExternalStore<ConfigFormSnapshotLike>(
    subscribe,
    () => form.getSnapshot(),
    () => form.getSnapshot(),
  )
  const stored = readPath(snapshot.value)
  const [draft, setDraft] = React.useState(stored)
  const [saving, setSaving] = React.useState(false)
  const [status, setStatus] = React.useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const inputId = React.useId()

  React.useEffect(() => { setDraft(stored) }, [stored])

  const writable = snapshot.status === 'ready' && snapshot.writable
  const trimmed = draft.trim()
  const canSave = writable && !saving && trimmed !== stored

  const save = (): void => {
    if (!canSave) return
    setSaving(true)
    setStatus(null)
    void form.mutate([{ op: 'set', path: ['knowledgeBasePath'], value: trimmed }], snapshot.revision)
      .then((accepted) => {
        setStatus(accepted
          ? { kind: 'ok', text: t('settings.saved') }
          : { kind: 'error', text: t('settings.saveFailed') })
      })
      .catch((error: unknown) => {
        setStatus({ kind: 'error', text: t('settings.saveError', { message: error instanceof Error ? error.message : String(error) }) })
      })
      .finally(() => { setSaving(false) })
  }

  return (
    <section className="kb-settings" data-kb-settings>
      <h2 className="kb-settings-title">{t('settings.title')}</h2>
      <div className="kb-settings-field">
        <label className="kb-settings-label" htmlFor={inputId}>{t('settings.field')}</label>
        <input
          id={inputId}
          className="kb-settings-input"
          type="text"
          value={draft}
          placeholder={t('settings.placeholder')}
          disabled={!writable || saving}
          onChange={event => setDraft(event.target.value)}
        />
        <p className="kb-settings-desc">{t('settings.description')}</p>
      </div>
      <div className="kb-settings-actions">
        <button type="button" className="kb-settings-save" disabled={!canSave} onClick={save}>
          {saving ? t('settings.saving') : t('settings.save')}
        </button>
        {status !== null && (
          <span
            className={status.kind === 'ok' ? 'kb-settings-status kb-settings-status--ok' : 'kb-settings-status kb-settings-status--error'}
            role={status.kind === 'error' ? 'alert' : 'status'}
          >
            {status.text}
          </span>
        )}
        {!writable && <span className="kb-settings-status kb-settings-status--error">{t('settings.unavailable')}</span>}
      </div>
      <p className="kb-settings-hint">{t('settings.hint')}</p>
    </section>
  )
}
