import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'
import { estimateMinutes, updateCpm, loadCpm, saveCpm } from '../reading-time.js'
import { createPager } from '../paginator.js'
import { horizontalSwipeAction } from '../gestures.js'
import { esc } from '../utils.js'

const PRESETS = {
  纸书: { font: 'serif', paragraph: 'indent', lineHeight: 1.75, letterSpacing: 0.02 },
  现代: { font: 'sans', paragraph: 'spaced', lineHeight: 1.7, letterSpacing: 0 },
  大字: { fontScale: 3, lineHeight: 1.95, paragraph: 'indent' },
}
const THEME_LABELS = [
  ['paper', '宣纸'], ['sepia', '米黄'], ['green', '护眼绿'],
  ['dark', '墨夜'], ['oled', '纯黑'], ['auto', '跟随系统'],
]
const SIDE_MARGIN = 24

const chapterCache = new Map() // `${bookId}:${idx}` -> chapter
const enterHint = {} // `${bookId}:${idx}` -> 进入时章内位置(0-1)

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

// 合成一声轻"翻页"白噪声，无需音频文件
function playPageSound() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = (playPageSound._ctx ||= new Ctx())
    const dur = 0.07
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2) * 0.3
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    g.gain.value = 0.4
    src.connect(g)
    g.connect(ctx.destination)
    src.start()
  } catch { /* 忽略音频失败 */ }
}

function settingsPanelHTML(s) {
  return `
    <aside class="reader-settings" id="settings-panel" hidden>
      <div class="set-group-label">预设</div>
      <div class="set-presets">${Object.keys(PRESETS).map((k) => `<button data-preset="${k}">${k}</button>`).join('')}</div>
      <div class="set-group-label">字号</div>
      <div class="set-row"><span>大小</span><span><button data-set="fontScale" data-delta="-1">小</button><b id="v-fontscale">${s.fontScale}</b><button data-set="fontScale" data-delta="1">大</button></span></div>
      <div class="set-row"><span>行距</span><span><button data-set="lineHeight" data-delta="-0.05">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.05">松</button></span></div>
      <div class="set-row"><span>字间距</span><span>
        <button data-ls="0" class="${s.letterSpacing === 0 ? 'on' : ''}">无</button>
        <button data-ls="0.02" class="${s.letterSpacing === 0.02 ? 'on' : ''}">标准</button>
        <button data-ls="0.05" class="${s.letterSpacing === 0.05 ? 'on' : ''}">宽</button></span></div>
      <div class="set-row"><span>段落</span><span>
        <button data-para="indent" class="${s.paragraph === 'indent' ? 'on' : ''}">缩进</button>
        <button data-para="spaced" class="${s.paragraph === 'spaced' ? 'on' : ''}">段距</button></span></div>
      <div class="set-row"><span>字体</span><span>
        <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
        <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
        <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button></span></div>
      <div class="set-group-label">阅读方式</div>
      <div class="set-row"><span>模式</span><span>
        <button data-mode="paginated" class="${s.mode === 'paginated' ? 'on' : ''}">翻页</button>
        <button data-mode="scroll" class="${s.mode === 'scroll' ? 'on' : ''}">滚动</button></span></div>
      <div class="set-row"><span>翻页动效</span><span>
        <button data-anim="slide" class="${s.pageAnim === 'slide' ? 'on' : ''}">平移</button>
        <button data-anim="fade" class="${s.pageAnim === 'fade' ? 'on' : ''}">淡入</button>
        <button data-anim="none" class="${s.pageAnim === 'none' ? 'on' : ''}">无</button></span></div>
      <div class="set-row"><span>翻书音效</span><span>
        <button data-sound="off" class="${!s.pageSound ? 'on' : ''}">关</button>
        <button data-sound="on" class="${s.pageSound ? 'on' : ''}">开</button></span></div>
      <div class="set-group-label">主题</div>
      <div class="set-themes">${THEME_LABELS.map(([v, label]) => `<button data-theme-pick="${v}" class="${s.theme === v ? 'on' : ''}">${label}</button>`).join('')}</div>
      <div class="set-row"><span>夜间暖色</span><span>
        <button data-warmth="0" class="${s.warmth === 0 ? 'on' : ''}">关</button>
        <button data-warmth="1" class="${s.warmth === 1 ? 'on' : ''}">弱</button>
        <button data-warmth="2" class="${s.warmth === 2 ? 'on' : ''}">强</button></span></div>
    </aside>`
}

