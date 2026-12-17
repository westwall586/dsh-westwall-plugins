import { Fragment, createElement as h, useState, useSyncExternalStore } from 'react'
import { copyText } from '../clipboard.mjs'
import { primarySlotOf, secondaryLines, stopFirstReasonKey } from '../format.mjs'
import { CopyIcon, MoreIcon, OpenIcon, PlayIcon, PlusIcon, StopIcon } from '../icons.mjs'
import { CopyCommandDialog, DeleteProfileDialog, LogsDrawer } from './dialogs.mjs'
import { ProfileFormDialog } from './form.mjs'
import { useNow } from './hooks.mjs'
import { MoreMenu } from './menu.mjs'
import { StatusLabel } from './status.mjs'
import { ToastViewport } from './toast.mjs'

function openBlockedReason(profile, text) {
  const state = profile.state
  if (state.kind === 'running') return state.urlProblem || text('status.urlUnavailable')
  if (state.kind === 'starting') return text('reason.starting')
  if (state.kind === 'stopping') return text('reason.stopping')
  return text('reason.notRunning')
}

function RowIconButton({ icon: Icon, title, ariaLabel, primary, disabled, onClick }) {
  return h('button', {
    type: 'button',
    className: `wp-icon-btn wp-control${primary ? ' wp-icon-btn--primary' : ''}`,
    title,
    'aria-label': ariaLabel,
    disabled: disabled || undefined,
    onClick: disabled ? undefined : onClick,
  }, h(Icon))
}

function SecondaryLine({ line, text }) {
  switch (line.kind) {
    case 'runningDetail':
      return h('span', { className: 'wp-status-sub' },
        text('status.runningDetail', { pid: line.pid, duration: line.duration ?? '—' }))
    case 'lastSeen':
      return h('span', { className: 'wp-status-sub' }, text('status.lastSeen', { time: line.time }))
    case 'portOccupied':
      return h('span', { className: 'wp-status-sub wp-status-sub--warn' }, text('status.portOccupied'))
    case 'urlProblem':
      return h('span', { className: 'wp-status-sub wp-status-sub--warn' },
        line.text || text('status.urlUnavailable'))
    case 'reason':
      return h('span', { className: 'wp-status-sub wp-status-sub--err' }, line.text)
    case 'hostUnavailable':
      return h('span', { className: 'wp-status-sub wp-status-sub--warn' }, text('status.hostUnavailable'))
    default:
      return null
  }
}

function ListHeader({ text }) {
  return h('div', { className: 'wp-grid wp-list-head' },
    h('span', null, text('column.name')),
    h('span', null, text('column.port')),
    h('span', null, text('column.status')),
    h('span', null, text('column.dshHome')),
    h('span', null, text('column.description')),
    h('span', { 'aria-hidden': 'true' }))
}

function LoadingTable({ text }) {
  return h('section', {
    className: 'wp-card',
    'aria-busy': 'true',
    'aria-label': text('list.label'),
  },
  h('div', { className: 'wp-scroll' },
    h(ListHeader, { text }),
    [0, 1, 2].map(index => h('div', {
      key: index,
      className: 'wp-grid wp-row wp-skeleton-row',
      'aria-hidden': 'true',
    },
    h('span', { className: 'wp-skeleton wp-skeleton--name' }),
    h('span', { className: 'wp-skeleton wp-skeleton--port' }),
    h('span', { className: 'wp-skeleton wp-skeleton--status' }),
    h('span', { className: 'wp-skeleton wp-skeleton--home' }),
    h('span', { className: 'wp-skeleton wp-skeleton--desc' }),
    h('span', { className: 'wp-skeleton wp-skeleton--actions' })))))
}

