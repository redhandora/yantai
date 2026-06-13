export function searchChapters(db, q, bookId = null) {
  q = String(q ?? '').trim()
  if (!q) return []
  if ([...q].length >= 3) {
    // trigram 分词要求查询至少 3 个字符
    const match = `"${q.replaceAll('"', '""')}"`
    const sql = `
      SELECT book_id, chapter_idx, title,
             snippet(chapters_fts, 3, '', '', '…', 16) AS excerpt
      FROM chapters_fts
      WHERE chapters_fts MATCH ? ${bookId ? 'AND book_id = ?' : ''}
      LIMIT 100
    `
    const rows = bookId ? db.prepare(sql).all(match, bookId) : db.prepare(sql).all(match)
    return rows.map((r) => ({
      bookId: r.book_id,
      chapterIdx: r.chapter_idx,
      title: r.title,
      excerpt: r.excerpt.replace(/\s+/g, ' '),
    }))
  }
  // 一两个字（如人名）回退到 LIKE 子串扫描
  const like = `%${q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
  const sql = `
    SELECT book_id, chapter_idx, title, content
    FROM chapters_fts
    WHERE content LIKE ? ESCAPE '\\' ${bookId ? 'AND book_id = ?' : ''}
    LIMIT 100
  `
  const rows = bookId ? db.prepare(sql).all(like, bookId) : db.prepare(sql).all(like)
  return rows.map((r) => {
    const i = r.content.indexOf(q)
    const from = Math.max(0, i - 18)
    const end = i + q.length + 18
    const excerpt =
      (from > 0 ? '…' : '') +
      r.content.slice(from, end).replace(/\s+/g, ' ') +
      (end < r.content.length ? '…' : '')
    return { bookId: r.book_id, chapterIdx: r.chapter_idx, title: r.title, excerpt }
  })
}

export function rebuildIndex(db, books) {
  const clear = db.prepare('DELETE FROM chapters_fts')
  const ins = db.prepare('INSERT INTO chapters_fts(book_id, chapter_idx, title, content) VALUES (?, ?, ?, ?)')
  const tx = db.transaction(() => {
    clear.run()
    for (const b of books) {
      if (b.type !== 'md') continue // PDF 不做全文索引（需要文本提取，超出范围）
      b.chapters.forEach((c, i) => {
        if (!c.error) ins.run(b.id, i, c.title, c.content)
      })
    }
  })
  tx()
}
