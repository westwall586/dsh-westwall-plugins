/** 搜索结果列表与固定底部计数。 */
import * as React from 'react'
import type { KbNote } from '../../src/contract.ts'
import type { Translate } from './context.ts'
import { splitHighlighted } from './model/search.ts'
import { formatDate } from './model/stats.ts'

interface ResultsProps {
  rows: readonly KbNote[]
  count: number
  total: number
  terms: readonly string[]
  caseSensitive: boolean
  t: Translate
  onOpenNote: (note: KbNote) => void
}

function Highlighted({ text, terms, caseSensitive }: {
  text: string
  terms: readonly string[]
  caseSensitive: boolean
}): React.ReactElement {
  return (
    <>
      {splitHighlighted(text, terms, caseSensitive).map((segment, index) =>
        segment.marked ? <mark key={index}>{segment.text}</mark> : <React.Fragment key={index}>{segment.text}</React.Fragment>)}
    </>
  )
}

function typeLabel(type: string, t: Translate): string {
  return type === '' ? t('common.uncategorized') : type
}

export function Results({
  rows, count, total, terms, caseSensitive, t, onOpenNote,
}: ResultsProps): React.ReactElement {
  return (
    <div className="kb-results">
      <div className="kb-results-col">
        <h2 className="kb-sr-only">{t('results.heading')}</h2>
        {rows.length === 0
          ? (
            <div className="kb-result-empty" role="status">
              <p className="kb-state-title">{t('results.emptyTitle')}</p>
              <p className="kb-state-desc">{t('results.emptyDescription')}</p>
            </div>
          )
          : (
            <ul className="kb-result-list">
              {rows.map(note => (
                <li key={note.id}>
                  <button type="button" className="kb-result-row" onClick={() => onOpenNote(note)}>
                    <span className="kb-result-title">
                      <Highlighted text={note.title} terms={terms} caseSensitive={caseSensitive} />
                    </span>
                    <span className="kb-result-meta">
                      <span className="kb-result-type">{typeLabel(note.type.trim(), t)}</span>
                      {note.domains.length > 0 && <span className="kb-result-domains">{note.domains.join(' · ')}</span>}
                      <span className="kb-result-sep" aria-hidden="true">·</span>
                      <span className="kb-result-date">{formatDate(note.createdAt)}</span>
                    </span>
                    {note.aliases.length > 0 && (
                      <span className="kb-result-alias">
                        <b>{t('results.aliasPrefix')}</b>
                        {note.aliases.map((alias, index) => (
                          <React.Fragment key={`${note.id}-${index}`}>
                            {index > 0 ? ' · ' : ''}
                            <Highlighted text={alias} terms={terms} caseSensitive={caseSensitive} />
                          </React.Fragment>
                        ))}
                      </span>
                    )}
                    {note.description !== '' && (
                      <span className="kb-result-desc">
                        <Highlighted text={note.description} terms={terms} caseSensitive={caseSensitive} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        <div className="kb-result-foot">
          <span className="kb-sr-only">{t('results.countAria')}</span>
          {count} / {total}
        </div>
      </div>
    </div>
  )
}
