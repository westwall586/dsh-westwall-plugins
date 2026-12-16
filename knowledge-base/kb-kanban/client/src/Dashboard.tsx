/** 空搜索时的看板：概览、最近新增、活动、类型分布。 */
import * as React from 'react'
import type { KbNote } from '../../src/contract.ts'
import type { Translate } from './context.ts'
import type { DashboardStats, HeatCell } from './model/stats.ts'
import { formatDate } from './model/stats.ts'

interface DashboardProps {
  stats: DashboardStats
  t: Translate
  onOpenNote: (note: KbNote) => void
}

function typeLabel(type: string, t: Translate): string {
  return type === '' ? t('common.uncategorized') : type
}

function heatClass(cell: HeatCell): string {
  if (cell.future || cell.level === null) return 'kb-heat-cell kb-heat-future'
  return `kb-heat-cell kb-heat-${cell.level}`
}

export function Dashboard({ stats, t, onOpenNote }: DashboardProps): React.ReactElement {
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

      <section className="kb-module" aria-labelledby={`${idPrefix}-recent`}>
        <div className="kb-module-head">
          <h2 id={`${idPrefix}-recent`} className="kb-module-title">{t('recent.heading')}</h2>
          <span className="kb-module-meta">{t('recent.meta')}</span>
        </div>
        <ul className="kb-recent-list">
          {stats.recent.map(note => (
            <li key={note.id}>
              <button type="button" className="kb-recent-row" onClick={() => onOpenNote(note)}>
                <span className="kb-recent-title">{note.title}</span>
                <span className="kb-recent-type">{typeLabel(note.type.trim(), t)}</span>
                <span className="kb-recent-date">{formatDate(note.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="kb-module" aria-labelledby={`${idPrefix}-activity`}>
        <div className="kb-module-head">
          <h2 id={`${idPrefix}-activity`} className="kb-module-title">{t('activity.heading')}</h2>
          <span className="kb-module-meta">{t('activity.meta')}</span>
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
            <div className="kb-heat" role="img" aria-label={t('activity.heatAria')}>
              {stats.heatmap.cells.map(cell => (
                <span
                  key={cell.date}
                  className={heatClass(cell)}
                  aria-hidden="true"
                  title={cell.future ? undefined : `${cell.date}: ${cell.count}`}
                />
              ))}
            </div>
          </div>
          <div className="kb-act-side">
            <div className="kb-act-sub">{t('activity.byMonth')}</div>
            {stats.months.map(month => (
              <div className="kb-month-bar" key={month.month}>
                <span className="kb-month-label">{t(`month.${month.month}`)}</span>
                <span className="kb-month-track" aria-hidden="true"><span className="kb-month-fill" style={{ width: `${month.ratio}%` }} /></span>
                <span className="kb-month-num">{month.count}</span>
              </div>
            ))}
            <div className="kb-legend" aria-hidden="true">
              <span>{t('activity.less')}</span>
              {[0, 1, 2, 3, 4].map(level => <span key={level} className={`kb-legend-cell kb-heat-${level}`} />)}
              <span>{t('activity.more')}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="kb-module" aria-labelledby={`${idPrefix}-types`}>
        <div className="kb-module-head">
          <h2 id={`${idPrefix}-types`} className="kb-module-title">{t('types.heading')}</h2>
          <span className="kb-module-meta">{t('types.meta', { count: stats.typeCount })}</span>
        </div>
        <div className="kb-dist">
          {stats.types.map(group => (
            <div className="kb-dist-row" key={group.type}>
              <span className="kb-dist-label">{typeLabel(group.type, t)}</span>
              <span className="kb-dist-track" aria-hidden="true"><span className="kb-dist-fill" style={{ width: `${group.ratio}%` }} /></span>
              <span className="kb-dist-num">{group.count}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
