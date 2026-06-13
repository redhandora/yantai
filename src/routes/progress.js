export function progressRoutes(app, { db, library }) {
  const upsertProgress = db.prepare(`
    INSERT INTO progress(book_id, chapter, position, percent, updated_at)
    VALUES (@bookId, @chapter, @position, @percent, @updatedAt)
    ON CONFLICT(book_id) DO UPDATE SET
      chapter = @chapter, position = @position, percent = @percent, updated_at = @updatedAt
  `)
  const getProgress = db.prepare('SELECT * FROM progress WHERE book_id = ?')
  const allProgress = db.prepare('SELECT * FROM progress')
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
      position: Math.max(0, Math.min(1, Number(position) || 0)),
      percent: Math.max(0, Math.min(1, Number(percent) || 0)),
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
    const prog = Object.fromEntries(allProgress.all().map((r) => [r.book_id, r]))
    const books = library.books().map((b) => ({
      id: b.id,
      title: b.title,
      wordCount: b.wordCount ?? 0,
      seconds: time[b.id] ?? 0,
      percent: prog[b.id]?.percent ?? 0,
    }))
    return {
      books,
      totalWordCount: books.reduce((s, b) => s + b.wordCount, 0),
      totalSeconds: books.reduce((s, b) => s + b.seconds, 0),
    }
  })

  app.get('/api/settings', () => {
    try {
      return JSON.parse(getSetting.get()?.value ?? '{}')
    } catch {
      return {}
    }
  })

  app.put('/api/settings', (req, reply) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reply.code(400).send({ error: '设置必须为 JSON 对象' })
    }
    putSetting.run(JSON.stringify(body))
    return { ok: true }
  })
}
