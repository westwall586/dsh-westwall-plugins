/** 空搜索时的看板：概览、最近新增、随机回顾、活动、类型与领域分布。 */
import * as React from 'react'
import type { KbNote } from '../../src/contract.ts'
import type { DocumentPortal, Translate } from './context.ts'
import {
  intentForCell,
  intentForDomain,
  intentForMonth,
  intentForType,
  type ChartIntent,
} from './model/intent.ts'
import type { DashboardStats, HeatCell } from './model/stats.ts'
import { NoteTitleList } from './NoteTitleList.tsx'

interface DashboardProps {
  stats: DashboardStats
  randomReview: readonly KbNote[] | null
  Portal: DocumentPortal
  t: Translate
  onOpenNote: (note: KbNote) => void
  onIntent: (intent: ChartIntent) => void
}

function heatClass(cell: HeatCell): string {
  if (cell.future || cell.level === null) return 'kb-heat-cell kb-heat-future'
  return `kb-heat-cell kb-heat-${cell.level}`
}

export function Dashboard({
  stats, randomReview, Portal, t, onOpenNote, onIntent,
}: DashboardProps): React.ReactElement {
  const idPrefix = React.useId()
  return (
    <div className="kb-dash" data-kb-dashboard>
      <section className="kb-summary" aria-labelledby={`${idPrefix}-overview`}>
        <h2 id={`${idPrefix}-overview`} className="kb-sr-only">{t('overview.heading')}</h2>
        <div className="kb-stat">
          <div className="kb-stat-line"><span className="kb-num">{stats.overview.total}</span><span className="kb-unit">{t('overview.unit')}</span></div>
          <div className="kb-stat-label">{t('overview.total')}</div>
        </div>
        <div className="kb-stat">
          <div className="kb-stat-line"><span className="kb-num kb-num--accent">+{stats.overview.last30}</span><span className="kb-unit">{t('overview.unit')}</span></div>
          <div className="kb-stat-label">{t('overview.last30')}</div>
        </div>
        <div className="kb-stat">
          <div className="kb-stat-line"><span className="kb-num kb-num--accent">+{stats.overview.last7}</span><span className="kb-unit">{t('overview.unit')}</span></div>
          <div className="kb-stat-label">{t('overview.last7')}</div>
        </div>
      </section>

      <div className="kb-dash-pair">
        <section className="kb-module" aria-labelledby={`${idPrefix}-recent`}>
          <div className="kb-module-head">
            <h2 id={`${idPrefix}-recent`} className="kb-module-title">{t('recent.heading')}</h2>
          </div>
          <NoteTitleList notes={stats.recent} t={t} Portal={Portal} onOpenNote={onOpenNote} />
        </section>
        <section className="kb-module" aria-labelledby={`${idPrefix}-review`}>
          <div className="kb-module-head">
            <h2 id={`${idPrefix}-review`} className="kb-module-title">{t('review.heading')}</h2>
          </div>
          <NoteTitleList
            notes={randomReview ?? []}
            t={t}
            Portal={Portal}
            onOpenNote={onOpenNote}
            emptyText={t('review.empty')}
          />
        </section>
      </div>

      <section className="kb-module" aria-labelledby={`${idPrefix}-activity`}>
        <div className="kb-module-head">
          <h2 id={`${idPrefix}-activity`} className="kb-module-title">{t('activity.heading')}</h2>
        </div>
        <div className="kb-activity">
          <div className="kb-heat-col">
            <div className="kb-heat-months" aria-hidden="true">
              {stats.heatmap.monthMarks.map(mark => (
                <span
                  key={`${mark.column}-${mark.month}`}
                  style={{ gridColumn: `${mark.column + 1} / span ${Math.min(3, 12 - mark.column)}` }}
                >
                  {t(`month.${mark.month}`)}
                </span>
              ))}
            </div>
            <div className="kb-heat" role="group" aria-label={t('activity.heatAria')}>
              {stats.heatmap.cells.map(cell => {
                const intent = intentForCell(cell)
                const label = cell.future
                  ? t('activity.cellAriaFuture', { date: cell.date, count: cell.count })
                  : t('activity.cellAria', { date: cell.date, count: cell.count })
                return (
                  <button
                    key={cell.date}
                    type="button"
                    className={heatClass(cell)}
                    disabled={intent === null}
                    aria-label={label}
                    title={label}
                    onClick={() => { if (intent !== null) onIntent(intent) }}
                  />
                )
              })}
            </div>
          </div>
          <div className="kb-act-side">
            <div className="kb-act-sub">{t('activity.byMonth')}</div>
            {stats.months.map(month => {
              const intent = intentForMonth(month)
              const year = month.id.slice(0, 4)
              const monthLabel = t(`month.${month.month}`)
              const label = t('activity.monthAria', { year, month: monthLabel, count: month.count })
              return (
                <button
                  key={month.id}
                  type="button"
                  className="kb-month-bar"
                  disabled={intent === null}
                  aria-label={label}
                  title={label}
                  onClick={() => { if (intent !== null) onIntent(intent) }}
                >
                  <span className="kb-month-label">{monthLabel}</span>
                  <span className="kb-month-track" aria-hidden="true"><span className="kb-month-fill" style={{ width: `${month.ratio}%` }} /></span>
                  <span className="kb-month-num">{month.count}</span>
                </button>
              )
            })}
            <div className="kb-legend" aria-hidden="true">
              <span>{t('activity.less')}</span>
              {[0, 1, 2, 3, 4].map(level => <span key={level} className={`kb-legend-cell kb-heat-${level}`} />)}
              <span>{t('activity.more')}</span>
            </div>
          </div>
        </div>
      </section>

      <div className="kb-dash-pair">
        <section className="kb-module" aria-labelledby={`${idPrefix}-types`}>
          <div className="kb-module-head">
            <h2 id={`${idPrefix}-types`} className="kb-module-title">{t('types.heading')}</h2>
          </div>
          <div className="kb-dist">
            {stats.types.map(group => (
              <button
                key={group.type}
                type="button"
                className="kb-dist-row"
                aria-label={t('types.rowAria', { value: group.type, count: group.count })}
                onClick={() => onIntent(intentForType(group))}
              >
                <span className="kb-dist-label">{group.type}</span>
                <span className="kb-dist-track" aria-hidden="true"><span className="kb-dist-fill" style={{ width: `${group.ratio}%` }} /></span>
                <span className="kb-dist-num">{group.count}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="kb-module" aria-labelledby={`${idPrefix}-domains`}>
          <div className="kb-module-head">
            <h2 id={`${idPrefix}-domains`} className="kb-module-title">{t('domains.heading')}</h2>
          </div>
          <div className="kb-dist">
            {stats.domains.map(group => (
              <button
                key={group.domain}
                type="button"
                className="kb-dist-row"
                aria-label={t('domains.rowAria', { value: group.domain, count: group.count })}
                onClick={() => onIntent(intentForDomain(group))}
              >
                <span className="kb-dist-label">{group.domain}</span>
                <span className="kb-dist-track" aria-hidden="true"><span className="kb-dist-fill" style={{ width: `${group.ratio}%` }} /></span>
                <span className="kb-dist-num">{group.count}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
