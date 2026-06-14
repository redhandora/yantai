# 滚动模式左右滑切章 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 滚动模式下，手机左右滑切换上一章/下一章（阈值取调研值：位移 ≥ max(40px,15%屏宽) 或速度 ≥ 0.3px/ms，方向锁 |dx|>1.5|dy|，`touch-action: pan-y` 不挡竖滚）。翻页模式不动。

**Architecture:** 新增纯函数 `gestures.js`（切章判定，可单测）；`reader.js` 滚动分支绑 touch 事件、方向锁后调纯函数跳相邻章、抑制横滑后的合成 click；`styles.css` 给滚动模式阅读区设 `touch-action: pan-y`。无新依赖、无后端改动。

**Tech Stack:** Vite 原生 JS、vitest（node，测纯函数）、touch 事件 + CSS touch-action。

**Spec:** `docs/superpowers/specs/2026-06-13-swipe-chapter-design.md`

**注意：** 提交信息末尾加 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`（下文省略）。分支 `feature/swipe-chapter`（从 main 切）。

## 文件结构

```
web/src/
├── gestures.js        # 新：horizontalSwipeAction(dx,dy,dt,width) 纯函数
├── gestures.test.js   # 新：单测
├── styles.css         # 改：[data-mode='scroll'] .reader-content { touch-action: pan-y }
└── views/reader.js    # 改：import + 滚动分支加 touch 切章 + swiped 抑制 click
```

---

### Task 1: gestures.js 纯函数 + 单测

**Files:** Create `web/src/gestures.js`, `web/src/gestures.test.js`

- [ ] **Step 1: 写失败测试**

`web/src/gestures.test.js`:

```js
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
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run web/src/gestures.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 gestures.js**

`web/src/gestures.js`:

```js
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
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run web/src/gestures.test.js`
Expected: PASS（7 个用例）

- [ ] **Step 5: 全量回归 + 提交**

Run: `npx vitest run`（65 + 新增，全过）

```bash
git add web/src/gestures.js web/src/gestures.test.js
git commit -m "feat: 横滑切章判定纯函数（位移/速度/方向阈值）+ 单测"
```

---

### Task 2: reader.js 滚动分支接 touch 切章 + styles.css

**Files:** Modify `web/src/views/reader.js`, `web/src/styles.css`

无自动化测试（DOM/手势），`npm run build` + 本地冒烟 + Task 3 真机验证。

- [ ] **Step 1: reader.js 顶部加 import**

在 `web/src/views/reader.js` 的 import 段，于 `import { createPager } from '../paginator.js'` 之后加：

```js
import { horizontalSwipeAction } from '../gestures.js'
```

- [ ] **Step 2: 替换滚动分支末尾的 click 处理，加入 touch 切章**

在 `web/src/views/reader.js` 滚动分支里，把这一段：

```js
      contentEl.addEventListener('click', (e) => {
        const third = window.innerWidth / 3
        if (e.clientX > third && e.clientX < third * 2) toggleBar()
      })
      refreshScroll()
```

替换为：

```js
      // 左右滑切章（仅滚动模式）：方向锁 + 阈值判定，竖滚不受影响
      let swiped = false
      let tStartX = 0, tStartY = 0, tStartT = 0, tLock = null // 'h' | 'v' | null
      contentEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { tLock = 'v'; return }
        tStartX = e.touches[0].clientX
        tStartY = e.touches[0].clientY
        tStartT = e.timeStamp
        tLock = null
        swiped = false
      }, { passive: true })
      contentEl.addEventListener('touchmove', (e) => {
        if (tLock === 'v' || e.touches.length !== 1) return
        const dx = e.touches[0].clientX - tStartX
        const dy = e.touches[0].clientY - tStartY
        if (tLock === null) {
          if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return // 未过 slop
          tLock = Math.abs(dx) > 1.5 * Math.abs(dy) ? 'h' : 'v' // 一次性锁向
        }
        if (tLock === 'h') { swiped = true; e.preventDefault() } // 接管横滑、挡浏览器后退
      }, { passive: false })
      contentEl.addEventListener('touchend', (e) => {
        if (tLock !== 'h') return
        const t = e.changedTouches[0]
        const action = horizontalSwipeAction(t.clientX - tStartX, t.clientY - tStartY, e.timeStamp - tStartT, window.innerWidth)
        if (action === 'next' && idx < chapter.total - 1) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx + 1}`
        else if (action === 'prev' && idx > 0) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx - 1}`
      })
      contentEl.addEventListener('click', (e) => {
        if (swiped) { swiped = false; return } // 横滑后抑制合成 click
        const third = window.innerWidth / 3
        if (e.clientX > third && e.clientX < third * 2) toggleBar()
      })
      refreshScroll()
```

