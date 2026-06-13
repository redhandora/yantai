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
      updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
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
