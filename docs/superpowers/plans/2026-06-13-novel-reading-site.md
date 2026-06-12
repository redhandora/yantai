# 「砚台」小说阅读站 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自建轻量小说阅读站：markdown 小说 + PDF 网页阅读，单密码保护，进度跨设备同步、全文搜索、阅读统计、网页上传 + rsync 同步，Docker 部署到 8.140.51.86:8080。

**Architecture:** 单个 Node.js Fastify 进程同时伺服 API 和前端静态资源。书库即文件系统（启动时扫描进内存，指纹变化时重扫并重建 FTS 索引）；SQLite 存会话/进度/统计/搜索索引。前端是 Vite 构建的无框架 SPA（hash 路由），宣纸/墨夜双主题。

**Tech Stack:** Node 22, Fastify 5, better-sqlite3 11 (FTS5 trigram), Vite 6, marked 15, pdfjs-dist 4, vitest 3, Docker。

**Spec:** `docs/superpowers/specs/2026-06-13-novel-reading-site-design.md`

**注意：** 所有 git 提交信息末尾加上 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`（下文提交命令中省略此行）。

## 文件结构总览

```
novel_reading/
├── package.json              # 单一 npm 包（server + 前端构建脚本）
├── src/
│   ├── index.js              # 入口：装配 config/db/library/app 并监听
│   ├── config.js             # 环境变量配置
│   ├── db.js                 # SQLite 打开 + 建表
│   ├── library.js            # 书库扫描/排序/字数/缓存（核心领域逻辑）
│   ├── auth.js               # 登录、会话、守卫钩子、限速
│   ├── search.js             # FTS 索引重建 + 查询（trigram / 短词 LIKE 回退）
│   ├── app.js                # Fastify 应用工厂（注册插件与路由、伺服前端）
│   └── routes/
│       ├── books.js          # 书架/章节/PDF 文件流
│       ├── progress.js       # 进度、心跳、统计、阅读设置
│       ├── search.js         # 搜索路由
│       └── upload.js         # 上传 + 重扫
├── tests/
│   ├── helpers.js            # 测试夹具（临时书库目录、内存 DB、注入登录）
│   ├── library.test.js
│   ├── auth.test.js
│   ├── books.test.js
│   ├── progress.test.js
│   ├── search.test.js
│   └── upload.test.js
├── web/                      # 前端（Vite root）
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── main.js           # hash 路由
│       ├── api.js            # fetch 封装（401 → 登录页）
│       ├── settings.js       # 阅读设置（localStorage + 服务端同步）
│       ├── styles.css        # 宣纸/墨夜设计令牌 + 全部样式
│       └── views/
│           ├── login.js
│           ├── shelf.js      # 书架（含统计）
│           ├── reader.js     # 章节阅读（工具栏/目录/设置/进度/预加载）
│           ├── pdf.js        # PDF 阅读
│           ├── search.js
│           └── upload.js
├── sync.sh                   # 本地 → 服务器 rsync 同步脚本
├── Dockerfile
├── docker-compose.yml
└── docs/deploy.md            # 部署与日常更新文档
```

约定（贯穿全部任务，前后必须一致）：

- 书 ID：markdown 书为 `md:<文件夹名>`（如 `md:一梦千醒`），PDF 为 `pdf:<文件名>`（如 `pdf:三体.pdf`）
- 章节以**数组下标**（0 起）作为 API 与前端的章节标识
- 进度记录字段：`bookId, chapter, position(0~1 章内滚动比例), percent(0~1 全书进度，客户端算好传来), updatedAt`
- PDF 复用同一进度表：`chapter` 存页码，`position` 存 0
- 服务器上书库布局：`library/markdown/<书名>/*.md`（无「正文」层级）、`library/pdf/*.pdf`

---

### Task 1: 项目脚手架与配置

**Files:**
- Create: `package.json`
- Create: `vitest.config.js`
- Create: `src/config.js`
- Test: `tests/config.test.js`

- [ ] **Step 1: 初始化 package.json 并安装依赖**

```bash
cd /Users/handora/Projects/novel_reading
npm init -y
npm pkg set type=module name=yantai-novel-reading version=0.1.0
npm pkg set scripts.test=vitest scripts.dev="node src/index.js" scripts.build="vite build"
npm install fastify @fastify/cookie @fastify/static @fastify/multipart better-sqlite3 marked
npm install -D vitest vite pdfjs-dist
```

预期：`package.json` 含上述依赖，`node_modules/` 生成（已在 .gitignore 中）。

- [ ] **Step 2: 写 vitest 配置**

`vitest.config.js`:

```js
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
  },
})
```

- [ ] **Step 3: 写失败的配置测试**

`tests/config.test.js`:

```js
import { describe, it, expect } from 'vitest'
import { loadConfig } from '../src/config.js'

describe('loadConfig', () => {
  it('缺少 NOVEL_PASSWORD 时报错', () => {
    expect(() => loadConfig({})).toThrow(/NOVEL_PASSWORD/)
  })

  it('读取环境变量并提供默认值', () => {
    const c = loadConfig({ NOVEL_PASSWORD: 'pw' })
    expect(c.port).toBe(8080)
    expect(c.host).toBe('0.0.0.0')
    expect(c.libraryDir).toBe('/opt/novel-reading/library')
    expect(c.dataDir).toBe('/opt/novel-reading/data')
  })

  it('允许覆盖端口与目录', () => {
    const c = loadConfig({ NOVEL_PASSWORD: 'pw', PORT: '9000', LIBRARY_DIR: '/tmp/lib', DATA_DIR: '/tmp/data' })
    expect(c.port).toBe(9000)
    expect(c.libraryDir).toBe('/tmp/lib')
  })
})
```

- [ ] **Step 4: 运行测试确认失败**

Run: `npx vitest run tests/config.test.js`
Expected: FAIL（`loadConfig` 不存在）

- [ ] **Step 5: 实现 config.js**

`src/config.js`:

```js
export function loadConfig(env = process.env) {
  const password = env.NOVEL_PASSWORD
  if (!password) throw new Error('NOVEL_PASSWORD 环境变量未设置')
  return {
    port: Number(env.PORT || 8080),
    host: env.HOST || '0.0.0.0',
    password,
    libraryDir: env.LIBRARY_DIR || '/opt/novel-reading/library',
    dataDir: env.DATA_DIR || '/opt/novel-reading/data',
  }
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `npx vitest run tests/config.test.js`
Expected: PASS（3 个用例）

- [ ] **Step 7: 提交**

```bash
git add package.json package-lock.json vitest.config.js src/config.js tests/config.test.js
git commit -m "feat: 项目脚手架与配置加载"
```

---

### Task 2: 书库扫描（核心领域逻辑）

**Files:**
- Create: `src/library.js`
- Test: `tests/library.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/library.test.js`:

```js
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scanLibrary, createLibrary, countWords } from '../src/library.js'

function makeLibraryDir(books = {}, pdfs = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-'))
  fs.mkdirSync(path.join(dir, 'markdown'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'pdf'), { recursive: true })
  for (const [book, chapters] of Object.entries(books)) {
    const bdir = path.join(dir, 'markdown', book)
    fs.mkdirSync(bdir, { recursive: true })
    for (const [file, content] of Object.entries(chapters)) {
      fs.writeFileSync(path.join(bdir, file), content)
    }
  }
  for (const f of pdfs) fs.writeFileSync(path.join(dir, 'pdf', f), '%PDF-1.4 fake')
  return dir
}

describe('countWords', () => {
  it('数正文字符，忽略标题行和空白', () => {
    expect(countWords('# 第 001 章 测试\n\n你好世界。\n\n第二段')
    ).toBe(8) // 你好世界。(5) + 第二段(3)
  })
})

describe('scanLibrary', () => {
  it('按文件名中的章节号排序，标题取首个 # 标题', () => {
    const dir = makeLibraryDir({
      测试书: {
        '第002章_乙.md': '# 第 002 章 乙\n\n乙的内容',
        '第010章_丙.md': '# 第 010 章 丙\n\n丙的内容',
        '第001章_甲.md': '# 第 001 章 甲\n\n甲的内容',
      },
    })
    const books = scanLibrary(dir)
    expect(books).toHaveLength(1)
    const b = books[0]
    expect(b.id).toBe('md:测试书')
    expect(b.type).toBe('md')
    expect(b.chapters.map((c) => c.title)).toEqual(['第 001 章 甲', '第 002 章 乙', '第 010 章 丙'])
    expect(b.wordCount).toBeGreaterThan(0)
  })

  it('无 # 标题时回退到文件名，无章节号的排在最后', () => {
    const dir = makeLibraryDir({
      测试书: {
        '第001章_甲.md': '# 第 001 章 甲\n\n内容',
        '番外.md': '番外内容没有标题行',
      },
    })
    const [b] = scanLibrary(dir)
    expect(b.chapters.map((c) => c.title)).toEqual(['第 001 章 甲', '番外'])
  })

  it('列出 PDF 书', () => {
    const dir = makeLibraryDir({}, ['成品小说.pdf'])
    const books = scanLibrary(dir)
    expect(books).toHaveLength(1)
    expect(books[0]).toMatchObject({ id: 'pdf:成品小说.pdf', type: 'pdf', title: '成品小说' })
    expect(books[0].size).toBeGreaterThan(0)
  })

  it('library 目录为空时返回空数组', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-empty-'))
    expect(scanLibrary(dir)).toEqual([])
  })
})

describe('createLibrary', () => {
  it('缓存扫描结果，invalidate 后内容变化触发 onChange', () => {
    const dir = makeLibraryDir({ 书: { '第001章_a.md': '# 第 001 章 a\n\n一' } })
    let changes = 0
    const lib = createLibrary(dir, { onChange: () => changes++ })
    lib.books()
    lib.books()
    expect(changes).toBe(1) // 首扫触发一次
    fs.writeFileSync(path.join(dir, 'markdown', '书', '第002章_b.md'), '# 第 002 章 b\n\n二')
    lib.invalidate()
    expect(lib.books()[0].chapters).toHaveLength(2)
    expect(changes).toBe(2)
  })

  it('get 按 id 取书，不存在返回 null', () => {
    const dir = makeLibraryDir({ 书: { '第001章_a.md': '# 第 001 章 a\n\n一' } })
    const lib = createLibrary(dir)
    expect(lib.get('md:书').title).toBe('书')
    expect(lib.get('md:不存在')).toBeNull()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/library.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 library.js**

`src/library.js`:

```js
import fs from 'node:fs'
import path from 'node:path'

const CHAPTER_NUM = /第\s*0*(\d+)\s*章/

export function countWords(text) {
  return text
    .replace(/^#+\s.*$/gm, '') // 去标题行
    .replace(/\s+/g, '')
    .length
}

function scanMarkdownBook(dir, name) {
  const chapters = []
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.md')) continue
    const entry = { file: f, title: f.replace(/\.md$/, ''), wordCount: 0, content: '', error: null, num: null }
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8')
      const m = text.match(/^#\s+(.+)$/m)
      if (m) entry.title = m[1].trim()
      entry.content = text
      entry.wordCount = countWords(text)
    } catch (e) {
      entry.error = e.message
    }
    const num = f.match(CHAPTER_NUM)
    entry.num = num ? Number(num[1]) : null
    chapters.push(entry)
  }
  chapters.sort((a, b) => {
    if (a.num != null && b.num != null) return a.num - b.num
    if (a.num != null) return -1
    if (b.num != null) return 1
    return a.file.localeCompare(b.file, 'zh')
  })
  return {
    id: `md:${name}`,
    type: 'md',
    title: name,
    chapters,
    wordCount: chapters.reduce((s, c) => s + c.wordCount, 0),
  }
}

export function scanLibrary(libraryDir) {
  const books = []
  const mdRoot = path.join(libraryDir, 'markdown')
  if (fs.existsSync(mdRoot)) {
    const dirs = fs
      .readdirSync(mdRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
    for (const d of dirs) books.push(scanMarkdownBook(path.join(mdRoot, d.name), d.name))
  }
  const pdfRoot = path.join(libraryDir, 'pdf')
  if (fs.existsSync(pdfRoot)) {
    for (const f of fs.readdirSync(pdfRoot).sort()) {
      if (!/\.pdf$/i.test(f)) continue
      books.push({
        id: `pdf:${f}`,
        type: 'pdf',
        title: f.replace(/\.pdf$/i, ''),
        file: f,
        size: fs.statSync(path.join(pdfRoot, f)).size,
      })
    }
  }
  return books
}

function fingerprint(libraryDir) {
  // 文件清单 + mtime + size 的指纹，用于检测书库变化
  const parts = []
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, d.name)
      if (d.isDirectory()) walk(p)
      else {
        const st = fs.statSync(p)
        parts.push(`${p}:${st.mtimeMs}:${st.size}`)
      }
    }
  }
  walk(path.join(libraryDir, 'markdown'))
  walk(path.join(libraryDir, 'pdf'))
  return parts.join('|')
}

export function createLibrary(libraryDir, { ttlMs = 60_000, onChange = () => {} } = {}) {
  let cache = null
  let scannedAt = 0
  let lastFp = null

  function refresh() {
    const fp = fingerprint(libraryDir)
    if (fp !== lastFp) {
      cache = scanLibrary(libraryDir)
      lastFp = fp
      onChange(cache)
    }
    scannedAt = Date.now()
  }

  return {
    dir: libraryDir,
    books() {
      if (!cache || Date.now() - scannedAt > ttlMs) refresh()
      return cache
    },
    invalidate() {
      scannedAt = 0
    },
    get(id) {
      return this.books().find((b) => b.id === id) ?? null
    },
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/library.test.js`
Expected: PASS（7 个用例）

- [ ] **Step 5: 提交**

```bash
git add src/library.js tests/library.test.js
git commit -m "feat: 书库扫描——章节排序、标题提取、字数统计、变更指纹"
```

---

### Task 3: SQLite 数据层

**Files:**
- Create: `src/db.js`
- Test: `tests/db.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/db.test.js`:

```js
import { describe, it, expect } from 'vitest'
import { openDb } from '../src/db.js'

describe('openDb', () => {
  it('建出所需的表', () => {
    const db = openDb(':memory:')
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name")
      .all()
      .map((r) => r.name)
    for (const t of ['sessions', 'progress', 'reading_time', 'settings']) {
      expect(tables).toContain(t)
    }
    // FTS5 虚拟表可写入可查询
    db.prepare("INSERT INTO chapters_fts(book_id, chapter_idx, title, content) VALUES ('md:书', 0, '第一章', '雪下到第三天')").run()
    const hit = db.prepare("SELECT * FROM chapters_fts WHERE chapters_fts MATCH '\"第三天\"'").all()
    expect(hit).toHaveLength(1)
  })

  it('重复打开同一文件不报错（建表幂等）', () => {
    const db = openDb(':memory:')
    expect(() => db.exec('SELECT 1')).not.toThrow()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/db.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 db.js**

`src/db.js`:

```js
import Database from 'better-sqlite3'

export function openDb(file) {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS progress(
      book_id TEXT PRIMARY KEY,
      chapter INTEGER NOT NULL DEFAULT 0,
      position REAL NOT NULL DEFAULT 0,
      percent REAL NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reading_time(
      book_id TEXT PRIMARY KEY,
      seconds INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS settings(
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS chapters_fts USING fts5(
      book_id UNINDEXED,
      chapter_idx UNINDEXED,
      title,
      content,
      tokenize='trigram'
    );
  `)
  return db
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/db.test.js`
Expected: PASS（2 个用例）

- [ ] **Step 5: 提交**

```bash
git add src/db.js tests/db.test.js
git commit -m "feat: SQLite 数据层——会话/进度/时长/设置/FTS5"
```

---

### Task 4: 鉴权（登录、会话、守卫、限速）

**Files:**
- Create: `src/auth.js`
- Create: `src/app.js`（最小版本，本任务只挂鉴权和健康检查；后续任务逐步注册路由）
- Create: `tests/helpers.js`
- Test: `tests/auth.test.js`

- [ ] **Step 1: 写测试夹具 helpers.js**

`tests/helpers.js`:

```js
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDb } from '../src/db.js'
import { createLibrary } from '../src/library.js'
import { rebuildIndex } from '../src/search.js'
import { buildApp } from '../src/app.js'

export function makeLibraryDir(books = {}, pdfs = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-'))
  fs.mkdirSync(path.join(dir, 'markdown'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'pdf'), { recursive: true })
  for (const [book, chapters] of Object.entries(books)) {
    const bdir = path.join(dir, 'markdown', book)
    fs.mkdirSync(bdir, { recursive: true })
    for (const [file, content] of Object.entries(chapters)) {
      fs.writeFileSync(path.join(bdir, file), content)
    }
  }
  for (const f of pdfs) fs.writeFileSync(path.join(dir, 'pdf', f), '%PDF-1.4 fake pdf bytes')
  return dir
}

export const TEST_PASSWORD = 'test-pass'

export async function makeApp({ books = {}, pdfs = [] } = {}) {
  const libraryDir = makeLibraryDir(books, pdfs)
  const db = openDb(':memory:')
  const library = createLibrary(libraryDir, { onChange: (b) => rebuildIndex(db, b) })
  library.books()
  const app = await buildApp({ config: { password: TEST_PASSWORD }, db, library })
  return { app, db, library, libraryDir }
}

export async function login(app, password = TEST_PASSWORD) {
  const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password } })
  return { status: res.statusCode, cookie: res.headers['set-cookie'] }
}
```

注意：`rebuildIndex` 在 Task 7 才实现。为了让本任务可运行，先创建占位实现（这是真实的最小实现，不是 TODO）：

`src/search.js`（本任务的最小版本，Task 7 会扩充查询函数）:

```js
export function rebuildIndex(db, books) {
  const clear = db.prepare('DELETE FROM chapters_fts')
  const ins = db.prepare('INSERT INTO chapters_fts(book_id, chapter_idx, title, content) VALUES (?, ?, ?, ?)')
  const tx = db.transaction(() => {
    clear.run()
    for (const b of books) {
      if (b.type !== 'md') continue
      b.chapters.forEach((c, i) => {
        if (!c.error) ins.run(b.id, i, c.title, c.content)
      })
    }
  })
  tx()
}
```

- [ ] **Step 2: 写失败的鉴权测试**

`tests/auth.test.js`:

```js
import { describe, it, expect } from 'vitest'
import { makeApp, login, TEST_PASSWORD } from './helpers.js'
import { createRateLimiter } from '../src/auth.js'

describe('登录', () => {
  it('密码正确返回会话 cookie', async () => {
    const { app } = await makeApp()
    const { status, cookie } = await login(app)
    expect(status).toBe(200)
    expect(cookie).toMatch(/sid=/)
    expect(cookie).toMatch(/HttpOnly/i)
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
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/auth.test.js`
Expected: FAIL（`src/auth.js`、`src/app.js` 不存在）

- [ ] **Step 4: 实现 auth.js**

`src/auth.js`:

```js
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

  app.post('/api/login', (req, reply) => {
    if (!limiter(req.ip)) return reply.code(429).send({ error: '尝试过于频繁，请稍后再试' })
    const given = crypto.createHash('sha256').update(String(req.body?.password ?? '')).digest()
    const expected = crypto.createHash('sha256').update(password).digest()
    if (!crypto.timingSafeEqual(given, expected)) {
      return reply.code(401).send({ error: '密码错误' })
    }
    const token = crypto.randomBytes(32).toString('hex')
    insertSession.run(token, Date.now())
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
```

- [ ] **Step 5: 实现 app.js（最小版本）**

`src/app.js`:

```js
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerAuth } from './auth.js'

const WEB_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist')

export async function buildApp({ config, db, library }) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024, files: 1 } })

  registerAuth(app, { db, password: config.password })

  app.get('/api/health', () => ({ ok: true }))
  app.get('/api/books', () => library.books().map((b) => ({ id: b.id, title: b.title }))) // Task 5 会替换为完整实现

  if (fs.existsSync(WEB_DIST)) {
    await app.register(fastifyStatic, { root: WEB_DIST })
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' })
      return reply.sendFile('index.html') // SPA 路由全部回退到首页
    })
  }

  return app
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `npx vitest run tests/auth.test.js`
Expected: PASS（7 个用例）

- [ ] **Step 7: 全量回归并提交**

Run: `npx vitest run`
Expected: 全部 PASS

```bash
git add src/auth.js src/app.js src/search.js tests/helpers.js tests/auth.test.js
git commit -m "feat: 单密码登录、cookie 会话、API 守卫与登录限速"
```

---

### Task 5: 书籍 API

**Files:**
- Create: `src/routes/books.js`
- Modify: `src/app.js`（注册 booksRoutes，删除 Task 4 的临时 /api/books）
- Test: `tests/books.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/books.test.js`:

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/books.test.js`
Expected: FAIL（content 字段泄露/路由缺失等）

- [ ] **Step 3: 实现 routes/books.js**

`src/routes/books.js`:

```js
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
    reply.type('application/pdf')
    return reply.send(fs.createReadStream(path.join(library.dir, 'pdf', b.file)))
  })
}
```

- [ ] **Step 4: 在 app.js 注册并删除临时路由**

`src/app.js` 顶部加 import，并替换临时 `/api/books`：

```js
import { booksRoutes } from './routes/books.js'
```

把 Task 4 写的这一行删掉：

```js
  app.get('/api/books', () => library.books().map((b) => ({ id: b.id, title: b.title }))) // Task 5 会替换为完整实现
```

在 `app.get('/api/health', ...)` 之后改为：

```js
  booksRoutes(app, { library, db })
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run`
Expected: 全部 PASS（含此前任务的回归）

- [ ] **Step 6: 提交**

```bash
git add src/routes/books.js src/app.js tests/books.test.js
git commit -m "feat: 书架/章节/PDF 文件流 API"
```

---

### Task 6: 进度、心跳、统计、阅读设置 API

**Files:**
- Create: `src/routes/progress.js`
- Modify: `src/app.js`（注册 progressRoutes）
- Test: `tests/progress.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/progress.test.js`:

```js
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
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/progress.test.js`
Expected: FAIL（路由不存在 404）

- [ ] **Step 3: 实现 routes/progress.js**

`src/routes/progress.js`:

```js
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

  app.get('/api/progress/:bookId', (req) => {
    const r = getProgress.get(req.params.bookId)
    return r ? { chapter: r.chapter, position: r.position, percent: r.percent, updatedAt: r.updated_at } : null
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
```

- [ ] **Step 4: 在 app.js 注册**

`src/app.js`：

```js
import { progressRoutes } from './routes/progress.js'
```

在 `booksRoutes(app, { library, db })` 之后加：

```js
  progressRoutes(app, { db, library })
```

- [ ] **Step 5: 运行全量测试确认通过**

Run: `npx vitest run`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add src/routes/progress.js src/app.js tests/progress.test.js
git commit -m "feat: 阅读进度、心跳时长、统计与阅读设置 API"
```

---

### Task 7: 全文搜索

**Files:**
- Modify: `src/search.js`（增加 searchChapters；rebuildIndex 已在 Task 4 落地）
- Create: `src/routes/search.js`
- Modify: `src/app.js`（注册 searchRoutes）
- Test: `tests/search.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/search.test.js`:

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/search.test.js`
Expected: FAIL（路由不存在）

- [ ] **Step 3: 在 search.js 增加查询函数**

`src/search.js` 末尾追加：

```js
export function searchChapters(db, q, bookId = null) {
  q = String(q ?? '').trim()
  if (!q) return []
  if ([...q].length >= 3) {
    // trigram 分词要求查询至少 3 个字符
    const match = `"${q.replaceAll('"', '""')}"`
    const sql = `
      SELECT book_id, chapter_idx, title,
             snippet(chapters_fts, 3, '', '', '…', 16) AS excerpt
      FROM chapters_fts
      WHERE chapters_fts MATCH ? ${bookId ? 'AND book_id = ?' : ''}
      LIMIT 100
    `
    const rows = bookId ? db.prepare(sql).all(match, bookId) : db.prepare(sql).all(match)
    return rows.map((r) => ({
      bookId: r.book_id,
      chapterIdx: r.chapter_idx,
      title: r.title,
      excerpt: r.excerpt.replace(/\s+/g, ' '),
    }))
  }
  // 一两个字（如人名）回退到 LIKE 子串扫描
  const like = `%${q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
  const sql = `
    SELECT book_id, chapter_idx, title, content
    FROM chapters_fts
    WHERE content LIKE ? ESCAPE '\\' ${bookId ? 'AND book_id = ?' : ''}
    LIMIT 100
  `
  const rows = bookId ? db.prepare(sql).all(like, bookId) : db.prepare(sql).all(like)
  return rows.map((r) => {
    const i = r.content.indexOf(q)
    const from = Math.max(0, i - 18)
    const excerpt =
      (from > 0 ? '…' : '') +
      r.content.slice(from, i + q.length + 18).replace(/\s+/g, ' ') +
      '…'
    return { bookId: r.book_id, chapterIdx: r.chapter_idx, title: r.title, excerpt }
  })
}
```

- [ ] **Step 4: 实现 routes/search.js 并注册**

`src/routes/search.js`:

```js
import { searchChapters } from '../search.js'

export function searchRoutes(app, { db }) {
  app.get('/api/search', (req) => {
    const { q = '', book = '' } = req.query
    return { results: searchChapters(db, q, book || null) }
  })
}
```

`src/app.js`：

```js
import { searchRoutes } from './routes/search.js'
```

在 `progressRoutes(...)` 之后加：

```js
  searchRoutes(app, { db })
```

- [ ] **Step 5: 运行全量测试确认通过**

Run: `npx vitest run`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add src/search.js src/routes/search.js src/app.js tests/search.test.js
git commit -m "feat: 全文搜索——FTS5 trigram + 短词 LIKE 回退"
```

---

### Task 8: 上传与重扫 API + 服务入口

**Files:**
- Create: `src/routes/upload.js`
- Create: `src/index.js`
- Modify: `src/app.js`（注册 uploadRoutes）
- Test: `tests/upload.test.js`

- [ ] **Step 1: 写失败的测试**

`tests/upload.test.js`:

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/upload.test.js`
Expected: FAIL（路由不存在）

- [ ] **Step 3: 实现 routes/upload.js**

`src/routes/upload.js`:

```js
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

function safeName(name) {
  // 仅允许单层文件/目录名：禁止路径分隔符、.. 与隐藏名
  const base = path.basename(String(name ?? ''))
  if (!base || base !== String(name) || base.startsWith('.')) return null
  return base
}

export function uploadRoutes(app, { library }) {
  app.post('/api/upload', async (req, reply) => {
    const part = await req.file()
    if (!part) return reply.code(400).send({ error: '没有文件' })
    const filename = safeName(part.filename)
    if (!filename) return reply.code(400).send({ error: '文件名不合法' })

    let destDir
    if (/\.md$/i.test(filename)) {
      const book = safeName(part.fields.book?.value)
      if (!book) return reply.code(400).send({ error: '上传 md 需指定合法的归属书名' })
      destDir = path.join(library.dir, 'markdown', book)
    } else if (/\.pdf$/i.test(filename)) {
      destDir = path.join(library.dir, 'pdf')
    } else {
      return reply.code(400).send({ error: '只支持 .md 和 .pdf 文件' })
    }

    fs.mkdirSync(destDir, { recursive: true })
    const destFile = path.join(destDir, filename)
    await pipeline(part.file, fs.createWriteStream(destFile))
    if (part.file.truncated) {
      fs.unlinkSync(destFile)
      return reply.code(413).send({ error: '文件超过 100MB 限制' })
    }

    library.invalidate()
    library.books() // 立即重扫（指纹变化会触发索引重建）
    return { ok: true, file: filename }
  })

  app.post('/api/rescan', () => {
    library.invalidate()
    return { ok: true, books: library.books().length }
  })
}
```

- [ ] **Step 4: 在 app.js 注册**

`src/app.js`：

```js
import { uploadRoutes } from './routes/upload.js'
```

在 `searchRoutes(...)` 之后加：

```js
  uploadRoutes(app, { library })
```

- [ ] **Step 5: 实现服务入口 index.js**

`src/index.js`:

```js
import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from './config.js'
import { openDb } from './db.js'
import { createLibrary } from './library.js'
import { rebuildIndex } from './search.js'
import { buildApp } from './app.js'

const config = loadConfig()
fs.mkdirSync(config.dataDir, { recursive: true })
fs.mkdirSync(path.join(config.libraryDir, 'markdown'), { recursive: true })
fs.mkdirSync(path.join(config.libraryDir, 'pdf'), { recursive: true })

const db = openDb(path.join(config.dataDir, 'novel.db'))
const library = createLibrary(config.libraryDir, { onChange: (books) => rebuildIndex(db, books) })
library.books() // 启动即扫描并建索引

const app = await buildApp({ config, db, library })
await app.listen({ port: config.port, host: config.host })
```

- [ ] **Step 6: 运行全量测试 + 手动冒烟**

Run: `npx vitest run`
Expected: 全部 PASS

冒烟（验证入口能跑起来）：

```bash
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/novel-lib DATA_DIR=/tmp/novel-data PORT=8787 node src/index.js &
sleep 1
curl -s localhost:8787/api/health   # 期望 {"ok":true}
curl -s localhost:8787/api/books    # 期望 {"error":"未登录"}
kill %1
```

- [ ] **Step 7: 提交**

```bash
git add src/routes/upload.js src/index.js src/app.js tests/upload.test.js
git commit -m "feat: 网页上传、重扫接口与服务入口"
```

---

### Task 9: 前端脚手架（Vite、路由、API 客户端、设计令牌、登录页）

后端 API 已齐。从本任务起是前端，视觉规范以 spec 中「宣纸 · 纸质书」+「墨夜」为准，全部设计令牌集中在 `styles.css`。前端无自动化测试，验证方式为 `npm run build` 通过 + 浏览器手动冒烟。

**Files:**
- Create: `web/index.html`
- Create: `web/vite.config.js`
- Create: `web/src/main.js`
- Create: `web/src/api.js`
- Create: `web/src/settings.js`
- Create: `web/src/styles.css`
- Create: `web/src/views/login.js`
- Modify: `package.json`（build 脚本指向 web）

- [ ] **Step 1: Vite 配置与 HTML 壳**

`web/vite.config.js`:

```js
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'web',
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    proxy: { '/api': 'http://localhost:8787' },
  },
})
```

`package.json` 脚本更新：

```bash
npm pkg set scripts.build="vite build --config web/vite.config.js" scripts.web="vite --config web/vite.config.js"
```

`web/index.html`:

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>砚台</title>
  <script type="module" src="/src/main.js"></script>
</head>
<body>
  <div id="app"></div>
</body>
</html>
```

- [ ] **Step 2: 设计令牌与基础样式**

`web/src/styles.css`（宣纸为默认主题，`data-theme="dark"` 为墨夜；后续任务的视图样式都追加到此文件）：

```css
/* ===== 设计令牌：宣纸（默认）与墨夜 ===== */
:root {
  --bg: #f5efe0;            /* 宣纸底色 */
  --bg-raised: #faf6ea;     /* 卡片/面板 */
  --ink: #3a3226;           /* 正文墨色 */
  --ink-dim: #9a8c70;       /* 次要文字 */
  --ink-faint: #c9bda4;     /* 分隔线/装饰 */
  --accent: #c0392b;        /* 朱砂 */
  --shadow: 0 2px 12px rgba(58, 50, 38, 0.08);
  --font-serif: 'Songti SC', 'Noto Serif SC', 'SimSun', serif;
  --font-sans: 'PingFang SC', 'Helvetica Neue', sans-serif;
  --font-kai: 'Kaiti SC', 'KaiTi', serif;
  /* 阅读设置变量（settings.js 动态覆盖） */
  --reader-font-size: 17px;
  --reader-line-height: 2.05;
  --reader-font: var(--font-serif);
}
[data-theme='dark'] {
  --bg: #16181d;
  --bg-raised: #1e2128;
  --ink: #c8c2b6;
  --ink-dim: #6b675e;
  --ink-faint: #3a3d45;
  --accent: #e8b04b; /* 琥珀 */
  --shadow: 0 2px 12px rgba(0, 0, 0, 0.4);
}

* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-serif);
  transition: background 0.3s, color 0.3s;
}
a { color: inherit; text-decoration: none; }
button {
  font-family: inherit;
  cursor: pointer;
  border: 1px solid var(--ink-faint);
  background: var(--bg-raised);
  color: var(--ink);
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 14px;
}
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
[data-theme='dark'] button.primary { color: #16181d; }
input, select {
  font-family: inherit;
  background: var(--bg-raised);
  color: var(--ink);
  border: 1px solid var(--ink-faint);
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 15px;
}

/* ===== 登录页 ===== */
.login-wrap {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 24px;
  padding: 24px;
}
.login-brand {
  font-size: 42px;
  letter-spacing: 0.4em;
  text-indent: 0.4em; /* 视觉居中补偿 */
  color: var(--ink);
}
.login-brand::after {
  content: '';
  display: block;
  width: 36px;
  height: 2px;
  background: var(--accent);
  margin: 14px auto 0;
  opacity: 0.6;
}
.login-form { display: flex; gap: 8px; }
.login-error { color: var(--accent); font-size: 14px; min-height: 1.2em; }
```

- [ ] **Step 3: API 客户端与设置模块**

`web/src/api.js`:

```js
let onUnauthorized = () => {}
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

export async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401) {
    onUnauthorized()
    throw new Error('未登录')
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || `请求失败 (${res.status})`)
  }
  return res.json()
}
```

`web/src/settings.js`:

```js
import { api } from './api.js'

