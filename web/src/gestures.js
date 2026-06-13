// 水平滑动切章判定（纯函数，便于单测）
// dx,dy: 手势总位移(px)；dt: 手势耗时(ms)；width: 视口宽(px)
// 返回 'next'（左滑，去下一章）| 'prev'（右滑，回上一章）| null（不切）
export function horizontalSwipeAction(dx, dy, dt, width) {
  if (Math.abs(dx) <= 1.5 * Math.abs(dy)) return null // 方向不够横，不算横滑
  const distOk = Math.abs(dx) >= Math.max(40, width * 0.15)
  const velOk = Math.abs(dx) / Math.max(1, dt) >= 0.3
  if (!distOk && !velOk) return null
  return dx < 0 ? 'next' : 'prev'
}
