# 砚台阅读体验优化 · 第一期（快赢）设计文档

日期：2026-06-13
状态：已确认
分支：`feature/reader-experience`

## 背景与目标

砚台已上线，但阅读体感"一般"。对照微信读书 / Apple Books / Kindle / 多看 / 静读天下 / Legado / Readwise 的调研（见会话记录），第一期不碰"分页翻页"（留第二期），先做一批低风险、高收益的排版与体验优化，让阅读页"显得高级、读着舒服"。

第二期（独立分支，不在本设计内）：分页翻页模式（CSS multi-column + transform）、左右点击翻页区、翻书音效。

## 现状（优化前）

`web/src/views/reader.js` + `web/src/styles.css` + `web/src/settings.js`：

- 滚动阅读，单栏，`max-width: 38em`，桌面与手机共用一套参数。
- 字号默认 17px（绝对值，两端通用），行距 2.05（偏松），`text-indent: 2em` 且 `p { margin: 0 0 0.45em }`（缩进与段距混用）。
- 设置项仅：字号(13–26)、行距(1.5–2.8)、字体(serif/sans/kai)、主题(paper/dark 两套)。
- 进度：底部「第 N / 总 章」+ 百分比上报。
- 设置存 localStorage（key `yantai-settings`）并尽力 PUT `/api/settings`（服务端存任意 JSON 对象，无需改）。

## 设置数据模型（升级 + 迁移）

`settings.js` 的 `DEFAULTS` 升级为：

```js
const DEFAULTS = {
  fontScale: 0,        // 字号档位（整数，相对设备基准），范围 -3..+8
  lineHeight: 1.75,    // 行距，范围 1.5..2.2
  letterSpacing: 0.02, // 字间距 em，取值 0 | 0.02 | 0.05
  paragraph: 'indent', // 'indent'(首行缩进2em,段距0) | 'spaced'(无缩进,段距0.9em)
  font: 'serif',       // 'serif' | 'sans' | 'kai'
  theme: 'paper',      // 'paper'|'sepia'|'green'|'dark'|'oled'|'auto'
  warmth: 0,           // 夜间暖色遮罩 0(关) | 1(弱) | 2(强)
}
```

**迁移**（`getSettings()` 读取旧值时一次性转换，写回前生效）：

- 旧 `fontSize`（绝对 px）存在时：`fontScale = clamp(round(fontSize - 17), -3, 8)`，删除 `fontSize` 键。
- 旧 `lineHeight` 若 > 2.2，夹到 2.2；< 1.5 夹到 1.5。
- 旧 `theme: 'dark'` → 保留 `'dark'`；其它/缺失 → `'paper'`。
- 未知/缺失键用 DEFAULTS 补齐。损坏 JSON → 全默认（现有 try/catch 行为保留）。

## 功能设计

### 1. 分设备排版（响应式）

- **行宽与边距**（纯 CSS，无存储）：
  - 手机（默认）：正文容器宽度自适应，左右 `padding: 18px`。
  - 桌面（`@media (min-width: 768px)`）：`max-width: 36em` 居中，左右 `padding: 0 32px`，顶部留白更多。
- **字号基准**（CSS 变量 + 媒体查询）：
  - `--reader-base-size`：手机 17px，桌面（≥768px）20px。
  - 实际字号：`--reader-font-size: calc(var(--reader-base-size) + var(--reader-step) * 1px)`，`--reader-step` 由 `fontScale` 设置写入。
  - 加保护：`font-size: clamp(14px, var(--reader-font-size), 30px)`。
- **行距**：`--reader-line-height` 由设置写入（默认 1.75）。
- **字间距**：`--reader-letter-spacing` 由设置写入（默认 0.02em）。
- **段落样式**：
  - `indent`：`.reader-content p { text-indent: 2em; margin: 0 0 0.2em }`
  - `spaced`：`.reader-content p { text-indent: 0; margin: 0 0 0.9em }`
  - 由根元素 `data-paragraph` 属性切换。
