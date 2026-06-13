import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api } from '../api.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

function renderError(root, message) {
  const wrap = document.createElement('div')
  wrap.className = 'login-wrap'
  const p = document.createElement('p')
  p.textContent = message
  const a = document.createElement('a')
  a.href = '#/'
  a.textContent = '回书架'
  wrap.appendChild(p)
  wrap.appendChild(a)
  root.innerHTML = ''
  root.appendChild(wrap)
}

export async function renderPdf(root, bookId, isStale = () => false) {
  root.innerHTML = `
    <div class="pdf-wrap">
      <header class="reader-bar">
        <a href="#/" class="reader-back">书架</a>
        <span class="reader-bar-title" id="pdf-title"></span>
        <span class="reader-foot-pos" id="pdf-pos"></span>
      </header>
      <div class="pdf-pages" id="pdf-pages"><p class="pdf-loading">加载中…</p></div>
    </div>
  `

  let book
  try {
    book = await api(`/api/books/${encodeURIComponent(bookId)}`)
    if (isStale()) return
  } catch (e) {
    renderError(root, e.message)
    return
  }

  const titleEl = document.getElementById('pdf-title')
  if (titleEl) titleEl.textContent = book.title

  let doc
  try {
    doc = await pdfjsLib.getDocument({ url: `/api/books/${encodeURIComponent(bookId)}/file` }).promise
    if (isStale()) { doc.destroy(); return }
  } catch (e) {
    renderError(root, `PDF 加载失败：${e.message}`)
    return
  }

  const container = document.getElementById('pdf-pages')
  if (!container) { doc.destroy(); return }
  container.innerHTML = ''
  const holders = []
  for (let p = 1; p <= doc.numPages; p++) {
    const holder = document.createElement('div')
    holder.className = 'pdf-page'
    holder.dataset.page = p
    container.appendChild(holder)
    holders.push(holder)
  }

  const rendered = new Set()
  function evictPage(holder) {
    const num = Number(holder.dataset.page)
    if (!rendered.has(num)) return
    holder.replaceChildren() // 移除 canvas，释放显存
    rendered.delete(num)
  }
  async function renderPage(holder) {
    const num = Number(holder.dataset.page)
    if (rendered.has(num)) return
    rendered.add(num)
    try {
      const page = await doc.getPage(num)
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const scale = (Math.min(container.clientWidth, 900) - 16) / page.getViewport({ scale: 1 }).width
      const viewport = page.getViewport({ scale: scale * dpr })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      canvas.style.width = `${viewport.width / dpr}px`
      holder.appendChild(canvas)
      const ctx = canvas.getContext('2d')
      await page.render({ canvasContext: ctx, viewport }).promise
      page.cleanup()
      if (!rendered.has(num)) holder.replaceChildren() // 渲染期间被划走了
    } catch (e) {
      rendered.delete(num) // allow retry
    }
  }

  // 懒渲染：进入视口前后一屏才渲染；离开时释放 canvas 节省显存
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) renderPage(e.target)
        else evictPage(e.target)
      }),
    { root: null, rootMargin: '150% 0px' }
  )
  holders.forEach((h) => io.observe(h))

  // 恢复页码
  const saved = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (isStale()) { io.disconnect(); doc.destroy(); return }
  if (saved?.chapter > 1) holders[Math.min(saved.chapter, doc.numPages) - 1]?.scrollIntoView()

  // 当前页与进度上报
  let current = saved?.chapter || 1
  const posEl = document.getElementById('pdf-pos')
  const updatePos = () => {
    const mid = window.scrollY + window.innerHeight / 2
    let page = 1
    for (const h of holders) {
      if (h.offsetTop <= mid) page = Number(h.dataset.page)
      else break
    }
    current = page
    if (posEl) posEl.textContent = `${current} / ${doc.numPages}`
  }
  updatePos()
  window.addEventListener('scroll', updatePos, { passive: true })

  const progressTimer = setInterval(() => {
    api('/api/progress', {
      method: 'PUT',
      body: { bookId, chapter: current, position: 0, percent: current / doc.numPages },
    }).catch(() => {})
  }, 5000)
  const heartbeatTimer = setInterval(() => {
    if (!document.hidden) api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
  }, 30_000)

  window.addEventListener(
    'hashchange',
    () => {
      clearInterval(progressTimer)
      clearInterval(heartbeatTimer)
      window.removeEventListener('scroll', updatePos)
      io.disconnect()
      doc.destroy()
    },
    { once: true }
  )
}
