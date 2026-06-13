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

async function route() {
  const hash = location.hash
  for (const [re, fn] of routes) {
    const m = hash.match(re)
    if (m) {
      try {
        await fn(root, ...m.slice(1, 3).filter((x) => x !== undefined).map(decodeURIComponent))
      } catch (e) {
        if (e.message !== '未登录') root.innerHTML = `<div class="login-wrap"><p>${e.message}</p></div>`
      }
      return
    }
  }
  location.hash = '#/'
}

setUnauthorizedHandler(() => renderLogin(root, route))
window.addEventListener('hashchange', route)
applySettings()
pullServerSettings()
route()
