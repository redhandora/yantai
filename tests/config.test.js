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

  it('PORT 非法时报错', () => {
    expect(() => loadConfig({ NOVEL_PASSWORD: 'pw', PORT: 'abc' })).toThrow(/PORT/)
    expect(() => loadConfig({ NOVEL_PASSWORD: 'pw', PORT: '65536' })).toThrow(/PORT/)
    expect(() => loadConfig({ NOVEL_PASSWORD: 'pw', PORT: '0' })).toThrow(/PORT/)
  })
})
