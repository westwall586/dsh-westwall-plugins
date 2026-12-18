/** Browser half: locale, settings section, and the oarRuntime Remote connection. */
import * as React from 'react'
import en from '../../locale/en.json'
import zh from '../../locale/zh.json'
import CSS from './styles.css'
import { CLIENT_CONTRIBUTION, createRuntimeApi, type LiveRuntimeApi } from './api.ts'
import type { ClientContext, Translate } from './context.ts'
import { createSettingsPage, type RuntimeApi } from './settings.tsx'
import { registerVisibility } from './visibility.tsx'

const NS = 'oar-orchestrator'
const ENTRY_ID = 'oar-orchestrator'
const STYLE_ATTRIBUTE = 'data-dsh-oar-orchestrator'
const SECTION_SLOT = 'settings.section'
const ICON_SLOT = 'settings.section.icon'
const MOUNT_TIMEOUT_MS = 3000

function uiDictionary(source: object): Record<string, string> {
  const dictionary: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') dictionary[key] = value
  }
  return dictionary
}

function mountNamespace(ctx: ClientContext, name: string, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${name} did not mount`)), timeoutMs)
    try {
      ctx.inject([name], (scoped) => {
        clearTimeout(timer)
        const value = name.split('.').reduce((node, key) => (node ? node[key] : undefined), scoped as any)
        if (value) resolve(value)
        else reject(new Error(`${name} is unavailable`))
        return () => {}
      })
    } catch (error) {
      clearTimeout(timer)
      reject(error)
    }
  })
}

function SettingsIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <circle cx="12" cy="18" r="2.2" />
      <path d="M7.8 7.6 10.6 16M16.2 7.6 13.4 16M8.2 6h7.6" />
    </svg>
  )
}

export default {
  inject: ['slots', 'locale', 'remote', 'sessionPanelActivities', 'sidebarRight', 'sidebarRightTabs', 'webTerminals', 'theme'],
  async apply(ctx: ClientContext): Promise<void> {
    ctx.effect(() => ctx.locale.register(NS, {
      zh: uiDictionary(zh),
      en: uiDictionary(en),
      'zh-CN': uiDictionary(zh),
      'en-US': uiDictionary(en),
    }), 'oar-orchestrator locale')

    const t = ctx.locale.bind(NS)

    ctx.effect(() => {
      const style = document.createElement('style')
      style.setAttribute(STYLE_ATTRIBUTE, '')
      style.textContent = CSS
      document.head.append(style)
      return () => style.remove()
    }, 'oar-orchestrator styles')

    let remote: LiveRuntimeApi | undefined
    let runtimeApi: RuntimeApi | undefined
    try {
      if (ctx.remote) {
        await ctx.remote.$mount(CLIENT_CONTRIBUTION)
        const namespace = await mountNamespace(ctx, 'remote.oarRuntime', MOUNT_TIMEOUT_MS)
        remote = createRuntimeApi(namespace)
        runtimeApi = remote
      }
    } catch (error) {
      console.warn('[dsh-oar-orchestrator] oarRuntime remote did not mount:', error)
    }
    if (remote !== undefined) {
      try {
        registerVisibility(ctx, remote, t)
      } catch (error: unknown) {
        console.warn('[dsh-oar-orchestrator] external subagent UI did not register:', error)
      }
    }

    ctx.inject(['configForms'], (scoped) => {
      const forms = scoped.configForms
      if (forms === undefined) return
      const form = forms.get(ENTRY_ID)
      const Page = createSettingsPage({ form, remote: runtimeApi })

      const register = (): (() => void) => {
        const offSection = scoped.slots.inject(SECTION_SLOT, () => scoped.slots.register({
          name: SECTION_SLOT,
          id: ENTRY_ID,
          order: 15.5,
          label: () => t('settings.nav'),
          locale: NS,
        }, Page as React.ComponentType<any>))
        const offIcon = scoped.slots.inject(ICON_SLOT, () => scoped.slots.register({
          name: ICON_SLOT,
          id: ENTRY_ID,
          order: 15.5,
          locale: NS,
        }, SettingsIcon))
        return () => {
          offSection()
          offIcon()
        }
      }

      const whileServed = forms.whileServed?.bind(forms)
      if (whileServed !== undefined) {
        scoped.effect(() => whileServed([ENTRY_ID], register), 'oar-orchestrator settings')
      } else {
        scoped.effect(register, 'oar-orchestrator settings')
      }
    })
  },
}
