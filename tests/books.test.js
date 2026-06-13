import { describe, it, expect } from 'vitest'
import { makeApp, login } from './helpers.js'

const BOOKS = {
  一梦千醒: {
    '第001章_雪夜诡棺.md': '# 第 001 章 雪夜诡棺\n\n陈砚十八岁那年的小年夜，雪下到第三天。',
    '第002章_妹妹的咳.md': '# 第 002 章 妹妹的咳\n\n第二章内容。',
  },
}

async function authedApp(opts) {
  const ctx = await makeApp(opts)
  const { cookie } = await login(ctx.app)
  ctx.h = { cookie }
  return ctx
}

describe('GET /api/books', () => {
  it('返回书架：章节摘要 + 进度（无进度为 null），不含正文', async () => {
    const { app, h } = await authedApp({ books: BOOKS, pdfs: ['成品.pdf'] })
    const res = await app.inject({ method: 'GET', url: '/api/books', headers: h })
    expect(res.statusCode).toBe(200)
    const list = res.json()
    expect(list).toHaveLength(2)
    const md = list.find((b) => b.id === 'md:一梦千醒')
    expect(md.chapters).toHaveLength(2)
    expect(md.chapters[0].title).toBe('第 001 章 雪夜诡棺')
    expect(md.chapters[0].content).toBeUndefined()
    expect(md.progress).toBeNull()
    expect(md.wordCount).toBeGreaterThan(0)
    const pdf = list.find((b) => b.id === 'pdf:成品.pdf')
    expect(pdf.type).toBe('pdf')
  })
})

describe('GET /api/books/:id/chapters/:idx', () => {
  it('返回章节原始 markdown', async () => {
    const { app, h } = await authedApp({ books: BOOKS })
    const res = await app.inject({
      method: 'GET',
      url: `/api/books/${encodeURIComponent('md:一梦千醒')}/chapters/0`,
      headers: h,
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.title).toBe('第 001 章 雪夜诡棺')
    expect(body.content).toContain('陈砚十八岁')
    expect(body.total).toBe(2)
  })

  it('书或章节不存在返回 404', async () => {
    const { app, h } = await authedApp({ books: BOOKS })
    const r1 = await app.inject({ method: 'GET', url: `/api/books/${encodeURIComponent('md:无此书')}/chapters/0`, headers: h })
    expect(r1.statusCode).toBe(404)
    const r2 = await app.inject({ method: 'GET', url: `/api/books/${encodeURIComponent('md:一梦千醒')}/chapters/99`, headers: h })
    expect(r2.statusCode).toBe(404)
  })
})

describe('GET /api/books/:id/file', () => {
  it('以 application/pdf 流式返回 PDF', async () => {
    const { app, h } = await authedApp({ pdfs: ['成品.pdf'] })
    const res = await app.inject({ method: 'GET', url: `/api/books/${encodeURIComponent('pdf:成品.pdf')}/file`, headers: h })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('application/pdf')
    expect(res.body).toContain('%PDF')
  })

  it('对 markdown 书请求 file 返回 404', async () => {
    const { app, h } = await authedApp({ books: BOOKS })
    const res = await app.inject({ method: 'GET', url: `/api/books/${encodeURIComponent('md:一梦千醒')}/file`, headers: h })
    expect(res.statusCode).toBe(404)
  })
})