const KEY = 'yantai-settings'
const DEFAULTS = { fontSize: 17, lineHeight: 2.05, font: 'serif', theme: 'paper' }
const FONTS = { serif: 'var(--font-serif)', sans: 'var(--font-sans)', kai: 'var(--font-kai)' }

export function getSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function applySettings(s = getSettings()) {
  const root = document.documentElement
  root.dataset.theme = s.theme === 'dark' ? 'dark' : ''
  root.style.setProperty('--reader-font-size', `${s.fontSize}px`)
  root.style.setProperty('--reader-line-height', s.lineHeight)
  root.style.setProperty('--reader-font', FONTS[s.font] ?? FONTS.serif)
}

export function saveSettings(patch) {
  const s = { ...getSettings(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(s))
  applySettings(s)
  api('/api/settings', { method: 'PUT', body: s }).catch(() => {}) // 服务端同步尽力而为
  return s
}

export async function pullServerSettings() {
  try {
    const remote = await api('/api/settings')
    if (remote && Object.keys(remote).length) {
      localStorage.setItem(KEY, JSON.stringify({ ...getSettings(), ...remote }))
    }
  } catch {
    /* 未登录或网络失败时用本地设置 */
  }
  applySettings()
}
```

- [ ] **Step 4: 路由与登录页**

`web/src/main.js`:

```js
import './styles.css'
import { setUnauthorizedHandler } from './api.js'
import { applySettings, pullServerSettings } from './settings.js'
import { renderLogin } from './views/login.js'
import { renderShelf } from './views/shelf.js'
import { renderReader } from './views/reader.js'
import { renderPdf } from './views/pdf.js'
import { renderSearch } from './views/search.js'
import { renderUpload } from './views/upload.js'

const routes = [
  [/^(#\/?)?$/, renderShelf],
  [/^#\/read\/([^/]+)\/(\d+)$/, renderReader],
  [/^#\/pdf\/(.+)$/, renderPdf],
  [/^#\/search$/, renderSearch],
  [/^#\/upload$/, renderUpload],
]

const root = document.getElementById('app')

async function route() {
  const hash = location.hash
  for (const [re, fn] of routes) {
    const m = hash.match(re)
    if (m) {
      try {
        await fn(root, ...m.slice(1, 3).filter((x) => x !== undefined).map(decodeURIComponent))
      } catch (e) {
        if (e.message !== '未登录') root.innerHTML = `<div class="login-wrap"><p>${e.message}</p></div>`
      }
      return
    }
  }
  location.hash = '#/'
}

setUnauthorizedHandler(() => renderLogin(root, route))
window.addEventListener('hashchange', route)
applySettings()
pullServerSettings()
route()
```

注意：Task 9 只创建 `views/login.js`，其余四个 view 先各创建一个占位文件（真实可运行，显示"建设中"），后续任务逐个替换：

`web/src/views/shelf.js`、`web/src/views/reader.js`、`web/src/views/pdf.js`、`web/src/views/search.js`、`web/src/views/upload.js` 暂用同一模板（导出名分别为 renderShelf/renderReader/renderPdf/renderSearch/renderUpload）：

```js
export async function renderShelf(root) {
  root.innerHTML = '<div class="login-wrap"><p>建设中</p></div>'
}
```

`web/src/views/login.js`:

```js
export function renderLogin(root, onSuccess) {
  root.innerHTML = `
    <div class="login-wrap">
      <div class="login-brand">砚台</div>
      <form class="login-form" id="login-form">
        <input type="password" id="login-pw" placeholder="密码" autocomplete="current-password" autofocus />
        <button type="submit" class="primary">进入</button>
      </form>
      <div class="login-error" id="login-error"></div>
    </div>
  `
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const err = document.getElementById('login-error')
    err.textContent = ''
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: document.getElementById('login-pw').value }),
    })
    if (res.ok) onSuccess()
    else err.textContent = (await res.json().catch(() => ({}))).error || '登录失败'
  })
}
```

- [ ] **Step 5: 构建验证 + 手动冒烟**

```bash
npm run build
```

Expected: 构建成功，产出 `web/dist/`。

冒烟：

```bash
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/novel-lib DATA_DIR=/tmp/novel-data PORT=8787 node src/index.js &
sleep 1
curl -s localhost:8787/ | grep -o '<title>砚台</title>'   # SPA 壳由 Fastify 伺服
kill %1
```

浏览器验证（执行者用 `npm run web` + 另开后端，或直接访问 8787）：打开页面 → 看到「砚台」登录页（宣纸底、朱砂分隔线）→ 输错密码显示「密码错误」→ 输对进入「建设中」。

- [ ] **Step 6: 提交**

```bash
git add web/ package.json
git commit -m "feat: 前端脚手架——路由、API 客户端、宣纸/墨夜设计令牌、登录页"
```

---

### Task 10: 书架页（含统计）

**Files:**
- Modify: `web/src/views/shelf.js`（替换占位）
- Modify: `web/src/styles.css`（追加书架样式）

- [ ] **Step 1: 实现书架视图**

`web/src/views/shelf.js`（整文件替换）:

```js
import { api } from '../api.js'

function fmtDuration(seconds) {
  if (seconds < 60) return '不足一分钟'
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h ? `${h} 小时 ${m} 分` : `${m} 分钟`
}

function fmtWords(n) {
  return n >= 10000 ? `${(n / 10000).toFixed(1)} 万字` : `${n} 字`
}

function continueHref(book) {
  const id = encodeURIComponent(book.id)
  if (book.type === 'pdf') return `#/pdf/${id}`
  return `#/read/${id}/${book.progress?.chapter ?? 0}`
}

export async function renderShelf(root) {
  const [books, stats] = await Promise.all([api('/api/books'), api('/api/stats')])
  const time = Object.fromEntries(stats.books.map((b) => [b.id, b.seconds]))

  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand">砚台</h1>
        <nav class="shelf-nav">
          <a href="#/search">搜索</a>
          <a href="#/upload">上传</a>
        </nav>
      </header>
      <p class="shelf-total">${books.length} 本 · 共 ${fmtWords(stats.totalWordCount)} · 已读 ${fmtDuration(stats.totalSeconds)}</p>
      <div class="shelf-grid">
        ${books
          .map((b) => {
            const pct = Math.round((b.progress?.percent ?? 0) * 100)
            const meta =
              b.type === 'pdf'
                ? 'PDF'
                : `${b.chapters.length} 章 · ${fmtWords(b.wordCount)}`
            const readMeta = time[b.id] ? ` · 已读 ${fmtDuration(time[b.id])}` : ''
            return `
              <a class="book-card" href="${continueHref(b)}">
                <div class="book-cover" data-type="${b.type}"><span>${b.title}</span></div>
                <div class="book-meta">${meta}${readMeta}</div>
                <div class="book-progress"><i style="width:${pct}%"></i></div>
                <div class="book-pct">${pct ? `读至 ${pct}%` : '未开始'}</div>
              </a>
            `
          })
          .join('')}
      </div>
      ${books.length === 0 ? '<p class="shelf-empty">书架还是空的——用「上传」添加，或在本地跑 ./sync.sh 同步你的小说。</p>' : ''}
    </div>
  `
}
```

- [ ] **Step 2: 追加书架样式**

`web/src/styles.css` 末尾追加：

```css
/* ===== 书架 ===== */
.shelf { max-width: 960px; margin: 0 auto; padding: 28px 20px 60px; }
.shelf-head { display: flex; align-items: baseline; justify-content: space-between; }
.shelf-brand { font-size: 26px; letter-spacing: 0.3em; margin: 0; font-weight: 600; }
.shelf-nav { display: flex; gap: 18px; font-size: 15px; color: var(--ink-dim); }
.shelf-nav a:hover { color: var(--accent); }
.shelf-total { color: var(--ink-dim); font-size: 13px; margin: 10px 0 26px; }
.shelf-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 22px;
}
.book-card { display: block; }
.book-cover {
  aspect-ratio: 3 / 4;
  background: var(--bg-raised);
  border: 1px solid var(--ink-faint);
  border-radius: 4px;
  box-shadow: var(--shadow);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px 14px;
  position: relative;
}
.book-cover::before {
  /* 书脊线 */
  content: '';
  position: absolute;
  left: 9px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ink-faint);
}
.book-cover span {
  writing-mode: vertical-rl; /* 竖排书名，纸书气质 */
  font-size: 19px;
  letter-spacing: 0.25em;
  max-height: 100%;
  overflow: hidden;
}
.book-cover[data-type='pdf']::after {
  content: 'PDF';
  position: absolute;
  right: 8px;
  bottom: 6px;
  font-size: 10px;
  color: var(--ink-dim);
  letter-spacing: 0.1em;
}
.book-card:hover .book-cover { border-color: var(--accent); }
.book-meta { font-size: 12px; color: var(--ink-dim); margin-top: 10px; }
.book-progress {
  height: 2px;
  background: var(--ink-faint);
  border-radius: 1px;
  margin-top: 8px;
  overflow: hidden;
}
.book-progress i { display: block; height: 100%; background: var(--accent); }
.book-pct { font-size: 12px; color: var(--ink-dim); margin-top: 6px; }
.shelf-empty { color: var(--ink-dim); text-align: center; margin-top: 60px; }
```

- [ ] **Step 3: 构建 + 手动验证**

```bash
npm run build
```

Expected: 构建成功。

手动验证：起后端（同 Task 9 冒烟方式，但先在 `/tmp/novel-lib/markdown/测试书/` 放两个章节 md 文件），登录后书架显示竖排书名卡片、章节数、字数、进度条；空书架时显示引导文案。

- [ ] **Step 4: 提交**

```bash
git add web/src/views/shelf.js web/src/styles.css
git commit -m "feat: 书架页——竖排封面卡片、进度、统计"
```

---

### Task 11: 章节阅读页（核心体验）

**Files:**
- Modify: `web/src/views/reader.js`（替换占位）
- Modify: `web/src/styles.css`（追加阅读页样式）

功能清单：宣纸排版正文（marked 渲染）、点正文中部唤出/隐藏工具栏、目录抽屉、设置面板（字号/行距/字体/主题）、上一章/下一章 + 预加载、滚动进度上报（5 秒节流）、打开时恢复进度、30 秒心跳。

- [ ] **Step 1: 实现阅读视图**

`web/src/views/reader.js`（整文件替换）:

```js
import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, saveSettings } from '../settings.js'

const chapterCache = new Map() // `${bookId}:${idx}` -> chapter data

async function fetchChapter(bookId, idx) {
  const key = `${bookId}:${idx}`
  if (!chapterCache.has(key)) {
    chapterCache.set(key, await api(`/api/books/${encodeURIComponent(bookId)}/chapters/${idx}`))
  }
  return chapterCache.get(key)
}

export async function renderReader(root, bookId, idxStr) {
  const idx = Number(idxStr)
  const book = await api(`/api/books/${encodeURIComponent(bookId)}`)
  let chapter
  try {
    chapter = await fetchChapter(bookId, idx)
  } catch (e) {
    root.innerHTML = `<div class="login-wrap"><p>${e.message}</p><a href="#/">回书架</a></div>`
    return
  }

  const s = getSettings()
  root.innerHTML = `
    <div class="reader">
      <header class="reader-bar reader-bar-top" hidden>
        <a href="#/" class="reader-back">书架</a>
        <span class="reader-bar-title">${book.title}</span>
        <span>
          <button id="btn-toc">目录</button>
          <button id="btn-settings">设置</button>
        </span>
      </header>

      <article class="reader-page">
        <div class="reader-book-label">${book.title}</div>
        <h1 class="reader-title">${chapter.title}</h1>
        <div class="reader-rule"></div>
        <div class="reader-content" id="reader-content">${marked.parse(chapter.content.replace(/^#\s.+$/m, ''))}</div>
        <nav class="reader-foot">
          ${idx > 0 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx - 1}">上一章</a>` : '<span></span>'}
          <span class="reader-foot-pos">${idx + 1} / ${chapter.total}</span>
          ${idx < chapter.total - 1 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx + 1}">下一章</a>` : '<span></span>'}
        </nav>
      </article>

      <aside class="reader-toc" id="toc" hidden>
        <h3>目录</h3>
        <ol>
          ${book.chapters
            .map((c, i) => `<li><a href="#/read/${encodeURIComponent(bookId)}/${i}" class="${i === idx ? 'current' : ''} ${c.error ? 'broken' : ''}">${c.title}${c.error ? '（读取失败）' : ''}</a></li>`)
            .join('')}
        </ol>
      </aside>

      <aside class="reader-settings" id="settings-panel" hidden>
        <div class="set-row"><span>字号</span>
          <span><button data-set="fontSize" data-delta="-1">小</button><b id="v-fontsize">${s.fontSize}</b><button data-set="fontSize" data-delta="1">大</button></span>
        </div>
        <div class="set-row"><span>行距</span>
          <span><button data-set="lineHeight" data-delta="-0.15">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.15">松</button></span>
        </div>
        <div class="set-row"><span>字体</span>
          <span>
            <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
            <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
            <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button>
          </span>
        </div>
        <div class="set-row"><span>主题</span>
          <span>
            <button data-theme-pick="paper" class="${s.theme !== 'dark' ? 'on' : ''}">宣纸</button>
            <button data-theme-pick="dark" class="${s.theme === 'dark' ? 'on' : ''}">墨夜</button>
          </span>
        </div>
      </aside>
      <div class="reader-mask" id="reader-mask" hidden></div>
    </div>
  `

  const topBar = root.querySelector('.reader-bar-top')
  const toc = document.getElementById('toc')
  const panel = document.getElementById('settings-panel')
  const mask = document.getElementById('reader-mask')

  function closeOverlays() {
    toc.hidden = true
    panel.hidden = true
    mask.hidden = true
  }
  mask.addEventListener('click', closeOverlays)
  document.getElementById('btn-toc').addEventListener('click', () => {
    closeOverlays()
    toc.hidden = false
    mask.hidden = false
    toc.querySelector('a.current')?.scrollIntoView({ block: 'center' })
  })
  document.getElementById('btn-settings').addEventListener('click', () => {
    closeOverlays()
    panel.hidden = false
    mask.hidden = false
  })

  // 点正文中部唤出/隐藏工具栏
  document.getElementById('reader-content').addEventListener('click', (e) => {
    const third = window.innerWidth / 3
    if (e.clientX > third && e.clientX < third * 2) topBar.hidden = !topBar.hidden
  })

  // 设置面板交互
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.set) {
      const cur = getSettings()
      const next =
        btn.dataset.set === 'fontSize'
          ? Math.max(13, Math.min(26, cur.fontSize + Number(btn.dataset.delta)))
          : Math.max(1.5, Math.min(2.8, +(cur.lineHeight + Number(btn.dataset.delta)).toFixed(2)))
      const saved = saveSettings({ [btn.dataset.set]: next })
      document.getElementById('v-fontsize').textContent = saved.fontSize
      document.getElementById('v-lineheight').textContent = saved.lineHeight.toFixed(2)
    }
    if (btn.dataset.font) {
      saveSettings({ font: btn.dataset.font })
      panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b === btn))
    }
    if (btn.dataset.themePick) {
      saveSettings({ theme: btn.dataset.themePick })
      panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b === btn))
    }
  })

  // 恢复进度：同章则跳到上次滚动位置
  const saved = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (saved && saved.chapter === idx && saved.position > 0) {
    const el = document.documentElement
    window.scrollTo(0, saved.position * (el.scrollHeight - el.clientHeight))
  } else {
    window.scrollTo(0, 0)
  }

  // 进度上报：滚动后 5 秒节流
  let lastSent = ''
  const sendProgress = () => {
    const el = document.documentElement
    const max = el.scrollHeight - el.clientHeight
    const position = max > 0 ? Math.min(1, window.scrollY / max) : 1
    const percent = (idx + position) / chapter.total
    const key = `${idx}:${position.toFixed(3)}`
    if (key === lastSent) return
    lastSent = key
    api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
  }
  const progressTimer = setInterval(sendProgress, 5000)

  // 心跳：页面可见时每 30 秒记 30 秒
  const heartbeatTimer = setInterval(() => {
    if (!document.hidden) {
      api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
    }
  }, 30_000)

  // 预加载下一章
  if (idx < chapter.total - 1) fetchChapter(bookId, idx + 1).catch(() => {})

  // 离开页面时清理定时器并补发一次进度
  const cleanup = () => {
    clearInterval(progressTimer)
    clearInterval(heartbeatTimer)
    sendProgress()
    window.removeEventListener('hashchange', cleanup)
  }
  window.addEventListener('hashchange', cleanup, { once: true })
}
```

- [ ] **Step 2: 追加阅读页样式**

`web/src/styles.css` 末尾追加：

```css
/* ===== 阅读页 ===== */
.reader-page {
  max-width: 38em;
  margin: 0 auto;
  padding: 48px 22px 80px;
  font-size: var(--reader-font-size);
}
.reader-book-label {
  text-align: center;
  font-size: 12px;
  letter-spacing: 0.3em;
  color: var(--ink-dim);
}
.reader-title {
  text-align: center;
  font-size: 1.25em;
  font-weight: 600;
  margin: 8px 0 0;
}
.reader-rule {
  width: 36px;
  height: 2px;
  background: var(--accent);
  opacity: 0.6;
  margin: 16px auto 34px;
}
.reader-content {
  font-family: var(--reader-font);
  line-height: var(--reader-line-height);
}
.reader-content p { text-indent: 2em; margin: 0 0 0.45em; }
.reader-content hr { border: none; text-align: center; margin: 1.6em 0; }
.reader-content hr::after { content: '❉'; color: var(--ink-faint); }
.reader-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 56px;
  font-size: 15px;
}
.reader-foot a { color: var(--accent); }
.reader-foot-pos { color: var(--ink-dim); font-size: 13px; }

.reader-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  padding-top: calc(10px + env(safe-area-inset-top));
  background: var(--bg-raised);
  border-bottom: 1px solid var(--ink-faint);
  box-shadow: var(--shadow);
  z-index: 10;
}
.reader-bar-title {
  font-size: 14px;
  color: var(--ink-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.reader-back { color: var(--accent); font-size: 14px; }

.reader-toc, .reader-settings {
  position: fixed;
  z-index: 20;
  background: var(--bg-raised);
  box-shadow: var(--shadow);
}
.reader-toc {
  top: 0; bottom: 0; left: 0;
  width: min(320px, 84vw);
  overflow-y: auto;
  padding: 20px;
  border-right: 1px solid var(--ink-faint);
}
.reader-toc h3 { margin: 0 0 12px; letter-spacing: 0.2em; }
.reader-toc ol { list-style: none; margin: 0; padding: 0; }
.reader-toc li a {
  display: block;
  padding: 9px 6px;
  font-size: 14px;
  border-bottom: 1px solid var(--ink-faint);
}
.reader-toc li a.current { color: var(--accent); }
.reader-toc li a.broken { color: var(--ink-faint); }
.reader-settings {
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  width: min(420px, 92vw);
  border: 1px solid var(--ink-faint);
  border-radius: 10px;
  padding: 16px 20px;
}
.set-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 9px 0;
  font-size: 14px;
  color: var(--ink-dim);
}
.set-row b { display: inline-block; min-width: 44px; text-align: center; color: var(--ink); }
.set-row button { padding: 5px 12px; font-size: 13px; margin: 0 2px; }
.set-row button.on { border-color: var(--accent); color: var(--accent); }
.reader-mask { position: fixed; inset: 0; z-index: 15; background: transparent; }
```

- [ ] **Step 3: 构建 + 手动验证**

```bash
npm run build
```

Expected: 构建成功。

手动验证清单（桌面 + 浏览器移动模拟各过一遍）：
1. 书架点书 → 进入上次章节；正文宣纸排版、首行缩进、居中章题 + 朱砂线
2. 点正文中部 → 工具栏出现/消失；目录抽屉滚动到当前章；设置面板调字号/行距/字体/主题全部即时生效且刷新后保持
3. 翻到下一章 → 顶部回到 0；回上一章
4. 滚动到中间 → 等 6 秒 → 刷新页面 → 回到滚动位置；换设备（隐身窗口重新登录）→ 同样位置
5. 切到墨夜主题 → 全站深色

- [ ] **Step 4: 提交**

```bash
git add web/src/views/reader.js web/src/styles.css
git commit -m "feat: 章节阅读页——宣纸排版、工具栏/目录/设置、进度同步、预加载"
```

---

### Task 12: PDF 阅读页

**Files:**
- Modify: `web/src/views/pdf.js`（替换占位）
- Modify: `web/src/styles.css`（追加 PDF 页样式）

- [ ] **Step 1: 实现 PDF 视图**

`web/src/views/pdf.js`（整文件替换）:

```js
import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api } from '../api.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export async function renderPdf(root, bookId) {
  root.innerHTML = `
    <div class="pdf-wrap">
      <header class="reader-bar">
        <a href="#/" class="reader-back">书架</a>
        <span class="reader-bar-title" id="pdf-title"></span>
        <span class="reader-foot-pos" id="pdf-pos"></span>
      </header>
      <div class="pdf-pages" id="pdf-pages"><p class="pdf-loading">加载中…</p></div>
    </div>
  `

  const book = await api(`/api/books/${encodeURIComponent(bookId)}`)
  document.getElementById('pdf-title').textContent = book.title

  const doc = await pdfjsLib.getDocument({ url: `/api/books/${encodeURIComponent(bookId)}/file` }).promise
  const container = document.getElementById('pdf-pages')
  container.innerHTML = ''
  const holders = []
  for (let p = 1; p <= doc.numPages; p++) {
    const holder = document.createElement('div')
    holder.className = 'pdf-page'
    holder.dataset.page = p
    container.appendChild(holder)
    holders.push(holder)
  }

  const rendered = new Set()
  async function renderPage(holder) {
    const num = Number(holder.dataset.page)
    if (rendered.has(num)) return
    rendered.add(num)
    const page = await doc.getPage(num)
    const scale = (Math.min(container.clientWidth, 900) - 16) / page.getViewport({ scale: 1 }).width
    const viewport = page.getViewport({ scale: scale * devicePixelRatio })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    canvas.style.width = `${viewport.width / devicePixelRatio}px`
    holder.appendChild(canvas)
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  }

  // 懒渲染：进入视口前后一屏才渲染
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.isIntersecting && renderPage(e.target)),
    { rootMargin: '100% 0px' }
  )
  holders.forEach((h) => io.observe(h))

  // 恢复页码
  const saved = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (saved?.chapter > 1) holders[Math.min(saved.chapter, doc.numPages) - 1]?.scrollIntoView()

  // 当前页与进度上报
  let current = saved?.chapter || 1
  const posEl = document.getElementById('pdf-pos')
  const updatePos = () => {
    const mid = window.scrollY + window.innerHeight / 2
    let page = 1
    for (const h of holders) {
      if (h.offsetTop <= mid) page = Number(h.dataset.page)
      else break
    }
    current = page
    posEl.textContent = `${current} / ${doc.numPages}`
  }
  updatePos()
  window.addEventListener('scroll', updatePos, { passive: true })

  const progressTimer = setInterval(() => {
    api('/api/progress', {
      method: 'PUT',
      body: { bookId, chapter: current, position: 0, percent: current / doc.numPages },
    }).catch(() => {})
  }, 5000)
  const heartbeatTimer = setInterval(() => {
    if (!document.hidden) api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
  }, 30_000)

  window.addEventListener(
    'hashchange',
    () => {
      clearInterval(progressTimer)
      clearInterval(heartbeatTimer)
      window.removeEventListener('scroll', updatePos)
      io.disconnect()
      doc.destroy()
    },
    { once: true }
  )
}
```

- [ ] **Step 2: 追加样式**

`web/src/styles.css` 末尾追加：

```css
/* ===== PDF 阅读 ===== */
.pdf-wrap { padding-top: 52px; }
.pdf-pages { max-width: 900px; margin: 0 auto; padding: 8px; }
.pdf-page { display: flex; justify-content: center; margin-bottom: 8px; min-height: 40vh; }
.pdf-page canvas { box-shadow: var(--shadow); max-width: 100%; }
.pdf-loading { text-align: center; color: var(--ink-dim); padding: 60px 0; }
```

- [ ] **Step 3: 构建 + 手动验证**

```bash
npm run build
```

Expected: 构建成功（pdfjs-dist worker 以独立 chunk 产出）。

手动验证：往 `/tmp/novel-lib/pdf/` 放一个真实 PDF → 书架出现 PDF 卡片 → 打开滚动阅读，页码指示更新 → 刷新回到上次页码。

- [ ] **Step 4: 提交**

```bash
git add web/src/views/pdf.js web/src/styles.css
git commit -m "feat: PDF 阅读——pdf.js 懒渲染、页码进度"
```

---

### Task 13: 搜索页与上传页

**Files:**
- Modify: `web/src/views/search.js`（替换占位）
- Modify: `web/src/views/upload.js`（替换占位）
- Modify: `web/src/styles.css`（追加样式）

- [ ] **Step 1: 实现搜索视图**

`web/src/views/search.js`（整文件替换）:

```js
import { api } from '../api.js'

export async function renderSearch(root) {
  const books = await api('/api/books')
  const mdBooks = books.filter((b) => b.type === 'md')
  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand"><a href="#/">砚台</a></h1>
        <nav class="shelf-nav"><a href="#/">书架</a></nav>
      </header>
      <form class="search-form" id="search-form">
        <input id="search-q" placeholder="搜索全部小说…" autofocus />
        <select id="search-book">
          <option value="">全部书</option>
          ${mdBooks.map((b) => `<option value="${b.id}">${b.title}</option>`).join('')}
        </select>
        <button type="submit" class="primary">搜索</button>
      </form>
      <div id="search-results"></div>
    </div>
  `
  document.getElementById('search-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const q = document.getElementById('search-q').value.trim()
    const book = document.getElementById('search-book').value
    const out = document.getElementById('search-results')
    if (!q) return
    out.innerHTML = '<p class="shelf-total">搜索中…</p>'
    const { results } = await api(`/api/search?q=${encodeURIComponent(q)}&book=${encodeURIComponent(book)}`)
    const titles = Object.fromEntries(books.map((b) => [b.id, b.title]))
    out.innerHTML = results.length
      ? results
          .map(
            (r) => `
              <a class="search-hit" href="#/read/${encodeURIComponent(r.bookId)}/${r.chapterIdx}">
                <div class="search-hit-meta">${titles[r.bookId] ?? r.bookId} · ${r.title}</div>
                <div class="search-hit-excerpt">${r.excerpt.replaceAll(q, `<mark>${q}</mark>`)}</div>
              </a>
            `
          )
          .join('')
      : '<p class="shelf-total">没有找到。</p>'
  })
}
```

- [ ] **Step 2: 实现上传视图**

`web/src/views/upload.js`（整文件替换）:

```js
import { api } from '../api.js'

export async function renderUpload(root) {
  const books = await api('/api/books')
  const mdBooks = books.filter((b) => b.type === 'md')
  root.innerHTML = `
    <div class="shelf">
      <header class="shelf-head">
        <h1 class="shelf-brand"><a href="#/">砚台</a></h1>
        <nav class="shelf-nav"><a href="#/">书架</a></nav>
      </header>
      <form class="upload-form" id="upload-form">
        <label class="upload-drop">
          <input type="file" id="upload-file" accept=".md,.pdf" />
          <span id="upload-filename">选择 .md 或 .pdf 文件</span>
        </label>
        <div class="upload-book-row" id="upload-book-row" hidden>
          <select id="upload-book-select">
            ${mdBooks.map((b) => `<option value="${b.title}">${b.title}</option>`).join('')}
            <option value="__new__">＋ 新建书…</option>
          </select>
          <input id="upload-book-new" placeholder="新书名" hidden />
        </div>
        <button type="submit" class="primary">上传</button>
        <p class="upload-msg" id="upload-msg"></p>
      </form>
      <p class="shelf-total">批量同步请在本地写作目录运行 <code>./sync.sh</code>。</p>
    </div>
  `

  const fileInput = document.getElementById('upload-file')
  const bookRow = document.getElementById('upload-book-row')
  const bookSelect = document.getElementById('upload-book-select')
  const bookNew = document.getElementById('upload-book-new')
  const msg = document.getElementById('upload-msg')

  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0]
    document.getElementById('upload-filename').textContent = f ? f.name : '选择 .md 或 .pdf 文件'
    bookRow.hidden = !f || !f.name.toLowerCase().endsWith('.md')
  })
  bookSelect.addEventListener('change', () => {
    bookNew.hidden = bookSelect.value !== '__new__'
  })

  document.getElementById('upload-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = fileInput.files[0]
    if (!f) return (msg.textContent = '请先选择文件')
    const fd = new FormData()
    if (f.name.toLowerCase().endsWith('.md')) {
      const book = bookSelect.value === '__new__' ? bookNew.value.trim() : bookSelect.value
      if (!book) return (msg.textContent = '请填写书名')
      fd.append('book', book)
    }
    fd.append('file', f)
    msg.textContent = '上传中…'
    const res = await fetch('/api/upload', { method: 'POST', body: fd })
    const data = await res.json().catch(() => ({}))
    msg.textContent = res.ok ? `已上传：${data.file}` : data.error || '上传失败'
    if (res.ok) setTimeout(() => (location.hash = '#/'), 800)
  })
}
```

注意 `@fastify/multipart` 要求字段在文件之前，所以 `fd.append('book', ...)` 必须在 `fd.append('file', ...)` 之前（上面代码已保证）。

- [ ] **Step 3: 追加样式**

`web/src/styles.css` 末尾追加：

```css
/* ===== 搜索 ===== */
.search-form { display: flex; gap: 8px; margin: 6px 0 24px; flex-wrap: wrap; }
.search-form input { flex: 1; min-width: 180px; }
.search-hit {
  display: block;
  padding: 14px 4px;
  border-bottom: 1px solid var(--ink-faint);
}
.search-hit-meta { font-size: 13px; color: var(--ink-dim); margin-bottom: 6px; }
.search-hit-excerpt { font-size: 15px; line-height: 1.8; }
.search-hit mark { background: none; color: var(--accent); font-weight: 600; }