function ProfileRow({ profile, pending, now, text, store, onCopy, onCopyAddress, onEdit, onLogs, onDelete }) {
  const { name, builtin, actions } = profile
  const kind = profile.state.kind
  const busy = Boolean(pending && Object.keys(pending).length > 0)
  const primary = primarySlotOf(profile)
  const busyReason = text('reason.busy')

  const lifecycle = actions.lifecycle
  const lifecycleKey = lifecycle === 'start' ? 'action.start'
    : lifecycle === 'retry' ? 'action.retry'
      : lifecycle === 'cancel' ? 'action.cancel'
        : 'action.stop'
  const lifecycleLabel = text(lifecycleKey)
  const lifecycleBase = text('action.withName', { action: lifecycleLabel, name })
  const lifecycleDisabled = lifecycle === 'none' || busy
  const lifecycleReason = busy
    ? busyReason
    : kind === 'stopping' ? text('reason.stopping') : text('reason.unavailable')
  const lifecycleTitle = lifecycleDisabled ? lifecycleReason : lifecycleLabel
  const lifecycleAria = lifecycleDisabled
    ? text('action.disabledAria', { label: lifecycleBase, reason: lifecycleReason })
    : lifecycleBase
  const LifecycleIcon = lifecycle === 'start' || lifecycle === 'retry' ? PlayIcon : StopIcon
  function runLifecycle() {
    if (lifecycle === 'start' || lifecycle === 'retry') void store.start(name)
    else if (lifecycle === 'stop' || lifecycle === 'cancel') void store.stop(name)
  }

  const openLabel = text('action.openAria', { name })
  const openDisabled = !actions.open || busy
  const openReason = busy ? busyReason : openBlockedReason(profile, text)
  const openTitle = openDisabled ? openReason : text('action.open')
  const openAria = openDisabled
    ? text('action.disabledAria', { label: openLabel, reason: openReason })
    : openLabel

  const copyBase = text('action.copyAria', { name })
  const copyDisabled = !actions.copy || busy
  const copyReason = busy ? busyReason : text(stopFirstReasonKey(kind))
  const copyTitle = copyDisabled ? copyReason : text('action.copy')
  const copyAria = copyDisabled
    ? text('action.disabledAria', { label: copyBase, reason: copyReason })
    : copyBase

  const nameClickable = actions.open === true
  const nameBusy = busy
  const nameAria = nameBusy
    ? text('action.disabledAria', { label: openLabel, reason: busyReason })
    : openLabel

  const description = typeof profile.description === 'string' ? profile.description : ''
  const statusLines = secondaryLines(profile, now)
  const host = typeof profile.host === 'string' && profile.host !== '' ? profile.host : '127.0.0.1'
  const hostAvailable = profile.hostAvailable !== false
  const dshHome = profile.dshHome ?? null

  const nameNode = nameClickable
    ? h('button', {
      type: 'button',
      className: 'wp-name-btn wp-control',
      'aria-label': nameAria,
      title: nameBusy ? busyReason : openLabel,
      disabled: nameBusy || undefined,
      onClick: nameBusy ? undefined : () => { void store.open(name) },
    }, h('span', { className: 'wp-row-name' }, name))
    : h('span', { className: 'wp-row-name' }, name)

  return h('div', { className: 'wp-grid wp-row' },
    h('div', { className: 'wp-name' },
      nameNode,
      builtin ? h('span', { className: 'wp-badge' }, text('builtin')) : null),
    h('span', { className: 'wp-row-port' },
      h('span', { className: 'wp-row-port-number' }, String(profile.port)),
      h('span', {
        className: `wp-row-host${hostAvailable ? '' : ' wp-row-host--warn'}`,
        title: hostAvailable ? host : text('status.hostUnavailable'),
      }, host)),
    h('div', { className: 'wp-status-cell' },
      h(StatusLabel, { kind, text }),
      statusLines.map((line, index) => h(SecondaryLine, {
        key: `${line.kind}-${index}`,
        line,
        text,
      }))),
    h('span', {
      className: `wp-row-home${dshHome === null ? ' wp-row-home--shared' : ''}`,
      title: dshHome === null ? text('dshHome.sharedTitle') : dshHome.path,
    }, dshHome === null ? text('dshHome.shared') : dshHome.displayPath),
    h('span', {
      className: `wp-row-desc${description ? '' : ' wp-row-desc--empty'}`,
      title: description || undefined,
    }, description || '—'),
    h('div', { className: 'wp-actions' },
      h(RowIconButton, {
        icon: LifecycleIcon,
        title: lifecycleTitle,
        ariaLabel: lifecycleAria,
        primary: primary === 'lifecycle',
        disabled: lifecycleDisabled,
        onClick: runLifecycle,
      }),
      h(RowIconButton, {
        icon: OpenIcon,
        title: openTitle,
        ariaLabel: openAria,
        primary: primary === 'open',
        disabled: openDisabled,
        onClick: () => { void store.open(name) },
      }),
      h(RowIconButton, {
        icon: CopyIcon,
        title: copyTitle,
        ariaLabel: copyAria,
        primary: false,
        disabled: copyDisabled,
        onClick: (event) => { onCopy(profile, event.currentTarget) },
      }),
      h(MoreMenu, {
        profile,
        text,
        pending: busy,
        onEdit: trigger => onEdit(profile, trigger),
        onLogs: trigger => onLogs(profile, trigger),
        onCopyAddress: () => onCopyAddress(profile),
        onDelete: trigger => onDelete(profile, trigger),
      })))
}

