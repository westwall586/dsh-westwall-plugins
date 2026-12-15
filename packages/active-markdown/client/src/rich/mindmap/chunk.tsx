/** Mind Elixir renderer loaded on demand; the entry bundle never carries the engine. */
import MindElixir from 'mind-elixir'
import type { MindElixirData, Operation, Theme } from 'mind-elixir'
import { mindElixirToPlaintext, plaintextToMindElixir } from 'mind-elixir/plaintextConverter'
import { parseMarkdown } from '@mind-elixir/import-markdown'
import { cn, en } from 'mind-elixir/i18n'
import mindmapCss from 'mind-elixir/style.css'
import { scopeMindmapCss } from './css.ts'
import type { MindmapChunk, MindmapHandle, MindmapMode, MindmapMountOptions } from './contract.ts'
import { safeMindmapUrl, sanitizeMindmapData } from './sanitize.ts'
import type { MindmapData, MindmapTheme } from './types.ts'
import { MAP_SCALE_MAX, MAP_SCALE_MIN, wheelZoomScale } from './zoom.ts'

const STYLE_ATTRIBUTE = 'data-dsh-active-markdown-mindmap'
const SCOPED_CSS = scopeMindmapCss(mindmapCss)

let styleElement: HTMLStyleElement | undefined
let styleUsers = 0

function acquireStyle(): void {
  if (typeof document === 'undefined') return
  styleUsers += 1
  if (styleElement !== undefined) return
  styleElement = document.createElement('style')
  styleElement.setAttribute(STYLE_ATTRIBUTE, '')
  styleElement.textContent = SCOPED_CSS
  document.head.append(styleElement)
}

function releaseStyle(): void {
  if (typeof document === 'undefined') return
  styleUsers = Math.max(0, styleUsers - 1)
  if (styleUsers > 0) return
  styleElement?.remove()
  styleElement = undefined
}

const IGNORED_OPERATIONS = new Set(['expandNode', 'collapseNode', 'beginEdit'])

/**
 * Keep only links that route through the host, and never let a raw `javascript:`
 * href reach the browser's default navigation.
 */
function interceptLinks(root: HTMLElement, onLink: ((href: string) => void) | undefined): () => void {
  const handler = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (target === null) return
    event.preventDefault()
    event.stopPropagation()
    const href = safeMindmapUrl(target.getAttribute('href') ?? '')
    if (href === null) return
    onLink?.(href)
  }
  root.addEventListener('click', handler, true)
  root.addEventListener('auxclick', handler, true)
  return () => {
    root.removeEventListener('click', handler, true)
    root.removeEventListener('auxclick', handler, true)
  }
}

function wheelHandler(
  mode: MindmapMode,
  current: () => MindElixir | undefined,
): ((event: WheelEvent) => void) | undefined {
  return (event: WheelEvent): void => {
    if (mode === 'inline' && !(event.ctrlKey || event.metaKey)) return
    const map = current()
    if (map === undefined) return
    const next = wheelZoomScale({
      mode,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      scale: map.scaleVal,
      sensitivity: map.scaleSensitivity,
      viewportHeight: map.container.clientHeight || window.innerHeight,
    })
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    map.scale(next, { x: event.clientX, y: event.clientY })
  }
}

