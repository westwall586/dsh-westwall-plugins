/** The floating find bar. It is find's only React consumer, so the article never re-renders. */
import * as React from 'react'
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, SearchIcon } from '../rich/icons.tsx'
import type { FindController } from './controller.ts'

export interface FindBarLabels {
  placeholder: string
  caseSensitive: string
  previous: string
  next: string
  close: string
  /** The live-region sentence: a position, or the no-match notice. */
  position(current: number, total: number): string
}

export interface FindBarProps {
  controller: FindController
  labels: FindBarLabels
}

/** Keep focus in the input while a button is pressed. */
function keepFocus(event: React.MouseEvent): void {
  event.preventDefault()
}

export function FindBar({ controller, labels }: FindBarProps): ReactNode {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  const input = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!snapshot.open) return
    const node = input.current
    if (node === null) return
    node.focus()
    node.select()
  }, [snapshot.focusSeq, snapshot.open])

  if (!snapshot.open) return null

  return (
    <div className="am-find-layer">
      <div className="am-find-bar" role="search">
        <span className="am-find-lead" aria-hidden="true"><SearchIcon size={13} /></span>
        <input
          ref={input}
          className="am-find-input"
          type="text"
          value={snapshot.query}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => controller.setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter commits an IME candidate; stepping here would eat the commit.
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              controller.close()
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              controller.step(event.shiftKey ? -1 : 1)
            }
          }}
        />
        <span className="am-find-count" aria-hidden="true">{snapshot.count}</span>
        <span className="am-find-status" aria-live="polite">{labels.position(snapshot.current, snapshot.total)}</span>
        <button
          type="button"
          className="am-find-button am-find-aa"
          aria-pressed={snapshot.caseSensitive}
          aria-label={labels.caseSensitive}
          title={labels.caseSensitive}
          onMouseDown={keepFocus}
          onClick={() => controller.toggleCase()}
        >
          Aa
        </button>
        <button
          type="button"
          className="am-find-button"
          aria-label={labels.previous}
          title={labels.previous}
          disabled={snapshot.empty}
          onMouseDown={keepFocus}
          onClick={() => controller.step(-1)}
        >
          <ChevronUpIcon />
        </button>
        <button
          type="button"
          className="am-find-button"
          aria-label={labels.next}
          title={labels.next}
          disabled={snapshot.empty}
          onMouseDown={keepFocus}
          onClick={() => controller.step(1)}
        >
          <ChevronDownIcon />
        </button>
        <button
          type="button"
          className="am-find-button"
          aria-label={labels.close}
          title={labels.close}
          onMouseDown={keepFocus}
          onClick={() => controller.close()}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  )
}
