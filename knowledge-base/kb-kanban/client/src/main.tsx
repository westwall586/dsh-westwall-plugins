/** 浏览器半体：注册右侧栏 tab 类型、主体、guide 与插件页设置。 */
import CSS from './styles.css'
import type { ClientContext } from './context.ts'
import type { KbSnapshotResult } from '../../src/contract.ts'
import { mountHostBridge, type KbRemote } from './host.ts'
import { GuideIcon } from './icons.tsx'
import { en, zh } from './locales.ts'
import { Page } from './Page.tsx'
import { createSettingsPage } from './settings.tsx'

const NS = 'kbKanban'
const PLUGIN_ID = 'dsh-kb-kanban'
const PACKAGE_ID = '@westwall/dsh-kb-kanban'
const TAB_ID = PACKAGE_ID
const TAB_KIND = 'kb-kanban'
const STYLE_ATTRIBUTE = 'data-dsh-kb-kanban'

export default {
  inject: ['slots', 'locale', 'sidebarRightTabs', 'remote'],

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
      id: TAB_ID,
      kind: TAB_KIND,
      priority: 'extension',
      keepMounted: true,
      title: () => t('tab.title'),
      guide: [{
        id: 'knowledge-base',
        order: 30,
        title: () => t('guide.title'),
        description: () => t('guide.description'),
        icon: GuideIcon,
      }],
    }), 'kb-kanban tab type')

    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: TAB_ID,
      locale: NS,
      inject: () => ({ loadSnapshot }),
    }, Page)), 'kb-kanban tab body')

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
