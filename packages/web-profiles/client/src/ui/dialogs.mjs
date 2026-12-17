import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyText } from '../clipboard.mjs'
import { errorMessage, stateLabelKey } from '../format.mjs'
import { CloseIcon, CopyIcon, WarningIcon } from '../icons.mjs'
import { useDialogFocus } from './focus.mjs'
import { ModalFrame } from './modal-frame.mjs'
import { StatusLabel } from './status.mjs'

export function DeleteProfileDialog({ profile, api, text, onClose, onDeleted, returnTo }) {
  const ids = useId()
  const titleId = `${ids}-title`
  const descriptionId = `${ids}-description`
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const [error, setError] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteDshHome, setDeleteDshHome] = useState(false)
  const dshHome = profile.dshHome ?? null

  function requestClose() {
    if (!deleting) onClose()
  }

  useDialogFocus({
    containerRef: dialogRef,
    initialFocusRef: cancelRef,
    returnTo,
    onEscape: requestClose,
  })

  async function handleDelete(event) {
    event.preventDefault()
    if (deleting) return
    setError(null)
    setDeleting(true)
    try {
      await api.remove(profile.name, dshHome === null ? {} : { deleteDshHome })
      onDeleted()
    } catch (reason) {
      setError(errorMessage(reason) || text('error.unknown'))
      setDeleting(false)
    }
  }

  return h(ModalFrame, {
    containerRef: dialogRef,
    className: 'wp-dialog--delete',
    role: 'alertdialog',
    labelledBy: titleId,
    describedBy: descriptionId,
    onScrim: requestClose,
  },
  h('div', { className: 'wp-dialog-head' },
    h('div', null,
      h('div', { className: 'wp-danger-icon', 'aria-hidden': 'true' }, h(WarningIcon, { size: 21 })),
      h('h2', { id: titleId, className: 'wp-dialog-title wp-delete-title' },
        text('delete.title', { name: profile.name })),
      h('p', { className: 'wp-delete-meta' },
        text('delete.meta', { port: profile.port, status: text(stateLabelKey(profile.state.kind)) }))),
    h('button', {
      type: 'button',
      className: 'wp-close-btn wp-control',
      'aria-label': text('common.close'),
      title: text('common.close'),
      onClick: requestClose,
      disabled: deleting,
    }, h(CloseIcon))),
  h('p', { id: descriptionId, className: 'wp-delete-desc' },
    text('delete.consequencePrefix'),
    h('code', null, profile.profilePath),
    text('delete.consequenceSuffix')),
  dshHome !== null ? h('div', { className: 'wp-delete-home' },
    h('p', { className: 'wp-delete-desc' },
      text('delete.dshHomePrefix'),
      h('code', null, dshHome.displayPath),
      text('delete.dshHomeSuffix')),
    h('label', { className: 'wp-check' },
      h('input', {
        type: 'checkbox',
        checked: deleteDshHome,
        disabled: deleting,
        onChange: (event) => setDeleteDshHome(event.target.checked),
      }),
      h('span', null, text('delete.dshHomeDelete'))),
    h('p', { className: 'wp-field-hint' },
      text(deleteDshHome ? 'delete.dshHomeDeleteHint' : 'delete.dshHomeKeepHint'))) : null,
  error ? h('p', { className: 'wp-form-error', role: 'alert' }, error) : null,
  h('form', { className: 'wp-dialog-foot', onSubmit: handleDelete },
    h('div', { className: 'wp-dialog-actions' },
      h('button', {
        ref: cancelRef,
        type: 'button',
        className: 'wp-btn wp-btn--secondary wp-control',
        onClick: requestClose,
        disabled: deleting,
      }, text('common.cancel')),
      h('button', {
        type: 'submit',
        className: 'wp-btn wp-btn--danger wp-control',
        disabled: deleting,
      }, text('delete.confirm')))))
}