- **对齐**：保持左对齐（不引入 justify，符合 WCAG 1.4.8 与中英混排稳定性）。

### 2. 五套主题 + 跟随系统 + 夜间暖色

- `data-theme` 取值扩为 `paper | sepia | green | dark | oled`，各自一组 CSS 变量（`--bg --bg-raised --ink --ink-dim --ink-faint --accent --shadow`）。色值：
  - paper：bg `#f5efe0` / ink `#3a3226` / accent `#c0392b`（现有）
  - sepia：bg `#f4ecd8` / ink `#5b4636` / dim `#9c8a72` / accent `#9c5b3b`
  - green：bg `#dbe8d4` / ink `#33433a` / dim `#6f8270` / accent `#3f7d56`
  - dark：bg `#16181d` / ink `#c8c2b6` / accent `#e8b04b`（现有）
  - oled：bg `#000000` / bg-raised `#0d0e11` / ink `#b6b0a4` / dim `#6b675e` / accent `#d99a3c`
- **跟随系统**：设置值 `theme: 'auto'`。`applySettings` 检测 `matchMedia('(prefers-color-scheme: dark)')`，auto 时映射为 paper（浅）或 dark（深）；注册 media change 监听，系统切换时实时更新。`data-theme` 始终落到具体某套（不直接是 auto），便于 CSS。
- **夜间暖色遮罩**：固定全屏 `pointer-events:none` 的暖色半透明蒙层（暖橙色，透明度由 warmth 决定：0→不显示、1→约 0.06、2→约 0.12），降低蓝光观感。任意主题下都可叠加（用户控制）。z-index 高于内容、低于工具栏。具体混合方式（普通叠加 / multiply）在实现时按浅色与 OLED 两类主题择优，确保两类下都呈"变暖"而非"发灰"。

### 3. 剩余阅读时间估算

新模块 `web/src/reading-time.js`（纯函数，可单测）：

- `estimateMinutes(charsRemaining, cpm)` → `Math.max(1, Math.round(charsRemaining / cpm))`。
- `updateCpm(prevCpm, chars, seconds)` → 指数滑动平均：仅当 `seconds >= 10 && chars >= 20` 时更新，`next = prevCpm*0.7 + (chars/seconds*60)*0.3`，结果夹在 `[150, 1500]`；否则返回 `prevCpm`。
- `loadCpm()/saveCpm(v)`：localStorage key `yantai-cpm`，默认 400（字/分钟）。

阅读页用法：

- 章内剩余字数 = `chapter.wordCount * (1 - position)`（position 为章内滚动比例）。
- 全书剩余字数 = 当前章剩余 + 后续各章 `wordCount` 之和（书架 API 已含每章 wordCount；阅读页用 `book.chapters[i].wordCount`）。
- 工具栏显示：「本章还需 X 分」与「全书约 Y 分」。
- 速度校准：利用现有心跳节奏。阅读页累计「活跃秒数」与「期间滚过的字数」（由 position 变化 × wordCount 估算），每次 cleanup 或每 60 秒调用 `updateCpm` 并 `saveCpm`。初次数据不足时用默认 400。

### 4. 设置面板扩展 + 命名预设

`reader.js` 的设置面板重构为分组：

- **预设**（一行三个按钮，点击批量套用）：
  - 纸书：`{ font:'serif', paragraph:'indent', lineHeight:1.75, letterSpacing:0.02 }`
  - 现代：`{ font:'sans', paragraph:'spaced', lineHeight:1.7, letterSpacing:0 }`
  - 大字舒适：`{ fontScale:+3, lineHeight:1.95, paragraph:'indent' }`
  - （预设只改它列出的键，不动主题/暖色。）
- **字号**：−/档位数/＋（改 fontScale，范围 −3..+8）。
- **行距**：紧/松（±0.05，夹 1.5..2.2，显示当前值）。
- **字间距**：标准(0.02)/无(0)/宽(0.05) 三选一。
- **段落**：缩进 / 段距。
- **字体**：宋 / 黑 / 楷。
- **主题**：宣纸 / 米黄 / 护眼绿 / 墨夜 / 纯黑 / 跟随系统（6 个）。
- **夜间暖色**：关 / 弱 / 强。