export function WebProfilesPanel({ store, api, text }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [dialog, setDialog] = useState(null)
  const now = useNow(2000)
  const { profiles, phase, loadError, pending } = snapshot

  const closeDialog = () => setDialog(null)

  function handleSaved(mode) {
    setDialog(null)
    void store.refresh().then(() => {
      store.notify({ key: mode === 'create' ? 'toast.created' : 'toast.saved' })
    })
  }

  function handleDeleted() {
    setDialog(null)
    void store.refresh().then(() => {
      store.notify({ key: 'toast.deleted' })
    })
  }

  function openCreate(event) {
    setDialog({ kind: 'create', returnTo: event.currentTarget })
  }

  function openEdit(profile, returnTo) {
    setDialog({ kind: 'edit', profile, returnTo })
  }

  function openDelete(profile, returnTo) {
    setDialog({ kind: 'delete', profile, returnTo })
  }

  function openLogs(profile, returnTo) {
    setDialog({ kind: 'logs', name: profile.name, profile, returnTo })
  }

  async function openCopy(profile, returnTo) {
    const view = await store.command(profile.name)
    if (!view || typeof view.command !== 'string') return
    setDialog(current => current || {
      kind: 'copy',
      name: view.profile || profile.name,
      port: view.port ?? profile.port,
      command: view.command,
      returnTo,
    })
  }

  async function copyAddress(profile) {
    const result = await store.accessUrl(profile.name)
    if (result === null) return
    const url = result?.url
    if (typeof url !== 'string' || url.length === 0) {
      store.notify({ key: 'status.urlUnavailable', tone: 'error' })
      return
    }
    let copied = false
    try {
      copied = await copyText(url)
    } catch {
      copied = false
    }
    if (copied) store.notify({ key: 'toast.accessUrlCopied' })
    else store.notify({ key: 'toast.accessUrlCopyFailed', tone: 'error' })
  }

  let body
  if (profiles.length === 0) {
    if (phase === 'loading') {
      body = h(LoadingTable, { text })
    } else if (phase === 'error') {
      body = h('div', { className: 'wp-state' },
        h('p', { className: 'wp-state-text', role: 'alert' }, loadError || text('loadFailed')),
        h('button', {
          type: 'button',
          className: 'wp-btn wp-btn--secondary wp-control',
          onClick: () => { void store.retry() },
        }, text('retry')))
    } else {
      body = h('div', { className: 'wp-state' },
        h('p', { className: 'wp-state-text' }, text('empty')),
        h('button', {
          type: 'button',
          className: 'wp-btn wp-btn--primary wp-control',
          onClick: openCreate,
        }, text('new')))
    }
  } else {
    body = h(Fragment, null,
      loadError !== null
        ? h('div', { className: 'wp-inline-error', role: 'alert' }, loadError || text('loadFailed'))
        : null,
      h('section', { className: 'wp-card', 'aria-label': text('list.label') },
        h('div', { className: 'wp-scroll' },
          h(ListHeader, { text }),
          profiles.map(profile => h(ProfileRow, {
            key: profile.name,
            profile,
            pending: pending[profile.name],
            now,
            text,
            store,
            onCopy: openCopy,
            onCopyAddress: copyAddress,
            onEdit: openEdit,
            onLogs: openLogs,
            onDelete: openDelete,
          })))))
  }

  let dialogNode = null
  if (dialog?.kind === 'create') {
    dialogNode = h(ProfileFormDialog, {
      key: 'create',
      mode: 'create',
      profile: null,
      api,
      sources: profiles,
      text,
      returnTo: dialog.returnTo,
      onClose: closeDialog,
      onSaved: handleSaved,
    })
  } else if (dialog?.kind === 'edit') {
    dialogNode = h(ProfileFormDialog, {
      key: `edit:${dialog.profile.name}`,
      mode: 'edit',
      profile: dialog.profile,
      api,
      sources: profiles,
      text,
      returnTo: dialog.returnTo,
      onClose: closeDialog,
      onSaved: handleSaved,
    })
  } else if (dialog?.kind === 'delete') {
    dialogNode = h(DeleteProfileDialog, {
      key: `delete:${dialog.profile.name}`,
      profile: dialog.profile,
      api,
      text,
      returnTo: dialog.returnTo,
      onClose: closeDialog,
      onDeleted: handleDeleted,
    })
  } else if (dialog?.kind === 'copy') {
    dialogNode = h(CopyCommandDialog, {
      key: `copy:${dialog.name}`,
      name: dialog.name,
      port: dialog.port,
      command: dialog.command,
      text,
      notify: store.notify,
      returnTo: dialog.returnTo,
      onClose: closeDialog,
    })
  } else if (dialog?.kind === 'logs') {
    const current = profiles.find(profile => profile.name === dialog.name) || dialog.profile
    dialogNode = h(LogsDrawer, {
      key: `logs:${dialog.name}`,
      profile: current,
      api,
      text,
      returnTo: dialog.returnTo,
      onClose: closeDialog,
    })
  }

  return h(Fragment, null,
    h('div', { className: 'wp-root' },
      h('div', { className: 'wp-shell' },
        h('header', { className: 'wp-head' },
          h('h1', { className: 'wp-title' }, text('title')),
          h('button', {
            type: 'button',
            className: 'wp-btn wp-btn--primary wp-btn--top wp-control',
            onClick: openCreate,
          }, h(PlusIcon, { size: 14 }), h('span', null, text('new')))),
        body)),
    dialogNode,
    h(ToastViewport, { toast: snapshot.toast, text }))
}
