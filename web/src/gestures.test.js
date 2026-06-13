import { describe, it, expect } from 'vitest'
import { horizontalSwipeAction } from './gestures.js'

describe('horizontalSwipeAction', () => {
  const W = 400 // 15% = 60px 门槛
  it('明确左滑（距离够）→ next', () => {
    expect(horizontalSwipeAction(-120, 10, 300, W)).toBe('next')
  })
  it('明确右滑（距离够）→ prev', () => {
    expect(horizontalSwipeAction(120, -10, 300, W)).toBe('prev')
  })
  it('偏竖向（|dx| ≤ 1.5|dy|）→ null', () => {
    expect(horizontalSwipeAction(40, 40, 300, W)).toBeNull()
  })
  it('位移小且慢 → null', () => {
    expect(horizontalSwipeAction(-30, 2, 300, W)).toBeNull()
  })
  it('位移小但够快（fling，速度≥0.3）→ 触发', () => {
    expect(horizontalSwipeAction(-30, 2, 50, W)).toBe('next')
  })
  it('位移恰达 max(40,15%宽)=60 → 触发（靠距离）', () => {
    expect(horizontalSwipeAction(-60, 0, 100000, W)).toBe('next')
  })
  it('窄屏 40px 下限生效', () => {
    expect(horizontalSwipeAction(-45, 0, 100000, 100)).toBe('next')
    expect(horizontalSwipeAction(-35, 0, 100000, 100)).toBeNull()
  })
})
