import {
  Fragment, createElement as h, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react'
import { createPortal } from 'react-dom'
import { stopFirstReasonKey } from '../format.mjs'
import { CopyIcon, EditIcon, LogsIcon, MoreIcon, TrashIcon } from '../icons.mjs'

const MENU_WIDTH = 188

function MenuItem({ icon, label, ariaLabel, disabled, reason, danger, onClick }) {
  return h('button', {
    type: 'button',
    role: 'menuitem',
    tabIndex: -1,
    className: `wp-menu-item${danger ? ' wp-menu-item--danger' : ''}`,
    'aria-disabled': disabled ? 'true' : undefined,
    'aria-label': ariaLabel,
    title: disabled ? reason : undefined,
    onClick: disabled ? undefined : onClick,
  }, icon, h('span', null, label))
}

/**
 * The row's More menu. It is portalled at body level so the scrolling list card
 * and the dialog layers cannot clip it, and it owns its Arrow/Home/End/Escape
 * keyboard loop.
 */
export function MoreMenu({ profile, text, pending, onCopyAddress, onEdit, onLogs, onDelete }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const focusOnOpenRef = useRef(true)
  const menuId = useId()

  const close = useCallback((restoreFocus) => {
    setOpen(false)
    setPosition(null)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const place = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const menu = menuRef.current
    const rect = trigger.getBoundingClientRect()
    const width = menu?.offsetWidth || MENU_WIDTH
    const height = menu?.offsetHeight || 118
    const margin = 8
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const left = Math.min(
      Math.max(margin, rect.right - width),
      Math.max(margin, viewportWidth - width - margin),
    )
    let top = rect.bottom + 4
    if (top + height > viewportHeight - margin) top = rect.top - height - 4
    top = Math.max(margin, top)
    setPosition(previous => (previous && previous.top === top && previous.left === left
      ? previous
      : { top, left }))
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
  }, [open, place])

  // The first render is visibility:hidden until `place()` measures the menu.
  // Focus can only land in it after the positioned render has committed.
  useLayoutEffect(() => {
    if (!open) {
      focusOnOpenRef.current = true
      return
    }
    if (position === null || !focusOnOpenRef.current) return
    focusOnOpenRef.current = false
    const first = menuRef.current?.querySelector('[role="menuitem"]')
    if (first && typeof first.focus === 'function') first.focus({ preventScroll: true })
  }, [open, position])

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      const target = event.target
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    const handleViewport = () => place()
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('resize', handleViewport)
    window.addEventListener('scroll', handleViewport, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', handleViewport)
      window.removeEventListener('scroll', handleViewport, true)
    }
  }, [open, place, close])

  function handleMenuKeyDown(event) {
    const menu = menuRef.current
    if (!menu) return
    const items = Array.from(menu.querySelectorAll('[role="menuitem"]'))
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement)
    let next = null
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    } else if (event.key === 'Tab') {
      event.preventDefault()
      close(true)
      return
    }
    if (next !== null) {
      event.preventDefault()
      items[next].focus({ preventScroll: true })
    }
  }

  function activate(action) {
    const trigger = triggerRef.current
    close(true)
    if (trigger) action(trigger)
  }

  const editDisabled = pending || !profile.actions.edit
  const editReason = pending ? text('reason.busy') : text(stopFirstReasonKey(profile.state.kind))
  const copyAddressDisabled = pending || !profile.actions.open
  const copyAddressReason = pending
    ? text('reason.busy')
    : profile.state.kind === 'running'
      ? (profile.state.urlProblem || text('status.urlUnavailable'))
      : text('reason.copyAddressNotRunning')
  const removeDisabled = pending || !profile.actions.remove
  const removeReason = pending ? text('reason.busy') : text(stopFirstReasonKey(profile.state.kind))
  const name = profile.name
  const copyAddressLabel = text('action.copyAddressAria', { name })
  const editLabel = text('action.withName', { action: text('action.edit'), name })
  const removeLabel = text('action.withName', { action: text('action.delete'), name })

  const items = [
    h(MenuItem, {
      key: 'copy-address',
      icon: h(CopyIcon),
      label: text('action.copyAddress'),
      ariaLabel: copyAddressDisabled
        ? text('action.disabledAria', { label: copyAddressLabel, reason: copyAddressReason })
        : copyAddressLabel,
      disabled: copyAddressDisabled,
      reason: copyAddressReason,
      onClick: () => activate(onCopyAddress),
    }),
    h(MenuItem, {
      key: 'edit',
      icon: h(EditIcon),
      label: text('action.edit'),
      ariaLabel: editDisabled
        ? text('action.disabledAria', { label: editLabel, reason: editReason })
        : undefined,
      disabled: editDisabled,
      reason: editReason,
      onClick: () => activate(onEdit),
    }),
    h(MenuItem, {
      key: 'logs',
      icon: h(LogsIcon),
      label: text('action.logs'),
      disabled: false,
      onClick: () => activate(onLogs),
    }),
  ]
  if (!profile.builtin) {
    items.push(h(MenuItem, {
      key: 'delete',
      icon: h(TrashIcon),
      label: text('action.delete'),
      ariaLabel: removeDisabled
        ? text('action.disabledAria', { label: removeLabel, reason: removeReason })
        : undefined,
      disabled: removeDisabled,
      reason: removeReason,
      danger: true,
      onClick: () => activate(onDelete),
    }))
  }

  return h(Fragment, null,
    h('button', {
      ref: triggerRef,
      type: 'button',
      className: 'wp-icon-btn wp-control',
      title: text('action.more'),
      'aria-label': text('action.moreAria', { name }),
      'aria-haspopup': 'menu',
      'aria-expanded': open ? 'true' : 'false',
      'aria-controls': open ? menuId : undefined,
      onClick: () => {
        if (open) close(false)
        else setOpen(true)
      },
    }, h(MoreIcon)),
    open ? createPortal(
      h('div', {
        ref: menuRef,
        id: menuId,
        role: 'menu',
        className: 'wp-menu',
        'aria-label': text('action.moreAria', { name }),
        style: position
          ? { top: position.top, left: position.left }
          : { top: 0, left: 0, visibility: 'hidden' },
        onKeyDown: handleMenuKeyDown,
      }, items),
      document.body,
    ) : null,
  )
}
