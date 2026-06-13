import { describe, it, expect } from 'vitest'
import { makeApp, login } from './helpers.js'

const BOOKS = {
  一梦千醒: {
    '第001章_雪夜诡棺.md': '# 第 001 章 雪夜诡棺\n\n陈砚十八岁那年的小年夜，雪下到第三天。阿绛趴在他肩上发着低烧。',
    '第002章_妹妹的咳.md': '# 第 002 章 妹妹的咳\n\n镇南郎中说他活不过两年。',
  },
  另一本: {
    '第001章_开端.md': '# 第 001 章 开端\n\n完全无关的内容，没有那个词。',
  },
}

async function authedApp() {
  const ctx = await makeApp({ books: BOOKS })
  const { cookie } = await login(ctx.app)
  ctx.h = { cookie }
  return ctx
}

describe('GET /api/search', () => {
  it('三字及以上用 FTS 匹配，返回书/章节/摘要', async () => {
    const { app, h } = await authedApp()
    const res = await app.inject({ method: 'GET', url: '/api/search?q=' + encodeURIComponent('小年夜'), headers: h })
    expect(res.statusCode).toBe(200)
    const { results } = res.json()
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ bookId: 'md:一梦千醒', chapterIdx: 0, title: '第 001 章 雪夜诡棺' })
    expect(results[0].excerpt).toContain('小年夜')
  })

  it('两字短词走 LIKE 回退，人名能搜到', async () => {
    const { app, h } = await authedApp()
    const res = await app.inject({ method: 'GET', url: '/api/search?q=' + encodeURIComponent('阿绛'), headers: h })
    const { results } = res.json()
    expect(results).toHaveLength(1)
    expect(results[0].excerpt).toContain('阿绛')
  })

  it('限定单本书搜索', async () => {
    const { app, h } = await authedApp()
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=' + encodeURIComponent('第 001 章') + '&book=' + encodeURIComponent('md:另一本'),
      headers: h,
    })
    const { results } = res.json()
    expect(results.every((r) => r.bookId === 'md:另一本')).toBe(true)
  })

  it('空查询返回空数组', async () => {
    const { app, h } = await authedApp()
    const res = await app.inject({ method: 'GET', url: '/api/search?q=', headers: h })
    expect(res.json().results).toEqual([])
  })
})

describe('GET /api/search — LIKE 摘要省略号边界', () => {
  it('匹配位置在内容末尾时摘要不以省略号结尾', async () => {
    const TAIL_BOOKS = {
      尾部书: {
        '第001章_尾.md': '# 第 001 章 尾\n\n最后出现的是阿绛',
      },
    }
    const ctx = await makeApp({ books: TAIL_BOOKS })
    const { cookie } = await login(ctx.app)
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/search?q=' + encodeURIComponent('阿绛'),
      headers: { cookie },
    })
    expect(res.statusCode).toBe(200)
    const { results } = res.json()
    expect(results.length).toBeGreaterThan(0)
    expect(results[0].excerpt.endsWith('…')).toBe(false)
  })
})
