import { createElement as h, useSyncExternalStore } from 'react'
import { runningCount } from '../format.mjs'
import { WindowIcon } from '../icons.mjs'

export function SidebarEntryIcon({ size }) {
  return h(WindowIcon, { size })
}

/** Inline trailing content of the sidebar row; the sidebar shell places it in the rail corner when collapsed. */
export function RunningCount({ store, text, wide }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const count = runningCount(snapshot.profiles)
  if (count <= 0) return null
  return h('span', {
    className: 'wp-nav-count',
    'data-wide': wide ? '' : undefined,
  },
  h('span', { 'aria-hidden': 'true' }, String(count)),
  h('span', { className: 'wp-visually-hidden' }, text('entry.countAria', { count })))
}