说明：这些监听绑在 `contentEl` 上，与既有 click 处理同生命周期——`root.innerHTML` 重渲染时 `contentEl` 被丢弃、监听随之回收，无需进 `engineCleanups`（与现有 click 处理一致）。

- [ ] **Step 3: styles.css 给滚动模式阅读区设 touch-action**

在 `web/src/styles.css` 的分页相关规则附近（或 `.reader-content` 规则之后）追加：

```css
/* 滚动模式：竖向滚动归浏览器，横向手势归 JS（左右滑切章） */
[data-mode='scroll'] .reader-content { touch-action: pan-y; }
```

- [ ] **Step 4: 构建 + 本地冒烟**

```bash
npm run build
```
Expect success。冒烟（确认页面与 API 正常、未破坏现有）：

```bash
mkdir -p /tmp/sw-lib/markdown/测试书
printf '# 第 001 章 甲\n\n第一章内容。\n' > /tmp/sw-lib/markdown/测试书/第001章_甲.md
printf '# 第 002 章 乙\n\n第二章内容。\n' > /tmp/sw-lib/markdown/测试书/第002章_乙.md
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/sw-lib DATA_DIR=/tmp/sw-data PORT=8790 node src/index.js &
sleep 1
curl -s --noproxy '*' localhost:8790/ | grep -o '<title>砚台</title>'
curl -s --noproxy '*' -c /tmp/sw.jar -X POST localhost:8790/api/login -H 'Content-Type: application/json' -d '{"password":"dev"}' >/dev/null
curl -s --noproxy '*' -b /tmp/sw.jar localhost:8790/api/books | grep -o 'md:测试书'
kill %1
```
Expect: 命中 `<title>砚台</title>` 与 `md:测试书`。

- [ ] **Step 5: 全量回归 + 提交**

Run: `npx vitest run`（全过）

```bash
git add web/src/views/reader.js web/src/styles.css
git commit -m "feat: 滚动模式左右滑切上一章/下一章（接 horizontalSwipeAction）"
```

---

### Task 3: 部署与真机验证

**Files:** 无新文件

- [ ] **Step 1: 同步并重建重启**

（先并入 main 或直接同步当前分支——按完成分支流程。）

```bash
cd /Users/handora/Projects/novel_reading
/usr/bin/rsync -az --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers --exclude .claude --exclude docs \
  ./ root@<SERVER_IP>:/opt/novel-reading/app/
ssh root@<SERVER_IP> 'cd /opt/novel-reading/app && npm run build && systemctl restart yantai && sleep 2 && curl -s localhost:8080/api/health'
```
Expected: `{"ok":true}`

- [ ] **Step 2: 真机验证清单（手机，滚动模式）**

设置面板把「模式」切到「滚动」，然后：
1. 明确左滑 → 进下一章（停在章首）；右滑 → 回上一章。
2. 轻微横移 / 斜划 → 不切章；正常上下滚动阅读不被横滑误触、不触发浏览器后退。
3. 快速短促一甩（fling）→ 也能切章。
4. 首章右滑、末章左滑 → 无操作。
5. 横滑不会顺带把工具栏切出来；中部轻点仍能唤工具栏。
6. 切到「翻页」模式：横滑仍是翻页、章末续章，行为不受影响。

- [ ] **Step 3: 报告结果**

向用户报告验证结果与体感；不达预期处记录并修复。

---

## 自查记录（Self-Review）

- **Spec 覆盖**：纯函数阈值判定（Task1，含方向/距离/速度/窄屏下限用例）✓ slop+方向锁+pan-y+preventDefault 仅横滑（Task2 touchmove）✓ 提交判定 next/prev + 边界 no-op + 章首进入（Task2 touchend，沿用 hash 跳转无 enterHint）✓ 抑制合成 click（Task2 swiped）✓ touch-action: pan-y（Task2 styles）✓ 翻页模式不动（只改滚动分支）✓ 部署+真机（Task3）✓ 范围外（视觉提示/翻页模式）未纳入 ✓
- **占位符**：无 TBD/TODO；纯函数、reader 替换段、CSS 均给完整代码。
- **类型/命名一致**：`horizontalSwipeAction(dx,dy,dt,width)` 在 gestures.js 定义、gestures.test.js 与 reader.js touchend 调用一致，返回 `'next'|'prev'|null`；`tLock`/`swiped`/`tStartX/Y/T` 在滚动分支闭包内一致；跳转用 `location.hash`（与现有 foot「上一章/下一章」一致，落章首）。
- **现状契合**：基于实读的滚动分支（line 348–377）替换其末尾 click 段，保留 curPosition/refreshScroll/onScroll/restore 不变；touch 监听与既有 click 同绑 contentEl、同生命周期，无需额外清理。
