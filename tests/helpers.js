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
  return { status: res.statusCode, cookie: res.headers['set-cookie']?.split(';')[0] }
}