/* ===== 上传 ===== */
.upload-form { display: flex; flex-direction: column; gap: 14px; max-width: 460px; margin-top: 6px; }
.upload-drop {
  border: 1px dashed var(--ink-faint);
  border-radius: 8px;
  padding: 36px 16px;
  text-align: center;
  color: var(--ink-dim);
  cursor: pointer;
}
.upload-drop input { display: none; }
.upload-book-row { display: flex; gap: 8px; }
.upload-book-row select, .upload-book-row input { flex: 1; }
.upload-msg { color: var(--ink-dim); font-size: 14px; min-height: 1.2em; margin: 0; }
```

- [ ] **Step 4: 构建 + 手动验证**

```bash
npm run build
```

Expected: 构建成功。

手动验证：搜索「小年夜」（≥3 字）和人名（2 字）都出结果、高亮、点击跳到对应章节；上传一个 md 到新书 → 自动回书架并看到新书；上传 PDF → 书架出现；上传 .txt → 显示错误信息。

- [ ] **Step 5: 提交**

```bash
git add web/src/views/search.js web/src/views/upload.js web/src/styles.css
git commit -m "feat: 全文搜索页与上传页"
```

---

### Task 14: 本地同步脚本 sync.sh

**Files:**
- Create: `sync.sh`

- [ ] **Step 1: 写脚本**

`sync.sh`:

```bash
#!/usr/bin/env bash
# 把本地小说正文同步到砚台服务器。
# 用法: ./sync.sh   （可用环境变量覆盖 NOVELS_DIR / REMOTE / REMOTE_DIR）
set -euo pipefail

