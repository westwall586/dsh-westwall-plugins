/** The full-page Brainstorm map: one map, its save state, and conflict exits. */
import * as React from 'react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Translate } from '../context.ts'
import type { RichLabels } from '../rich/labels.ts'
import { RichError } from '../rich/fallback.tsx'
import { MindmapCanvas } from '../rich/mindmap.tsx'
import type { MindmapMountState } from '../rich/mindmap/contract.ts'
import { BackIcon, BrainstormIcon } from '../rich/icons.tsx'
import { EditBanner } from '../edit/panel.tsx'
import { mapEditable, mapFailureMessage, type MapSession } from './model.ts'

export interface BrainstormPageProps {
  session: MapSession | null
  /** Root label for an ordinary Markdown map. */
  rootTopic: string
  labels: RichLabels
  t: Translate
  onExit(): void
  onChange(text: string): void
  onRetry(): void
  onReload(): void
  onOverwrite(): void
  onLink(href: string): void
}

/**
 * Render the map in place of the document. The map is mounted from the draft
 * captured at the session's revision so saves and keystrokes never remount it;
 * a reload or a new session remounts the engine with the new draft.
 * @param props - session, copy, and the page's exit/save actions.
 * @returns the full-page map.
 */
export function BrainstormPage({
  session,
  rootTopic,
  labels,
  t,
  onExit,
  onChange,
  onRetry,
  onReload,
  onOverwrite,
  onLink,
}: BrainstormPageProps): ReactNode {
  const [mapState, setMapState] = useState<MindmapMountState>({ kind: 'loading' })
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const seed = useRef<{ revision: number, text: string }>({ revision: -1, text: '' })
  if (session !== null && seed.current.revision !== session.revision) {
    seed.current = { revision: session.revision, text: session.draft }
  }
  const seedText = seed.current.text
  const editable = session !== null && mapEditable(session.input)
  const save = session?.save

  useEffect(() => {
    setMapState({ kind: 'loading' })
  }, [session?.revision])

  useEffect(() => {
    if (save?.status !== 'stale') setConfirmOverwrite(false)
  }, [save?.status, session?.revision])

  let saveLabel: string | null = null
  let saveState: string | undefined
  if (session !== null) {
    if (!editable) {
      saveLabel = t('brainstorm.readOnly')
      saveState = 'readonly'
    } else {
      switch (session.save.status) {
        case 'clean': saveLabel = t('brainstorm.saved'); saveState = 'clean'; break
        case 'dirty': saveLabel = t('brainstorm.dirty'); saveState = 'dirty'; break
        case 'saving': saveLabel = t('brainstorm.saving'); saveState = 'saving'; break
        case 'stale': saveLabel = t('brainstorm.stale'); saveState = 'stale'; break
        case 'failed': saveLabel = t('brainstorm.failed'); saveState = 'failed'; break
      }
    }
  }

  return (
    <div className="am-brainstorm-page">
      <div className="am-toolbar">
        <button type="button" className="am-toolbar-button am-toolbar-button--quiet" onClick={onExit}>
          <BackIcon />
          {t('brainstorm.exit')}
        </button>
        <span className="am-brainstorm-heading">
          <BrainstormIcon />
          {t('brainstorm.title')}
        </span>
        <span className="am-toolbar-spacer" />
        {saveLabel === null ? null : <span className="am-brainstorm-state" data-state={saveState}>{saveLabel}</span>}
      </div>
      {save?.status === 'failed' ? (
        <EditBanner
          text={mapFailureMessage(save.failure, t)}
          primary={{ label: t('brainstorm.retry'), run: onRetry }}
        />
      ) : null}
      {save?.status === 'stale' ? (
        <div className="am-brainstorm-conflict" role="alertdialog" aria-label={t('edit.conflict.title')}>
          <div className="am-edit-conflict-title">{t('edit.conflict.title')}</div>
          <p className="am-edit-conflict-body">{t('edit.conflict.body')}</p>
          {confirmOverwrite ? <p className="am-edit-conflict-warning">{t('edit.conflict.overwriteConfirm')}</p> : null}
          <div className="am-edit-conflict-actions">
            <button
              type="button"
              className="am-edit-action"
              onClick={() => {
                setConfirmOverwrite(false)
                onReload()
              }}
            >
              {t('edit.conflict.reload')}
            </button>
            {confirmOverwrite ? (
              <>
                <span className="am-toolbar-spacer" />
                <button type="button" className="am-edit-action" onClick={() => setConfirmOverwrite(false)}>
                  {t('annotate.cancel')}
                </button>
                <button
                  type="button"
                  className="am-edit-action am-edit-action--danger"
                  onClick={() => {
                    setConfirmOverwrite(false)
                    onOverwrite()
                  }}
                >
                  {t('edit.conflict.overwrite')}
                </button>
              </>
            ) : (
              <>
                <span className="am-toolbar-spacer" />
                <button type="button" className="am-edit-action" onClick={() => setConfirmOverwrite(true)}>
                  {t('edit.conflict.overwrite')}
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
      <div className="am-brainstorm-map">
        {session === null ? (
          <div className="am-status" role="status">
            <span className="am-spinner" aria-hidden="true" />
            {t('loading')}
          </div>
        ) : (
          <>
            <MindmapCanvas
              key={session.revision}
              kind={session.input.kind}
              text={seedText}
              rootTopic={rootTopic}
              editable={editable}
              mode="page"
              onLink={onLink}
              {...(editable ? { onChange } : {})}
              onState={setMapState}
            />
            {mapState.kind === 'loading'
              ? <div className="am-rich-state am-brainstorm-loading" aria-busy="true">{labels.rendering}</div>
              : null}
            {mapState.kind === 'error'
              ? <div className="am-brainstorm-error"><RichError code={seedText} error={mapState.error} labels={labels} /></div>
              : null}
          </>
        )}
      </div>
    </div>
  )
}
