/** Map the host's resolved DSH tokens onto a restrained Mind Elixir theme. */
import type { MindmapTheme } from './types.ts'

export type MindmapScheme = 'light' | 'dark'

interface FallbackColors {
  labelPrimary: string
  labelSecondary: string
  labelTertiary: string
  background: string
  surface: string
  elevated: string
  border: string
  borderStrong: string
  link: string
  brand: string
  business: string
}

const LIGHT: FallbackColors = {
  labelPrimary: '#1f2328',
  labelSecondary: '#59636e',
  labelTertiary: '#818b98',
  background: '#ffffff',
  surface: '#f6f8fa',
  elevated: '#eaeef2',
  border: '#d0d7de',
  borderStrong: '#afb8c1',
  link: '#0969da',
  brand: '#1f2328',
  business: '#0969da',
}

const DARK: FallbackColors = {
  labelPrimary: '#e6edf3',
  labelSecondary: '#9198a1',
  labelTertiary: '#6e7681',
  background: '#0d1117',
  surface: '#161b22',
  elevated: '#21262d',
  border: '#30363d',
  borderStrong: '#484f58',
  link: '#4493f8',
  brand: '#e6edf3',
  business: '#4493f8',
}

type TokenName = keyof FallbackColors

/** Pick a resolved token, falling back to the scheme's concrete neutral color. */
function token(palette: Record<string, string>, name: TokenName, scheme: MindmapScheme): string {
  const value = palette[name]
  if (typeof value === 'string' && value.trim() !== '') return value
  return (scheme === 'dark' ? DARK : LIGHT)[name]
}

/**
 * Build a Mind Elixir theme from resolved palette colors.
 *
 * Branch colors stay inside the host's restrained neutrals: one link accent and
 * one label neutral, never a ten-color category palette and never a CSS var
 * (the engine paints SVG strokes from these strings).
 * @param palette - resolved tokens from `readPalette`.
 * @param scheme - the host's light or dark scheme.
 * @returns a theme with only concrete color values.
 */
export function mindmapTheme(palette: Record<string, string>, scheme: MindmapScheme): MindmapTheme {
  const labelPrimary = token(palette, 'labelPrimary', scheme)
  const labelSecondary = token(palette, 'labelSecondary', scheme)
  const background = token(palette, 'background', scheme)
  const surface = token(palette, 'surface', scheme)
  const elevated = token(palette, 'elevated', scheme)
  const borderStrong = token(palette, 'borderStrong', scheme)
  const link = token(palette, 'link', scheme)
  const brand = token(palette, 'brand', scheme)
  const paletteColors = [...new Set([link, labelSecondary])]
  return {
    name: scheme === 'dark' ? 'dsh-dark' : 'dsh-light',
    type: scheme,
    palette: paletteColors,
    cssVar: {
      '--node-gap-x': '26px',
      '--node-gap-y': '8px',
      '--main-gap-x': '54px',
      '--main-gap-y': '36px',
      '--main-color': labelPrimary,
      '--main-bgcolor': surface,
      '--main-bgcolor-transparent': surface,
      '--main-border': '',
      '--color': labelPrimary,
      '--bgcolor': background,
      '--selected': link,
      '--accent-color': brand,
      '--root-color': labelPrimary,
      '--root-bgcolor': elevated,
      '--root-border-color': brand,
      '--root-radius': '12px',
      '--main-radius': '10px',
      '--topic-padding': '4px 8px',
      '--panel-color': labelPrimary,
      '--panel-bgcolor': surface,
      '--panel-border-color': borderStrong,
      '--map-padding': '36px 48px',
    },
  }
}
