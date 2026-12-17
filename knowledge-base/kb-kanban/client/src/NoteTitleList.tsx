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
  note, anchor, t, tooltipId,
}: {
  note: KbNote
  anchor: DOMRect
  t: Translate
  tooltipId: string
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
    <div ref={ref} id={tooltipId} role="tooltip" className="kb-portal kb-details" style={style}>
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

  React.useEffect(() => {
    if (active === null) return
    const close = (): void => setActive(null)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active !== null])

  const show = (note: KbNote, target: HTMLElement): void => {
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
              onPointerEnter={event => show(note, event.currentTarget)}
              onPointerLeave={() => setActive(null)}
              onFocus={event => show(note, event.currentTarget)}
              onBlur={() => setActive(null)}
              onClick={() => {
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
          <NoteDetails note={active.note} anchor={active.anchor} t={t} tooltipId={tooltipId} />
        </Portal>
      )}
    </>
  )
}
