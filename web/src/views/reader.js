import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'
import { estimateMinutes, updateCpm, loadCpm, saveCpm } from '../reading-time.js'
import { esc } from '../utils.js'

// 预设：只改它列出的键
const PRESETS = {
  纸书: { font: 'serif', paragraph: 'indent', lineHeight: 1.75, letterSpacing: 0.02 },
  现代: { font: 'sans', paragraph: 'spaced', lineHeight: 1.7, letterSpacing: 0 },
  大字: { fontScale: 3, lineHeight: 1.95, paragraph: 'indent' },
}
const THEME_LABELS = [
  ['paper', '宣纸'], ['sepia', '米黄'], ['green', '护眼绿'],
  ['dark', '墨夜'], ['oled', '纯黑'], ['auto', '跟随系统'],
]

const chapterCache = new Map() // `${bookId}:${idx}` -> chapter data

function renderError(root, message) {
  const wrap = document.createElement('div')
  wrap.className = 'login-wrap'
  const msg = document.createElement('p')
  msg.textContent = message
  const link = document.createElement('a')
  link.href = '#/'
  link.textContent = '回书架'
  wrap.appendChild(msg)
  wrap.appendChild(link)
  root.innerHTML = ''
  root.appendChild(wrap)
}

async function fetchChapter(bookId, idx) {
  const key = `${bookId}:${idx}`
  if (!chapterCache.has(key)) {
    chapterCache.set(key, await api(`/api/books/${encodeURIComponent(bookId)}/chapters/${idx}`))
  }
  return chapterCache.get(key)
}

