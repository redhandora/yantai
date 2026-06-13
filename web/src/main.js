import './styles.css'
import { setUnauthorizedHandler } from './api.js'
import { applySettings, pullServerSettings } from './settings.js'
import { renderLogin } from './views/login.js'
import { renderShelf } from './views/shelf.js'
import { renderReader } from './views/reader.js'
import { renderPdf } from './views/pdf.js'
import { renderSearch } from './views/search.js'
import { renderUpload } from './views/upload.js'

const routes = [
  [/^(#\/?)?$/, renderShelf],
  [/^#\/read\/([^/]+)\/(\d+)$/, renderReader],
  [/^#\/pdf\/(.+)$/, renderPdf],
  [/^#\/search$/, renderSearch],
  [/^#\/upload$/, renderUpload],
]

const root = document.getElementById('app')

let generation = 0

async function route() {
  const gen = ++generation
  const hash = location.hash.split('?')[0] // 哈希内查询参数不参与路由匹配
  for (const [re, fn] of routes) {
    const m = hash.match(re)
    if (m) {
      try {
        await fn(root, ...m.slice(1, 3).filter((x) => x !== undefined).map(decodeURIComponent), () => gen !== generation)
      } catch (e) {
        if (gen !== generation) return
        if (e.message !== '未登录') {
          const wrap = document.createElement('div')
          wrap.className = 'login-wrap'
          const p = document.createElement('p')
          p.textContent = e.message
          wrap.appendChild(p)
          root.replaceChildren(wrap)
        }
      }
      return
    }
  }
  if (gen === generation) location.hash = '#/'
}

let loginShown = false
setUnauthorizedHandler(() => {
  if (loginShown) return
  loginShown = true
  renderLogin(root, () => {
    loginShown = false
    route()
  })
})
window.addEventListener('hashchange', route)
window.addEventListener('pageshow', (e) => { if (e.persisted) route() })
applySettings()
pullServerSettings()
route()
