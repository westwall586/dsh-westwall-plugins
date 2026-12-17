/** 浏览器半体：会话视图、旧右侧栏标签的迁移提示与插件页设置。 */
import CSS from './styles.css'
import type { ClientContext } from './context.ts'
import type { KbNote, KbSnapshotResult } from '../../src/contract.ts'
import { sessionFileAddress } from './address.ts'
import { mountHostBridge, type KbRemote } from './host.ts'
import { en, zh } from './locales.ts'
import { MigratedNotice } from './MigratedNotice.tsx'
import { Page } from './Page.tsx'
import { createSettingsPage } from './settings.tsx'

const NS = 'kbKanban'
const PLUGIN_ID = 'dsh-kb-kanban'
const PACKAGE_ID = '@westwall/dsh-kb-kanban'
const VIEW_ID = 'kb-kanban'
const LEGACY_TAB_ID = PACKAGE_ID
const LEGACY_TAB_KIND = 'kb-kanban'
const STYLE_ATTRIBUTE = 'data-dsh-kb-kanban'

export default {
  inject: ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'remote'],

  apply(ctx: ClientContext): void {
    ctx.effect(() => ctx.locale.register(NS, {
      zh,
      en,
      'zh-CN': zh,
      'en-US': en,
    }), 'kb-kanban locale')

    ctx.effect(() => {
      const style = document.createElement('style')
      style.setAttribute(STYLE_ATTRIBUTE, '')
      style.textContent = CSS
      document.head.append(style)
      return () => style.remove()
    }, 'kb-kanban styles')

    const t = ctx.locale.bind(NS)

    let bridge: Promise<KbRemote> | undefined
    const loadSnapshot = async (): Promise<KbSnapshotResult> => {
      if (bridge === undefined) {
        const started = mountHostBridge(ctx)
        bridge = started
        void started.catch(() => { if (bridge === started) bridge = undefined })
      }
      return (await bridge).snapshot()
    }

    ctx.effect(() => ctx.sidebarRightTabs.register({
      id: LEGACY_TAB_ID,
      kind: LEGACY_TAB_KIND,
      priority: 'extension',
      title: () => t('tab.title'),
    }), 'kb-kanban legacy tab type')

    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: LEGACY_TAB_ID,
      locale: NS,
    }, MigratedNotice)), 'kb-kanban legacy tab notice')

    ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
      name: 'conversation.view',
      id: VIEW_ID,
      order: 15,
      locale: NS,
      label: () => t('view.label'),
      inject: (sessionId: string) => ({
        loadSnapshot,
        openNote: (note: KbNote) => {
          if (sessionId === '') return
          ctx.sidebarRight.openResource(sessionFileAddress(sessionId, note.path))
        },
      }),
    }, Page)), 'kb-kanban conversation view')

    ctx.inject(['configForms'], (scoped) => {
      const forms = scoped.configForms
      if (forms === undefined) return
      const SettingsPage = createSettingsPage({ form: forms.get(PLUGIN_ID), t })
      const register = (): (() => void) => scoped.slots.inject('plugins.bundle.config', () => scoped.slots.register({
        name: 'plugins.bundle.config',
        key: PACKAGE_ID,
        locale: NS,
      }, SettingsPage))
      const whileServed = forms.whileServed?.bind(forms)
      if (whileServed !== undefined) {
        scoped.effect(() => whileServed([PLUGIN_ID], register), 'kb-kanban settings')
      } else {
        scoped.effect(register, 'kb-kanban settings')
      }
    })
  },
}
