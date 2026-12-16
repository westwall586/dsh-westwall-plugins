/** 页面级状态占位：加载、未配置、读取失败与空知识库。 */
import * as React from 'react'
import type { Translate } from './context.ts'

interface TextProps {
  t: Translate
}

export function LoadingState({ t }: TextProps): React.ReactElement {
  return (
    <div className="kb-state" role="status" aria-live="polite">
      <p className="kb-state-title">{t('states.loading.title')}</p>
      <p className="kb-state-desc">{t('states.loading.description')}</p>
    </div>
  )
}

export function UnconfiguredState({ t }: TextProps): React.ReactElement {
  return (
    <div className="kb-state" role="status">
      <p className="kb-state-title">{t('states.unconfigured.title')}</p>
      <p className="kb-state-desc">{t('states.unconfigured.description')}</p>
      <p className="kb-state-hint">{t('states.unconfigured.hint')}</p>
    </div>
  )
}

export function ErrorState({ t, onRetry }: TextProps & { onRetry: () => void }): React.ReactElement {
  return (
    <div className="kb-state" role="alert">
      <p className="kb-state-title">{t('states.error.title')}</p>
      <p className="kb-state-desc">{t('states.error.description')}</p>
      <button type="button" className="kb-state-retry" onClick={onRetry}>{t('states.error.retry')}</button>
      <p className="kb-state-hint">{t('states.error.hint')}</p>
    </div>
  )
}

export function EmptyKbState({ t }: TextProps): React.ReactElement {
  return (
    <div className="kb-state" role="status">
      <p className="kb-state-title">{t('states.empty.title')}</p>
      <p className="kb-state-desc">{t('states.empty.description')}</p>
    </div>
  )
}
