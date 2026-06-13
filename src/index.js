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
try {
  await app.listen({ port: config.port, host: config.host })
} catch (err) {
  console.error(`启动失败（端口 ${config.port} 是否被占用？）：${err.message}`)
  process.exit(1)
}
