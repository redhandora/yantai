export function rebuildIndex(db, books) {
  const clear = db.prepare('DELETE FROM chapters_fts')
  const ins = db.prepare('INSERT INTO chapters_fts(book_id, chapter_idx, title, content) VALUES (?, ?, ?, ?)')
  const tx = db.transaction(() => {
    clear.run()
    for (const b of books) {
      if (b.type !== 'md') continue
      b.chapters.forEach((c, i) => {
        if (!c.error) ins.run(b.id, i, c.title, c.content)
      })
    }
  })
  tx()
}
