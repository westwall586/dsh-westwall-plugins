/** Theme-aware runtime marks shared by the activity row, tool card, and viewer. */
import * as React from 'react'
import { runtimeBrandIcon, runtimeBrands } from '@botiverse/oar/brands'
import type { ClientContext } from './context.ts'

export type ColorScheme = 'light' | 'dark'

function fallbackScheme(): ColorScheme {
  return typeof document !== 'undefined' && document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
}

export function useColorScheme(ctx: ClientContext): ColorScheme {
  const subscribe = React.useCallback((listener: () => void) => ctx.on('theme/change', listener), [ctx])
  const getSnapshot = React.useCallback((): ColorScheme => {
    const scheme = ctx.theme?.getTheme().active.colorScheme
    return scheme === 'light' || scheme === 'dark' ? scheme : fallbackScheme()
  }, [ctx])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function brandIcon(runtime: 'codex' | 'claude', scheme: ColorScheme): string {
  const brand = runtimeBrands[runtime]
  return runtimeBrandIcon(brand, scheme) ?? brand.icon
}

export function BrandMark({ runtime, scheme, className }: {
  readonly runtime: 'codex' | 'claude'
  readonly scheme: ColorScheme
  readonly className?: string
}): React.ReactElement {
  return (
    <img
      className={className === undefined ? 'doar-brand' : `doar-brand ${className}`}
      src={brandIcon(runtime, scheme)}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  )
}
