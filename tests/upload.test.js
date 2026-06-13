import { describe, it, expect } from 'vitest'
import { makeApp, login } from './helpers.js'

async function authedApp(opts) {
  const ctx = await makeApp(opts)
  const { cookie } = await login(ctx.app)
  ctx.h = { cookie }
  return ctx
}

function multipartBody(fields, filename, fileContent) {
  const boundary = '----testboundary'
  let body = ''
  for (const [k, v] of Object.entries(fields)) {
    body += `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
  }
  body += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n${fileContent}\r\n--${boundary}--\r\n`
  return { body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }
}

describe('POST /api/upload', () => {
  it('上传 md 到新书，书架立即可见', async () => {
    const { app, h } = await authedApp()
    const { body, headers } = multipartBody({ book: '新书' }, '第001章_开篇.md', '# 第 001 章 开篇\n\n新书第一章。')
    const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...h, ...headers }, payload: body })
    expect(res.statusCode).toBe(200)
    const books = await app.inject({ method: 'GET', url: '/api/books', headers: h })
    const book = books.json().find((b) => b.id === 'md:新书')
    expect(book.chapters[0].title).toBe('第 001 章 开篇')
  })

  it('上传 pdf 入 pdf 目录', async () => {
    const { app, h } = await authedApp()
    const { body, headers } = multipartBody({}, '成品.pdf', '%PDF-1.4 fake')
    const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...h, ...headers }, payload: body })
    expect(res.statusCode).toBe(200)
    const books = await app.inject({ method: 'GET', url: '/api/books', headers: h })
    expect(books.json().some((b) => b.id === 'pdf:成品.pdf')).toBe(true)
  })

  it('拒绝不支持的扩展名', async () => {
    const { app, h } = await authedApp()
    const { body, headers } = multipartBody({}, 'evil.exe', 'MZ')
    const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...h, ...headers }, payload: body })
    expect(res.statusCode).toBe(400)
  })

  it('md 缺少归属书名返回 400', async () => {
    const { app, h } = await authedApp()
    const { body, headers } = multipartBody({}, '第001章_a.md', '# a\n\nx')
    const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...h, ...headers }, payload: body })
    expect(res.statusCode).toBe(400)
  })

  it('书名包含路径穿越被拒绝', async () => {
    const { app, h } = await authedApp()
    const { body, headers } = multipartBody({ book: '../escape' }, '第001章_a.md', '# a\n\nx')
    const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...h, ...headers }, payload: body })
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/rescan', () => {
  it('返回书的数量', async () => {
    const { app, h } = await authedApp({ books: { 书: { '第001章_a.md': '# a\n\nx' } } })
    const res = await app.inject({ method: 'POST', url: '/api/rescan', headers: h })
    expect(res.json()).toMatchObject({ ok: true, books: 1 })
  })
})
