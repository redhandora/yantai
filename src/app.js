import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerAuth } from './auth.js'
import { booksRoutes } from './routes/books.js'
import { progressRoutes } from './routes/progress.js'
import { searchRoutes } from './routes/search.js'
import { uploadRoutes } from './routes/upload.js'

const WEB_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist')

export async function buildApp({ config, db, library }) {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    // 仅在前置反向代理时设 TRUST_PROXY=1；直连时开启会让限速可被 X-Forwarded-For 伪造绕过
    trustProxy: process.env.TRUST_PROXY === '1',
  })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024, files: 1 } })

  registerAuth(app, { db, password: config.password })

  app.get('/api/health', () => ({ ok: true }))
  booksRoutes(app, { library, db })
  progressRoutes(app, { db, library })
  searchRoutes(app, { db })
  uploadRoutes(app, { library })

  if (fs.existsSync(WEB_DIST)) {
    await app.register(fastifyStatic, { root: WEB_DIST })
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' })
      return reply.sendFile('index.html') // SPA 路由全部回退到首页
    })
  }

  return app
}
