/** Web Profiles browser half: locale, scoped styles, the sidebar entry and count, and the management page. */

import { createElement } from 'react'
import en from '../../locale/en.json'
import zh from '../../locale/zh.json'
import { CLIENT_CONTRIBUTION, createApi } from './api.mjs'
import { createStore } from './store.mjs'
import { WebProfilesPanel } from './ui/panel.mjs'
import { RunningCount, SidebarEntryIcon } from './ui/sidebar.mjs'
import CSS from './styles.css'

const NAMESPACE = 'webProfiles'
const PANEL_ID = 'webProfiles'
const STYLE_ATTRIBUTE = 'data-dsh-web-profiles-style'
const MOUNT_TIMEOUT_MS = 3000

/**
 * Resolve the mounted Remote namespace through an injected context. Cordis
 * refuses `ctx.remote.webProfiles` unless the dependency is declared on the
 * context that reads it.
 */
function mountNamespace(ctx, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('webProfiles Remote namespace did not mount')),
      timeoutMs,
    )
    try {
      ctx.inject([name], (remoteCtx) => {
        clearTimeout(timer)
        const value = name.split('.').reduce((node, key) => (node ? node[key] : undefined), remoteCtx)
        if (!value) {
          reject(new Error('webProfiles Remote namespace did not mount'))
          return () => {}
        }
        resolve(value)
        return () => {}
      })
    } catch (error) {
      clearTimeout(timer)
      reject(error)
    }
  })
}

export default {
  inject: ['slots', 'locale', 'remote'],

  async apply(ctx) {
    ctx.effect(
      () => ctx.locale.register(NAMESPACE, { zh, en, 'zh-CN': zh, 'en-US': en }),
      'webProfiles locale',
    )
    const text = ctx.locale.bind(NAMESPACE)

    ctx.effect(() => {
      const style = document.createElement('style')
      style.setAttribute(STYLE_ATTRIBUTE, '')
      style.textContent = CSS
      document.head.append(style)
      return () => style.remove()
    }, 'webProfiles styles')

    try {
      await ctx.remote.$mount(CLIENT_CONTRIBUTION)
    } catch (error) {
      console.error('[dsh-web-profiles] remote mount failed:', error)
      return
    }

    let namespace
    try {
      namespace = await mountNamespace(ctx, 'remote.webProfiles', MOUNT_TIMEOUT_MS)
    } catch (error) {
      console.error('[dsh-web-profiles] remote namespace did not mount:', error)
      return
    }

    const api = createApi(namespace)
    const store = createStore(api)
    ctx.effect(() => {
      store.startPolling()
      return () => store.dispose()
    }, 'webProfiles store')

    ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: PANEL_ID,
      order: 1,
      locale: NAMESPACE,
      label: () => text('entry'),
    }, props => createElement(SidebarEntryIcon, { size: props.size }))), 'webProfiles sidebar entry')

    ctx.effect(() => ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
      name: 'sidebar.panellist.trailing',
      id: PANEL_ID,
      locale: NAMESPACE,
    }, props => createElement(RunningCount, { store, text, wide: props.wide }))), 'webProfiles sidebar count')

    ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
    }, () => createElement(WebProfilesPanel, { store, api, text }))), 'webProfiles main panel')
  },
}
