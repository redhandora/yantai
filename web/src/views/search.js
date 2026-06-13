import { api } from '../api.js'
import { esc } from '../utils.js'

export async function renderSearch(root, isStale = () => false) {
  const books = await api('/api/books')
  if (isStale()) return
  const mdBooks = books.filter((b) => b.type === 'md')
  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand"><a href="#/">砚台</a></h1>
        <nav class="shelf-nav"><a href="#/">书架</a></nav>
      </header>
      <form class="search-form" id="search-form">
        <input id="search-q" placeholder="搜索全部小说…" autofocus />
        <select id="search-book">
          <option value="">全部书</option>
          ${mdBooks.map((b) => `<option value="${esc(b.id)}">${esc(b.title)}</option>`).join('')}
        </select>
        <button type="submit" class="primary">搜索</button>
      </form>
      <div id="search-results"></div>
    </div>
  `
  let reqId = 0
  document.getElementById('search-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const myId = ++reqId
    const q = document.getElementById('search-q').value.trim()
    const book = document.getElementById('search-book').value
    const out = document.getElementById('search-results')
    if (!q) return
    out.innerHTML = '<p class="shelf-total">搜索中…</p>'
    try {
      const { results } = await api(`/api/search?q=${encodeURIComponent(q)}&book=${encodeURIComponent(book)}`)
      if (myId !== reqId) return // 丢弃过期响应
      const titles = Object.fromEntries(books.map((b) => [b.id, b.title]))
      out.innerHTML = results.length
        ? results
            .map((r) => {
              const escQ = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              const safeExcerpt = esc(r.excerpt).replace(new RegExp(escQ, 'gi'), (m) => `<mark>${m}</mark>`)
              return `
                <a class="search-hit" href="#/read/${encodeURIComponent(r.bookId)}/${r.chapterIdx}">
                  <div class="search-hit-meta">${esc(titles[r.bookId] ?? r.bookId)} · ${esc(r.title)}</div>
                  <div class="search-hit-excerpt">${safeExcerpt}</div>
                </a>
              `
            })
            .join('')
        : '<p class="shelf-total">没有找到。</p>'
    } catch (e) {
      out.innerHTML = `<p class="shelf-total">${esc(e.message)}</p>`
    }
  })
}
