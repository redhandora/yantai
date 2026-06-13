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
