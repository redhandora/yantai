export function progressRoutes(app, { db, library }) {
  const upsertProgress = db.prepare(`
    INSERT INTO progress(book_id, chapter, position, percent, updated_at)
    VALUES (@bookId, @chapter, @position, @percent, @updatedAt)
    ON CONFLICT(book_id) DO UPDATE SET
      chapter = @chapter, position = @position, percent = @percent, updated_at = @updatedAt
  `)
  const getProgress = db.prepare('SELECT * FROM progress WHERE book_id = ?')
  const addTime = db.prepare(`
    INSERT INTO reading_time(book_id, seconds) VALUES (?, ?)
    ON CONFLICT(book_id) DO UPDATE SET seconds = seconds + excluded.seconds
  `)
  const allTime = db.prepare('SELECT * FROM reading_time')
  const getSetting = db.prepare("SELECT value FROM settings WHERE key = 'reader'")
  const putSetting = db.prepare(`
    INSERT INTO settings(key, value) VALUES ('reader', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `)

  app.put('/api/progress', (req, reply) => {
    const { bookId, chapter = 0, position = 0, percent = 0 } = req.body ?? {}
    if (!bookId) return reply.code(400).send({ error: '缺少 bookId' })
    upsertProgress.run({
      bookId,
      chapter: Number(chapter) || 0,
      position: Number(position) || 0,
      percent: Number(percent) || 0,
      updatedAt: Date.now(),
    })
    return { ok: true }
  })

  app.get('/api/progress/:bookId', (req, reply) => {
    const r = getProgress.get(req.params.bookId)
    return reply.send(
      r ? { chapter: r.chapter, position: r.position, percent: r.percent, updatedAt: r.updated_at } : null,
    )
  })

  app.post('/api/heartbeat', (req, reply) => {
    const { bookId, seconds } = req.body ?? {}
    if (!bookId) return reply.code(400).send({ error: '缺少 bookId' })
    addTime.run(bookId, Math.max(0, Math.min(120, Number(seconds) || 0)))
    return { ok: true }
  })

  app.get('/api/stats', () => {
    const time = Object.fromEntries(allTime.all().map((r) => [r.book_id, r.seconds]))
    const books = library.books().map((b) => {
      const p = getProgress.get(b.id)
      return {
        id: b.id,
        title: b.title,
        wordCount: b.wordCount ?? 0,
        seconds: time[b.id] ?? 0,
        percent: p?.percent ?? 0,
      }
    })
    return {
      books,
      totalWordCount: books.reduce((s, b) => s + b.wordCount, 0),
      totalSeconds: books.reduce((s, b) => s + b.seconds, 0),
    }
  })

  app.get('/api/settings', () => JSON.parse(getSetting.get()?.value ?? '{}'))

  app.put('/api/settings', (req) => {
    putSetting.run(JSON.stringify(req.body ?? {}))
    return { ok: true }
  })
}