NOVELS_DIR="${NOVELS_DIR:-$HOME/Projects/novels}"
REMOTE="${REMOTE:-root@8.140.51.86}"
REMOTE_DIR="${REMOTE_DIR:-/opt/novel-reading/library/markdown}"

synced=0
for book in "$NOVELS_DIR"/*/; do
  name="$(basename "$book")"
  [ -d "$book/正文" ] || continue   # 没有正文目录的不是书，跳过
  echo "==> 同步《$name》"
  rsync -av --delete \
    --include='*.md' --exclude='*' \
    "$book正文/" "$REMOTE:$REMOTE_DIR/$name/"
  synced=$((synced + 1))
done

if [ "$synced" -eq 0 ]; then
  echo "在 $NOVELS_DIR 下没有找到包含 正文/ 的书目录" >&2
  exit 1
fi
echo "完成：同步了 $synced 本书。网站最多 60 秒后生效（书库缓存 TTL）。"
```

```bash
chmod +x sync.sh
```

- [ ] **Step 2: 本地干跑验证**

不碰真实服务器，验证脚本逻辑（rsync 到本地临时目录）：

```bash
mkdir -p /tmp/sync-test
NOVELS_DIR=/Users/handora/Projects/novels REMOTE_DIR=/tmp/sync-test \
  bash -c 'set -euo pipefail
    NOVELS_DIR="${NOVELS_DIR}"
    for book in "$NOVELS_DIR"/*/; do
      name="$(basename "$book")"
      [ -d "$book/正文" ] || continue
      rsync -av --delete --include="*.md" --exclude="*" "$book正文/" "/tmp/sync-test/$name/"
    done'
