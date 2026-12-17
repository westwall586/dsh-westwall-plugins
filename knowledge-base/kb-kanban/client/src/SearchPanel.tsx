/** 固定的两行搜索面板与四个弹层。 */
import * as React from 'react'
import type { Translate } from './context.ts'
import {
  ChevronIcon,
  CheckIcon,
  ClearIcon,
  FolderIcon,
  RefreshIcon,
  SearchIcon,
  SparkleIcon,
} from './icons.tsx'
import { isSubmitEnter } from './model/keyboard.ts'
import {
  DOMAIN_OPTIONS,
  TYPE_OPTIONS,
  type DraftIssue,
  type SearchDraft,
} from './model/query.ts'
import type { PageEvent, PanelView, PopoverKind } from './model/state.ts'

interface SearchPanelProps {
  panel: PanelView
  dispatch: (event: PageEvent) => void
  t: Translate
}

function ScopePopover({ dispatch, t }: { dispatch: (event: PageEvent) => void; t: Translate }): React.ReactElement {
  return (
    <div className="kb-popover kb-popover--scope" role="dialog" aria-label={t('scope.heading')}>
      <div className="kb-popover-head">
        <span className="kb-popover-title">{t('scope.heading')}</span>
      </div>
      <button
        type="button"
        className="kb-scope-option kb-scope-option--on"
        aria-pressed="true"
        onClick={() => dispatch({ type: 'close-popover' })}
      >
        <span className="kb-scope-option-icon"><FolderIcon size={14} /></span>
        <span className="kb-scope-option-text">
          <b>{t('scope.wiki')}</b>
          <small>{t('scope.wikiDetail')}</small>
        </span>
        <span className="kb-scope-check" aria-hidden="true"><CheckIcon size={14} /></span>
      </button>
      <button type="button" className="kb-scope-option" disabled>
        <span className="kb-scope-option-icon"><FolderIcon size={14} /></span>
        <span className="kb-scope-option-text">
          <b>{t('scope.workspace')}</b>
          <small>{t('scope.workspaceDetail')}</small>
        </span>
        <span className="kb-later">{t('common.later')}</span>
      </button>
      <div className="kb-popover-foot">{t('scope.note')}</div>
    </div>
  )
}

