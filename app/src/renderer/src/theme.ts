export type ThemePref = 'system' | 'light' | 'dark'
const KEY = 'ts.theme'
const mq = window.matchMedia('(prefers-color-scheme: dark)')

export const getThemePref = (): ThemePref => (localStorage.getItem(KEY) as ThemePref) || 'system'
export const resolvedTheme = (p = getThemePref()) => (p === 'system' ? (mq.matches ? 'dark' : 'light') : p)

export function applyTheme() { document.documentElement.dataset.theme = resolvedTheme() }
export function setThemePref(p: ThemePref) { localStorage.setItem(KEY, p); applyTheme(); window.dispatchEvent(new Event('ts-theme')) }
export function initTheme() { applyTheme(); mq.addEventListener('change', applyTheme) }
