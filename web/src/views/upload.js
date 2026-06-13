import { api } from '../api.js'
import { esc } from '../utils.js'

export async function renderUpload(root, isStale = () => false) {
  const books = await api('/api/books')
  if (isStale()) return
  const mdBooks = books.filter((b) => b.type === 'md')
  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand"><a href="#/">砚台</a></h1>
        <nav class="shelf-nav"><a href="#/">书架</a></nav>
      </header>
      <form class="upload-form" id="upload-form">
        <label class="upload-drop">
          <input type="file" id="upload-file" accept=".md,.pdf" />
          <span id="upload-filename">选择 .md 或 .pdf 文件</span>
        </label>
        <div class="upload-book-row" id="upload-book-row" hidden>
          <select id="upload-book-select">
            ${mdBooks.map((b) => `<option value="${esc(b.title)}">${esc(b.title)}</option>`).join('')}
            <option value="__new__">＋ 新建书…</option>
          </select>
          <input id="upload-book-new" placeholder="新书名" hidden />
        </div>
        <button type="submit" class="primary" id="upload-submit">上传</button>
        <p class="upload-msg" id="upload-msg"></p>
      </form>
      <p class="shelf-total">批量同步请在本地写作目录运行 <code>./sync.sh</code>。</p>
    </div>
  `

  const fileInput = document.getElementById('upload-file')
  const bookRow = document.getElementById('upload-book-row')
  const bookSelect = document.getElementById('upload-book-select')
  const bookNew = document.getElementById('upload-book-new')
  const msg = document.getElementById('upload-msg')
  const submitBtn = document.getElementById('upload-submit')

  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0]
    document.getElementById('upload-filename').textContent = f ? f.name : '选择 .md 或 .pdf 文件'
    bookRow.hidden = !f || !f.name.toLowerCase().endsWith('.md')
  })
  bookSelect.addEventListener('change', () => {
    bookNew.hidden = bookSelect.value !== '__new__'
  })

  document.getElementById('upload-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = fileInput.files[0]
    if (!f) return (msg.textContent = '请先选择文件')
    const fd = new FormData()
    if (f.name.toLowerCase().endsWith('.md')) {
      const book = bookSelect.value === '__new__' ? bookNew.value.trim() : bookSelect.value
      if (!book) return (msg.textContent = '请填写书名')
      fd.append('book', book) // 字段必须在 file 之前，后端从前置字段读取
    }
    fd.append('file', f)
    msg.textContent = '上传中…'
    submitBtn.disabled = true
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      msg.textContent = res.ok ? `已上传：${data.file}` : data.error || '上传失败'
      if (res.ok) setTimeout(() => { if (!isStale()) location.hash = '#/' }, 800)
    } finally {
      submitBtn.disabled = false
    }
  })
}
