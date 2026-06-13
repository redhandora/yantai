import { describe, it, expect } from 'vitest'
import { pageCount, pageForOffset, nearestPageForFraction } from './paginator.js'

describe('pageCount', () => {
  it('整列布局精确取整：3 列 = 3 页', () => {
    expect(pageCount(940, 300, 20)).toBe(3)
  })
  it('单页：scrollWidth ≤ 列宽 → 1', () => {
    expect(pageCount(300, 300, 20)).toBe(1)
    expect(pageCount(0, 300, 20)).toBe(1)
  })
  it('列宽非正 → 1（不崩）', () => {
    expect(pageCount(940, 0, 20)).toBe(1)
  })
})

describe('pageForOffset', () => {
  it('按 stride 折算页码', () => {
    expect(pageForOffset(0, 300, 20)).toBe(0)
    expect(pageForOffset(320, 300, 20)).toBe(1)
    expect(pageForOffset(640, 300, 20)).toBe(2)
  })
  it('列宽非正 → 0', () => {
    expect(pageForOffset(500, 0, 20)).toBe(0)
  })
})

describe('nearestPageForFraction', () => {
  const anchors = [{ fraction: 0, page: 0 }, { fraction: 0.5, page: 2 }, { fraction: 0.8, page: 4 }]
  it('取 fraction 不超过目标的最后一个 anchor 的 page', () => {
    expect(nearestPageForFraction(anchors, 0.6)).toBe(2)
    expect(nearestPageForFraction(anchors, 0.9)).toBe(4)
    expect(nearestPageForFraction(anchors, 0)).toBe(0)
  })
  it('小于首个或空数组 → 0', () => {
    expect(nearestPageForFraction(anchors, -0.1)).toBe(0)
    expect(nearestPageForFraction([], 0.5)).toBe(0)
  })
})
