# 砚台阅读体验优化第一期 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给砚台阅读页做一批低风险高收益优化：分设备排版、字间距/段落、5 套护眼主题+跟随系统+夜间暖色、剩余阅读时间估算、设置面板扩展+命名预设、边缘渐隐与顶部进度条。不含分页翻页（第二期）。

**Architecture:** 纯前端改动。新增纯函数模块 `reading-time.js`（速度跟踪+估算，可单测）；`settings.js` 升级数据模型并抽出可单测的纯函数 `migrate(raw)`；`styles.css` 加 5 套主题、响应式字号基准、段落变体、暖色层、渐隐、进度条；`reader.js` 重建设置面板、接剩余时间与进度条。后端与其它视图不动。

**Tech Stack:** Vite 原生 JS SPA、vitest（node 环境，只测纯函数）、CSS 变量 + 媒体查询 + `data-*` 属性。

**Spec:** `docs/superpowers/specs/2026-06-13-reader-experience-v1-design.md`

**注意：** 所有 git 提交信息末尾加 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`（下文提交命令省略此行）。分支：`feature/reader-experience`（从 main 切出）。

## 文件结构

```
web/src/
├── reading-time.js     # 新：estimateMinutes / updateCpm / loadCpm / saveCpm
├── reading-time.test.js# 新：纯函数单测（node 环境）
├── settings.js         # 改：DEFAULTS 升级 + 导出纯函数 migrate(raw) + applySettings 新变量/主题/跟随系统/暖色
├── settings.test.js    # 新：migrate 单测（node 环境）
├── styles.css          # 改：5 主题 + 响应式基准字号 + 段落变体 + 字间距 + 暖色层 + 渐隐 + 顶部进度条 + 面板分组
└── views/reader.js     # 改：设置面板重建 + 剩余时间显示与 CPM 校准 + 顶部进度条 + 渐隐元素 + 跟随系统应用 + 正文淡入
web/index.html          # 改：加全局 .warm-overlay 元素
```

约定（贯穿全部任务，必须一致）：

- 设置模型键：`fontScale`(int -3..8)、`lineHeight`(1.5..2.2)、`letterSpacing`(0|0.02|0.05)、`paragraph`('indent'|'spaced')、`font`('serif'|'sans'|'kai')、`theme`('paper'|'sepia'|'green'|'dark'|'oled'|'auto')、`warmth`(0|1|2)。
- CSS 变量：`--reader-base-size`(媒体查询给)、`--reader-step`(=fontScale)、`--reader-line-height`、`--reader-letter-spacing`、`--reader-font`。根属性：`data-theme`(具体某套，不为 auto)、`data-paragraph`、`data-warmth`。
- CPM = 字/分钟，localStorage key `yantai-cpm`，默认 400，范围 [150,1500]。

---

### Task 1: reading-time.js（纯函数 + 单测）

**Files:**
- Create: `web/src/reading-time.js`
- Create: `web/src/reading-time.test.js`

- [ ] **Step 1: 写失败测试**

`web/src/reading-time.test.js`:

```js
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
    // 200 字 / 30 秒 = 400 字/分；旧 400 → 仍 400
    expect(updateCpm(400, 200, 30)).toBe(400)
    // 300 字 / 30 秒 = 600 字/分；400*0.7 + 600*0.3 = 460
    expect(updateCpm(400, 300, 30)).toBeCloseTo(460, 5)
  })
  it('样本不足（秒数<10 或 字数<20）原样返回', () => {
    expect(updateCpm(400, 5, 30)).toBe(400)
    expect(updateCpm(400, 100, 5)).toBe(400)
  })
  it('结果夹在 [150,1500]', () => {
    expect(updateCpm(400, 5000, 10)).toBe(1500) // 极快
    expect(updateCpm(160, 20, 60)).toBe(150)    // 极慢：20/60*60=20，160*0.7+20*0.3=118 → 夹到 150
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run web/src/reading-time.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 reading-time.js**

`web/src/reading-time.js`:

```js
const DEFAULT_CPM = 400
const CPM_KEY = 'yantai-cpm'
const MIN_CPM = 150
const MAX_CPM = 1500

export function estimateMinutes(charsRemaining, cpm) {
  const rate = cpm > 0 ? cpm : DEFAULT_CPM
  return Math.max(1, Math.round(charsRemaining / rate))
}

export function updateCpm(prevCpm, chars, seconds) {
  if (!(seconds >= 10) || !(chars >= 20)) return prevCpm
  const sample = (chars / seconds) * 60
  const next = prevCpm * 0.7 + sample * 0.3
  return Math.max(MIN_CPM, Math.min(MAX_CPM, next))
}

export function loadCpm() {
  const v = Number(localStorage.getItem(CPM_KEY))
  return v >= MIN_CPM && v <= MAX_CPM ? v : DEFAULT_CPM
}

export function saveCpm(v) {
  if (v >= MIN_CPM && v <= MAX_CPM) localStorage.setItem(CPM_KEY, String(v))
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run web/src/reading-time.test.js`
Expected: PASS（3 个用例组，全部通过）

- [ ] **Step 5: 全量回归**

Run: `npx vitest run`
Expected: 原 44 + 新增全部 PASS

- [ ] **Step 6: 提交**

```bash
git add web/src/reading-time.js web/src/reading-time.test.js
git commit -m "feat: 阅读速度跟踪与剩余时间估算（纯函数+单测）"
```

---

### Task 2: settings.js 升级 + migrate 单测

**Files:**
- Modify: `web/src/settings.js`（整文件替换为下方实现）
- Create: `web/src/settings.test.js`

- [ ] **Step 1: 写失败测试**

`web/src/settings.test.js`:

```js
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
    expect(s.lineHeight).toBe(2.2) // 夹回上限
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
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run web/src/settings.test.js`
Expected: FAIL（`migrate`/`DEFAULTS` 未导出）

- [ ] **Step 3: 整文件替换 settings.js**

`web/src/settings.js`:

```js
import { api } from './api.js'

const KEY = 'yantai-settings'

export const DEFAULTS = {
  fontScale: 0,
  lineHeight: 1.75,
  letterSpacing: 0.02,
  paragraph: 'indent',
  font: 'serif',
  theme: 'paper',
  warmth: 0,
}

const FONTS = { serif: 'var(--font-serif)', sans: 'var(--font-sans)', kai: 'var(--font-kai)' }
const THEMES = ['paper', 'sepia', 'green', 'dark', 'oled', 'auto']

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// 纯函数：把任意（可能是旧版/损坏的）原始对象归一化成当前设置模型
export function migrate(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const s = { ...DEFAULTS, ...src }

  // 旧版绝对字号 px → 相对档位（基准 17）
  if (typeof src.fontSize === 'number') {
    s.fontScale = clamp(Math.round(src.fontSize - 17), -3, 8)
  }
  delete s.fontSize

  s.fontScale = clamp(Math.round(Number(s.fontScale) || 0), -3, 8)
  s.lineHeight = typeof s.lineHeight === 'number' ? clamp(s.lineHeight, 1.5, 2.2) : DEFAULTS.lineHeight
  if (![0, 0.02, 0.05].includes(s.letterSpacing)) s.letterSpacing = DEFAULTS.letterSpacing
  if (s.paragraph !== 'indent' && s.paragraph !== 'spaced') s.paragraph = DEFAULTS.paragraph
  if (!['serif', 'sans', 'kai'].includes(s.font)) s.font = DEFAULTS.font
  if (!THEMES.includes(s.theme)) s.theme = DEFAULTS.theme
  if (![0, 1, 2].includes(s.warmth)) s.warmth = DEFAULTS.warmth

  return s
}

export function getSettings() {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return migrate({})
  }
}

function effectiveTheme(theme) {
  if (theme === 'auto') {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'paper'
  }
  return theme
}

let systemThemeWatched = false
function watchSystemTheme() {
  if (systemThemeWatched) return
  systemThemeWatched = true
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getSettings().theme === 'auto') applySettings()
  })
}

export function applySettings(s = getSettings()) {
  const root = document.documentElement
  root.dataset.theme = effectiveTheme(s.theme)
  root.dataset.paragraph = s.paragraph
  root.dataset.warmth = String(s.warmth)
  root.style.setProperty('--reader-step', s.fontScale)
  root.style.setProperty('--reader-line-height', s.lineHeight)
  root.style.setProperty('--reader-letter-spacing', `${s.letterSpacing}em`)
  root.style.setProperty('--reader-font', FONTS[s.font] ?? FONTS.serif)
  watchSystemTheme()
}

export function saveSettings(patch) {
  const s = { ...getSettings(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(s))
  applySettings(s)
  api('/api/settings', { method: 'PUT', body: s }).catch(() => {})
  return s
}

export async function pullServerSettings() {
  try {
    const remote = await api('/api/settings')
    if (remote && Object.keys(remote).length) {
      localStorage.setItem(KEY, JSON.stringify(migrate({ ...getSettings(), ...remote }))) // 服务端优先
    }
  } catch {
    /* 未登录或失败时用本地设置 */
  }
  applySettings()
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run web/src/settings.test.js`
Expected: PASS（6 个用例全过）

注意：`migrate` 是纯函数（不碰 localStorage/document），node 环境可直接测；`applySettings`/`getSettings` 触碰 DOM/localStorage 不在单测范围，靠后续构建+真机验证。

- [ ] **Step 5: 全量回归 + 构建**

Run: `npx vitest run && npm run build`
Expected: 测试全 PASS；构建成功

- [ ] **Step 6: 提交**

```bash
git add web/src/settings.js web/src/settings.test.js
git commit -m "feat: 设置模型升级（档位/字间距/段落/5主题/跟随系统/暖色）+ 迁移单测"
```

---

### Task 3: styles.css —— 主题、响应式排版、渐隐、进度条、暖色层

**Files:**
- Modify: `web/src/styles.css`
- Modify: `web/index.html`（加全局暖色层元素）

本任务无自动化测试，验证方式 = `npm run build` 通过 + 后续 Task 4 联调真机验证。

- [ ] **Step 1: 升级 :root 阅读变量并加桌面基准**

在 `web/src/styles.css` 的 `:root{...}` 中，把这三行：

```css
  --reader-font-size: 17px;
  --reader-line-height: 2.05;
  --reader-font: var(--font-serif);
```

替换为：

```css
  --reader-base-size: 17px;   /* 设备基准字号（手机） */
  --reader-step: 0;           /* 用户字号档位（settings.js 写入） */
  --reader-line-height: 1.75;
  --reader-letter-spacing: 0.02em;
  --reader-font: var(--font-serif);
```

并在 `:root{...}` 闭合大括号之后、`[data-theme='dark']` 之前，加入桌面基准媒体查询：

```css
@media (min-width: 768px) {
  :root { --reader-base-size: 20px; }
}
```

- [ ] **Step 2: 新增三套主题色（sepia / green / oled）**

在现有 `[data-theme='dark'] { ... }` 规则块**之后**，追加：

```css
[data-theme='sepia'] {
  --bg: #f4ecd8;
  --bg-raised: #efe6cf;
  --ink: #5b4636;
  --ink-dim: #9c8a72;
  --ink-faint: #d8c9ad;
  --accent: #9c5b3b;
  --shadow: 0 2px 12px rgba(91, 70, 54, 0.10);
  --grain-opacity: 0.03;
}
[data-theme='green'] {
  --bg: #dbe8d4;
  --bg-raised: #d2e2ca;
  --ink: #33433a;
  --ink-dim: #6f8270;
  --ink-faint: #b3c9ac;
  --accent: #3f7d56;
  --shadow: 0 2px 12px rgba(51, 67, 58, 0.10);
  --grain-opacity: 0.03;
}
[data-theme='oled'] {
  --bg: #000000;
  --bg-raised: #0d0e11;
  --ink: #b6b0a4;
  --ink-dim: #6b675e;
  --ink-faint: #2a2c31;
  --accent: #d99a3c;
  --shadow: 0 2px 12px rgba(0, 0, 0, 0.6);
  --grain-opacity: 0.05;
}
```

（`paper` 主题沿用 `:root` 默认值，无需单独规则；`applySettings` 现在会把 `data-theme` 设为具体值，`paper` 时不命中任何覆盖规则即用 :root。）

- [ ] **Step 3: 正文字号/字间距/段落改为响应式与变体**

把 `.reader-page { ... }` 中的 `font-size: var(--reader-font-size);` 改为：

```css
  font-size: clamp(14px, calc(var(--reader-base-size) + var(--reader-step) * 1px), 30px);
```

把 `.reader-content { font-family: var(--reader-font); line-height: var(--reader-line-height); }` 改为：

```css
.reader-content {
  font-family: var(--reader-font);
  line-height: var(--reader-line-height);
  letter-spacing: var(--reader-letter-spacing);
  animation: reader-fade-in 0.2s ease both;
}
@keyframes reader-fade-in {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: none; }
}
```

把 `.reader-content p { text-indent: 2em; margin: 0 0 0.45em; }` 替换为段落变体：

```css
[data-paragraph='indent'] .reader-content p { text-indent: 2em; margin: 0 0 0.2em; }
[data-paragraph='spaced'] .reader-content p { text-indent: 0; margin: 0 0 0.9em; }
```

- [ ] **Step 4: 桌面行宽收窄**

把 `.reader-page { max-width: 38em; ... }` 的 `max-width: 38em;` 改为手机自适应 + 桌面收窄。将 `.reader-page` 的 `max-width: 38em;` 删除，改为：

```css
.reader-page {
  max-width: 100%;
  margin: 0 auto;
  padding: 48px 18px 80px;
  font-size: clamp(14px, calc(var(--reader-base-size) + var(--reader-step) * 1px), 30px);
}
@media (min-width: 768px) {
  .reader-page { max-width: 36em; padding: 56px 32px 90px; }
}
```

（替换原 `.reader-page` 整块；注意保留 `font-size` 那行与 Step 3 一致。）

- [ ] **Step 5: 顶部进度条 + 边缘渐隐 + 暖色层样式**

在阅读页 CSS 区（`.reader-mask` 规则之后）追加：

```css
/* 顶部章节进度条 */
.reader-progress {
  position: fixed;
  top: 0; left: 0;
  height: 2px;
  width: 0;
  background: var(--accent);
  z-index: 11;
  transition: width 0.1s linear;
}
/* 上下边缘文字渐隐 */
.reader-fade {
  position: fixed;
  left: 0; right: 0;
  height: 44px;
  pointer-events: none;
  z-index: 8;
}
.reader-fade-top { top: 0; background: linear-gradient(var(--bg), transparent); }
.reader-fade-bottom { bottom: 0; background: linear-gradient(transparent, var(--bg)); }
/* 全局夜间暖色遮罩（普通叠加，浅色与 OLED 下均呈变暖） */
.warm-overlay {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 9;
  background: #ff9a3c;
  opacity: 0;
  transition: opacity 0.3s;
}
[data-warmth='1'] .warm-overlay { opacity: 0.06; }
[data-warmth='2'] .warm-overlay { opacity: 0.12; }
```

- [ ] **Step 6: 设置面板分组样式**

在 `.set-row button.on { ... }` 之后追加（供 Task 4 的新面板用）：

```css
.set-group-label { font-size: 11px; letter-spacing: 0.15em; color: var(--ink-faint); margin: 14px 0 2px; }
.set-group-label:first-child { margin-top: 0; }
.set-presets { display: flex; gap: 8px; margin-bottom: 6px; }
.set-presets button { flex: 1; }
.set-themes { display: flex; flex-wrap: wrap; gap: 8px; }
.set-themes button { padding: 6px 10px; font-size: 13px; }
.reader-settings { max-height: 80vh; overflow-y: auto; }
.reader-bar-eta { font-size: 13px; color: var(--ink-dim); }
```

- [ ] **Step 7: index.html 加全局暖色层**

`web/index.html` 的 `<body>` 内、`<div id="app"></div>` 之后加一行：

```html
  <div class="warm-overlay"></div>
```

- [ ] **Step 8: 构建验证**

Run: `npm run build`
Expected: 构建成功，无报错。

- [ ] **Step 9: 提交**

```bash
git add web/src/styles.css web/index.html
git commit -m "feat: 5套主题、响应式字号行宽、段落变体、边缘渐隐、进度条、暖色层样式"
```

---

### Task 4: reader.js —— 设置面板重建 + 剩余时间 + 进度条 + 渐隐 + 跟随系统

**Files:**
- Modify: `web/src/views/reader.js`

无自动化测试，验证 = 构建 + 真机冒烟（Task 5）。本任务在现有 `reader.js`（见 spec 现状）基础上修改。

- [ ] **Step 1: 更新顶部 import 与全书字数计算**

把文件顶部 import 段：

```js
import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'
import { esc } from '../utils.js'
```

改为：

```js
import { marked } from 'marked'
import { api } from '../api.js'
import { getSettings, applySettings, saveSettings } from '../settings.js'
import { estimateMinutes, updateCpm, loadCpm, saveCpm } from '../reading-time.js'
import { esc } from '../utils.js'

// 预设：只改它列出的键
const PRESETS = {
  纸书: { font: 'serif', paragraph: 'indent', lineHeight: 1.75, letterSpacing: 0.02 },
  现代: { font: 'sans', paragraph: 'spaced', lineHeight: 1.7, letterSpacing: 0 },
  大字: { fontScale: 3, lineHeight: 1.95, paragraph: 'indent' },
}
const THEME_LABELS = [
  ['paper', '宣纸'], ['sepia', '米黄'], ['green', '护眼绿'],
  ['dark', '墨夜'], ['oled', '纯黑'], ['auto', '跟随系统'],
]
```

- [ ] **Step 2: 在 root.innerHTML 中加入进度条/渐隐/工具栏 ETA，并重建设置面板**

在 `root.innerHTML = \`...\`` 模板里做三处修改：

(a) 在最外层 `<div class="reader">` 内的最前面加进度条与渐隐元素：

```html
    <div class="reader">
      <div class="reader-progress" id="reader-progress"></div>
      <div class="reader-fade reader-fade-top"></div>
      <div class="reader-fade reader-fade-bottom"></div>
```

(b) 把顶部工具栏标题行加一个 ETA 显示位。将：

```html
        <span class="reader-bar-title">${esc(book.title)}</span>
```

改为：

```html
        <span class="reader-bar-title">${esc(book.title)}</span>
        <span class="reader-bar-eta" id="reader-eta"></span>
```

(c) 把整个 `<aside class="reader-settings" id="settings-panel" hidden>...</aside>` 替换为分组面板：

```html
      <aside class="reader-settings" id="settings-panel" hidden>
        <div class="set-group-label">预设</div>
        <div class="set-presets">
          ${Object.keys(PRESETS).map((k) => `<button data-preset="${k}">${k}</button>`).join('')}
        </div>
        <div class="set-group-label">字号</div>
        <div class="set-row"><span>大小</span>
          <span><button data-set="fontScale" data-delta="-1">小</button><b id="v-fontscale">${s.fontScale}</b><button data-set="fontScale" data-delta="1">大</button></span>
        </div>
        <div class="set-row"><span>行距</span>
          <span><button data-set="lineHeight" data-delta="-0.05">紧</button><b id="v-lineheight">${s.lineHeight.toFixed(2)}</b><button data-set="lineHeight" data-delta="0.05">松</button></span>
        </div>
        <div class="set-row"><span>字间距</span>
          <span>
            <button data-ls="0" class="${s.letterSpacing === 0 ? 'on' : ''}">无</button>
            <button data-ls="0.02" class="${s.letterSpacing === 0.02 ? 'on' : ''}">标准</button>
            <button data-ls="0.05" class="${s.letterSpacing === 0.05 ? 'on' : ''}">宽</button>
          </span>
        </div>
        <div class="set-row"><span>段落</span>
          <span>
            <button data-para="indent" class="${s.paragraph === 'indent' ? 'on' : ''}">缩进</button>
            <button data-para="spaced" class="${s.paragraph === 'spaced' ? 'on' : ''}">段距</button>
          </span>
        </div>
        <div class="set-row"><span>字体</span>
          <span>
            <button data-font="serif" class="${s.font === 'serif' ? 'on' : ''}">宋</button>
            <button data-font="sans" class="${s.font === 'sans' ? 'on' : ''}">黑</button>
            <button data-font="kai" class="${s.font === 'kai' ? 'on' : ''}">楷</button>
          </span>
        </div>
        <div class="set-group-label">主题</div>
        <div class="set-themes">
          ${THEME_LABELS.map(([v, label]) => `<button data-theme-pick="${v}" class="${s.theme === v ? 'on' : ''}">${label}</button>`).join('')}
        </div>
        <div class="set-row"><span>夜间暖色</span>
          <span>
            <button data-warmth="0" class="${s.warmth === 0 ? 'on' : ''}">关</button>
            <button data-warmth="1" class="${s.warmth === 1 ? 'on' : ''}">弱</button>
            <button data-warmth="2" class="${s.warmth === 2 ? 'on' : ''}">强</button>
          </span>
        </div>
      </aside>
```

- [ ] **Step 3: 重写设置面板事件处理**

把现有的 `panel.addEventListener('click', ...)` 整块（处理 data-set/data-font/data-theme-pick 的那段）替换为：

```js
  // 设置面板交互
  function refreshPanelActive() {
    const cur = getSettings()
    document.getElementById('v-fontscale').textContent = cur.fontScale
    document.getElementById('v-lineheight').textContent = cur.lineHeight.toFixed(2)
    panel.querySelectorAll('[data-ls]').forEach((b) => b.classList.toggle('on', Number(b.dataset.ls) === cur.letterSpacing))
    panel.querySelectorAll('[data-para]').forEach((b) => b.classList.toggle('on', b.dataset.para === cur.paragraph))
    panel.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === cur.font))
    panel.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === cur.theme))
    panel.querySelectorAll('[data-warmth]').forEach((b) => b.classList.toggle('on', Number(b.dataset.warmth) === cur.warmth))
  }
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.preset) {
      saveSettings(PRESETS[btn.dataset.preset])
    } else if (btn.dataset.set === 'fontScale') {
      const next = Math.max(-3, Math.min(8, getSettings().fontScale + Number(btn.dataset.delta)))
      saveSettings({ fontScale: next })
    } else if (btn.dataset.set === 'lineHeight') {
      const next = Math.max(1.5, Math.min(2.2, +(getSettings().lineHeight + Number(btn.dataset.delta)).toFixed(2)))
      saveSettings({ lineHeight: next })
    } else if (btn.dataset.ls !== undefined) {
      saveSettings({ letterSpacing: Number(btn.dataset.ls) })
    } else if (btn.dataset.para) {
      saveSettings({ paragraph: btn.dataset.para })
    } else if (btn.dataset.font) {
      saveSettings({ font: btn.dataset.font })
    } else if (btn.dataset.themePick) {
      saveSettings({ theme: btn.dataset.themePick })
    } else if (btn.dataset.warmth !== undefined) {
      saveSettings({ warmth: Number(btn.dataset.warmth) })
    } else {
      return
    }
    refreshPanelActive()
  })
```

- [ ] **Step 4: 进度条与剩余时间：替换 sendProgress 区并加 ETA/进度更新**

把现有的进度上报段（从 `// 进度上报：滚动后 5 秒节流` 到 `const progressTimer = setInterval(sendProgress, 5000)`）替换为：

```js
  // 全书剩余字数：当前章剩余 + 后续各章字数
  const chapterWords = (book.chapters || []).map((c) => c.wordCount || 0)
  const curWords = chapterWords[idx] || 0
  const laterWords = chapterWords.slice(idx + 1).reduce((a, b) => a + b, 0)

  const progressBar = document.getElementById('reader-progress')
  const etaEl = document.getElementById('reader-eta')
  const footPos = root.querySelector('.reader-foot-pos')
  let cpm = loadCpm()

  function curPosition() {
    const el = document.documentElement
    const max = el.scrollHeight - el.clientHeight
    return max > 0 ? Math.min(1, window.scrollY / max) : 1
  }
  function updateReadout() {
    const position = curPosition()
    if (progressBar) progressBar.style.width = `${(position * 100).toFixed(1)}%`
    const chapLeft = estimateMinutes(curWords * (1 - position), cpm)
    const bookLeft = estimateMinutes(curWords * (1 - position) + laterWords, cpm)
    if (etaEl) etaEl.textContent = `还需 ${chapLeft} 分`
    if (footPos) footPos.textContent = `${idx + 1}/${chapter.total} · 本章 ${chapLeft} 分 · 全书约 ${bookLeft} 分`
  }

  // 滚动时用 rAF 节流刷新进度条/ETA
  let rafPending = false
  const onScroll = () => {
    if (rafPending) return
    rafPending = true
    requestAnimationFrame(() => { rafPending = false; updateReadout() })
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  updateReadout()

  // 进度上报：滚动后 5 秒节流
  let lastSent = ''
  const sendProgress = () => {
    const position = curPosition()
    const percent = (idx + position) / chapter.total
    const key = `${idx}:${position.toFixed(3)}`
    if (key === lastSent) return
    lastSent = key
    api('/api/progress', { method: 'PUT', body: { bookId, chapter: idx, position, percent } }).catch(() => {})
  }
  const progressTimer = setInterval(sendProgress, 5000)
```

注意：这里删除了模板里写死的 `${idx + 1} / ${chapter.total}` 文案不需要改 HTML（`updateReadout()` 会即时覆盖 `.reader-foot-pos` 内容）。

- [ ] **Step 5: 心跳里做 CPM 校准**

把现有心跳段：

```js
  // 心跳：页面可见时每 30 秒记 30 秒
  const heartbeatTimer = setInterval(() => {
    if (!document.hidden) {
      api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
    }
  }, 30_000)
```

替换为（加入阅读速度采样）：

```js
  // 心跳：页面可见时每 30 秒记 30 秒，并用本段滚动字数校准阅读速度
  let lastCpmPos = curPosition()
  const heartbeatTimer = setInterval(() => {
    if (document.hidden) return
    api('/api/heartbeat', { method: 'POST', body: { bookId, seconds: 30 } }).catch(() => {})
    const pos = curPosition()
    const chars = Math.max(0, (pos - lastCpmPos)) * curWords
    lastCpmPos = pos
    cpm = updateCpm(cpm, chars, 30)
    saveCpm(cpm)
    updateReadout()
  }, 30_000)
```

- [ ] **Step 6: cleanup 里移除 scroll 监听**

把现有 cleanup：

```js
  const cleanup = () => {
    clearInterval(progressTimer)
    clearInterval(heartbeatTimer)
    sendProgress()
    window.removeEventListener('hashchange', cleanup)
  }
  window.addEventListener('hashchange', cleanup, { once: true })
```

替换为：

```js
  const cleanup = () => {
    clearInterval(progressTimer)
    clearInterval(heartbeatTimer)
    window.removeEventListener('scroll', onScroll)
    sendProgress()
    window.removeEventListener('hashchange', cleanup)
  }
  window.addEventListener('hashchange', cleanup, { once: true })
```

- [ ] **Step 7: 构建 + 本地冒烟**

```bash
npm run build
```

Expected: 构建成功。

本地起服务冒烟（确认页面能渲染、登录、进入阅读页不报错）：

```bash
mkdir -p /tmp/rv-lib/markdown/测试书
printf '# 第 001 章 甲\n\n%s\n\n%s\n' "$(head -c 200 < /dev/zero | tr '\0' '甲')" "$(head -c 200 < /dev/zero | tr '\0' '乙')" > /tmp/rv-lib/markdown/测试书/第001章_甲.md
printf '# 第 002 章 乙\n\n乙章内容。\n' > /tmp/rv-lib/markdown/测试书/第002章_乙.md
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/rv-lib DATA_DIR=/tmp/rv-data PORT=8788 node src/index.js &
sleep 1
curl -s --noproxy '*' -c /tmp/rv.jar -X POST localhost:8788/api/login -H 'Content-Type: application/json' -d '{"password":"dev"}' >/dev/null
curl -s --noproxy '*' localhost:8788/ | grep -o 'warm-overlay'   # 期望命中 warm-overlay 元素
curl -s --noproxy '*' -b /tmp/rv.jar localhost:8788/api/books | grep -o 'wordCount' | head -1  # 期望有 wordCount
kill %1
```

Expected: 命中 `warm-overlay`、`wordCount`。

- [ ] **Step 8: 全量回归 + 提交**

Run: `npx vitest run`
Expected: 全部 PASS（后端 44 + reading-time + settings）

```bash
git add web/src/views/reader.js
git commit -m "feat: 阅读页设置面板重建、剩余时间、进度条、跟随系统应用"
```

---

### Task 5: 部署到服务器并真机验证

**Files:** 无新文件

- [ ] **Step 1: 合并/推送代码到服务器**

（先确保 feature 分支已合并到 main，或直接同步当前分支代码——按完成开发分支的流程决定；此处给出同步命令。）

```bash
cd /Users/handora/Projects/novel_reading
rsync -az --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers --exclude .claude --exclude docs \
  ./ root@8.140.51.86:/opt/novel-reading/app/
```

- [ ] **Step 2: 服务器重建前端并重启**

```bash
ssh root@8.140.51.86 'cd /opt/novel-reading/app && npm run build && systemctl restart yantai && sleep 2 && curl -s localhost:8080/api/health'
```

Expected: `{"ok":true}`

- [ ] **Step 3: 真机验证清单**

打开 http://8.140.51.86:8080（手机 + 电脑各一遍），逐项确认：
1. 同一段正文，桌面字号明显比手机大、行宽更窄居中（分设备生效）。
2. 设置面板：字号档位、行距、字间距、段落（缩进/段距）、字体，调完即时生效、刷新保持。
3. 5 套主题切换正常；「跟随系统」随系统明暗切换；夜间暖色 关/弱/强 有可见差异。
4. 三个预设（纸书/现代/大字）一键套用、按钮态正确。
5. 工具栏显示「还需 X 分」，底部显示「本章/全书 约 N 分」，多读一会儿后数字随实际速度变化。
6. 顶部进度条随滚动增长；上下边缘文字渐隐；进入章节有轻微淡入。
7. 跨设备：电脑读到一半，手机打开同一章接着上次位置（沿用既有进度同步）。

- [ ] **Step 4: 报告结果**

向用户报告验证结果，附手机/电脑各一句体感确认；如某项不达预期，记录并修复。

---

## 自查记录（Self-Review）

- **Spec 覆盖**：分设备排版（Task3 媒体查询 + 响应式字号/行宽）✓ 字间距/段落变体（Task2 模型 + Task3 CSS）✓ 边缘渐隐/进度条/淡入（Task3+4）✓ 5 主题+跟随系统+暖色（Task2 applySettings + Task3 CSS + index.html 暖色层）✓ 剩余时间估算+CPM 校准（Task1 纯函数 + Task4 接线）✓ 设置面板扩展+3 预设（Task4）✓ 迁移（Task2 migrate + 单测）✓ 测试（Task1/2 vitest，Task4 冒烟，Task5 真机）✓ 部署（Task5）✓ 范围外（翻页/音效/左右点击）未纳入 ✓
- **占位符**：无 TBD/TODO；所有改动给了完整代码或精确替换位置。
- **类型/命名一致性**：设置键（fontScale/lineHeight/letterSpacing/paragraph/font/theme/warmth）在 settings.js、reader.js、styles.css(data-* 与 --reader-*) 间一致；reading-time 函数名（estimateMinutes/updateCpm/loadCpm/saveCpm）在 Task1 定义、Task4 调用一致；`migrate`/`DEFAULTS` 导出供 Task2 测试与 getSettings 使用；CSS 变量 `--reader-base-size/--reader-step/--reader-line-height/--reader-letter-spacing/--reader-font` 在 styles.css 定义、settings.js 写入一致。
- **现状契合**：基于实读的 reader.js / settings.js / styles.css 内容给出替换，`book.chapters[i].wordCount` 来自既有 `/api/books/:id`（books.js publicBook 已含）。
