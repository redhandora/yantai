# 砚台阅读分页翻页 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给阅读页加分页翻页模式（CSS multi-column + translateX 平移），与现有滚动模式共存、默认翻页；支持横滑/点击/方向键翻页、章节边界过渡、改字号重新分页保位、3 种动效（平移/淡入/无）、翻书音效。

**Architecture:** 新增 `paginator.js`（纯计算 + createPager DOM 工厂）；`reader.js` 重构为按 `settings.mode` 分流的"挂载/卸载"结构（mount/cleanup），翻页与滚动共用外壳、设置面板、进度/ETA/心跳；`settings.js` 加 mode/pageAnim/pageSound 三键；`styles.css` 加分页视口/动效。后端不动。

**Tech Stack:** Vite 原生 JS、vitest（node，测纯函数）、CSS multi-column + transform。

**Spec:** `docs/superpowers/specs/2026-06-13-reader-pagination-design.md`

**注意：** 提交信息末尾加 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`（下文省略）。分支 `feature/reader-pagination`（从 main 切）。

## 文件结构

```
web/src/
├── paginator.js        # 新：pageCount/pageForOffset/nearestPageForFraction(纯,可测) + createPager(DOM工厂)
├── paginator.test.js   # 新：纯函数单测
├── settings.js         # 改：DEFAULTS +mode/pageAnim/pageSound；migrate 校验；applySettings 写 data-page-anim
├── settings.test.js    # 改：补三键迁移用例
├── styles.css          # 改：.pager-viewport/.pager-track/.pager-content/.pager-foot + 动效 + 分页下隐藏渐隐
└── views/reader.js     # 改：整文件替换——mount/cleanup 结构 + 翻页引擎 + 设置面板加阅读方式 + 模式切换重渲染
```

约定（贯穿全部任务）：

- 位置 `position` 仍为章内 0–1：滚动模式 = scrollY 占比；翻页模式 = 当前页首字符占比（pageToFraction）。
- 翻页步距 stride = `pageWidth + gap`，其中 `gap = 2*sideMargin`、`pageWidth(列宽) = viewport.clientWidth - gap`，使每页视觉宽 = 视口宽、两侧有 sideMargin 留白。
- 章节边界跳转用模块级 `enterHint['${bookId}:${idx}'] = 进入位置(0-1)`，新渲染消费它（上一章进入末页传 1）。

---

### Task 1: paginator.js（纯函数 + createPager）+ 单测

**Files:** Create `web/src/paginator.js`, `web/src/paginator.test.js`

- [ ] **Step 1: 写失败测试**

`web/src/paginator.test.js`:

```js
import { describe, it, expect } from 'vitest'
import { pageCount, pageForOffset, nearestPageForFraction } from './paginator.js'

