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
    try {
      await pipeline(part.file, fs.createWriteStream(destFile))
    } catch (err) {
      try { fs.unlinkSync(destFile) } catch {}
      throw err
    }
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
