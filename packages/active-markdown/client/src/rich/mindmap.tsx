/** A mind-map fence and the full-page map share one lazy Mind Elixir canvas. */
import * as React from 'react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadChunk } from '../components/load-chunk.ts'
import type { MindmapChunk, MindmapHandle, MindmapMode, MindmapMountState } from './mindmap/contract.ts'
import { mindmapTheme } from './mindmap/theme.ts'
import type { MindmapTheme } from './mindmap/types.ts'
import { RichError } from './fallback.tsx'
import type { RichLabels } from './labels.ts'
import { usePalette } from './palette.ts'
import { useColorScheme } from './scheme-hook.ts'
import { fitPercent } from './stage-math.ts'
import { StageFooter } from './stage.tsx'

let loaded: Promise<MindmapChunk> | undefined

/** The chunk is loaded once and its API kept for every later map. */
function loadMindmap(): Promise<MindmapChunk> {
  loaded ??= loadChunk('client.mindmap.js')
    .then(module => module as unknown as MindmapChunk)
    .catch((error: unknown) => {
      loaded = undefined
      throw error
    })
  return loaded
}

export interface MindmapCanvasProps {
  kind: 'plaintext' | 'markdown'
  text: string
  /** Root label for the ordinary-Markdown projection. */
  rootTopic?: string
  editable?: boolean
  mode: MindmapMode
  onLink?: (href: string) => void
  onChange?: (text: string) => void
  onState?: (state: MindmapMountState) => void
  onHandle?: (handle: MindmapHandle | undefined) => void
  onScale?: (scale: number) => void
}

/**
 * Mount one Mind Elixir instance on demand, wait for a visible box, and apply
 * theme updates without remounting. The source, editability, and mode choose
 * the instance; callbacks and the theme are read through refs so they never
 * rebuild the map.
 * @param props - the source and map mode.
 * @returns the host element the engine draws into.
 */
export function MindmapCanvas({
  kind,
  text,
  rootTopic,
  editable = false,
  mode,
  onLink,
  onChange,
  onState,
  onHandle,
  onScale,
}: MindmapCanvasProps): ReactNode {
  const holder = useRef<HTMLDivElement | null>(null)
  const mounted = useRef<MindmapHandle | undefined>(undefined)
  const palette = usePalette()
  const scheme = useColorScheme()
  const theme = useMemo<MindmapTheme>(() => mindmapTheme(palette, scheme), [palette, scheme])
  const latest = useRef({ theme, onLink, onChange, onState, onHandle, onScale })
  latest.current = { theme, onLink, onChange, onState, onHandle, onScale }

  useEffect(() => {
    const element = holder.current
    if (element === null) return
    let alive = true
    let handle: MindmapHandle | undefined
    let pending = false
    let failed = false
    let lastWidth = 0
    let lastHeight = 0
    const report = (state: MindmapMountState): void => { latest.current.onState?.(state) }
    const load = (): void => {
      if (!alive || handle !== undefined || pending || failed) return
      if (element.clientWidth === 0 || element.clientHeight === 0) return
      pending = true
      report({ kind: 'loading' })
      void (async () => {
        try {
          const chunk = await loadMindmap()
          if (!alive) return
          if (element.clientWidth === 0 || element.clientHeight === 0) return
          const data = kind === 'plaintext'
            ? chunk.plaintextToData(text)
            : chunk.markdownToData(text, rootTopic)
          const next = await chunk.mount(element, {
            data,
            editable,
            mode,
            theme: latest.current.theme,
            onScale: (scale: number) => { latest.current.onScale?.(scale) },
            ...(latest.current.onChange === undefined
              ? {}
              : { onChange: (value: string) => { latest.current.onChange?.(value) } }),
            ...(latest.current.onLink === undefined
              ? {}
              : { onLink: (href: string) => { latest.current.onLink?.(href) } }),
          })
          if (!alive) {
            next.dispose()
            return
          }
          handle = next
          mounted.current = next
          latest.current.onHandle?.(next)
          report({ kind: 'ready' })
        } catch (error) {
          if (!alive) return
          failed = true
          report({ kind: 'error', error })
        } finally {
          pending = false
        }
      })()
    }
    const onResize = (): void => {
      const width = element.clientWidth
      const height = element.clientHeight
      if (handle !== undefined) {
        if (width > 0 && height > 0 && (lastWidth === 0 || lastHeight === 0)) handle.fit()
        lastWidth = width
        lastHeight = height
        return
      }
      if (width > 0 && height > 0) load()
    }
    lastWidth = element.clientWidth
    lastHeight = element.clientHeight
    load()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(onResize)
    observer?.observe(element)
    return () => {
      alive = false
      observer?.disconnect()
      if (handle !== undefined) {
        mounted.current = undefined
        latest.current.onHandle?.(undefined)
        handle.dispose()
      }
    }
  }, [kind, text, rootTopic, editable, mode])

  useEffect(() => {
    mounted.current?.setTheme(theme)
  }, [theme])

  return <div ref={holder} className="am-mindmap-host" data-am-mindmap-host />
}

export interface MindmapViewProps {
  code: string
  labels: RichLabels
  /** Set on the panel's copy, which carries its own footer. */
  expanded: boolean
  onLink?: (href: string) => void
}

/**
 * Render one `mindmap` fence body, in place or filling the expanded panel.
 * @param props - the fence body, localized copy, and whether this is the panel copy.
 * @returns the map, its loading state, or the source fallback.
 */
export function MindmapView({ code, labels, expanded, onLink }: MindmapViewProps): ReactNode {
  const [state, setState] = useState<MindmapMountState>({ kind: 'loading' })
  const [panelState, setPanelState] = useState<MindmapMountState>({ kind: 'loading' })
  const [panelScale, setPanelScale] = useState(1)
  const [handle, setHandle] = useState<MindmapHandle | undefined>(undefined)

  if (state.kind === 'error') return <RichError code={code} error={state.error} labels={labels} />

  if (expanded) {
    const fitScale = handle?.fitScale() ?? panelScale
    return (
      <div className="am-rich-panel">
        <div className="am-rich-panel-body am-rich-scene-native">
          <MindmapCanvas
            kind="plaintext"
            text={code}
            mode="panel"
            onLink={onLink}
            onState={setPanelState}
            onHandle={setHandle}
            onScale={setPanelScale}
          />
          {panelState.kind === 'loading' ? <div className="am-rich-state" aria-busy="true">{labels.rendering}</div> : null}
          {panelState.kind === 'error' ? <RichError code={code} error={panelState.error} labels={labels} /> : null}
        </div>
        <StageFooter
          percent={fitPercent(panelScale, fitScale)}
          labels={labels}
          onZoom={(factor) => { handle?.rescale(factor) }}
          onFit={() => { handle?.fit() }}
          onActual={() => { handle?.actual() }}
        />
      </div>
    )
  }

  return (
    <div className="am-rich-view">
      <div className="am-rich-diagram am-rich-mindmap" data-state={state.kind}>
        <MindmapCanvas
          kind="plaintext"
          text={code}
          mode="inline"
          onLink={onLink}
          onState={setState}
        />
        {state.kind === 'loading' ? <div className="am-rich-state" aria-busy="true">{labels.rendering}</div> : null}
      </div>
    </div>
  )
}
