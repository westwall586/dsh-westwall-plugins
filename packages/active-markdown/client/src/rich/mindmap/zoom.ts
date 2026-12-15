/** The pure wheel-zoom policy shared by the map's reading, panel, and page modes. */
import type { MindmapMode } from './contract.ts'

export const MAP_SCALE_MIN = 0.1
export const MAP_SCALE_MAX = 4

const WHEEL_ZOOM_LINE_HEIGHT = 40
const WHEEL_ZOOM_PIXEL_STEP = 10

export interface WheelZoomInput {
  mode: MindmapMode
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  /** The current map scale. */
  scale: number
  /** The engine's per-event sensitivity, 0.1 by default. */
  sensitivity: number
  /** Normalises line/page deltas; the mount falls back to the window height. */
  viewportHeight: number
}

/**
 * The scale a wheel event asks for, or null when it is not a zoom gesture.
 * In the reading pane an unmodified wheel keeps scrolling the page; the
 * expanded panel and the full-page map cap the step so a trackpad stays smooth.
 * @param input - the gesture, the current scale, and the engine sensitivities.
 * @returns the clamped next scale, or null when the page should handle the wheel.
 */
export function wheelZoomScale(input: WheelZoomInput): number | null {
  if (input.mode === 'inline' && !(input.ctrlKey || input.metaKey)) return null
  const viewport = input.viewportHeight > 0 ? input.viewportHeight : 1
  const delta = input.deltaMode === 1
    ? input.deltaY * WHEEL_ZOOM_LINE_HEIGHT
    : input.deltaMode === 2
      ? input.deltaY * viewport
      : input.deltaY
  const sensitivity = input.sensitivity
  const step = Math.max(-sensitivity, Math.min(sensitivity, (-delta / WHEEL_ZOOM_PIXEL_STEP) * sensitivity))
  if (step === 0) return null
  // A large document can fit below the engine's minimum; zooming out from
  // there must not jump inward to the minimum. Clamp in the gesture direction.
  if (step > 0) {
    return input.scale >= MAP_SCALE_MAX ? input.scale : Math.min(MAP_SCALE_MAX, input.scale + step)
  }
  return input.scale <= MAP_SCALE_MIN ? input.scale : Math.max(MAP_SCALE_MIN, input.scale + step)
}