describe('pageCount', () => {
  it('整列布局精确取整：3 列 = 3 页', () => {
    // scrollWidth = 3*colW + 2*gap = 3*300 + 2*20 = 940；stride = 320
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
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run web/src/paginator.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 paginator.js**

`web/src/paginator.js`:

```js
// ===== 纯计算（可单测）=====
export function pageCount(scrollWidth, pageWidth, gap) {
  if (!(pageWidth > 0)) return 1
  const stride = pageWidth + gap
  return Math.max(1, Math.round((scrollWidth + gap) / stride))
}

export function pageForOffset(offsetLeft, pageWidth, gap) {
  if (!(pageWidth > 0)) return 0
  return Math.max(0, Math.round(offsetLeft / (pageWidth + gap)))
}

// anchors: [{fraction, page}] 按 fraction 升序；返回 fraction ≤ 目标的最后一个 page
export function nearestPageForFraction(anchors, fraction) {
  let page = 0
  for (const a of anchors) {
    if (a.fraction <= fraction + 1e-9) page = a.page
    else break
  }
  return page
}

// ===== DOM 工厂 =====
// contentEl 是多栏容器；trackEl 包住它做 translateX；viewportEl 固定尺寸 overflow:hidden
export function createPager(contentEl, viewportEl, trackEl, { sideMargin = 24 } = {}) {
  let pageWidth = 0   // 列宽
  let gap = 0         // = 2*sideMargin
  let count = 1
  let current = 0
  let anchors = []

  function paginate() {
    const vw = viewportEl.clientWidth
    const vh = viewportEl.clientHeight
    gap = sideMargin * 2
    pageWidth = Math.max(1, vw - gap) // 列宽；stride = pageWidth + gap = vw
    Object.assign(contentEl.style, {
      boxSizing: 'border-box',
      columnWidth: `${pageWidth}px`,
      columnGap: `${gap}px`,
      columnFill: 'auto',
      height: `${vh}px`,
      width: 'auto',
      padding: `${sideMargin}px ${sideMargin}px`,
    })
    count = pageCount(contentEl.scrollWidth, pageWidth, gap)
    const total = (contentEl.textContent || '').length || 1
    let acc = 0
    anchors = []
    for (const el of contentEl.children) {
      anchors.push({ fraction: acc / total, page: pageForOffset(el.offsetLeft, pageWidth, gap) })
      acc += (el.textContent || '').length
    }
    if (!anchors.length) anchors = [{ fraction: 0, page: 0 }]
    current = Math.min(current, count - 1)
  }

  function goTo(page, animate) {
    const p = Math.max(0, Math.min(count - 1, page))
    if (!animate) {
      trackEl.style.transition = 'none'
      trackEl.style.transform = `translateX(${-p * (pageWidth + gap)}px)`
      void trackEl.offsetWidth // 强制回流
      trackEl.style.transition = ''
    } else {
      trackEl.style.transform = `translateX(${-p * (pageWidth + gap)}px)`
    }
    current = p
    return p
  }

  function pageToFraction(page) {
    let frac = 0
    for (const a of anchors) {
      if (a.page <= page) frac = a.fraction
      else break
    }
    return frac
  }

  function fractionToPage(fraction) {
    return nearestPageForFraction(anchors, fraction)
  }

  function destroy() {
    for (const k of ['boxSizing', 'columnWidth', 'columnGap', 'columnFill', 'height', 'width', 'padding']) {
      contentEl.style[k] = ''
    }
    trackEl.style.transform = ''
    trackEl.style.transition = ''
  }

  return {
    paginate,
    goTo,
    pageToFraction,
    fractionToPage,
    destroy,
    get pageCount() { return count },
    get currentPage() { return current },
    get pageWidth() { return pageWidth },
    get gap() { return gap },
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run web/src/paginator.test.js`
Expected: PASS（3 组用例）

- [ ] **Step 5: 全量回归 + 提交**

Run: `npx vitest run`（55 + 新增，全过）

```bash
git add web/src/paginator.js web/src/paginator.test.js
git commit -m "feat: 分页计算与 createPager 工厂（纯函数+单测）"
```

---

### Task 2: settings.js 加 mode/pageAnim/pageSound

**Files:** Modify `web/src/settings.js`, `web/src/settings.test.js`

- [ ] **Step 1: 追加失败测试**

在 `web/src/settings.test.js` 的 `describe('migrate', ...)` 内追加：

```js
  it('补齐翻页三键默认：mode=paginated / pageAnim=slide / pageSound=false', () => {
    const s = migrate({})
    expect(s.mode).toBe('paginated')
    expect(s.pageAnim).toBe('slide')
    expect(s.pageSound).toBe(false)
  })
  it('翻页三键非法值回退默认；pageSound 强制布尔', () => {
    const s = migrate({ mode: 'x', pageAnim: 'curl', pageSound: 'yes' })
    expect(s.mode).toBe('paginated')
    expect(s.pageAnim).toBe('slide')
    expect(s.pageSound).toBe(false)
    expect(migrate({ pageSound: true }).pageSound).toBe(true)
  })
  it('合法翻页设置保留', () => {
    const s = migrate({ mode: 'scroll', pageAnim: 'fade', pageSound: true })
    expect(s).toMatchObject({ mode: 'scroll', pageAnim: 'fade', pageSound: true })
  })
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run web/src/settings.test.js`
Expected: FAIL（默认含未知键 / mode 未定义）

- [ ] **Step 3: 改 settings.js**

在 `DEFAULTS` 对象里追加三键（放在 `warmth: 0,` 后）：

```js
  warmth: 0,
  mode: 'paginated',
  pageAnim: 'slide',
  pageSound: false,
```

在 `migrate` 的 return 之前、`if (![0, 1, 2].includes(s.warmth)) ...` 之后追加校验：

```js
  if (s.mode !== 'paginated' && s.mode !== 'scroll') s.mode = DEFAULTS.mode
  if (!['slide', 'fade', 'none'].includes(s.pageAnim)) s.pageAnim = DEFAULTS.pageAnim
  s.pageSound = s.pageSound === true
```

在 `applySettings` 里，于设置 `--reader-font` 之后追加（让 CSS 能按动效选择过渡）：

```js
  root.dataset.pageAnim = s.pageAnim
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run web/src/settings.test.js`
Expected: PASS（含原有 + 3 新用例）

- [ ] **Step 5: 全量回归 + 构建 + 提交**

Run: `npx vitest run && npm run build`（全过 + 构建成功）

```bash
git add web/src/settings.js web/src/settings.test.js
git commit -m "feat: 设置加翻页模式/动效/音效三键 + 迁移校验"
```

---

### Task 3: styles.css 分页样式

**Files:** Modify `web/src/styles.css`

无自动化测试，`npm run build` + Task 5 真机验证。

- [ ] **Step 1: 追加分页 CSS**

在 `web/src/styles.css` 的 `.reader-mask { ... }` 规则之后追加：

```css
/* ===== 分页翻页 ===== */
.pager-viewport {
  position: fixed;
  inset: 0;
  height: 100dvh;
  overflow: hidden;
}
.pager-track {
  height: 100%;
  will-change: transform;
  transition: transform 0.22s ease, opacity 0.2s ease;
}
[data-page-anim='none'] .pager-track { transition: none; }
[data-page-anim='fade'] .pager-track { transition: opacity 0.2s ease; } /* 无 transform 过渡 → 换页瞬时，靠 opacity 淡入淡出 */
.pager-content {
  height: 100%;
  font-family: var(--reader-font);
  font-size: clamp(14px, calc(var(--reader-base-size) + var(--reader-step) * 1px), 30px);
  line-height: var(--reader-line-height);
  letter-spacing: var(--reader-letter-spacing);
  animation: reader-fade-in 0.2s ease both;
}
.pager-content > :first-child { margin-top: 0; }
.pager-content img { max-width: 100%; max-height: 100%; break-inside: avoid; }
.pager-content h1, .pager-content h2, .pager-content h3, .pager-content hr { break-inside: avoid; }
.pager-foot {
  position: fixed;
  left: 0; right: 0;
  bottom: calc(8px + env(safe-area-inset-bottom));
  text-align: center;
  font-size: 12px;
  color: var(--ink-dim);
  pointer-events: none;
  z-index: 7;
}
```

说明：段落首行缩进/段距复用既有 `[data-paragraph='indent'|'spaced'] .reader-content p` 规则（`.pager-content` 同时带 `reader-content` 类）。fade 动效让 translate 瞬时、靠 opacity，reader.js 在 fade 模式翻页时切换 track 透明度（见 Task 4）。

- [ ] **Step 2: 构建验证 + 提交**

Run: `npm run build`
Expected: 成功。

```bash
git add web/src/styles.css
git commit -m "feat: 分页视口/track/正文/页码与翻页动效样式"
```

---

### Task 4: reader.js 整文件替换（模式分流 + 翻页引擎）

**Files:** Modify `web/src/views/reader.js`（整文件替换为下方内容）

无自动化测试，`npm run build` + 本地冒烟 + Task 5 真机验证。

- [ ] **Step 1: 整文件替换 `web/src/views/reader.js`**

```js
import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'
import { estimateMinutes, updateCpm, loadCpm, saveCpm } from '../reading-time.js'
import { createPager } from '../paginator.js'
import { esc } from '../utils.js'

const PRESETS = {
  纸书: { font: 'serif', paragraph: 'indent', lineHeight: 1.75, letterSpacing: 0.02 },
  现代: { font: 'sans', paragraph: 'spaced', lineHeight: 1.7, letterSpacing: 0 },
  大字: { fontScale: 3, lineHeight: 1.95, paragraph: 'indent' },
}
const THEME_LABELS = [
  ['paper', '宣纸'], ['sepia', '米黄'], ['green', '护眼绿'],
  ['dark', '墨夜'], ['oled', '纯黑'], ['auto', '跟随系统'],
]
const SIDE_MARGIN = 24

const chapterCache = new Map() // `${bookId}:${idx}` -> chapter
const enterHint = {} // `${bookId}:${idx}` -> 进入时章内位置(0-1)

function renderError(root, message) {
  const wrap = document.createElement('div')
  wrap.className = 'login-wrap'
  const msg = document.createElement('p')
  msg.textContent = message
  const link = document.createElement('a')
  link.href = '#/'
  link.textContent = '回书架'
  wrap.appendChild(msg)
  wrap.appendChild(link)
  root.innerHTML = ''
  root.appendChild(wrap)
}

async function fetchChapter(bookId, idx) {
  const key = `${bookId}:${idx}`
  if (!chapterCache.has(key)) {
    chapterCache.set(key, await api(`/api/books/${encodeURIComponent(bookId)}/chapters/${idx}`))
  }
  return chapterCache.get(key)
}

// 合成一声轻"翻页"白噪声，无需音频文件
function playPageSound() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = (playPageSound._ctx ||= new Ctx())
    const dur = 0.07
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2) * 0.3
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    g.gain.value = 0.4
    src.connect(g)
    g.connect(ctx.destination)
    src.start()
  } catch { /* 忽略音频失败 */ }
}

function settingsPanelHTML(s) {
  return `
    <aside class="reader-settings" id="settings-panel" hidden>
      <div class="set-group-label">预设</div>
      <div class="set-presets">${Object.keys(PRESETS).map((k) => `<button data-preset="${k}">${k}</button>`).join('')}</div>
      <div class="set-group-label">字号</div>
      <div class="set-row"><span>大小</span><span><button data-set="fontScale" data-delta="-1">小</button><b id="v-fontscale">${s.fontScale}</b><button data-set="fontScale" data-delta="1">大</button></span></div>
      <div class="set-row"><span>行距</span><span><button data-set="lineHeight" data-delta="-0.05">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.05">松</button></span></div>
      <div class="set-row"><span>字间距</span><span>
        <button data-ls="0" class="${s.letterSpacing === 0 ? 'on' : ''}">无</button>
        <button data-ls="0.02" class="${s.letterSpacing === 0.02 ? 'on' : ''}">标准</button>
        <button data-ls="0.05" class="${s.letterSpacing === 0.05 ? 'on' : ''}">宽</button></span></div>
      <div class="set-row"><span>段落</span><span>
        <button data-para="indent" class="${s.paragraph === 'indent' ? 'on' : ''}">缩进</button>
        <button data-para="spaced" class="${s.paragraph === 'spaced' ? 'on' : ''}">段距</button></span></div>
      <div class="set-row"><span>字体</span><span>
        <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
        <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
        <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button></span></div>
      <div class="set-group-label">阅读方式</div>
      <div class="set-row"><span>模式</span><span>
        <button data-mode="paginated" class="${s.mode === 'paginated' ? 'on' : ''}">翻页</button>
        <button data-mode="scroll" class="${s.mode === 'scroll' ? 'on' : ''}">滚动</button></span></div>
      <div class="set-row"><span>翻页动效</span><span>
        <button data-anim="slide" class="${s.pageAnim === 'slide' ? 'on' : ''}">平移</button>
        <button data-anim="fade" class="${s.pageAnim === 'fade' ? 'on' : ''}">淡入</button>
        <button data-anim="none" class="${s.pageAnim === 'none' ? 'on' : ''}">无</button></span></div>
      <div class="set-row"><span>翻书音效</span><span>
        <button data-sound="off" class="${!s.pageSound ? 'on' : ''}">关</button>
        <button data-sound="on" class="${s.pageSound ? 'on' : ''}">开</button></span></div>
      <div class="set-group-label">主题</div>
      <div class="set-themes">${THEME_LABELS.map(([v, label]) => `<button data-theme-pick="${v}" class="${s.theme === v ? 'on' : ''}">${label}</button>`).join('')}</div>
      <div class="set-row"><span>夜间暖色</span><span>
        <button data-warmth="0" class="${s.warmth === 0 ? 'on' : ''}">关</button>
        <button data-warmth="1" class="${s.warmth === 1 ? 'on' : ''}">弱</button>
        <button data-warmth="2" class="${s.warmth === 2 ? 'on' : ''}">强</button></span></div>
    </aside>`
}

export async function renderReader(root, bookId, idxStr, isStale = () => false) {
  const idx = Number(idxStr)
  let book, chapter
  try {
    book = await api(`/api/books/${encodeURIComponent(bookId)}`)
    if (isStale()) return
  } catch (e) {
    renderError(root, e.message)
    return
  }
  try {
    chapter = await fetchChapter(bookId, idx)
    if (isStale()) return
  } catch (e) {
    renderError(root, e.message)
    return
  }

  const savedProgress = await api(`/api/progress/${encodeURIComponent(bookId)}`).catch(() => null)
  if (isStale()) return

  const chapterWords = (book.chapters || []).map((c) => c.wordCount || 0)
  const curWords = chapterWords[idx] || 0
  const laterWords = chapterWords.slice(idx + 1).reduce((a, b) => a + b, 0)
  const contentHtml = marked.parse(chapter.content.replace(/^#\s.+$/m, '')) // 用户自己的 markdown，按设计不消毒

  let activeCleanup = null
  let panelRepaginate = null
  let restorePosition = null

  function rerender(pos) {
    restorePosition = pos
    const c = activeCleanup
    activeCleanup = null
    panelRepaginate = null
    if (c) c()
    mount()
  }

  function mount() {
    const s = getSettings()
    const paginated = s.mode === 'paginated'

    const contentRegion = paginated
      ? `<div class="pager-viewport" id="pager-viewport"><div class="pager-track" id="pager-track"><div class="reader-content pager-content" id="reader-content">${contentHtml}</div></div></div><div class="pager-foot" id="pager-foot"></div>`
      : `<article class="reader-page">
          <div class="reader-book-label">${esc(book.title)}</div>
          <h1 class="reader-title">${esc(chapter.title)}</h1>
          <div class="reader-rule"></div>
          <div class="reader-content" id="reader-content">${contentHtml}</div>
          <nav class="reader-foot">
            ${idx > 0 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx - 1}">上一章</a>` : '<span></span>'}
            <span class="reader-foot-pos">${idx + 1} / ${chapter.total}</span>
            ${idx < chapter.total - 1 ? `<a href="#/read/${encodeURIComponent(bookId)}/${idx + 1}">下一章</a>` : '<span></span>'}
          </nav>
        </article>`

    root.innerHTML = `
      <div class="reader" data-mode="${paginated ? 'paginated' : 'scroll'}">
        <div class="reader-progress" id="reader-progress"></div>
        ${paginated ? '' : '<div class="reader-fade reader-fade-top"></div><div class="reader-fade reader-fade-bottom"></div>'}
        <div class="warm-overlay"></div>
        <header class="reader-bar reader-bar-top" id="reader-bar-top" hidden>
          <a href="#/" class="reader-back">书架</a>
          <span class="reader-bar-title">${esc(book.title)}</span>
          <span class="reader-bar-eta" id="reader-eta"></span>
          <span><button id="btn-toc">目录</button><button id="btn-settings">设置</button></span>
        </header>
        ${contentRegion}
        <aside class="reader-toc" id="toc" hidden>
          <h3>目录</h3>
          <ol>${book.chapters.map((c, i) => `<li><a href="#/read/${encodeURIComponent(bookId)}/${i}" class="${i === idx ? 'current' : ''} ${c.error ? 'broken' : ''}">${esc(c.title)}${c.error ? '（读取失败）' : ''}</a></li>`).join('')}</ol>
        </aside>
        ${settingsPanelHTML(s)}
        <div class="reader-mask" id="reader-mask" hidden></div>
      </div>`

    applySettings()

    const topBar = document.getElementById('reader-bar-top')
    const toc = document.getElementById('toc')
    const panel = document.getElementById('settings-panel')
    const mask = document.getElementById('reader-mask')
    const progressBar = document.getElementById('reader-progress')
    const etaEl = document.getElementById('reader-eta')

    function closeOverlays() { toc.hidden = true; panel.hidden = true; mask.hidden = true }
    function toggleBar() {
      if (topBar.hidden) { topBar.hidden = false; topBar.classList.add('bar-in') }
      else { topBar.hidden = true; topBar.classList.remove('bar-in') }
    }
    mask.addEventListener('click', closeOverlays)
    document.getElementById('btn-toc').addEventListener('click', () => {
      closeOverlays(); toc.hidden = false; mask.hidden = false
      toc.querySelector('a.current')?.scrollIntoView({ block: 'center' })
    })
    document.getElementById('btn-settings').addEventListener('click', () => {
      closeOverlays(); panel.hidden = false; mask.hidden = false
    })

    // 初始位置：rerender 优先 → 章节边界 hint → 服务端进度
    const hintKey = `${bookId}:${idx}`
    let initPos = 0
    if (restorePosition != null) initPos = restorePosition
    else if (enterHint[hintKey] != null) initPos = enterHint[hintKey]
    else if (savedProgress && savedProgress.chapter === idx && savedProgress.position > 0) initPos = savedProgress.position
    restorePosition = null
    delete enterHint[hintKey]

    let cpm = loadCpm()
    let positionOf = () => 0
    const engineCleanups = []
    let lastSent = ''
    let sendTimer = null

    function sendProgress() {
      const position = positionOf()
      const percent = (idx + position) / chapter.total
      const key = `${idx}:${position.toFixed(3)}`
      if (key === lastSent) return
      lastSent = key
      api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
    }
    function scheduleSend() { clearTimeout(sendTimer); sendTimer = setTimeout(sendProgress, 800) }

    function readout() {
      const position = positionOf()
      const chapCharsLeft = curWords * (1 - position)
      const chapLeft = estimateMinutes(chapCharsLeft, cpm)
      const bookLeft = estimateMinutes(chapCharsLeft + laterWords, cpm)
      if (etaEl) etaEl.textContent = chapCharsLeft < 1 ? '' : `还需 ${chapLeft} 分`
      return { chapCharsLeft, chapLeft, bookLeft }
    }

    if (paginated) {
      const viewport = document.getElementById('pager-viewport')
      const track = document.getElementById('pager-track')
      const contentEl = document.getElementById('reader-content')
      const foot = document.getElementById('pager-foot')
      const pager = createPager(contentEl, viewport, track, { sideMargin: SIDE_MARGIN })

      requestAnimationFrame(() => {
        pager.paginate()
        pager.goTo(pager.fractionToPage(initPos), false)
        refreshPaged()
      })
      positionOf = () => pager.pageToFraction(pager.currentPage)

      function refreshPaged() {
        const r = readout()
        const pc = pager.pageCount
        if (progressBar) progressBar.style.width = `${(((pager.currentPage + 1) / pc) * 100).toFixed(1)}%`
        if (foot) foot.textContent = `${pager.currentPage + 1} / ${pc} 页 · 本章 ${r.chapCharsLeft < 1 ? '读完' : r.chapLeft + ' 分'} · 全书约 ${r.bookLeft} 分`
      }

      function turn(dir) {
        const target = pager.currentPage + dir
        if (target < 0) {
          if (idx > 0) { enterHint[`${bookId}:${idx - 1}`] = 1; location.hash = `#/read/${encodeURIComponent(bookId)}/${idx - 1}` }
          return
        }
        if (target > pager.pageCount - 1) {
          if (idx < chapter.total - 1) location.hash = `#/read/${encodeURIComponent(bookId)}/${idx + 1}`
          return
        }
        if (getSettings().pageSound) playPageSound()
        const anim = getSettings().pageAnim
        if (anim === 'fade') {
          track.style.opacity = '0'
          setTimeout(() => { pager.goTo(target, false); track.style.opacity = '1'; refreshPaged(); scheduleSend() }, 120)
        } else {
          pager.goTo(target, anim === 'slide') // slide 带过渡；none 瞬时
          refreshPaged()
          scheduleSend()
        }
      }

      let dragMoved = false
      // 点击区：左 1/4 上一页、右 1/4 下一页、中间唤工具栏
      viewport.addEventListener('click', (e) => {
        if (dragMoved) return
        const x = e.clientX
        const w = window.innerWidth
        if (x < w * 0.25) turn(-1)
        else if (x > w * 0.75) turn(1)
        else toggleBar()
      })

      const onKey = (e) => {
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); turn(1) }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); turn(-1) }
      }
      window.addEventListener('keydown', onKey)
      engineCleanups.push(() => window.removeEventListener('keydown', onKey))

      // 触摸横滑跟手
      let startX = 0, startTf = 0, startT = 0, dragging = false
      viewport.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return
        dragging = true; dragMoved = false
        startX = e.touches[0].clientX; startT = e.timeStamp
        startTf = -pager.currentPage * (pager.pageWidth + pager.gap)
        track.style.transition = 'none'
      }, { passive: true })
      viewport.addEventListener('touchmove', (e) => {
        if (!dragging) return
        const dx = e.touches[0].clientX - startX
        if (Math.abs(dx) > 6) dragMoved = true
        track.style.transform = `translateX(${startTf + dx}px)`
      }, { passive: true })
      viewport.addEventListener('touchend', (e) => {
        if (!dragging) return
        dragging = false
        track.style.transition = ''
        const dx = e.changedTouches[0].clientX - startX
        const dt = Math.max(1, e.timeStamp - startT)
        const fling = Math.abs(dx) / dt > 0.5
        const big = Math.abs(dx) > window.innerWidth * 0.22
        if (dx < 0 && (big || fling)) turn(1)
        else if (dx > 0 && (big || fling)) turn(-1)
        else pager.goTo(pager.currentPage, true) // 回弹
        setTimeout(() => { dragMoved = false }, 0)
      })

      function repaginate() {
        const frac = pager.pageToFraction(pager.currentPage)
        pager.paginate()
        pager.goTo(pager.fractionToPage(frac), false)
        refreshPaged()
      }
      let rezTimer = null
      const onResize = () => { clearTimeout(rezTimer); rezTimer = setTimeout(repaginate, 150) }
      window.addEventListener('resize', onResize)
      engineCleanups.push(() => { window.removeEventListener('resize', onResize); clearTimeout(rezTimer); pager.destroy() })
      panelRepaginate = repaginate
    } else {
      // ===== 滚动模式（沿用第一期）=====
      const contentEl = document.getElementById('reader-content')
      const footPos = root.querySelector('.reader-foot-pos')
      const curPosition = () => {
        const el = document.documentElement
        const max = el.scrollHeight - el.clientHeight
        return max > 0 ? Math.min(1, window.scrollY / max) : 1
      }
      positionOf = curPosition
      requestAnimationFrame(() => {
        const el = document.documentElement
        window.scrollTo(0, initPos > 0 ? initPos * (el.scrollHeight - el.clientHeight) : 0)
      })
      function refreshScroll() {
        const r = readout()
        const position = curPosition()
        if (progressBar) progressBar.style.width = `${(position * 100).toFixed(1)}%`
        if (footPos) footPos.textContent = `${idx + 1}/${chapter.total} · ${r.chapCharsLeft < 1 ? '本章读完' : '本章 ' + r.chapLeft + ' 分'} · 全书约 ${r.bookLeft} 分`
      }
      let rafPending = false
      const onScroll = () => { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; refreshScroll() }) }
      window.addEventListener('scroll', onScroll, { passive: true })
      engineCleanups.push(() => window.removeEventListener('scroll', onScroll))
      contentEl.addEventListener('click', (e) => {
        const third = window.innerWidth / 3
        if (e.clientX > third && e.clientX < third * 2) toggleBar()
      })
      refreshScroll()
    }

    // ===== 设置面板交互（含阅读方式）=====
    function refreshPanelActive() {
      const cur = getSettings()
      document.getElementById('v-fontscale').textContent = cur.fontScale
      document.getElementById('v-lineheight').textContent = cur.lineHeight.toFixed(2)
      panel.querySelectorAll('[data-ls]').forEach((b) => b.classList.toggle('on', Number(b.dataset.ls) === cur.letterSpacing))
      panel.querySelectorAll('[data-para]').forEach((b) => b.classList.toggle('on', b.dataset.para === cur.paragraph))
      panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === cur.font))
      panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === cur.theme))
      panel.querySelectorAll('[data-warmth]').forEach((b) => b.classList.toggle('on', Number(b.dataset.warmth) === cur.warmth))
      panel.querySelectorAll('[data-anim]').forEach((b) => b.classList.toggle('on', b.dataset.anim === cur.pageAnim))
      panel.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === cur.mode))
      panel.querySelectorAll('[data-sound]').forEach((b) => b.classList.toggle('on', (b.dataset.sound === 'on') === !!cur.pageSound))
    }
    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      let changedLayout = false
      let changedMode = false
      if (btn.dataset.preset) { saveSettings(PRESETS[btn.dataset.preset]); changedLayout = true }
      else if (btn.dataset.set === 'fontScale') { saveSettings({ fontScale: Math.max(-3, Math.min(8, getSettings().fontScale + Number(btn.dataset.delta))) }); changedLayout = true }
      else if (btn.dataset.set === 'lineHeight') { saveSettings({ lineHeight: Math.max(1.5, Math.min(2.2, +(getSettings().lineHeight + Number(btn.dataset.delta)).toFixed(2))) }); changedLayout = true }
      else if (btn.dataset.ls !== undefined) { saveSettings({ letterSpacing: Number(btn.dataset.ls) }); changedLayout = true }
      else if (btn.dataset.para) { saveSettings({ paragraph: btn.dataset.para }); changedLayout = true }
      else if (btn.dataset.font) { saveSettings({ font: btn.dataset.font }); changedLayout = true }
      else if (btn.dataset.themePick) { saveSettings({ theme: btn.dataset.themePick }) }
      else if (btn.dataset.warmth !== undefined) { saveSettings({ warmth: Number(btn.dataset.warmth) }) }
      else if (btn.dataset.anim) { saveSettings({ pageAnim: btn.dataset.anim }) }
      else if (btn.dataset.sound) { saveSettings({ pageSound: btn.dataset.sound === 'on' }) }
      else if (btn.dataset.mode) { if (btn.dataset.mode !== getSettings().mode) { saveSettings({ mode: btn.dataset.mode }); changedMode = true } }
      else return
      refreshPanelActive()
      if (changedMode) { rerender(positionOf()); return }
      if (changedLayout && panelRepaginate) panelRepaginate()
    })

    // ===== 进度上报 / 心跳 / CPM / 预加载 =====
    const progressTimer = setInterval(sendProgress, 5000)
    let lastCpmPos = positionOf()
    const heartbeatTimer = setInterval(() => {
      if (document.hidden) return
      api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
      const pos = positionOf()
      const chars = Math.max(0, pos - lastCpmPos) * curWords
      lastCpmPos = Math.max(lastCpmPos, pos)
      cpm = updateCpm(cpm, chars, 30)
      saveCpm(cpm)
    }, 30_000)
    if (idx < chapter.total - 1) fetchChapter(bookId, idx + 1).catch(() => {})

    activeCleanup = () => {
      clearInterval(progressTimer)
      clearInterval(heartbeatTimer)
      clearTimeout(sendTimer)
      engineCleanups.forEach((fn) => fn())
      sendProgress()
    }
  }

  mount()

  const navCleanup = () => {
    if (activeCleanup) activeCleanup()
    window.removeEventListener('hashchange', navCleanup)
    window.removeEventListener('pagehide', navCleanup)
  }
  window.addEventListener('hashchange', navCleanup, { once: true })
  window.addEventListener('pagehide', navCleanup, { once: true })
}
```

- [ ] **Step 2: 构建 + 本地冒烟**

```bash
npm run build
```
Expect success. 冒烟（确认翻页页面能渲染、API 正常）：

```bash
mkdir -p /tmp/pg-lib/markdown/测试书
node -e 'const fs=require("fs");let s="# 第 001 章 甲\n\n";for(let i=0;i<40;i++)s+="这是第"+i+"段，写一些占位的正文内容用来撑出多页效果，反复堆叠文字。\n\n";fs.writeFileSync("/tmp/pg-lib/markdown/测试书/第001章_甲.md",s)'
printf '# 第 002 章 乙\n\n乙章内容。\n' > /tmp/pg-lib/markdown/测试书/第002章_乙.md
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/pg-lib DATA_DIR=/tmp/pg-data PORT=8789 node src/index.js &
sleep 1
curl -s --noproxy '*' -c /tmp/pg.jar -X POST localhost:8789/api/login -H 'Content-Type: application/json' -d '{"password":"dev"}' >/dev/null
curl -s --noproxy '*' localhost:8789/ | grep -o '<title>砚台</title>'
curl -s --noproxy '*' -b /tmp/pg.jar localhost:8789/api/books | grep -o 'wordCount' | head -1
kill %1
```
Expect: 命中 `<title>砚台</title>` 与 `wordCount`。

- [ ] **Step 3: 全量回归 + 提交**

Run: `npx vitest run`
Expected: 全部 PASS（后端 44 + reading-time/settings/paginator）

```bash
git add web/src/views/reader.js
git commit -m "feat: 阅读页分页翻页引擎与模式分流（翻页/滚动共存、切换保位）"
```

---

### Task 5: 部署与真机验证

**Files:** 无新文件

- [ ] **Step 1: 同步代码并重建重启**

（先把 feature 分支并入 main 或直接同步当前分支代码——按完成分支流程定。）

```bash
cd /Users/handora/Projects/novel_reading
/usr/bin/rsync -az --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers --exclude .claude --exclude docs \
  ./ root@<SERVER_IP>:/opt/novel-reading/app/
