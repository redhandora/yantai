# 滚动模式左右滑切章 设计文档

日期：2026-06-13
状态：已确认
分支：`feature/swipe-chapter`

## 背景与目标

手机上，**滚动模式**目前没有任何横向手势。给它加「左右滑切换上一章/下一章」。翻页模式不动——它本就横滑翻页、翻到章末经 `enterHint` 自动续下一章，已满足「滑到下一章」。

灵敏度参数取自调研（见会话）：切章是"代价大"操作，阈值比翻页严。`docs/superpowers/specs/2026-06-13-reader-pagination-design.md` 之后的延伸需求。

## 现状

`web/src/views/reader.js` 按 `getSettings().mode` 分流，滚动分支只有竖向滚动 + 中部点击唤工具栏。翻页分支已有完整横滑翻页逻辑（threshold 22% 宽 / fling 0.5 / `dragMoved` 抑制合成 click）。章节相邻跳转统一靠 `location.hash = '#/read/<bookId>/<idx±1>'`，目标章按 savedProgress（仅同章命中）或 0 进入——相邻章总是落在章首。

## 手势规格

仅作用于滚动模式的阅读区。

- **slop**：手指移动累计 < 10px 视为点击（保留中部点击唤工具栏），≥10px 进入手势判向。
- **方向锁（一次性）**：过 slop 的那一刻判定：`|dx| > 1.5·|dy|` 锁为**横滑**；否则锁为**竖滑**，本次手势此后不再触发切章、交浏览器原生滚动。锁定后不再改判（避免 L 形手势误判）。
- **`touch-action: pan-y`**：滚动模式阅读区设此属性——竖向滚动由浏览器原生处理，横向手势归 JS。仅在锁定为横滑后对 touchmove `preventDefault()`（顺带挡掉浏览器边缘后退手势）；锁定为竖滑时绝不 preventDefault。
- **提交判定（松手时）**：已锁横滑且满足以下之一：
  - 位移 `|dx| ≥ max(40, 屏宽 × 0.15)` px，或
  - 速度 `|dx| / dt ≥ 0.3` px/ms（dt 为手势耗时，下限 1ms 防除零）。
- **方向语义**：`dx < 0`（左滑）→ 下一章；`dx > 0`（右滑）→ 上一章。
- **边界**：首章右滑、末章左滑 → 无操作（不跳、不报错）。
- **目标位置**：切到相邻章停在**章首**（沿用现有 `location.hash` 跳转语义，不传 `enterHint`）。
- **抑制合成 click**：发生过横滑（已锁横滑且移动）时，置 `swiped` 标志；滚动分支的中部点击处理在 `swiped` 为真时复位并 return，避免切章手势顺带把工具栏切出来。

## 模块边界

### `web/src/gestures.js`（新，纯函数，可单测）

```js
// 返回 'next' | 'prev' | null
export function horizontalSwipeAction(dx, dy, dt, width)
```
- 非横滑（`|dx| ≤ 1.5·|dy|`）→ null。
- 已是横滑但位移与速度都不够（`|dx| < max(40, width*0.15)` 且 `|dx|/max(1,dt) < 0.3`）→ null。
- 否则 `dx < 0 ? 'next' : 'prev'`。

注：方向锁/preventDefault 是 reader.js 运行期的 DOM 逻辑；最终"是否切章 + 切哪边"的阈值判定收敛到这个纯函数，便于单测。

### `web/src/views/reader.js`（改，仅滚动分支）

滚动分支内新增 touch 处理：
- `touchstart`：单指时记 startX/startY/startT，重置 `lock=null`、`swiped=false`。
- `touchmove`：算 dx/dy；未锁且位移过 slop 时锁方向；锁为横滑则 `swiped=true` 且 `preventDefault()`（监听需 `{ passive: false }`）；锁为竖滑则不处理（原生滚动）。
- `touchend`：若锁横滑，调 `horizontalSwipeAction(dx, dy, dt, innerWidth)`；得 `'next'` 且 `idx < total-1` → 跳 `idx+1`；得 `'prev'` 且 `idx > 0` → 跳 `idx-1`。
- 三个 touch 监听 + 中部点击的 `swiped` 抑制，均加进 `engineCleanups`（卸载时移除）。

### `web/src/styles.css`（改）

滚动模式阅读区加 `touch-action: pan-y`（如 `[data-mode='scroll'] .reader-content { touch-action: pan-y }`，配合 reader 外层 `data-mode`）。

## 范围外

- 翻页模式：不改（横滑仍翻页、章末续章）。
- 切换视觉动效/提示（toast、内容平移反馈）：本期不做，章节内容刷新本身即反馈。
- 后端、其它视图：不动。

## 测试

- **`gestures.js`（vitest，node）**：横滑距离够 → next/prev；右滑 → prev、左滑 → next；偏竖向（`|dx|≤1.5|dy|`）→ null；位移小且慢 → null；位移小但快（速度≥0.3）→ 触发；位移 ≥ max(40,15%宽) 边界值。
- 真机冒烟（滚动模式）：左滑进下一章、右滑回上一章、停在章首；竖向滚动不被横滑误触、横滑不触发浏览器后退；首/末章边界无操作；横滑不会顺带切出工具栏；翻页模式横滑行为不受影响。
- 后端 + 既有前端测试保持绿。

## 成功标准

手机滚动模式下，明确的左/右滑可靠切到下/上一章且不误触竖向滚动；轻微横移或斜划不切章；翻页模式不受影响。
