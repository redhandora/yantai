import { api } from '../api.js'

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

function fmtDuration(seconds) {
  if (seconds < 60) return '不足一分钟'
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h ? `${h} 小时 ${m} 分` : `${m} 分钟`
}

function fmtWords(n) {
  return n >= 10000 ? `${(n / 10000).toFixed(1)} 万字` : `${n} 字`
}

function continueHref(book) {
  const id = encodeURIComponent(book.id)
  if (book.type === 'pdf') return `#/pdf/${id}`
  return `#/read/${id}/${book.progress?.chapter ?? 0}`
}

export async function renderShelf(root) {
  const [books, stats] = await Promise.all([api('/api/books'), api('/api/stats')])
  const time = Object.fromEntries(stats.books.map((b) => [b.id, b.seconds]))

  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand">砚台</h1>
        <nav class="shelf-nav">
          <a href="#/search">搜索</a>
          <a href="#/upload">上传</a>
        </nav>
      </header>
      <p class="shelf-total">${books.length} 本 · 共 ${fmtWords(stats.totalWordCount)} · 已读 ${fmtDuration(stats.totalSeconds)}</p>
      <div class="shelf-grid">
        ${books
          .map((b, i) => {
            const pct = Math.round((b.progress?.percent ?? 0) * 100)
            const meta =
              b.type === 'pdf'
                ? 'PDF'
                : `${b.chapters.length} 章 · ${fmtWords(b.wordCount)}`
            const readMeta = time[b.id] ? ` · 已读 ${fmtDuration(time[b.id])}` : ''
            return `
              <a class="book-card" href="${continueHref(b)}" style="--i:${i}">
                <div class="book-cover" data-type="${b.type}"><span>${esc(b.title)}</span></div>
                <div class="book-meta">${meta}${readMeta}</div>
                <div class="book-progress"><i style="width:${pct}%"></i></div>
                <div class="book-pct">${pct ? `读至 ${pct}%` : '未开始'}</div>
              </a>
            `
          })
          .join('')}
      </div>
      ${books.length === 0 ? '<p class="shelf-empty">书架还是空的——用「上传」添加，或在本地跑 ./sync.sh 同步你的小说。</p>' : ''}
    </div>
  `
}
