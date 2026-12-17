/** 旧右侧栏「知识库」标签的迁移提示；新入口在会话视图。 */
import * as React from 'react'
import type { TabBodyProps } from './context.ts'

export function MigratedNotice({ useTabInfo, t }: TabBodyProps): React.ReactElement {
  const { tab } = useTabInfo()
  return (
    <div className="kb-migrated">
      <p className="kb-migrated-text">{t('legacy.migrated')}</p>
      <button type="button" className="kb-migrated-close" onClick={() => tab.actions.close()}>
        {t('legacy.close')}
      </button>
    </div>
  )
}
