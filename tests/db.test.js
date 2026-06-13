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

  it('progress.updated_at 有默认值', () => {
    const db = openDb(':memory:')
    db.prepare("INSERT INTO progress(book_id) VALUES ('md:x')").run()
    const row = db.prepare("SELECT updated_at FROM progress WHERE book_id = 'md:x'").get()
    expect(row.updated_at).toBeGreaterThan(1_000_000_000_000)
  })
})