export async function renderReader(root, bookId, idxStr, isStale = () => false) {
  const idx = Number(idxStr)
  let book
  try {
    book = await api(`/api/books/${encodeURIComponent(bookId)}`)
    if (isStale()) return
  } catch (e) {
    renderError(root, e.message)
    return
  }

  let chapter
  try {
    chapter = await fetchChapter(bookId, idx)
    if (isStale()) return
  } catch (e) {
    renderError(root, e.message)
    return
  }

  const s = getSettings()
  root.innerHTML = `
    <div class="reader">
      <div class="reader-progress" id="reader-progress"></div>
      <div class="reader-fade reader-fade-top"></div>
      <div class="reader-fade reader-fade-bottom"></div>
      <div class="warm-overlay"></div>
      <header class="reader-bar reader-bar-top" id="reader-bar-top" hidden>
        <a href="#/" class="reader-back">书架</a>
        <span class="reader-bar-title">${esc(book.title)}</span>
        <span class="reader-bar-eta" id="reader-eta"></span>
        <span>
          <button id="btn-toc">目录</button>
          <button id="btn-settings">设置</button>
        </span>
      </header>

      <article class="reader-page">
        <div class="reader-book-label">${esc(book.title)}</div>
        <h1 class="reader-title">${esc(chapter.title)}</h1>
        <div class="reader-rule"></div>
        <div class="reader-content" id="reader-content">${marked.parse(chapter.content.replace(/^#\s.+$/m, '')) /* 正文是用户自己的 markdown，按设计不做 HTML 消毒 */}</div>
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
        <div class="set-group-label">预设</div>
        <div class="set-presets">
          ${Object.keys(PRESETS).map((k) => `<button data-preset="${k}">${k}</button>`).join('')}
        </div>
        <div class="set-group-label">字号</div>
        <div class="set-row"><span>大小</span>
          <span><button data-set="fontScale" data-delta="-1">小</button><b id="v-fontscale">${s.fontScale}</b><button data-set="fontScale" data-delta="1">大</button></span>
        </div>
        <div class="set-row"><span>行距</span>
          <span><button data-set="lineHeight" data-delta="-0.05">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.05">松</button></span>
        </div>
        <div class="set-row"><span>字间距</span>
          <span>
            <button data-ls="0" class="${s.letterSpacing === 0 ? 'on' : ''}">无</button>
            <button data-ls="0.02" class="${s.letterSpacing === 0.02 ? 'on' : ''}">标准</button>
            <button data-ls="0.05" class="${s.letterSpacing === 0.05 ? 'on' : ''}">宽</button>
          </span>
        </div>
        <div class="set-row"><span>段落</span>
          <span>
            <button data-para="indent" class="${s.paragraph === 'indent' ? 'on' : ''}">缩进</button>
            <button data-para="spaced" class="${s.paragraph === 'spaced' ? 'on' : ''}">段距</button>
          </span>
        </div>
        <div class="set-row"><span>字体</span>
          <span>
            <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
            <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
            <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button>
          </span>
        </div>
        <div class="set-group-label">主题</div>
        <div class="set-themes">
          ${THEME_LABELS.map(([v, label]) => `<button data-theme-pick="${v}" class="${s.theme === v ? 'on' : ''}">${label}</button>`).join('')}
        </div>
        <div class="set-row"><span>夜间暖色</span>
          <span>
            <button data-warmth="0" class="${s.warmth === 0 ? 'on' : ''}">关</button>
            <button data-warmth="1" class="${s.warmth === 1 ? 'on' : ''}">弱</button>
            <button data-warmth="2" class="${s.warmth === 2 ? 'on' : ''}">强</button>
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

  // 点正文中部唤出/隐藏工具栏 — 同步切换，无 animationend 竞态
  document.getElementById('reader-content').addEventListener('click', (e) => {
    const third = window.innerWidth / 3
    if (e.clientX > third && e.clientX < third * 2) {
      if (topBar.hidden) {
        // Show: unhide then trigger slide-down animation via class
        topBar.hidden = false
        topBar.classList.add('bar-in')
      } else {
        // Hide: synchronous, no listener needed
        topBar.hidden = true
        topBar.classList.remove('bar-in')
      }
    }
  })

  // 设置面板交互
  function refreshPanelActive() {
    const cur = getSettings()
    document.getElementById('v-fontscale').textContent = cur.fontScale
    document.getElementById('v-lineheight').textContent = cur.lineHeight.toFixed(2)
    panel.querySelectorAll('[data-ls]').forEach((b) => b.classList.toggle('on', Number(b.dataset.ls) === cur.letterSpacing))
    panel.querySelectorAll('[data-para]').forEach((b) => b.classList.toggle('on', b.dataset.para === cur.paragraph))
    panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === cur.font))
    panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === cur.theme))
    panel.querySelectorAll('[data-warmth]').forEach((b) => b.classList.toggle('on', Number(b.dataset.warmth) === cur.warmth))
  }
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.preset) {
      saveSettings(PRESETS[btn.dataset.preset])
    } else if (btn.dataset.set === 'fontScale') {
      const next = Math.max(-3, Math.min(8, getSettings().fontScale + Number(btn.dataset.delta)))
      saveSettings({ fontScale: next })
    } else if (btn.dataset.set === 'lineHeight') {
      const next = Math.max(1.5, Math.min(2.2, +(getSettings().lineHeight + Number(btn.dataset.delta)).toFixed(2)))
      saveSettings({ lineHeight: next })
    } else if (btn.dataset.ls !== undefined) {
      saveSettings({ letterSpacing: Number(btn.dataset.ls) })
    } else if (btn.dataset.para) {
      saveSettings({ paragraph: btn.dataset.para })
    } else if (btn.dataset.font) {
      saveSettings({ font: btn.dataset.font })
    } else if (btn.dataset.themePick) {
      saveSettings({ theme: btn.dataset.themePick })
    } else if (btn.dataset.warmth !== undefined) {
      saveSettings({ warmth: Number(btn.dataset.warmth) })
    } else {
      return
    }
    refreshPanelActive()
  })

  // 恢复进度：同章则跳到上次滚动位置，等布局完成后再滚动
  const savedProgress = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (savedProgress && savedProgress.chapter === idx && savedProgress.position > 0) {
    requestAnimationFrame(() => {
      const el = document.documentElement
      window.scrollTo(0, savedProgress.position * (el.scrollHeight - el.clientHeight))
    })
  } else {
    window.scrollTo(0, 0)
  }

  if (isStale()) { return }

  // 全书剩余字数：当前章剩余 + 后续各章字数
  const chapterWords = (book.chapters || []).map((c) => c.wordCount || 0)
  const curWords = chapterWords[idx] || 0
  const laterWords = chapterWords.slice(idx + 1).reduce((a, b) => a + b, 0)

  const progressBar = document.getElementById('reader-progress')
  const etaEl = document.getElementById('reader-eta')
  const footPos = root.querySelector('.reader-foot-pos')
  let cpm = loadCpm()

  function curPosition() {
    const el = document.documentElement
    const max = el.scrollHeight - el.clientHeight
    return max > 0 ? Math.min(1, window.scrollY / max) : 1
  }
  function updateReadout() {
    const position = curPosition()
    if (progressBar) progressBar.style.width = `${(position * 100).toFixed(1)}%`
    const chapCharsLeft = curWords * (1 - position)
    const chapLeft = estimateMinutes(chapCharsLeft, cpm)
    const bookLeft = estimateMinutes(chapCharsLeft + laterWords, cpm)
    const chapText = chapCharsLeft < 1 ? '本章读完' : `本章 ${chapLeft} 分`
    if (etaEl) etaEl.textContent = chapCharsLeft < 1 ? '' : `还需 ${chapLeft} 分`
    if (footPos) footPos.textContent = `${idx + 1}/${chapter.total} · ${chapText} · 全书约 ${bookLeft} 分`
  }

  // 滚动时用 rAF 节流刷新进度条/ETA
  let rafPending = false
  const onScroll = () => {
    if (rafPending) return
    rafPending = true
    requestAnimationFrame(() => { rafPending = false; updateReadout() })
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  updateReadout()

  // 进度上报：滚动后 5 秒节流
  let lastSent = ''
  const sendProgress = () => {
    const position = curPosition()
    const percent = (idx + position) / chapter.total
    const key = `${idx}:${position.toFixed(3)}`
    if (key === lastSent) return
    lastSent = key
    api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
  }
  const progressTimer = setInterval(sendProgress, 5000)

  // 心跳：页面可见时每 30 秒记 30 秒，并用本段滚动字数校准阅读速度
  let lastCpmPos = curPosition()
  const heartbeatTimer = setInterval(() => {
    if (document.hidden) return
    api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
    const pos = curPosition()
    const chars = Math.max(0, (pos - lastCpmPos)) * curWords
    lastCpmPos = Math.max(lastCpmPos, pos) // 基线只前进，避免回看后重复计数
    cpm = updateCpm(cpm, chars, 30)
    saveCpm(cpm)
    updateReadout()
  }, 30_000)

  // 预加载下一章
  if (idx < chapter.total - 1) fetchChapter(bookId, idx + 1).catch(() => {})

  const cleanup = () => {
    clearInterval(progressTimer)
    clearInterval(heartbeatTimer)
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('pagehide', cleanup)
    sendProgress()
    window.removeEventListener('hashchange', cleanup)
  }
  window.addEventListener('hashchange', cleanup, { once: true })
  window.addEventListener('pagehide', cleanup, { once: true }) // 关标签页时也补发进度
}
