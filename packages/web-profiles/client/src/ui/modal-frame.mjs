import { createElement as h } from 'react'
import { createPortal } from 'react-dom'

/** A body-level dialog layer. The scrim closes on its own press; presses inside the dialog do not reach it. */
export function ModalFrame({
  containerRef, className, role = 'dialog', labelledBy, describedBy, onScrim, children,
}) {
  return createPortal(
    h('div', {
      className: 'wp-dialog-layer',
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) onScrim?.()
      },
    }, h('section', {
      ref: containerRef,
      className: `wp-dialog ${className || ''}`.trim(),
      role,
      'aria-modal': 'true',
      'aria-labelledby': labelledBy,
      'aria-describedby': describedBy,
      tabIndex: -1,
      onMouseDown: event => event.stopPropagation(),
    }, ...(Array.isArray(children) ? children : [children]))),
    document.body,
  )
}
