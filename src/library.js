import fs from 'node:fs'
import path from 'node:path'

const CHAPTER_NUM = /第\s*0*(\d+)\s*章/

export function countWords(text) {
  return text
    .replace(/^#+\s.*$/gm, '') // 去标题行
    .replace(/\s+/g, '')
    .length
}

function scanMarkdownBook(dir, name) {
  const chapters = []
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.md')) continue
    const entry = { file: f, title: f.replace(/\.md$/, ''), wordCount: 0, content: '', error: null, num: null }
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8')
      const m = text.match(/^#\s+(.+)$/m)
      if (m) entry.title = m[1].trim()
      entry.content = text
      entry.wordCount = countWords(text)
    } catch (e) {
      entry.error = e.message
    }
    const num = f.match(CHAPTER_NUM)
    entry.num = num ? Number(num[1]) : null
    chapters.push(entry)
  }
  chapters.sort((a, b) => {
    if (a.num != null && b.num != null) return a.num - b.num
    if (a.num != null) return -1
    if (b.num != null) return 1
    return a.file.localeCompare(b.file, 'zh')
  })
  return {
    id: `md:${name}`,
    type: 'md',
    title: name,
    chapters,
    wordCount: chapters.reduce((s, c) => s + c.wordCount, 0),
  }
}

export function scanLibrary(libraryDir) {
  const books = []
  const mdRoot = path.join(libraryDir, 'markdown')
  if (fs.existsSync(mdRoot)) {
    const dirs = fs
      .readdirSync(mdRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
    for (const d of dirs) books.push(scanMarkdownBook(path.join(mdRoot, d.name), d.name))
  }
  const pdfRoot = path.join(libraryDir, 'pdf')
  if (fs.existsSync(pdfRoot)) {
    for (const f of fs.readdirSync(pdfRoot).sort()) {
      if (!/\.pdf$/i.test(f)) continue
      books.push({
        id: `pdf:${f}`,
        type: 'pdf',
        title: f.replace(/\.pdf$/i, ''),
        file: f,
        size: fs.statSync(path.join(pdfRoot, f)).size,
      })
    }
  }
  return books
}

function fingerprint(libraryDir) {
  // 文件清单 + mtime + size 的指纹，用于检测书库变化
  const parts = []
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, d.name)
      if (d.isDirectory()) walk(p)
      else {
        const st = fs.statSync(p)
        parts.push(`${p}:${st.mtimeMs}:${st.size}`)
      }
    }
  }
  walk(path.join(libraryDir, 'markdown'))
  walk(path.join(libraryDir, 'pdf'))
  return parts.join('|')
}

export function createLibrary(libraryDir, { ttlMs = 60_000, onChange = () => {} } = {}) {
  let cache = null
  let scannedAt = 0
  let lastFp = null

  function refresh() {
    const fp = fingerprint(libraryDir)
    if (fp !== lastFp) {
      cache = scanLibrary(libraryDir)
      lastFp = fp
      onChange(cache)
    }
    scannedAt = Date.now()
  }

  return {
    dir: libraryDir,
    books() {
      if (!cache || Date.now() - scannedAt > ttlMs) refresh()
      return cache
    },
    invalidate() {
      scannedAt = 0
    },
    get(id) {
      return this.books().find((b) => b.id === id) ?? null
    },
  }
}
