import { api } from './api.js'

const KEY = 'yantai-settings'

export const DEFAULTS = {
  fontScale: 0,
  lineHeight: 1.75,
  letterSpacing: 0.02,
  paragraph: 'indent',
  font: 'serif',
  theme: 'paper',
  warmth: 0,
  mode: 'paginated',
  pageAnim: 'slide',
  pageSound: false,
}

const FONTS = { serif: 'var(--font-serif)', sans: 'var(--font-sans)', kai: 'var(--font-kai)' }
const THEMES = ['paper', 'sepia', 'green', 'dark', 'oled', 'auto']
const DARK_QUERY = '(prefers-color-scheme: dark)'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export function migrate(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const s = { ...DEFAULTS, ...src }

  if (typeof src.fontSize === 'number' && src.fontScale === undefined) {
    s.fontScale = clamp(Math.round(src.fontSize - 17), -3, 8)
  }
  delete s.fontSize

  s.fontScale = clamp(Math.round(Number(s.fontScale) || 0), -3, 8)
  s.lineHeight = clamp(parseFloat(s.lineHeight) || DEFAULTS.lineHeight, 1.5, 2.2)
  if (![0, 0.02, 0.05].includes(s.letterSpacing)) s.letterSpacing = DEFAULTS.letterSpacing
  if (s.paragraph !== 'indent' && s.paragraph !== 'spaced') s.paragraph = DEFAULTS.paragraph
  if (!['serif', 'sans', 'kai'].includes(s.font)) s.font = DEFAULTS.font
  if (!THEMES.includes(s.theme)) s.theme = DEFAULTS.theme
  if (![0, 1, 2].includes(s.warmth)) s.warmth = DEFAULTS.warmth
  if (s.mode !== 'paginated' && s.mode !== 'scroll') s.mode = DEFAULTS.mode
  if (!['slide', 'fade', 'none'].includes(s.pageAnim)) s.pageAnim = DEFAULTS.pageAnim
  s.pageSound = s.pageSound === true

  return s
}

export function getSettings() {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return migrate({})
  }
}

function effectiveTheme(theme) {
  if (theme === 'auto') {
    return matchMedia(DARK_QUERY).matches ? 'dark' : 'paper'
  }
  return theme
}

let systemThemeWatched = false
function watchSystemTheme() {
  if (systemThemeWatched) return
  matchMedia(DARK_QUERY).addEventListener('change', () => {
    if (getSettings().theme === 'auto') applySettings()
  })
  systemThemeWatched = true
}

export function applySettings(s = getSettings()) {
  const root = document.documentElement
  root.dataset.theme = effectiveTheme(s.theme)
  root.dataset.paragraph = s.paragraph
  root.dataset.warmth = String(s.warmth)
  root.style.setProperty('--reader-step', s.fontScale)
  root.style.setProperty('--reader-line-height', s.lineHeight)
  root.style.setProperty('--reader-letter-spacing', `${s.letterSpacing}em`)
  root.style.setProperty('--reader-font', FONTS[s.font] ?? FONTS.serif)
  root.dataset.pageAnim = s.pageAnim
  watchSystemTheme()
}

export function saveSettings(patch) {
  const s = migrate({ ...getSettings(), ...patch }) // 归一化，防止非法 patch 写入
  localStorage.setItem(KEY, JSON.stringify(s))
  applySettings(s)
  api('/api/settings', { method: 'PUT', body: s }).catch(() => {})
  return s
}

export async function pullServerSettings() {
  try {
    const remote = await api('/api/settings')
    if (remote && Object.keys(remote).length) {
      localStorage.setItem(KEY, JSON.stringify(migrate({ ...getSettings(), ...remote })))
    }
  } catch {
    /* 未登录或失败时用本地设置 */
  }
  applySettings()
}