export async function renderReader(root, bookId, idxStr, isStale = () => false) {
  const idx = Number(idxStr)
  let book, chapter
  try {
    book = await api(`/api/books/${encodeURIComponent(bookId)}`)
    if (isStale()) return
  } catch (e) {
    delete enterHint[`${bookId}:${idx}`] // 加载失败时清掉边界提示，避免下次进入错误地停在末页
    renderError(root, e.message)
    return
  }
  try {
    chapter = await fetchChapter(bookId, idx)
    if (isStale()) return
  } catch (e) {
    delete enterHint[`${bookId}:${idx}`]
    renderError(root, e.message)
    return
  }

  const savedProgress = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (isStale()) return

  const chapterWords = (book.chapters || []).map((c) => c.wordCount || 0)
  const curWords = chapterWords[idx] || 0
  const laterWords = chapterWords.slice(idx + 1).reduce((a, b) => a + b, 0)
  const contentHtml = marked.parse(chapter.content.replace(/^#\s.+$/gm, '')) // 用户自己的 markdown，按设计不消毒；剥掉所有 H1 标题行

  let activeCleanup = null
  let panelRepaginate = null
  let restorePosition = null

  function rerender(pos) {
    restorePosition = pos
    const c = activeCleanup
    activeCleanup = null
    panelRepaginate = null
    if (c) c()
    mount()
  }

  function mount() {
    const s = getSettings()
    const paginated = s.mode === 'paginated'

    const contentRegion = paginated
      ? `<div class="pager-viewport" id="pager-viewport"><div class="pager-track" id="pager-track"><div class="reader-content pager-content" id="reader-content">${contentHtml}</div></div></div><div class="pager-foot" id="pager-foot"></div>`
      : `<article class="reader-page">
          <div class="reader-book-label">${esc(book.title)}</div>
          <h1 class="reader-title">${esc(chapter.title)}</h1>
          <div class="reader-rule"></div>
          <div class="reader-content" id="reader-content">${contentHtml}</div>
          <nav class="reader-foot">
            ${idx > 0 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx - 1}">上一章</a>` : '<span></span>'}
            <span class="reader-foot-pos">${idx + 1} / ${chapter.total}</span>
            ${idx < chapter.total - 1 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx + 1}">下一章</a>` : '<span></span>'}
          </nav>
        </article>`

    root.innerHTML = `
      <div class="reader" data-mode="${paginated ? 'paginated' : 'scroll'}">
        <div class="reader-progress" id="reader-progress"></div>
        ${paginated ? '' : '<div class="reader-fade reader-fade-top"></div><div class="reader-fade reader-fade-bottom"></div>'}
        <div class="warm-overlay"></div>
        <header class="reader-bar reader-bar-top" id="reader-bar-top" hidden>
          <a href="#/" class="reader-back">书架</a>
          <span class="reader-bar-title">${esc(book.title)}</span>
          <span class="reader-bar-eta" id="reader-eta"></span>
          <span><button id="btn-toc">目录</button><button id="btn-settings">设置</button></span>
        </header>
        ${contentRegion}
        <aside class="reader-toc" id="toc" hidden>
          <h3>目录</h3>
          <ol>${(book.chapters || []).map((c, i) => `<li><a href="#/read/${encodeURIComponent(bookId)}/${i}" class="${i === idx ? 'current' : ''} ${c.error ? 'broken' : ''}">${esc(c.title)}${c.error ? '（读取失败）' : ''}</a></li>`).join('')}</ol>
        </aside>
        ${settingsPanelHTML(s)}
        <div class="reader-mask" id="reader-mask" hidden></div>
      </div>`

    applySettings()

    const topBar = document.getElementById('reader-bar-top')
    const toc = document.getElementById('toc')
    const panel = document.getElementById('settings-panel')
    const mask = document.getElementById('reader-mask')
    const progressBar = document.getElementById('reader-progress')
    const etaEl = document.getElementById('reader-eta')

    function closeOverlays() { toc.hidden = true; panel.hidden = true; mask.hidden = true }
    function toggleBar() {
      if (topBar.hidden) { topBar.hidden = false; topBar.classList.add('bar-in') }
      else { topBar.hidden = true; topBar.classList.remove('bar-in') }
    }
    mask.addEventListener('click', closeOverlays)
    document.getElementById('btn-toc').addEventListener('click', () => {
      closeOverlays(); toc.hidden = false; mask.hidden = false
      toc.querySelector('a.current')?.scrollIntoView({ block: 'center' })
    })
    document.getElementById('btn-settings').addEventListener('click', () => {
      closeOverlays(); panel.hidden = false; mask.hidden = false
    })

    // 初始位置：rerender 优先 → 章节边界 hint → 服务端进度
    const hintKey = `${bookId}:${idx}`
    let initPos = 0
    if (restorePosition != null) initPos = restorePosition
    else if (enterHint[hintKey] != null) initPos = enterHint[hintKey]
    else if (savedProgress && savedProgress.chapter === idx && savedProgress.position > 0) initPos = savedProgress.position
    restorePosition = null
    delete enterHint[hintKey]

    let cpm = loadCpm()
    let positionOf = () => 0
    let refresh = () => {} // 按模式刷新进度条/页码/ETA
    const engineCleanups = []
    let lastSent = ''
    let sendTimer = null

    function sendProgress() {
      const position = positionOf()
      const percent = (idx + position) / chapter.total
      const key = `${idx}:${position.toFixed(3)}`
      if (key === lastSent) return
      lastSent = key
      api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
    }
    function scheduleSend() { clearTimeout(sendTimer); sendTimer = setTimeout(sendProgress, 800) }

    function readout() {
      const position = positionOf()
      const chapCharsLeft = curWords * (1 - position)
      const chapLeft = estimateMinutes(chapCharsLeft, cpm)
      const bookLeft = estimateMinutes(chapCharsLeft + laterWords, cpm)
      if (etaEl) etaEl.textContent = chapCharsLeft < 1 ? '' : `还需 ${chapLeft} 分`
      return { chapCharsLeft, chapLeft, bookLeft }
    }

    if (paginated) {
      const viewport = document.getElementById('pager-viewport')
      const track = document.getElementById('pager-track')
      const contentEl = document.getElementById('reader-content')
      const foot = document.getElementById('pager-foot')
      const pager = createPager(contentEl, viewport, track, { sideMargin: SIDE_MARGIN })
      let fadeTimer = null

      requestAnimationFrame(() => {
        pager.paginate()
        pager.goTo(initPos >= 0.999 ? pager.pageCount - 1 : pager.fractionToPage(initPos), false)
        refreshPaged()
      })
      positionOf = () => pager.pageToFraction(pager.currentPage)
      refresh = () => refreshPaged()

      function refreshPaged() {
        const r = readout()
        const pc = pager.pageCount
        if (progressBar) progressBar.style.width = `${(((pager.currentPage + 1) / pc) * 100).toFixed(1)}%`
        if (foot) foot.textContent = `${pager.currentPage + 1} / ${pc} 页 · 本章 ${r.chapCharsLeft < 1 ? '读完' : r.chapLeft + ' 分'} · 全书约 ${r.bookLeft} 分`
      }

      function turn(dir) {
        clearTimeout(fadeTimer) // 取消上一次未完成的淡入翻页，避免快速连翻时回调堆叠
        const target = pager.currentPage + dir
        if (target < 0) {
          if (idx > 0) { enterHint[`${bookId}:${idx - 1}`] = 1; location.hash = `#/read/${encodeURIComponent(bookId)}/${idx - 1}` }
          return
        }
        if (target > pager.pageCount - 1) {
          if (idx < chapter.total - 1) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx + 1}`
          return
        }
        const cfg = getSettings()
        if (cfg.pageSound) playPageSound()
        const anim = cfg.pageAnim
        if (anim === 'fade') {
          track.style.opacity = '0'
          fadeTimer = setTimeout(() => { pager.goTo(target, false); track.style.opacity = '1'; refreshPaged(); scheduleSend() }, 120)
        } else {
          pager.goTo(target, anim === 'slide') // slide 带过渡；none 瞬时
          refreshPaged()
          scheduleSend()
        }
      }

      let dragMoved = false
      // 点击区：左 1/4 上一页、右 1/4 下一页、中间唤工具栏
      viewport.addEventListener('click', (e) => {
        if (dragMoved) { dragMoved = false; return } // 拖动后抑制合成 click，并复位
        const x = e.clientX
        const w = window.innerWidth
        if (x < w * 0.25) turn(-1)
        else if (x > w * 0.75) turn(1)
        else toggleBar()
      })

      const onKey = (e) => {
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); turn(1) }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); turn(-1) }
      }
      window.addEventListener('keydown', onKey)
      engineCleanups.push(() => window.removeEventListener('keydown', onKey))

      // 触摸横滑跟手
      let startX = 0, startTf = 0, startT = 0, dragging = false
      viewport.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return
        dragging = true; dragMoved = false
        startX = e.touches[0].clientX; startT = e.timeStamp
        startTf = -pager.currentPage * (pager.pageWidth + pager.gap)
        track.style.transition = 'none'
      }, { passive: true })
      viewport.addEventListener('touchmove', (e) => {
        if (!dragging) return
        const dx = e.touches[0].clientX - startX
        if (Math.abs(dx) > 6) dragMoved = true
        track.style.transform = `translateX(${startTf + dx}px)`
      }, { passive: true })
      viewport.addEventListener('touchend', (e) => {
        if (!dragging) return
        dragging = false
        track.style.transition = ''
        const dx = e.changedTouches[0].clientX - startX
        const dt = Math.max(1, e.timeStamp - startT)
        const fling = Math.abs(dx) / dt > 0.5
        const big = Math.abs(dx) > window.innerWidth * 0.22
        if (dx < 0 && (big || fling)) turn(1)
        else if (dx > 0 && (big || fling)) turn(-1)
        else pager.goTo(pager.currentPage, true) // 回弹
        // dragMoved 由后续合成 click 复位；若无 click（滑动翻页），下次 touchstart 复位
      })

      function repaginate() {
        const frac = pager.pageToFraction(pager.currentPage)
        pager.paginate()
        pager.goTo(pager.fractionToPage(frac), false)
        refreshPaged()
      }
      let rezTimer = null
      const onResize = () => { clearTimeout(rezTimer); rezTimer = setTimeout(repaginate, 150) }
      window.addEventListener('resize', onResize)
      engineCleanups.push(() => { window.removeEventListener('resize', onResize); clearTimeout(rezTimer); clearTimeout(fadeTimer); pager.destroy() })
      panelRepaginate = repaginate
    } else {
      // ===== 滚动模式（沿用第一期）=====
      const contentEl = document.getElementById('reader-content')
      const footPos = root.querySelector('.reader-foot-pos')
      const curPosition = () => {
        const el = document.documentElement
        const max = el.scrollHeight - el.clientHeight
        return max > 0 ? Math.min(1, window.scrollY / max) : 1
      }
      positionOf = curPosition
      refresh = () => refreshScroll()
      requestAnimationFrame(() => {
        const el = document.documentElement
        window.scrollTo(0, initPos > 0 ? initPos * (el.scrollHeight - el.clientHeight) : 0)
      })
      function refreshScroll() {
        const r = readout()
        const position = curPosition()
        if (progressBar) progressBar.style.width = `${(position * 100).toFixed(1)}%`
        if (footPos) footPos.textContent = `${idx + 1}/${chapter.total} · ${r.chapCharsLeft < 1 ? '本章读完' : '本章 ' + r.chapLeft + ' 分'} · 全书约 ${r.bookLeft} 分`
      }
      let rafPending = false
      const onScroll = () => { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; refreshScroll() }) }
      window.addEventListener('scroll', onScroll, { passive: true })
      engineCleanups.push(() => window.removeEventListener('scroll', onScroll))
      // 左右滑切章（仅滚动模式）：方向锁 + 阈值判定，竖滚不受影响
      let swiped = false
      let tStartX = 0, tStartY = 0, tStartT = 0, tLock = null // 'h' | 'v' | null
      contentEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { tLock = 'v'; swiped = false; return }
        tStartX = e.touches[0].clientX
        tStartY = e.touches[0].clientY
        tStartT = e.timeStamp
        tLock = null
        swiped = false
      }, { passive: true })
      contentEl.addEventListener('touchmove', (e) => {
        if (tLock === 'v' || e.touches.length !== 1) return
        const dx = e.touches[0].clientX - tStartX
        const dy = e.touches[0].clientY - tStartY
        if (tLock === null) {
          if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return // 未过 slop
          tLock = Math.abs(dx) > 1.5 * Math.abs(dy) ? 'h' : 'v' // 一次性锁向
        }
        if (tLock === 'h') { swiped = true; e.preventDefault() } // 接管横滑、挡浏览器后退
      }, { passive: false })
      contentEl.addEventListener('touchend', (e) => {
        if (tLock !== 'h') return
        const t = e.changedTouches[0]
        const action = horizontalSwipeAction(t.clientX - tStartX, t.clientY - tStartY, e.timeStamp - tStartT, window.innerWidth)
        if (action === 'next' && idx < chapter.total - 1) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx + 1}`
        else if (action === 'prev' && idx > 0) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx - 1}`
      })
      contentEl.addEventListener('click', (e) => {
        if (swiped) { swiped = false; return } // 横滑后抑制合成 click
        const third = window.innerWidth / 3
        if (e.clientX > third && e.clientX < third * 2) toggleBar()
      })
      refreshScroll()
    }

    // ===== 设置面板交互（含阅读方式）=====
    function refreshPanelActive() {
      const cur = getSettings()
      document.getElementById('v-fontscale').textContent = cur.fontScale
      document.getElementById('v-lineheight').textContent = cur.lineHeight.toFixed(2)
      panel.querySelectorAll('[data-ls]').forEach((b) => b.classList.toggle('on', Number(b.dataset.ls) === cur.letterSpacing))
      panel.querySelectorAll('[data-para]').forEach((b) => b.classList.toggle('on', b.dataset.para === cur.paragraph))
      panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === cur.font))
      panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === cur.theme))
      panel.querySelectorAll('[data-warmth]').forEach((b) => b.classList.toggle('on', Number(b.dataset.warmth) === cur.warmth))
      panel.querySelectorAll('[data-anim]').forEach((b) => b.classList.toggle('on', b.dataset.anim === cur.pageAnim))
      panel.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === cur.mode))
      panel.querySelectorAll('[data-sound]').forEach((b) => b.classList.toggle('on', (b.dataset.sound === 'on') === !!cur.pageSound))
    }
    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      let changedLayout = false
      let changedMode = false
      if (btn.dataset.preset) { saveSettings(PRESETS[btn.dataset.preset]); changedLayout = true }
      else if (btn.dataset.set === 'fontScale') { saveSettings({ fontScale: Math.max(-3, Math.min(8, getSettings().fontScale + Number(btn.dataset.delta))) }); changedLayout = true }
      else if (btn.dataset.set === 'lineHeight') { saveSettings({ lineHeight: Math.max(1.5, Math.min(2.2, +(getSettings().lineHeight + Number(btn.dataset.delta)).toFixed(2))) }); changedLayout = true }
      else if (btn.dataset.ls !== undefined) { saveSettings({ letterSpacing: Number(btn.dataset.ls) }); changedLayout = true }
      else if (btn.dataset.para) { saveSettings({ paragraph: btn.dataset.para }); changedLayout = true }
      else if (btn.dataset.font) { saveSettings({ font: btn.dataset.font }); changedLayout = true }
      else if (btn.dataset.themePick) { saveSettings({ theme: btn.dataset.themePick }) }
      else if (btn.dataset.warmth !== undefined) { saveSettings({ warmth: Number(btn.dataset.warmth) }) }
      else if (btn.dataset.anim) { saveSettings({ pageAnim: btn.dataset.anim }) }
      else if (btn.dataset.sound) { saveSettings({ pageSound: btn.dataset.sound === 'on' }) }
      else if (btn.dataset.mode) { if (btn.dataset.mode !== getSettings().mode) { saveSettings({ mode: btn.dataset.mode }); changedMode = true } }
      else return
      refreshPanelActive()
      if (changedMode) { rerender(positionOf()); return }
      if (changedLayout && panelRepaginate) panelRepaginate()
    })

    // ===== 进度上报 / 心跳 / CPM / 预加载 =====
    const progressTimer = setInterval(sendProgress, 5000)
    let lastCpmPos = initPos // 用进入位置初始化，避免分页未完成时 positionOf() 读到 0 而虚高 CPM
    const heartbeatTimer = setInterval(() => {
      if (document.hidden) return
      api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
      const pos = positionOf()
      const chars = Math.max(0, pos - lastCpmPos) * curWords
      lastCpmPos = Math.max(lastCpmPos, pos)
      cpm = updateCpm(cpm, chars, 30)
      saveCpm(cpm)
      refresh() // 校准后刷新 ETA，即使用户已停止滚动/翻页
    }, 30_000)
    if (idx < chapter.total - 1) fetchChapter(bookId, idx + 1).catch(() => {})

    activeCleanup = () => {
      clearInterval(progressTimer)
      clearInterval(heartbeatTimer)
      clearTimeout(sendTimer)
      engineCleanups.forEach((fn) => fn())
      sendProgress()
    }
  }

  mount()

  const navCleanup = () => {
    if (activeCleanup) activeCleanup()
    window.removeEventListener('hashchange', navCleanup)
    window.removeEventListener('pagehide', navCleanup)
  }
  window.addEventListener('hashchange', navCleanup, { once: true })
  window.addEventListener('pagehide', navCleanup, { once: true })
}
