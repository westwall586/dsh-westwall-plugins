/** Inline 16px interface glyphs. They follow currentColor so every theme token applies. */
import { createElement as h } from 'react'

function glyph(size, ...children) {
  return h('svg', {
    viewBox: '0 0 16 16',
    width: size,
    height: size,
    fill: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  }, ...children)
}

const stroke = { stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }
const thin = { stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }

export function WindowIcon({ size = 16 }) {
  return glyph(size,
    h('rect', { x: 2.2, y: 2.7, width: 11.6, height: 10.6, rx: 2, ...stroke }),
    h('path', { d: 'M2.2 6h11.6', ...stroke }),
    h('circle', { cx: 4.6, cy: 4.35, r: 0.65, fill: 'currentColor' }))
}

export function PlusIcon({ size = 16 }) {
  return glyph(size, h('path', { d: 'M8 3v10M3 8h10', ...thin }))
}

export function PlayIcon({ size = 16 }) {
  return glyph(size, h('path', { d: 'M5.2 3.2v9.6L12.6 8 5.2 3.2Z', fill: 'currentColor' }))
}

export function StopIcon({ size = 16 }) {
  return glyph(size, h('rect', { x: 4.2, y: 4.2, width: 7.6, height: 7.6, rx: 1.4, ...thin }))
}

export function OpenIcon({ size = 16 }) {
  return glyph(size,
    h('path', { d: 'M6.2 9.8 9.8 6.2M7 6.2h2.8V9', ...thin }))
}

export function CopyIcon({ size = 16 }) {
  return glyph(size,
    h('rect', { x: 5.2, y: 5.2, width: 7.8, height: 7.8, rx: 1.5, ...stroke }),
    h('path', { d: 'M3.4 10.4V4.1c0-.7.6-1.3 1.3-1.3h6.3', ...stroke }))
}

export function MoreIcon({ size = 16 }) {
  return glyph(size,
    h('circle', { cx: 8, cy: 3.4, r: 1, fill: 'currentColor' }),
    h('circle', { cx: 8, cy: 8, r: 1, fill: 'currentColor' }),
    h('circle', { cx: 8, cy: 12.6, r: 1, fill: 'currentColor' }))
}

export function CloseIcon({ size = 16 }) {
  return glyph(size, h('path', { d: 'm4 4 8 8M12 4l-8 8', ...thin }))
}

export function TrashIcon({ size = 16 }) {
  return glyph(size,
    h('path', { d: 'M3.2 4.6h9.6M6.4 4.6V3.2c0-.4.3-.7.7-.7h1.8c.4 0 .7.3.7.7v1.4', ...stroke }),
    h('path', { d: 'M4.4 4.6l.5 7.6c0 .6.5 1.1 1.1 1.1h4c.6 0 1.1-.5 1.1-1.1l.5-7.6', ...stroke }),
    h('path', { d: 'M6.6 7v3.6M9.4 7v3.6', ...stroke }))
}

export function EditIcon({ size = 16 }) {
  return glyph(size,
    h('path', { d: 'M9.9 2.9l3.2 3.2L5.7 13.5l-3.5.5.5-3.5L9.9 2.9Z', ...stroke }),
    h('path', { d: 'M8.7 4.1l3.2 3.2', ...stroke }))
}

export function LogsIcon({ size = 16 }) {
  return glyph(size,
    h('rect', { x: 2.2, y: 3, width: 11.6, height: 10, rx: 2, ...stroke }),
    h('path', { d: 'M5 6.3l2 1.7-2 1.7M8.3 10.2h2.7', ...stroke }))
}

export function WarningIcon({ size = 21 }) {
  return glyph(size,
    h('path', { d: 'M8 2.6 14.2 13H1.8L8 2.6Z', ...thin }),
    h('path', { d: 'M8 6.3v3.5', ...thin }),
    h('circle', { cx: 8, cy: 11.6, r: 0.75, fill: 'currentColor' }))
}