export function CopyCommandDialog({ name, port, command, text, notify, onClose, returnTo }) {
  const ids = useId()
  const titleId = `${ids}-title`
  const subtitleId = `${ids}-subtitle`
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const [copying, setCopying] = useState(false)

  useDialogFocus({
    containerRef: dialogRef,
    initialFocusRef: closeRef,
    returnTo,
    onEscape: onClose,
  })

  async function handleCopy() {
    if (copying) return
    setCopying(true)
    let copied = false
    try {
      copied = await copyText(command)
    } catch {
      copied = false
    }
    setCopying(false)
    if (copied) notify({ key: 'toast.copied' })
    else notify({ text: text('toast.copyFailed'), tone: 'error' })
  }

  return h(ModalFrame, {
    containerRef: dialogRef,
    className: 'wp-dialog--copy',
    labelledBy: titleId,
    describedBy: subtitleId,
    onScrim: onClose,
  },
  h('div', { className: 'wp-dialog-head' },
    h('div', null,
      h('h2', { id: titleId, className: 'wp-dialog-title' }, text('copy.title')),
      h('p', { id: subtitleId, className: 'wp-dialog-sub' },
        text('copy.subtitle', { name, port }))),
    h('button', {
      ref: closeRef,
      type: 'button',
      className: 'wp-close-btn wp-control',
      'aria-label': text('common.close'),
      title: text('common.close'),
      onClick: onClose,
    }, h(CloseIcon))),
  h('div', { className: 'wp-code-block' },
    h('pre', { className: 'wp-code' }, h('code', null, command)),
    h('button', {
      type: 'button',
      className: 'wp-code-copy wp-control',
      'aria-label': text('action.copy'),
      title: text('action.copy'),
      onClick: () => { void handleCopy() },
      disabled: copying,
    }, h(CopyIcon))),
  h('div', { className: 'wp-dialog-foot' },
    h('div', { className: 'wp-dialog-actions' },
      h('button', {
        type: 'button',
        className: 'wp-btn wp-btn--secondary wp-control',
        onClick: onClose,
      }, text('common.cancel')),
      h('button', {
        type: 'button',
        className: 'wp-btn wp-btn--primary wp-control',
        onClick: () => { void handleCopy() },
        disabled: copying,
      }, text('action.copy')))))
}

export function LogsDrawer({ profile, api, text, onClose, returnTo }) {
  const titleId = useId()
  const drawerRef = useRef(null)
  const closeRef = useRef(null)
  const [lines, setLines] = useState(null)
  const [error, setError] = useState(null)
  const name = profile.name
  const port = profile.port

  useDialogFocus({
    containerRef: drawerRef,
    initialFocusRef: closeRef,
    returnTo,
    onEscape: onClose,
  })

  useEffect(() => {
    let cancelled = false
    let timer = null
    let inFlight = false
    const document = typeof globalThis.document !== 'undefined' ? globalThis.document : null

    async function tick() {
      if (inFlight) return
      inFlight = true
      try {
        const view = await api.logs(name)
        if (cancelled) return
        setLines(Array.isArray(view?.lines) ? view.lines : [])
        setError(null)
      } catch (reason) {
        if (cancelled) return
        setError(errorMessage(reason) || text('error.unknown'))
      } finally {
        inFlight = false
      }
    }
    function start() {
      if (timer === null) timer = setInterval(() => { void tick() }, 2000)
    }
    function stop() {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }
    function handleVisibility() {
      if (document?.hidden) stop()
      else {
        start()
        void tick()
      }
    }

    void tick()
    if (!document || !document.hidden) start()
    if (document) document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      cancelled = true
      stop()
      if (document) document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [api, name, text])

  const kind = profile.state.kind
  const meta = [
    h(StatusLabel, { key: 'state', kind, text }),
    h('span', { key: 'sep-port', className: 'wp-drawer-sep', 'aria-hidden': 'true' }, '·'),
    h('span', { key: 'port' }, text('logs.port', { port })),
  ]
  if ((kind === 'running' || kind === 'stopping') && profile.state.pid !== undefined) {
    meta.push(
      h('span', { key: 'sep-pid', className: 'wp-drawer-sep', 'aria-hidden': 'true' }, '·'),
      h('span', { key: 'pid' }, text('logs.pid', { pid: profile.state.pid })),
    )
  }

  let logBody
  if (lines === null) {
    logBody = error
      ? null
      : h('div', { className: 'wp-log wp-log--empty' }, text('loading'))
  } else if (lines.length === 0) {
    logBody = h('div', {
      className: 'wp-log wp-log--empty',
      role: 'log',
      'aria-label': text('logs.aria', { name }),
    }, text('logs.empty'))
  } else {
    logBody = h('pre', {
      className: 'wp-log',
      role: 'log',
      'aria-label': text('logs.aria', { name }),
      tabIndex: 0,
    }, lines.join('\n'))
  }

  return createPortal(
    h('div', {
      className: 'wp-drawer-layer',
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) onClose()
      },
    }, h('aside', {
      ref: drawerRef,
      className: 'wp-drawer',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      tabIndex: -1,
      onMouseDown: event => event.stopPropagation(),
    },
    h('header', { className: 'wp-drawer-head' },
      h('div', null,
        h('h2', { id: titleId, className: 'wp-drawer-title' },
          text('logs.title', { name })),
        h('div', { className: 'wp-drawer-meta' }, meta)),
      h('button', {
        ref: closeRef,
        type: 'button',
        className: 'wp-close-btn wp-control',
        'aria-label': text('logs.close'),
        title: text('logs.close'),
        onClick: onClose,
      }, h(CloseIcon))),
    h('div', { className: 'wp-log-wrap' },
      error ? h('p', { className: 'wp-log-error', role: 'alert' }, error) : null,
      logBody))),
    document.body,
  )
}
