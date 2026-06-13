import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'

const chapterCache = new Map() // `${bookId}:${idx}` -> chapter data

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

async function fetchChapter(bookId, idx) {
  const key = `${bookId}:${idx}`
  if (!chapterCache.has(key)) {
    chapterCache.set(key, await api(`/api/books/${encodeURIComponent(bookId)}/chapters/${idx}`))
  }
  return chapterCache.get(key)
}

export async function renderReader(root, bookId, idxStr) {
  const idx = Number(idxStr)
  const book = await api(`/api/books/${encodeURIComponent(bookId)}`)
  let chapter
  try {
    chapter = await fetchChapter(bookId, idx)
  } catch (e) {
    // Safe DOM construction — avoid interpolating error message into innerHTML
    const wrap = document.createElement('div')
    wrap.className = 'login-wrap'
    const msg = document.createElement('p')
    msg.textContent = e.message
    const link = document.createElement('a')
    link.href = '#/'
    link.textContent = '回书架'
    wrap.appendChild(msg)
    wrap.appendChild(link)
    root.innerHTML = ''
    root.appendChild(wrap)
    return
  }

  const s = getSettings()
  root.innerHTML = `
    <div class="reader">
      <header class="reader-bar reader-bar-top" id="reader-bar-top" hidden>
        <a href="#/" class="reader-back">书架</a>
        <span class="reader-bar-title">${esc(book.title)}</span>
        <span>
          <button id="btn-toc">目录</button>
          <button id="btn-settings">设置</button>
        </span>
      </header>

      <article class="reader-page">
        <div class="reader-book-label">${esc(book.title)}</div>
        <h1 class="reader-title">${esc(chapter.title)}</h1>
        <div class="reader-rule"></div>
        <div class="reader-content" id="reader-content">${marked.parse(chapter.content.replace(/^#\s.+$/m, ''))}</div>
        <nav class="reader-foot">
          ${idx > 0 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx - 1}">上一章</a>` : '<span></span>'}
          <span class="reader-foot-pos">${idx + 1} / ${chapter.total}</span>
          ${idx < chapter.total - 1 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx + 1}">下一章</a>` : '<span></span>'}
        </nav>
      </article>

      <aside class="reader-toc" id="toc" hidden>
        <h3>目录</h3>
        <ol>
          ${book.chapters
            .map((c, i) => `<li><a href="#/read/${encodeURIComponent(bookId)}/${i}" class="${i === idx ? 'current' : ''} ${c.error ? 'broken' : ''}">${esc(c.title)}${c.error ? '（读取失败）' : ''}</a></li>`)
            .join('')}
        </ol>
      </aside>

      <aside class="reader-settings" id="settings-panel" hidden>
        <div class="set-row"><span>字号</span>
          <span><button data-set="fontSize" data-delta="-1">小</button><b id="v-fontsize">${s.fontSize}</b><button data-set="fontSize" data-delta="1">大</button></span>
        </div>
        <div class="set-row"><span>行距</span>
          <span><button data-set="lineHeight" data-delta="-0.15">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.15">松</button></span>
        </div>
        <div class="set-row"><span>字体</span>
          <span>
            <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
            <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
            <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button>
          </span>
        </div>
        <div class="set-row"><span>主题</span>
          <span>
            <button data-theme-pick="paper" class="${s.theme !== 'dark' ? 'on' : ''}">宣纸</button>
            <button data-theme-pick="dark" class="${s.theme === 'dark' ? 'on' : ''}">墨夜</button>
          </span>
        </div>
      </aside>
      <div class="reader-mask" id="reader-mask" hidden></div>
    </div>
  `

  applySettings()

  const topBar = document.getElementById('reader-bar-top')
  const toc = document.getElementById('toc')
  const panel = document.getElementById('settings-panel')
  const mask = document.getElementById('reader-mask')

  function closeOverlays() {
    toc.hidden = true
    panel.hidden = true
    mask.hidden = true
  }
  mask.addEventListener('click', closeOverlays)
  document.getElementById('btn-toc').addEventListener('click', () => {
    closeOverlays()
    toc.hidden = false
    mask.hidden = false
    toc.querySelector('a.current')?.scrollIntoView({ block: 'center' })
  })
  document.getElementById('btn-settings').addEventListener('click', () => {
    closeOverlays()
    panel.hidden = false
    mask.hidden = false
  })

  // 点正文中部唤出/隐藏工具栏 — toggle a class for CSS slide-down animation
  document.getElementById('reader-content').addEventListener('click', (e) => {
    const third = window.innerWidth / 3
    if (e.clientX > third && e.clientX < third * 2) {
      if (topBar.hidden) {
        topBar.hidden = false
        topBar.classList.remove('bar-slide-out')
        topBar.classList.add('bar-slide-in')
      } else {
        topBar.classList.remove('bar-slide-in')
        topBar.classList.add('bar-slide-out')
        topBar.addEventListener('animationend', () => { topBar.hidden = true }, { once: true })
      }
    }
  })

  // 设置面板交互
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.set) {
      const cur = getSettings()
      const next =
        btn.dataset.set === 'fontSize'
          ? Math.max(13, Math.min(26, cur.fontSize + Number(btn.dataset.delta)))
          : Math.max(1.5, Math.min(2.8, +(cur.lineHeight + Number(btn.dataset.delta)).toFixed(2)))
      const saved = saveSettings({ [btn.dataset.set]: next })
      applySettings()
      document.getElementById('v-fontsize').textContent = saved.fontSize
      document.getElementById('v-lineheight').textContent = saved.lineHeight.toFixed(2)
    }
    if (btn.dataset.font) {
      saveSettings({ font: btn.dataset.font })
      applySettings()
      panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b === btn))
    }
    if (btn.dataset.themePick) {
      saveSettings({ theme: btn.dataset.themePick })
      applySettings()
      panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b === btn))
    }
  })

  // 恢复进度：同章则跳到上次滚动位置
  const savedProgress = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (savedProgress && savedProgress.chapter === idx && savedProgress.position > 0) {
    const el = document.documentElement
    window.scrollTo(0, savedProgress.position * (el.scrollHeight - el.clientHeight))
  } else {
    window.scrollTo(0, 0)
  }

  // 进度上报：滚动后 5 秒节流
  let lastSent = ''
  const sendProgress = () => {
    const el = document.documentElement
    const max = el.scrollHeight - el.clientHeight
    const position = max > 0 ? Math.min(1, window.scrollY / max) : 1
    const percent = (idx + position) / chapter.total
    const key = `${idx}:${position.toFixed(3)}`
    if (key === lastSent) return
    lastSent = key
    api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
  }
  const progressTimer = setInterval(sendProgress, 5000)

  // 心跳：页面可见时每 30 秒记 30 秒
  const heartbeatTimer = setInterval(() => {
    if (!document.hidden) {
      api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
    }
  }, 30_000)

  // 预加载下一章
  if (idx < chapter.total - 1) fetchChapter(bookId, idx + 1).catch(() => {})

  // 离开页面时清理定时器并补发一次进度
  const cleanup = () => {
    clearInterval(progressTimer)
    clearInterval(heartbeatTimer)
    sendProgress()
    window.removeEventListener('hashchange', cleanup)
  }
  window.addEventListener('hashchange', cleanup, { once: true })
}
