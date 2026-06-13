import { describe, it, expect } from 'vitest'
import { migrate, DEFAULTS } from './settings.js'

describe('migrate', () => {
  it('旧绝对字号迁移成档位：fontSize 20 → fontScale 3，且删除 fontSize', () => {
    const s = migrate({ fontSize: 20 })
    expect(s.fontScale).toBe(3)
    expect('fontSize' in s).toBe(false)
  })
  it('旧设置组合：fontSize 17 / lineHeight 2.8 / theme dark → fontScale 0 / lineHeight 2.2 / dark', () => {
    const s = migrate({ fontSize: 17, lineHeight: 2.8, theme: 'dark' })
    expect(s.fontScale).toBe(0)
    expect(s.lineHeight).toBe(2.2)
    expect(s.theme).toBe('dark')
  })
  it('损坏/非对象输入 → 全默认', () => {
    expect(migrate(null)).toEqual(DEFAULTS)
    expect(migrate('garbage')).toEqual(DEFAULTS)
    expect(migrate([1, 2])).toEqual(DEFAULTS)
  })
  it('缺键用默认补齐，未知 theme 退回 paper', () => {
    const s = migrate({ font: 'sans' })
    expect(s.font).toBe('sans')
    expect(s.theme).toBe('paper')
    expect(s.lineHeight).toBe(DEFAULTS.lineHeight)
    expect(s.paragraph).toBe(DEFAULTS.paragraph)
  })
  it('非法枚举值退回默认：theme/paragraph/font/letterSpacing/warmth', () => {
    const s = migrate({ theme: 'rainbow', paragraph: 'x', font: 'comic', letterSpacing: 9, warmth: 7 })
    expect(s.theme).toBe('paper')
    expect(s.paragraph).toBe('indent')
    expect(s.font).toBe('serif')
    expect(s.letterSpacing).toBe(0.02)
    expect(s.warmth).toBe(0)
  })
  it('fontScale 夹在 [-3,8] 且取整', () => {
    expect(migrate({ fontScale: 99 }).fontScale).toBe(8)
    expect(migrate({ fontScale: -99 }).fontScale).toBe(-3)
    expect(migrate({ fontScale: 2.7 }).fontScale).toBe(3)
  })
})