function FilterPopover({
  dimension, selected, dispatch, t,
}: {
  dimension: 'types' | 'domains'
  selected: readonly string[]
  dispatch: (event: PageEvent) => void
  t: Translate
}): React.ReactElement {
  const options = dimension === 'types' ? TYPE_OPTIONS : DOMAIN_OPTIONS
  const title = dimension === 'types' ? t('filters.type') : t('filters.domain')
  return (
    <div className="kb-popover kb-popover--filter" role="dialog" aria-label={title}>
      <div className="kb-popover-head">
        <span className="kb-popover-title">{title}</span>
        <span className="kb-popover-meta">{t('filters.multi')}</span>
      </div>
      <div className="kb-popover-options">
        {options.map(option => (
          <label className="kb-filter-option" key={option}>
            <input
              type="checkbox"
              aria-label={option}
              checked={selected.includes(option)}
              onChange={() => dispatch({ type: 'toggle-filter', dimension, value: option })}
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
      <div className="kb-popover-foot kb-popover-foot--actions">
        <button type="button" className="kb-link-btn" onClick={() => dispatch({ type: 'clear-filter', dimension })}>
          {t('filters.clear')}
        </button>
        <button type="button" className="kb-done-btn" onClick={() => dispatch({ type: 'close-popover' })}>
          {t('filters.done')}
        </button>
      </div>
    </div>
  )
}

function errorText(issue: DraftIssue, t: Translate): string {
  return issue.kind === 'invalid-day' ? t('date.invalid') : t('date.beforeFrom')
}

function DatePopover({
  draft, issues, dispatch, t,
}: {
  draft: SearchDraft
  issues: readonly DraftIssue[]
  dispatch: (event: PageEvent) => void
  t: Translate
}): React.ReactElement {
  const id = React.useId()
  const fromId = `${id}-from`
  const toId = `${id}-to`
  const fromIssue = issues.find(issue => issue.field === 'from')
  const toIssue = issues.find(issue => issue.field === 'to')

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (!isSubmitEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) return
    event.preventDefault()
    dispatch({ type: 'submit' })
  }

  return (
    <div className="kb-popover kb-popover--date" role="dialog" aria-label={t('date.heading')}>
      <div className="kb-popover-head">
        <span className="kb-popover-title">{t('date.heading')}</span>
      </div>
      <div className="kb-date-fields">
        <div className="kb-date-field">
          <label className="kb-date-label" htmlFor={fromId}>{t('date.from')}</label>
          <input
            id={fromId}
            className="kb-date-input"
            type="date"
            value={draft.created.from}
            aria-invalid={fromIssue !== undefined}
            aria-describedby={fromIssue === undefined ? undefined : `${fromId}-error`}
            onChange={event => dispatch({ type: 'edit-date', edge: 'from', value: event.target.value })}
            onKeyDown={onKeyDown}
          />
          {fromIssue !== undefined && (
            <span id={`${fromId}-error`} className="kb-date-error" role="alert">{errorText(fromIssue, t)}</span>
          )}
        </div>
        <div className="kb-date-field">
          <label className="kb-date-label" htmlFor={toId}>{t('date.to')}</label>
          <input
            id={toId}
            className="kb-date-input"
            type="date"
            value={draft.created.to}
            aria-invalid={toIssue !== undefined}
            aria-describedby={toIssue === undefined ? undefined : `${toId}-error`}
            onChange={event => dispatch({ type: 'edit-date', edge: 'to', value: event.target.value })}
            onKeyDown={onKeyDown}
          />
          {toIssue !== undefined && (
            <span id={`${toId}-error`} className="kb-date-error" role="alert">{errorText(toIssue, t)}</span>
          )}
        </div>
      </div>
      <div className="kb-popover-foot kb-popover-foot--actions">
        <button type="button" className="kb-link-btn" onClick={() => dispatch({ type: 'clear-filter', dimension: 'dates' })}>
          {t('filters.clear')}
        </button>
        <button type="button" className="kb-done-btn" onClick={() => dispatch({ type: 'close-popover' })}>
          {t('filters.done')}
        </button>
      </div>
    </div>
  )
}

function dateSummary(created: SearchDraft['created'], t: Translate): string | null {
  const from = created.from.trim()
  const to = created.to.trim()
  if (from === '' && to === '') return null
  if (from !== '' && to !== '') {
    return from === to ? t('date.summarySingle', { date: from }) : t('date.summaryRange', { from, to })
  }
  return from !== '' ? t('date.summaryFrom', { from }) : t('date.summaryTo', { to })
}

export function SearchPanel({ panel, dispatch, t }: SearchPanelProps): React.ReactElement {
  const popoverRef = React.useRef<HTMLDivElement | null>(null)
  const scopeRef = React.useRef<HTMLButtonElement | null>(null)
  const typesRef = React.useRef<HTMLButtonElement | null>(null)
  const domainsRef = React.useRef<HTMLButtonElement | null>(null)
  const datesRef = React.useRef<HTMLButtonElement | null>(null)
  const previousPopover = React.useRef<PopoverKind>('none')
  const closedByOutsidePointer = React.useRef(false)
  const { draft } = panel

  React.useEffect(() => {
    if (panel.popover === 'none') return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Element) {
        if (target.closest('[data-kb-popover-toggle]') !== null) return
        if (popoverRef.current?.contains(target)) return
      }
      closedByOutsidePointer.current = true
      dispatch({ type: 'close-popover' })
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dispatch({ type: 'close-popover' })
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [panel.popover, dispatch])

  React.useEffect(() => {
    const previous = previousPopover.current
    if (panel.popover !== 'none' && panel.popover !== previous) {
      closedByOutsidePointer.current = false
      popoverRef.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus()
    } else if (panel.popover === 'none' && previous !== 'none') {
      const active = document.activeElement
      if (!closedByOutsidePointer.current && (active === null || active === document.body)) {
        const trigger = previous === 'scope' ? scopeRef
          : previous === 'types' ? typesRef
            : previous === 'domains' ? domainsRef
              : datesRef
        trigger.current?.focus()
      }
      closedByOutsidePointer.current = false
    }
    previousPopover.current = panel.popover
  }, [panel.popover])

  const onKeywordKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (!isSubmitEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) return
    event.preventDefault()
    dispatch({ type: 'submit' })
  }

  const typeCount = draft.types.length
  const domainCount = draft.domains.length
  const summary = dateSummary(draft.created, t)

  return (
    <div className="kb-search-panel" role="search" aria-label={t('search.region')}>
      <div className="kb-search-row kb-search-row--top">
        <button
          type="button"
          ref={scopeRef}
          className="kb-scope"
          aria-label={t('search.scope')}
          aria-haspopup="dialog"
          aria-expanded={panel.popover === 'scope'}
          data-kb-popover-toggle
          onClick={() => dispatch({ type: 'open-popover', popover: 'scope' })}
        >
          <FolderIcon size={14} className="kb-scope-icon" />
          <span>{t('scope.wiki')}</span>
          <ChevronIcon size={10} className={panel.popover === 'scope' ? 'kb-chevron is-up' : 'kb-chevron'} />
        </button>
        <span className="kb-vsep" aria-hidden="true" />
        <button
          type="button"
          className={panel.dirty ? 'kb-icon-btn kb-search-submit is-dirty' : 'kb-icon-btn kb-search-submit'}
          aria-label={panel.dirty ? t('search.submitDirty') : t('search.submit')}
          title={t('search.submitTitle')}
          onClick={() => dispatch({ type: 'submit' })}
        >
          <SearchIcon size={15} />
        </button>
        <input
          className="kb-search-input"
          type="search"
          value={draft.keyword}
          placeholder={t('search.placeholder')}
          aria-label={t('search.label')}
          autoComplete="off"
          spellCheck={false}
          onChange={event => dispatch({ type: 'edit-keyword', value: event.target.value })}
          onKeyDown={onKeywordKeyDown}
        />
        {panel.clearVisible && (
          <button
            type="button"
            className="kb-icon-btn kb-clear"
            aria-label={t('search.clear')}
            title={t('search.clear')}
            onClick={() => dispatch({ type: 'clear-all' })}
          >
            <ClearIcon size={14} />
          </button>
        )}
        <button
          type="button"
          className={draft.caseSensitive ? 'kb-aa is-on' : 'kb-aa'}
          aria-label={t('search.caseSensitive')}
          aria-pressed={draft.caseSensitive}
          title={t('search.caseSensitive')}
          onClick={() => dispatch({ type: 'toggle-case' })}
        >
          Aa
        </button>
        <button
          type="button"
          className="kb-icon-btn kb-refresh"
          aria-label={panel.busy ? t('search.refreshing') : t('search.refresh')}
          title={panel.busy ? t('search.refreshing') : t('search.refresh')}
          disabled={panel.busy}
          aria-busy={panel.busy ? 'true' : undefined}
          onClick={() => dispatch({ type: 'refresh' })}
        >
          <RefreshIcon size={15} className={panel.busy ? 'kb-spin' : undefined} />
        </button>
      </div>
      <div className="kb-hdivider" aria-hidden="true" />
      <div className="kb-search-row kb-search-row--filters">
        <div className="kb-tokens">
          <button
            type="button"
            ref={typesRef}
            className={typeCount > 0 ? 'kb-filter is-on' : 'kb-filter'}
            aria-label={typeCount > 0 ? t('filters.typeAriaSelected', { count: typeCount }) : t('filters.typeAria')}
            aria-haspopup="dialog"
            aria-expanded={panel.popover === 'types'}
            data-kb-popover-toggle
            onClick={() => dispatch({ type: 'open-popover', popover: 'types' })}
          >
            <span>{t('filters.type')}</span>
            {typeCount > 0 && <span className="kb-filter-count">{typeCount}</span>}
            <ChevronIcon size={10} className={panel.popover === 'types' ? 'kb-chevron is-up' : 'kb-chevron'} />
          </button>
          <button
            type="button"
            ref={domainsRef}
            className={domainCount > 0 ? 'kb-filter is-on' : 'kb-filter'}
            aria-label={domainCount > 0 ? t('filters.domainAriaSelected', { count: domainCount }) : t('filters.domainAria')}
            aria-haspopup="dialog"
            aria-expanded={panel.popover === 'domains'}
            data-kb-popover-toggle
            onClick={() => dispatch({ type: 'open-popover', popover: 'domains' })}
          >
            <span>{t('filters.domain')}</span>
            {domainCount > 0 && <span className="kb-filter-count">{domainCount}</span>}
            <ChevronIcon size={10} className={panel.popover === 'domains' ? 'kb-chevron is-up' : 'kb-chevron'} />
          </button>
          <button
            type="button"
            ref={datesRef}
            className={summary !== null ? 'kb-filter kb-filter--date is-on' : 'kb-filter kb-filter--date'}
            aria-label={summary !== null ? t('filters.dateAriaSelected', { summary }) : t('filters.dateAria')}
            aria-haspopup="dialog"
            aria-expanded={panel.popover === 'dates'}
            aria-invalid={panel.issues.some(issue => issue.field === 'from' || issue.field === 'to') || undefined}
            data-kb-popover-toggle
            onClick={() => dispatch({ type: 'open-popover', popover: 'dates' })}
          >
            <span>{t('filters.date')}</span>
            {summary !== null && <span className="kb-filter-range">{summary}</span>}
            <ChevronIcon size={10} className={panel.popover === 'dates' ? 'kb-chevron is-up' : 'kb-chevron'} />
          </button>
        </div>
        <div className="kb-modes" role="group" aria-label={t('modes.group')}>
          <button type="button" className="kb-mode is-on" aria-pressed="true" aria-label={t('modes.summaryAria')}>
            {t('modes.summary')}
          </button>
          <button type="button" className="kb-mode" disabled aria-label={t('modes.fullAria')}>
            {t('modes.full')}<span className="kb-later">{t('common.later')}</span>
          </button>
          <button type="button" className="kb-mode" disabled aria-label={t('modes.smartAria')}>
            <SparkleIcon size={12} className="kb-mode-icon" />{t('modes.smart')}<span className="kb-later">{t('common.later')}</span>
          </button>
        </div>
      </div>
      {panel.issues.length > 0 && panel.popover !== 'dates' && (
        <div className="kb-search-errors" role="alert">
          {panel.issues.map(issue => (
            <span key={`${issue.field}-${issue.kind}`}>{errorText(issue, t)}</span>
          ))}
        </div>
      )}
      {panel.popover !== 'none' && (
        <div ref={popoverRef} className="kb-popover-layer">
          {panel.popover === 'scope' && <ScopePopover dispatch={dispatch} t={t} />}
          {panel.popover === 'types' && (
            <FilterPopover dimension="types" selected={draft.types} dispatch={dispatch} t={t} />
          )}
          {panel.popover === 'domains' && (
            <FilterPopover dimension="domains" selected={draft.domains} dispatch={dispatch} t={t} />
          )}
          {panel.popover === 'dates' && (
            <DatePopover draft={draft} issues={panel.issues} dispatch={dispatch} t={t} />
          )}
        </div>
      )}
    </div>
  )
}
