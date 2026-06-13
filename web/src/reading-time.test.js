import { describe, it, expect } from 'vitest'
import { estimateMinutes, updateCpm } from './reading-time.js'

describe('estimateMinutes', () => {
  it('按 cpm 估算分钟，向上取整且至少 1 分', () => {
    expect(estimateMinutes(800, 400)).toBe(2)
    expect(estimateMinutes(10000, 500)).toBe(20)
    expect(estimateMinutes(0, 400)).toBe(1) // 至少 1
  })
  it('cpm 非法时退回默认 400', () => {
    expect(estimateMinutes(800, 0)).toBe(2)
    expect(estimateMinutes(800, -5)).toBe(2)
    expect(estimateMinutes(800, undefined)).toBe(2)
  })
})

describe('updateCpm', () => {
  it('样本足够时做滑动平均（0.7 旧 + 0.3 新）', () => {
    expect(updateCpm(400, 200, 30)).toBe(400)
    expect(updateCpm(400, 300, 30)).toBeCloseTo(460, 5)
  })
  it('样本不足（秒数<10 或 字数<20）原样返回', () => {
    expect(updateCpm(400, 5, 30)).toBe(400)
    expect(updateCpm(400, 100, 5)).toBe(400)
  })
  it('结果夹在 [150,1500]', () => {
    expect(updateCpm(400, 5000, 10)).toBe(1500)
    expect(updateCpm(160, 20, 60)).toBe(150)
  })
})
