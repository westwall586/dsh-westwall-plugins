/** Map the host's resolved DSH tokens onto a restrained Mind Elixir theme. */
import type { MindmapTheme } from './types.ts'

export type MindmapScheme = 'light' | 'dark'

type PaletteRole =
  | 'labelPrimary'
  | 'labelSecondary'
  | 'bgLayer1'
  | 'bgLayer2'
  | 'bgLayer3'
  | 'borderL2'
  | 'link'
  | 'brandPrimary'

type FallbackColors = Record<PaletteRole, string>

const LIGHT: FallbackColors = {
  labelPrimary: '#1f2328',
  labelSecondary: '#59636e',
  bgLayer1: '#ffffff',
  bgLayer2: '#f6f8fa',
  bgLayer3: '#eaeef2',
  borderL2: '#d0d7de',
  link: '#0969da',
  brandPrimary: '#1f2328',
}

const DARK: FallbackColors = {
  labelPrimary: '#e6edf3',
  labelSecondary: '#9198a1',
  bgLayer1: '#0d1117',
  bgLayer2: '#161b22',
  bgLayer3: '#21262d',
  borderL2: '#30363d',
  link: '#4493f8',
  brandPrimary: '#e6edf3',
}

/** Pick a resolved palette value, falling back to the scheme's concrete color. */
function token(palette: Record<string, string>, role: PaletteRole, scheme: MindmapScheme): string {
  const value = palette[role]
  if (typeof value === 'string' && value.trim() !== '') return value
  return (scheme === 'dark' ? DARK : LIGHT)[role]
}

/**
 * Build a Mind Elixir theme from resolved palette colors.
 *
 * Branch colors stay inside the host's restrained tokens: the link accent and
 * one label neutral, never a ten-color category palette and never a CSS var
 * (the engine paints SVG strokes from these strings). The root keeps the ink
 * brand border instead of the library's blue default.
 * @param palette - resolved tokens from `readPalette`.
 * @param scheme - the host's light or dark scheme.
 * @returns a theme with only concrete color values.
 */
export function mindmapTheme(palette: Record<string, string>, scheme: MindmapScheme): MindmapTheme {
  const labelPrimary = token(palette, 'labelPrimary', scheme)
  const labelSecondary = token(palette, 'labelSecondary', scheme)
  const background = token(palette, 'bgLayer1', scheme)
  const surface = token(palette, 'bgLayer2', scheme)
  const elevated = token(palette, 'bgLayer3', scheme)
  const border = token(palette, 'borderL2', scheme)
  const link = token(palette, 'link', scheme)
  const brand = token(palette, 'brandPrimary', scheme)
  const branchColors = [...new Set([link, labelSecondary])]
  return {
    name: scheme === 'dark' ? 'dsh-dark' : 'dsh-light',
    type: scheme,
    palette: branchColors,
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
      '--panel-border-color': border,
      '--map-padding': '36px 48px',
    },
  }
}