ssh root@<SERVER_IP> 'cd /opt/novel-reading/app && npm run build && systemctl restart yantai && sleep 2 && curl -s localhost:8080/api/health'
```
Expected: `{"ok":true}`

- [ ] **Step 2: 真机验证清单**

http://<SERVER_IP>:8080（手机 + 电脑各一遍）：
1. 默认进入翻页模式，正文按页显示，底部「X / Y 页 · 本章 N 分 · 全书约 M 分」。
2. 手机横滑翻页跟手，松手按距离/速度翻页或回弹；点左 1/4 上一页、右 1/4 下一页、中间唤工具栏。
3. 电脑方向键 ←/→、空格、PageUp/Down 翻页。
4. 翻到本章末页再翻 → 进入下一章第一页；第一页再往前 → 上一章末页。
5. 设置面板「模式」切「滚动」→ 变回滚动阅读且停在原位置附近；切回「翻页」同理。
6. 改字号/行距/字间距/段落/字体 → 立即重新分页，且停在原来读到的段落。
7. 三种翻页动效（平移/淡入/无）有可见差异；翻书音效 开/关 生效。
8. 顶部进度条按页推进；5 主题 / 夜间暖色在分页下正常；剩余时间随阅读校准。
9. 跨设备：电脑读到某页，手机打开同书同章接近位置（沿用进度同步）。

- [ ] **Step 3: 报告结果**

向用户报告验证结果与体感；不达预期处记录并修复。

---

## 自查记录（Self-Review）

- **Spec 覆盖**：分页机制（Task1 createPager 多栏+translateX）✓ 纯计算可测（Task1）✓ 三键设置+迁移（Task2）✓ data-page-anim（Task2 applySettings + Task3 CSS）✓ 分页 CSS/动效/页码/隐藏渐隐（Task3）✓ 模式分流+翻页引擎+手势/按键+章节边界+重排保位+模式切换重渲染+音效（Task4）✓ 位置模型字符占比（paginator.pageToFraction/fractionToPage + reader positionOf）✓ 进度/ETA/心跳/CPM 复用（Task4）✓ 部署+真机（Task5）✓ 范围外（仿真卷页/双栏/TTS）未纳入 ✓
- **占位符**：无 TBD/TODO；paginator、settings 改动、styles 追加、reader 整文件均给完整代码。
- **类型/命名一致**：paginator 导出 `pageCount/pageForOffset/nearestPageForFraction/createPager`，reader 用 `createPager(contentEl,viewport,track,{sideMargin})` 与其 `paginate/goTo/pageToFraction/fractionToPage/destroy/pageCount/currentPage/pageWidth/gap`；设置键 `mode/pageAnim/pageSound` 在 settings.js 定义/校验、reader 面板读写、CSS 用 `data-page-anim`；stride = pageWidth+gap 在 createPager 与 reader 触摸 startTf 一致；`enterHint`/`restorePosition`/`positionOf`/`activeCleanup`/`panelRepaginate` 在 renderReader 闭包内一致。
- **现状契合**：基于实读的第一期 reader.js 重写，保留其全部既有行为（错误兜底、目录、设置面板、主题、进度/心跳、pagehide/hashchange 清理），仅重构为 mount/cleanup 并加翻页分支。