ls /tmp/sync-test/一梦千醒/   # 期望看到 第001章…第010章 共 10 个 md，无大纲/设定
rm -rf /tmp/sync-test
```

Expected: 只有 `正文/` 下的 `.md` 文件被同步，目录名为书名。

- [ ] **Step 3: 提交**

```bash
git add sync.sh
git commit -m "feat: 本地正文 rsync 同步脚本"
```

---

### Task 15: Docker 化与部署文档

**Files:**
- Create: `Dockerfile`
- Create: `docker-compose.yml`
- Create: `.dockerignore`
- Create: `docs/deploy.md`

- [ ] **Step 1: 写 Dockerfile**

`Dockerfile`:

```dockerfile
# 构建阶段：装依赖 + 构建前端
FROM node:22-alpine AS build
WORKDIR /app
# better-sqlite3 无对应 musl 预编译包时需要编译工具链
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY web ./web
RUN npm run build

# 运行阶段：只带生产依赖与构建产物
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && apk del python3 make g++
COPY src ./src
COPY --from=build /app/web/dist ./web/dist
EXPOSE 8080
CMD ["node", "src/index.js"]
```

`.dockerignore`:

```
node_modules
web/dist
data
.git
.superpowers
docs
```

- [ ] **Step 2: 写 docker-compose.yml**

`docker-compose.yml`:

```yaml
services:
  yantai:
    build: ./app
    container_name: yantai
    restart: unless-stopped
    ports:
      - '8080:8080'
    environment:
      NOVEL_PASSWORD: ${NOVEL_PASSWORD:?请在 .env 中设置 NOVEL_PASSWORD}
      LIBRARY_DIR: /library
      DATA_DIR: /data
    volumes:
      - ./library:/library
      - ./data:/data
