/** Detect the host's light/dark scheme without assuming a DSH context field. */
export type ColorScheme = 'light' | 'dark'

/**
 * Pick a scheme from the two signals the host exposes.
 * @param signals - the dark-theme attribute and the system preference.
 * @returns `dark` when either signal says so.
 */
export function colorSchemeOf(signals: { darkTheme: boolean, prefersDark: boolean }): ColorScheme {
  return signals.darkTheme || signals.prefersDark ? 'dark' : 'light'
}

/** Read the current host scheme from the body attribute and the system preference. */
export function readColorScheme(): ColorScheme {
  if (typeof document === 'undefined') return 'light'
  const body = document.body
  const root = document.documentElement
  const darkTheme = body?.hasAttribute('data-ds-dark-theme') === true
    || root?.hasAttribute('data-ds-dark-theme') === true
    || body?.getAttribute('data-theme') === 'dark'
    || root?.getAttribute('data-theme') === 'dark'
  const prefersDark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
  return colorSchemeOf({ darkTheme, prefersDark })
}
