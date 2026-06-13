import fs from 'node:fs'
import path from 'node:path'

function publicBook(b) {
  if (b.type === 'pdf') return { id: b.id, type: b.type, title: b.title, size: b.size }
  return {
    id: b.id,
    type: b.type,
    title: b.title,
    wordCount: b.wordCount,
    chapters: b.chapters.map((c) => ({ title: c.title, wordCount: c.wordCount, error: c.error })),
  }
}

export function booksRoutes(app, { library, db }) {
  const allProgress = db.prepare('SELECT * FROM progress')

  app.get('/api/books', () => {
    const prog = Object.fromEntries(allProgress.all().map((r) => [r.book_id, r]))
    return library.books().map((b) => {
      const p = prog[b.id]
      return {
        ...publicBook(b),
        progress: p
          ? { chapter: p.chapter, position: p.position, percent: p.percent, updatedAt: p.updated_at }
          : null,
      }
    })
  })

  app.get('/api/books/:id', (req, reply) => {
    const b = library.get(req.params.id)
    if (!b) return reply.code(404).send({ error: '书不存在' })
    return publicBook(b)
  })

  app.get('/api/books/:id/chapters/:idx', (req, reply) => {
    const b = library.get(req.params.id)
    if (!b || b.type !== 'md') return reply.code(404).send({ error: '书不存在' })
    const idx = Number(req.params.idx)
    const c = Number.isInteger(idx) ? b.chapters[idx] : undefined
    if (!c) return reply.code(404).send({ error: '章节不存在' })
    if (c.error) return reply.code(422).send({ error: `章节读取失败：${c.error}` })
    return { index: idx, title: c.title, content: c.content, total: b.chapters.length }
  })

  app.get('/api/books/:id/file', (req, reply) => {
    const b = library.get(req.params.id)
    if (!b || b.type !== 'pdf') return reply.code(404).send({ error: '书不存在' })
    const filePath = path.join(library.dir, 'pdf', b.file)
    if (!fs.existsSync(filePath)) return reply.code(404).send({ error: '文件不存在' })
    reply.type('application/pdf')
    return reply.send(fs.createReadStream(filePath))
  })
}