```

说明：此 compose 文件放在服务器 `/opt/novel-reading/`，代码在 `/opt/novel-reading/app/`，故 `build: ./app`。

- [ ] **Step 3: 本地 Docker 验证**

```bash
docker build -t yantai-test .
mkdir -p /tmp/yantai-lib /tmp/yantai-data
docker run -d --name yantai-test -p 18080:8080 \
  -e NOVEL_PASSWORD=dev -e LIBRARY_DIR=/library -e DATA_DIR=/data \
  -v /tmp/yantai-lib:/library -v /tmp/yantai-data:/data yantai-test
sleep 2
curl -s localhost:18080/api/health    # 期望 {"ok":true}
curl -s localhost:18080/ | grep 砚台  # 期望命中 title
docker rm -f yantai-test
```

Expected: 健康检查与首页都正常。

- [ ] **Step 4: 写部署文档**

`docs/deploy.md`:

```markdown
# 部署与日常更新

服务器：root@8.140.51.86（阿里云 Linux 3，Docker 已装）
站点：http://8.140.51.86:8080（80 被 derper 占用）

## 前置（手动一次）

阿里云控制台 → 安全组 → 入方向放行 TCP 8080。

## 首次部署

本地执行：

    rsync -av --exclude node_modules --exclude .git --exclude web/dist --exclude data \
      ./ root@8.140.51.86:/opt/novel-reading/app/
    scp docker-compose.yml root@8.140.51.86:/opt/novel-reading/

