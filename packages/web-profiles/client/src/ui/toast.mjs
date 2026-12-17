import { createElement as h } from 'react'
import { createPortal } from 'react-dom'

export function resolveToast(toast, text) {
  if (!toast) return ''
  if (toast.key) return text(toast.key, toast.params)
  return toast.text || ''
}

/** Bottom-right live region. It never takes focus and disappears with the panel that owns it. */
export function ToastViewport({ toast, text }) {
  const message = resolveToast(toast, text)
  const node = h('div', {
    className: 'wp-toast-region',
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': 'true',
  }, toast && message
    ? h('div', {
      key: toast.id,
      className: `wp-toast${message.length > 48 ? ' wp-toast--long' : ''}`,
      'data-tone': toast.tone || undefined,
    }, message)
    : null)

  if (typeof document === 'undefined') return null
  return createPortal(node, document.body)
}