所有改动经 `saveSettings()`（已 localStorage + 尽力同步服务端）。面板内当前值即时回显，选中态高亮（沿用现有 `.on` 类）。

### 5. 微交互（第一期）

- **边缘渐隐**：阅读页顶/底各一条固定的渐变遮罩（`linear-gradient` 从 `--bg` 到透明，`pointer-events:none`），制造"文字浮出/隐入"的沉浸感。随主题变（用 `--bg`）。
- **顶部细进度条**：固定顶部 2px 进度条（宽度 = 章内滚动比例 × 100%，`--accent` 色），随滚动更新（节流到 rAF）。
- **进度信息**：底部 `.reader-foot-pos` 与工具栏展示「全书 N%」+「本章还需 X 分」。
- **章节切换淡入**：进入章节时 `.reader-content` 做一次轻微 `fade/translateY` 入场（CSS，180–220ms）。

### 范围外（移至第二期）

- 分页翻页（CSS multi-column + transform）、左/右点击翻页区、横滑手势、翻书音效。
- 划线/笔记、阅读热力图/连读天数、键盘命令面板、TTS、Bionic、查词翻译。

## 架构与文件

```
web/src/
├── settings.js        # 改：升级模型 + 迁移 + 跟随系统 + 应用新变量
├── reading-time.js    # 新：CPM 跟踪 + 剩余时间估算（纯函数，单测）
├── styles.css         # 改：5 主题 + 响应式基准 + 段落变体 + 字间距 + 暖色层 + 渐隐 + 进度条 + 面板
└── views/reader.js    # 改：设置面板扩展、剩余时间、进度条、渐隐容器、跟随系统应用
```

- 单一职责：`reading-time.js` 只管"速度与估算"，不碰 DOM；`settings.js` 只管"读写/迁移/应用"；`reader.js` 负责视图与交互装配。
- 后端、其它视图（shelf/pdf/search/upload）不改。

## 测试

- **`reading-time.js`（vitest，纯函数）**：
  - `estimateMinutes`：正常值、剩余为 0 → 至少 1 分、大数。
  - `updateCpm`：样本足够时滑动平均、样本不足（秒数/字数太小）原样返回、结果夹在 [150,1500]。
- **`settings.js` 迁移（vitest）**：
  - 旧 `{fontSize:20}` → `fontScale:3` 且无 `fontSize` 键。
  - 旧 `{fontSize:17, lineHeight:2.8, theme:'dark'}` → `fontScale:0, lineHeight:2.2, theme:'dark'`。
  - 损坏 JSON → 全默认。
  - 缺键 → DEFAULTS 补齐。
  - （`applySettings` 操作 document，可在 jsdom 环境测或跳过 DOM 部分；迁移与取值逻辑必须可在 node 环境单测——把纯逻辑 `migrate(raw)` 抽成可导出函数。）
- **前端整体**：`npm run build` 通过；部署后真机冒烟：手机/电脑各读一段，确认字号自动一大一小、5 套主题、跟随系统切换、剩余时间显示并随阅读校准、预设一键生效、设置刷新保持、暗色暖色遮罩。
- 后端 44 测试保持绿色（不应受影响）。

## 部署

沿用现有原生 systemd 流程（`docs/deploy.md`）：rsync 代码 → 服务器 `npm run build` → `systemctl restart yantai`。无新依赖、无后端改动。

## 成功标准

- 桌面与手机字号/行宽明显分别适配，不再"一套硬套两端"。
- 5 套主题 + 跟随系统可用；夜间有暖色护眼选项。
- 工具栏显示可信的"本章/全书剩余分钟"，并随实际阅读速度校准。
- 设置面板含字号档位/行距/字间距/段落/字体/主题/暖色，且有 3 个一键预设。
- 排版整体观感对齐标杆（左对齐、合理行宽行距字间距、段落清爽、边缘渐隐）。