async function mount(element: HTMLElement, options: MindmapMountOptions): Promise<MindmapHandle> {
  acquireStyle()
  // The scoped stylesheet addresses `.am-mindmap .map-container`; keep the
  // wrapper and the engine's own root as two elements so those rules match.
  const wrapper = document.createElement('div')
  wrapper.className = 'am-mindmap'
  wrapper.setAttribute('data-am-mindmap', '')
  element.append(wrapper)
  const root = document.createElement('div')
  root.className = 'map-container'
  wrapper.append(root)
  let map: MindElixir | undefined
  const handleWheel = wheelHandler(options.mode, () => map)
  // Follow the host's locale (it mirrors the UI), then the browser's language.
  const language = document.documentElement.lang
    || (typeof navigator === 'undefined' ? '' : navigator.language)
  try {
    map = new MindElixir({
      el: root,
      direction: MindElixir.RIGHT,
      editable: options.editable,
      // The editable page keeps the engine's own add/link/summary menu. The
      // full-page map always shows the zoom bar; the reading surfaces do not.
      contextMenu: options.editable ? { locale: /^zh/i.test(language) ? cn : en } : false,
      toolBar: options.mode === 'page',
      keypress: options.editable,
      allowUndo: options.editable,
      overflowHidden: false,
      theme: options.theme as unknown as Theme,
      scaleMin: MAP_SCALE_MIN,
      scaleMax: MAP_SCALE_MAX,
      ...(handleWheel === undefined ? {} : { handleWheel }),
    })
    const failure = await map.init(options.data as unknown as MindElixirData)
    if (failure instanceof Error) throw failure
    const active = map
    // Read-only pages keep the zoom/fullscreen/center bar but not the layout
    // direction controls, which would change more than the view.
    if (!options.editable) root.querySelector('.mind-elixir-toolbar.lt')?.remove()
    // Only editable plaintext data has topics on every node; imported
    // Markdown renders HTML nodes and cannot be serialized as plaintext.
    const onChange = options.editable ? options.onChange : undefined
    let lastText = onChange === undefined
      ? undefined
      : mindElixirToPlaintext(active.getData() as MindElixirData)
    let fitScale = active.scaleVal
    let scheduled = false
    let disposed = false
    const emit = (): void => {
      if (disposed || scheduled || onChange === undefined) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        if (disposed || lastText === undefined) return
        const next = mindElixirToPlaintext(active.getData() as MindElixirData)
        if (next === lastText) return
        lastText = next
        onChange?.(next)
      })
    }
    const onOperation = (operation: Operation): void => {
      if (IGNORED_OPERATIONS.has(operation.name)) return
      emit()
    }
    const onRefresh = (): void => { emit() }
    const onScale = (scale: number): void => { options.onScale?.(scale) }
    active.bus.addListener('operation', onOperation)
    active.bus.addListener('refresh', onRefresh)
    active.bus.addListener('scale', onScale)
    const removeLinks = interceptLinks(root, options.onLink)
    active.scaleFit()
    fitScale = active.scaleVal
    const clamp = (scale: number): number => Math.min(MAP_SCALE_MAX, Math.max(MAP_SCALE_MIN, scale))
    return {
      data: () => active.getData() as unknown as MindmapData,
      plaintext: () => mindElixirToPlaintext(active.getData() as MindElixirData),
      setTheme: (theme: MindmapTheme) => { active.changeTheme(theme as unknown as Theme, true) },
      scale: () => active.scaleVal,
      fitScale: () => fitScale,
      rescale: (factor: number) => { active.scale(clamp(active.scaleVal * factor)) },
      fit: () => {
        active.scaleFit()
        fitScale = active.scaleVal
      },
      actual: () => {
        active.scale(1)
        active.toCenter()
      },
      dispose: () => {
        if (disposed) return
        disposed = true
        active.bus.removeListener('operation', onOperation)
        active.bus.removeListener('refresh', onRefresh)
        active.bus.removeListener('scale', onScale)
        removeLinks()
        active.destroy()
        wrapper.remove()
        releaseStyle()
      },
    }
  } catch (error) {
    map?.destroy()
    wrapper.remove()
    releaseStyle()
    throw error
  }
}

const chunk: MindmapChunk = {
  plaintextToData(text) {
    return plaintextToMindElixir(text) as unknown as MindmapData
  },
  markdownToData(text, rootTopic) {
    const data = parseMarkdown(text, {
      filename: rootTopic ?? '',
      h1AsRoot: false,
      frontmatter: 'strip',
    }) as unknown as MindmapData
    return sanitizeMindmapData(data, new DOMParser())
  },
  dataToPlaintext(data) {
    return mindElixirToPlaintext(data as unknown as MindElixirData)
  },
  mount,
}

export default chunk
