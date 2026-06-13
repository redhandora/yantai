import crypto from 'node:crypto'

export const SESSION_MAX_AGE = 30 * 24 * 3600 // 秒

export function createRateLimiter({ windowMs = 60_000, max = 5 } = {}) {
  const hits = new Map()
  return function allow(ip, now = Date.now()) {
    const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs)
    if (list.length >= max) {
      hits.set(ip, list)
      return false
    }
    list.push(now)
    hits.set(ip, list)
    return true
  }
}

const PUBLIC_API = new Set(['/api/login', '/api/health'])

export function registerAuth(app, { db, password, limiter = createRateLimiter() }) {
  const insertSession = db.prepare('INSERT INTO sessions(token, created_at) VALUES (?, ?)')
  const findSession = db.prepare('SELECT created_at FROM sessions WHERE token = ?')
  const purgeExpired = db.prepare('DELETE FROM sessions WHERE created_at < ?')

  app.post('/api/login', (req, reply) => {
    if (!limiter(req.ip)) return reply.code(429).send({ error: '尝试过于频繁，请稍后再试' })
    const given = crypto.createHash('sha256').update(String(req.body?.password ?? '')).digest()
    const expected = crypto.createHash('sha256').update(password).digest()
    if (!crypto.timingSafeEqual(given, expected)) {
      return reply.code(401).send({ error: '密码错误' })
    }
    const token = crypto.randomBytes(32).toString('hex')
    insertSession.run(token, Date.now())
    purgeExpired.run(Date.now() - SESSION_MAX_AGE * 1000)
    reply.setCookie('sid', token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: SESSION_MAX_AGE })
    return { ok: true }
  })

  app.addHook('onRequest', (req, reply, done) => {
    const url = req.url.split('?')[0]
    if (!url.startsWith('/api/') || PUBLIC_API.has(url)) return done()
    const token = req.cookies?.sid
    const row = token ? findSession.get(token) : null
    if (!row || Date.now() - row.created_at > SESSION_MAX_AGE * 1000) {
      reply.code(401).send({ error: '未登录' })
      return
    }
    done()
  })
}
