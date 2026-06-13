import { describe, it, expect } from 'vitest'
import { makeApp, login } from './helpers.js'

const BOOKS = { 书: { '第001章_a.md': '# 第 001 章 a\n\n正文十个字符的内容。' } }

async function authedApp() {
  const ctx = await makeApp({ books: BOOKS })
  const { cookie } = await login(ctx.app)
  ctx.h = { cookie }
  return ctx
}

describe('进度', () => {
  it('PUT 后 GET 返回同样的进度，并出现在书架里', async () => {
    const { app, h } = await authedApp()
    const put = await app.inject({
      method: 'PUT',
      url: '/api/progress',
      headers: h,
      payload: { bookId: 'md:书', chapter: 0, position: 0.42, percent: 0.21 },
    })
    expect(put.statusCode).toBe(200)
    const get = await app.inject({ method: 'GET', url: `/api/progress/${encodeURIComponent('md:书')}`, headers: h })
    expect(get.json()).toMatchObject({ chapter: 0, position: 0.42, percent: 0.21 })
    const books = await app.inject({ method: 'GET', url: '/api/books', headers: h })
    expect(books.json()[0].progress.percent).toBe(0.21)
  })

  it('缺 bookId 返回 400；无进度返回 null', async () => {
    const { app, h } = await authedApp()
    const bad = await app.inject({ method: 'PUT', url: '/api/progress', headers: h, payload: { chapter: 1 } })
    expect(bad.statusCode).toBe(400)
    const none = await app.inject({ method: 'GET', url: `/api/progress/${encodeURIComponent('md:书')}`, headers: h })
    expect(none.json()).toBeNull()
  })
})

describe('心跳与统计', () => {
  it('心跳累计阅读时长，秒数钳制在 0~120', async () => {
    const { app, h } = await authedApp()
    await app.inject({ method: 'POST', url: '/api/heartbeat', headers: h, payload: { bookId: 'md:书', seconds: 30 } })
    await app.inject({ method: 'POST', url: '/api/heartbeat', headers: h, payload: { bookId: 'md:书', seconds: 9999 } })
    const stats = await app.inject({ method: 'GET', url: '/api/stats', headers: h })
    const s = stats.json()
    expect(s.books[0]).toMatchObject({ id: 'md:书', seconds: 150 }) // 30 + min(9999,120)
    expect(s.totalWordCount).toBeGreaterThan(0)
    expect(s.totalSeconds).toBe(150)
  })
})

describe('阅读设置', () => {
  it('PUT 后 GET 返回保存的设置；初始为空对象', async () => {
    const { app, h } = await authedApp()
    const init = await app.inject({ method: 'GET', url: '/api/settings', headers: h })
    expect(init.json()).toEqual({})
    await app.inject({ method: 'PUT', url: '/api/settings', headers: h, payload: { fontSize: 18, theme: 'dark' } })
    const got = await app.inject({ method: 'GET', url: '/api/settings', headers: h })
    expect(got.json()).toEqual({ fontSize: 18, theme: 'dark' })
  })

  it('设置存储损坏时返回空对象而不是 500', async () => {
    const { app, db, h } = await (async () => {
      const ctx = await makeApp({ books: BOOKS })
      const { cookie } = await login(ctx.app)
      ctx.h = { cookie }
      return ctx
    })()
    db.prepare("INSERT INTO settings(key, value) VALUES ('reader', 'not-json{')").run()
    const res = await app.inject({ method: 'GET', url: '/api/settings', headers: h })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({})
  })

  it('PUT 数组时返回 400', async () => {
    const { app, h } = await authedApp()
    const res = await app.inject({ method: 'PUT', url: '/api/settings', headers: h, payload: [1, 2, 3] })
    expect(res.statusCode).toBe(400)
  })
})

describe('进度 clamp', () => {
  it('PUT percent 999 / position 5 后 GET 返回 percent 1 / position 1', async () => {
    const { app, h } = await authedApp()
    const put = await app.inject({
      method: 'PUT',
      url: '/api/progress',
      headers: h,
      payload: { bookId: 'md:书', chapter: 0, position: 5, percent: 999 },
    })
    expect(put.statusCode).toBe(200)
    const get = await app.inject({ method: 'GET', url: `/api/progress/${encodeURIComponent('md:书')}`, headers: h })
    expect(get.json()).toMatchObject({ percent: 1, position: 1 })
  })
})
