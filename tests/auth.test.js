import { describe, it, expect } from 'vitest'
import { makeApp, login, TEST_PASSWORD } from './helpers.js'
import { createRateLimiter } from '../src/auth.js'

describe('登录', () => {
  it('密码正确返回会话 cookie', async () => {
    const { app } = await makeApp()
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password: TEST_PASSWORD } })
    expect(res.statusCode).toBe(200)
    const setCookie = res.headers['set-cookie']
    expect(setCookie).toMatch(/sid=/)
    expect(setCookie).toMatch(/HttpOnly/i)
  })

  it('密码错误返回 401', async () => {
    const { app } = await makeApp()
    const { status } = await login(app, 'wrong')
    expect(status).toBe(401)
  })
})

describe('守卫', () => {
  it('未登录访问 API 返回 401', async () => {
    const { app } = await makeApp()
    const res = await app.inject({ method: 'GET', url: '/api/books' })
    expect(res.statusCode).toBe(401)
  })

  it('携带会话 cookie 可访问', async () => {
    const { app } = await makeApp()
    const { cookie } = await login(app)
    const res = await app.inject({ method: 'GET', url: '/api/books', headers: { cookie } })
    expect(res.statusCode).toBe(200)
  })

  it('健康检查无需登录', async () => {
    const { app } = await makeApp()
    const res = await app.inject({ method: 'GET', url: '/api/health' })
    expect(res.statusCode).toBe(200)
  })
})

describe('限速', () => {
  it('同一 IP 一分钟内超过 5 次后拒绝', () => {
    const allow = createRateLimiter({ windowMs: 60_000, max: 5 })
    const t0 = 1_000_000
    for (let i = 0; i < 5; i++) expect(allow('1.2.3.4', t0 + i)).toBe(true)
    expect(allow('1.2.3.4', t0 + 10)).toBe(false)
    expect(allow('5.6.7.8', t0 + 10)).toBe(true) // 其他 IP 不受影响
    expect(allow('1.2.3.4', t0 + 61_000)).toBe(true) // 窗口滑过后恢复
  })

  it('登录接口接入限速返回 429', async () => {
    const { app } = await makeApp()
    for (let i = 0; i < 5; i++) await login(app, 'wrong')
    const { status } = await login(app, TEST_PASSWORD)
    expect(status).toBe(429)
  })
})
