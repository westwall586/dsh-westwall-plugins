/** 最近新增与随机回顾共用的标题列表，以及经 document portal 展示的只读详情。 */
import * as React from 'react'
import type { KbNote } from '../../src/contract.ts'
import type { DocumentPortal, Translate } from './context.ts'
import { formatDate } from './model/day.ts'

interface NoteTitleListProps {
  notes: readonly KbNote[]
  t: Translate
  Portal: DocumentPortal
  onOpenNote: (note: KbNote) => void
  emptyText?: string
}

interface ActiveNote {
  note: KbNote
  anchor: DOMRect
}

function DetailRow({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <div className="kb-details-row">
      <span className="kb-details-label">{label}</span>
      <span className="kb-details-value">{value}</span>
    </div>
  )
}

function NoteDetails({
  note, anchor, t, tooltipId, onPointerEnter, onPointerLeave, onFocus, onBlur,
}: {
  note: KbNote
  anchor: DOMRect
  t: Translate
  tooltipId: string
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocus: () => void
  onBlur: () => void
}): React.ReactElement {
  const ref = React.useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null)

  React.useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    const margin = 8
    const gap = 6
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const maxLeft = Math.max(margin, viewportWidth - rect.width - margin)
    const left = Math.min(Math.max(anchor.left, margin), maxLeft)
    let top = anchor.bottom + gap
    if (top + rect.height > viewportHeight - margin) top = anchor.top - rect.height - gap
    if (top < margin) top = margin
    if (top + rect.height > viewportHeight - margin) {
      top = Math.max(margin, viewportHeight - rect.height - margin)
    }
    setPosition({ left, top })
  }, [anchor, note])

  const domains = note.domains.filter(domain => domain.trim() !== '')
  const aliases = note.aliases.filter(alias => alias.trim() !== '')
  const style: React.CSSProperties = position === null
    ? { left: 0, top: 0, visibility: 'hidden' }
    : { left: position.left, top: position.top }

  return (
    <div
      ref={ref}
      id={tooltipId}
      role="tooltip"
      tabIndex={-1}
      className="kb-portal kb-details"
      style={style}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <DetailRow label={t('details.type')} value={note.type.trim() === '' ? t('common.uncategorized') : note.type.trim()} />
      <DetailRow label={t('details.domains')} value={domains.length === 0 ? t('details.unlabeled') : domains.join(' · ')} />
      <DetailRow label={t('details.createdAt')} value={formatDate(note.createdAt)} />
      <DetailRow label={t('details.description')} value={note.description.trim() === '' ? t('details.noDescription') : note.description} />
      <DetailRow label={t('details.aliases')} value={aliases.length === 0 ? t('details.noAliases') : aliases.join(' · ')} />
    </div>
  )
}

export function NoteTitleList({
  notes, t, Portal, onOpenNote, emptyText,
}: NoteTitleListProps): React.ReactElement {
  const id = React.useId()
  const tooltipId = `${id}-details`
  const [active, setActive] = React.useState<ActiveNote | null>(null)
  const closeTimer = React.useRef<number | null>(null)
  const pointerSuppressed = React.useRef(false)

  const cancelClose = React.useCallback((): void => {
    if (closeTimer.current === null) return
    window.clearTimeout(closeTimer.current)
    closeTimer.current = null
  }, [])

  const closeSoon = React.useCallback((): void => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      setActive(null)
    }, 150)
  }, [cancelClose])

  React.useEffect(() => () => { cancelClose() }, [cancelClose])

  React.useEffect(() => {
    if (active === null) return
    const close = (): void => {
      cancelClose()
      setActive(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      pointerSuppressed.current = true
      close()
    }
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target instanceof Node && document.getElementById(tooltipId)?.contains(target)) return
      close()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active !== null, cancelClose, tooltipId])

  const show = (note: KbNote, target: HTMLElement): void => {
    cancelClose()
    setActive({ note, anchor: target.getBoundingClientRect() })
  }

  if (notes.length === 0 && emptyText !== undefined) {
    return <p className="kb-empty-note">{emptyText}</p>
  }

  return (
    <>
      <ul className="kb-note-list">
        {notes.map(note => (
          <li key={note.id}>
            <button
              type="button"
              className="kb-note-row"
              aria-describedby={active?.note === note ? tooltipId : undefined}
              onPointerEnter={event => {
                if (!pointerSuppressed.current) show(note, event.currentTarget)
              }}
              onPointerLeave={() => {
                pointerSuppressed.current = false
                closeSoon()
              }}
              onFocus={event => {
                pointerSuppressed.current = false
                show(note, event.currentTarget)
              }}
              onBlur={closeSoon}
              onClick={() => {
                cancelClose()
                setActive(null)
                onOpenNote(note)
              }}
            >
              <span className="kb-note-title">{note.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {active !== null && (
        <Portal>
          <NoteDetails
            note={active.note}
            anchor={active.anchor}
            t={t}
            tooltipId={tooltipId}
            onPointerEnter={cancelClose}
            onPointerLeave={closeSoon}
            onFocus={cancelClose}
            onBlur={closeSoon}
          />
        </Portal>
      )}
    </>
  )
}
