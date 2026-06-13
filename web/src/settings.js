import { api } from './api.js'

const KEY = 'yantai-settings'
const DEFAULTS = { fontSize: 17, lineHeight: 2.05, font: 'serif', theme: 'paper' }
const FONTS = { serif: 'var(--font-serif)', sans: 'var(--font-sans)', kai: 'var(--font-kai)' }

export function getSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function applySettings(s = getSettings()) {
  const root = document.documentElement
  root.dataset.theme = s.theme === 'dark' ? 'dark' : ''
  root.style.setProperty('--reader-font-size', `${s.fontSize}px`)
  root.style.setProperty('--reader-line-height', s.lineHeight)
  root.style.setProperty('--reader-font', FONTS[s.font] ?? FONTS.serif)
}

export function saveSettings(patch) {
  const s = { ...getSettings(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(s))
  applySettings(s)
  api('/api/settings', { method: 'PUT', body: s }).catch(() => {}) // 服务端同步尽力而为
  return s
}

export async function pullServerSettings() {
  try {
    const remote = await api('/api/settings')
    if (remote && Object.keys(remote).length) {
      localStorage.setItem(KEY, JSON.stringify({ ...getSettings(), ...remote })) // 服务端设置优先（跨设备同步以服务端为准）
    }
  } catch {
    /* 未登录或网络失败时用本地设置 */
  }
  applySettings()
}