服务器执行：

    cd /opt/novel-reading
    mkdir -p library/markdown library/pdf data
    echo 'NOVEL_PASSWORD=<你的密码>' > .env && chmod 600 .env
    docker compose up -d --build
    curl -s localhost:8080/api/health    # {"ok":true}

然后本地跑 `./sync.sh` 同步小说正文。

## 日常

- 同步小说：本地 `./sync.sh`（60 秒内生效）
- 传 PDF：网页「上传」页，或 `scp x.pdf root@8.140.51.86:/opt/novel-reading/library/pdf/`
- 更新代码：重跑上面的 rsync，然后服务器 `cd /opt/novel-reading && docker compose up -d --build`
- 看日志：`docker logs -f yantai`

## 数据备份

进度/统计都在 `/opt/novel-reading/data/novel.db`，定期
`scp root@8.140.51.86:/opt/novel-reading/data/novel.db ~/backup/` 即可。
```

- [ ] **Step 5: 提交**

```bash
git add Dockerfile .dockerignore docker-compose.yml docs/deploy.md
git commit -m "feat: Docker 化与部署文档"
```

---

### Task 16: 部署到服务器与端到端验证

**Files:** 无新文件（执行部署）

- [ ] **Step 1: 同步代码到服务器**

```bash
cd /Users/handora/Projects/novel_reading
rsync -av --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers \
  ./ root@8.140.51.86:/opt/novel-reading/app/
scp docker-compose.yml root@8.140.51.86:/opt/novel-reading/
```

- [ ] **Step 2: 服务器上初始化并启动**

```bash
ssh root@8.140.51.86 'cd /opt/novel-reading && mkdir -p library/markdown library/pdf data'
# 密码生成一个随机值，告知用户
PW=$(openssl rand -base64 12)
ssh root@8.140.51.86 "cd /opt/novel-reading && echo NOVEL_PASSWORD=$PW > .env && chmod 600 .env"
echo "登录密码: $PW"   # 最终要把密码告诉用户
ssh root@8.140.51.86 'cd /opt/novel-reading && docker compose up -d --build'
```

Expected: 构建成功，容器 `yantai` 运行中。

- [ ] **Step 3: 服务器健康检查**

```bash
ssh root@8.140.51.86 'curl -s localhost:8080/api/health && docker ps --filter name=yantai --format "{{.Status}}"'
```

Expected: `{"ok":true}` 且容器 Up。

- [ ] **Step 4: 同步真实书库并验证**

```bash
./sync.sh
ssh root@8.140.51.86 'ls /opt/novel-reading/library/markdown/一梦千醒/ | head'
```

Expected: 服务器上能看到 10 个章节 md。

- [ ] **Step 5: 公网端到端验证**

```bash
curl -s -m 8 http://8.140.51.86:8080/api/health
```

如果超时：阿里云安全组 8080 未放行 → 提醒用户去控制台放行后重测。

放行后验证完整链路：

```bash
# 登录拿 cookie
curl -s -c /tmp/yantai.jar -X POST http://8.140.51.86:8080/api/login \
  -H 'Content-Type: application/json' -d "{\"password\":\"$PW\"}"
# 书架有书、能取到第一章正文、能搜到结果
curl -s -b /tmp/yantai.jar http://8.140.51.86:8080/api/books | head -c 400
curl -s -b /tmp/yantai.jar "http://8.140.51.86:8080/api/books/$(python3 -c 'import urllib.parse;print(urllib.parse.quote("md:一梦千醒"))')/chapters/0" | head -c 300
curl -s -b /tmp/yantai.jar "http://8.140.51.86:8080/api/search?q=%E5%B0%8F%E5%B9%B4%E5%A4%9C" | head -c 300
```

Expected: 三个请求依次返回书架 JSON、第一章内容、搜索命中。

- [ ] **Step 6: 交付**

向用户报告：站点地址 `http://8.140.51.86:8080`、登录密码、`./sync.sh` 用法、PDF 上传方式、（如未放行）安全组操作指引。请用户在手机和电脑浏览器各自登录读一章，确认进度互通。

---

## 自查记录（Self-Review）

- **Spec 覆盖**：登录限速✓ 书架✓ 章节阅读（排版/工具栏/设置/预加载）✓ PDF✓ 进度跨设备✓ 搜索（含 2 字短词回退）✓ 统计✓ 上传（校验/穿越防护/100MB）✓ sync.sh（仅正文、--delete 限定范围）✓ Docker/部署文档✓ 安全组用户操作项✓ 空书架引导✓ 坏章节标灰（TOC broken 样式 + 422）✓
- **占位符**：无 TBD/TODO；Task 9 的「建设中」占位视图是真实可运行代码且后续任务整文件替换。
- **类型一致性**：书 ID `md:`/`pdf:` 前缀、进度字段 `{chapter, position, percent, updatedAt}`、API 路径、`createLibrary` 接口（books/invalidate/get/dir）在各任务间已对齐；`rebuildIndex` 在 Task 4 先落地、Task 7 只增加 `searchChapters`，helpers.js 的 import 自始有效。
