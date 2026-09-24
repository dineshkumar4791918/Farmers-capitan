/**
 * Light or dark (docs/REDESIGN.md). A display preference of this phone, like the language it
 * chose and the money it hides: kept in localStorage, never synced, and applied to the document
 * before React mounts so the first paint is already the right colour.
 *
 * 'system' leaves the choice to the phone: the stylesheet's prefers-color-scheme block applies
 * when `<html>` carries no data-theme. The two explicit values pin it either way.
 */
export type Theme = 'light' | 'dark' | 'system'

export const THEME_KEY = 'fc:theme'
export const THEMES: Theme[] = ['system', 'light', 'dark']

/** What the address bar and the status bar are painted: the hero green, or the paper. */
const THEME_COLOR = { dark: '#0b1a11', light: '#f1f4ec' } as const

export function savedTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

/** Whether the document is dark right now, whichever way it got there. */
export function isDark(theme: Theme, matches = (q: string) => globalThis.matchMedia?.(q).matches ?? false): boolean {
  return theme === 'dark' || (theme === 'system' && matches('(prefers-color-scheme: dark)'))
}

export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLOR[isDark(theme) ? 'dark' : 'light'])
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    /* a phone that refuses storage keeps the choice for this session */
  }
  applyTheme(theme)
}

/** Applies the saved choice and keeps the status bar colour right when the phone switches on its own. */
export function installTheme(): void {
  applyTheme(savedTheme())
  globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(savedTheme()))
}
