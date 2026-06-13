# 砚台阅读第二期 · 分页翻页 设计文档

日期：2026-06-13
状态：已确认
分支：`feature/reader-pagination`

## 背景与目标

第一期把排版/主题/剩余时间/设置做好了，但阅读仍是"滚网页"。第二期加**分页翻页**——主流阅读 App（微信读书/Apple Books/Kindle/多看/静读天下）默认行为，沉浸感与进度感的关键。翻页与现有滚动模式**共存**，默认翻页，可在设置切换。

技术路线（已调研）：CSS multi-column + `transform: translateX` 平移，是 epub.js / Apple Books 的事实标准，性能最好、reflowable 友好。不做仿真卷页（WebGL，过时且低配卡）。

## 现状（第一期产物）

`web/src/views/reader.js`（滚动阅读）、`web/src/settings.js`（模型 `{fontScale,lineHeight,letterSpacing,paragraph,font,theme,warmth}` + `migrate`/`applySettings`）、`web/src/reading-time.js`、`web/src/styles.css`（5 主题、响应式字号、渐隐、顶部进度条、暖色层）。进度记录字段 `{chapter, position(章内0–1), percent, updatedAt}`；章节内容来自 `/api/books/:id/chapters/:idx` → `{index,title,content(原始markdown),total}`；`/api/books/:id` 含每章 `wordCount`。

## 已确认的决策

- 两种模式都留，**默认翻页**；设置面板加「翻页/滚动」开关。
- 翻页动效默认 **slide**，可选 slide/fade/none（`cover` 需双层渲染、性价比低，本期不做）。
- 翻书音效默认关。

## 设置模型新增

`settings.js` 的 `DEFAULTS` 增加三键：

```js
mode: 'paginated',   // 'paginated' | 'scroll'
pageAnim: 'slide',   // 'slide' | 'fade' | 'none'
pageSound: false,    // 翻书音效
```

`migrate` 增加白名单校验：`mode∈{paginated,scroll}` 否则 'paginated'；`pageAnim∈{slide,fade,none}` 否则 'slide'；`pageSound` 强制布尔（`=== true`）。`applySettings` 不必为这三键写 CSS 变量（reader.js 直接读 `getSettings()`），但 `pageAnim` 可写 `data-page-anim` 到根便于 CSS 选择动效曲线。迁移测试：旧设置无这三键时补默认；非法值回退。

## 模块边界

### `web/src/paginator.js`（新）

职责：把一段已渲染的内容元素按视口分页，并提供翻页/位置映射。不关心手势、不关心进度上报。

- 纯函数（可单测，node 环境）：
  - `pageCount(scrollWidth, pageWidth, gap)` → `Math.max(1, Math.round((scrollWidth + gap) / (pageWidth + gap)))`
  - `pageForOffset(offsetLeft, pageWidth, gap)` → `Math.round(offsetLeft / (pageWidth + gap))`
  - `nearestPageForFraction(anchors, fraction)` → 给定 `anchors=[{fraction,page}]`（按 fraction 升序），返回 fraction 不超过目标的最后一个 anchor 的 page（找不到则 0）。
- DOM 工厂 `createPager(contentEl, viewportEl, { gap = 40 })` → 对象：
  - `paginate()`：测量 viewport 宽高，给 contentEl 应用多栏样式（`column-width=pageWidth`、`column-gap=gap`、`height=pageHeight`、`column-fill:auto`），计算 `pageCount`，扫描 contentEl 顶层子元素构建 `anchors`（每个元素：`fraction = 累计字符数/总字符数`，`page = pageForOffset(el.offsetLeft,...)`）。
  - `goTo(page, animate)`：钳页码到 `[0,pageCount-1]`，设 `track.style.transform = translateX(-page*(pageWidth+gap))`，`animate` 决定是否带过渡。
  - `pageToFraction(page)` / `fractionToPage(fraction)`：用 anchors 互转。
  - `get pageCount` / `get currentPage`。
  - `destroy()`：清理内联样式。
- 实现注记：contentEl 外面包一层 `.pager-track`（被 transform 平移），track 外是 `.pager-viewport`（overflow hidden、固定高）。多栏作用在 contentEl 上。pageWidth = viewport.clientWidth。

### `web/src/views/reader.js`（改，编排者）

按 `getSettings().mode` 分流：

- **scroll 模式**：完全沿用第一期逻辑（竖向滚动、scrollY 进度、渐隐显示）。
- **paginated 模式**：渲染分页视口，用 paginator 分页，绑定手势/按键，按页算进度/ETA，隐藏边缘渐隐。

公共部分（书/章获取、错误兜底、目录、设置面板、主题、心跳、章节缓存、预加载、cleanup）共用。模式切换：设置面板点「翻页/滚动」→ `saveSettings({mode})` → 重新渲染当前章并保持位置（调用一个 `rerender()`：以当前 `position` 重新进入 renderReader 逻辑）。

手势/按键（仅 paginated）：
- 触摸：`touchstart` 记 startX/起始 translateX；`touchmove` 跟手拖动（拖动期间禁用过渡）；`touchend` 距离 > 视口宽 22% 或快速 fling 则翻页，否则回弹。
- 点击区：左 1/4 上一页、右 1/4 下一页、中间 toggle 工具栏。
- 键盘：← / PageUp / (Shift+Space) 上一页；→ / PageDown / Space 下一页。
- 章节边界：超过末页→载入下一章（`fetchChapter(idx+1)`）渲染第一页；首页再往前→上一章末页。

## 阅读位置模型（跨模式 + 抗重排）

- 仍用 `progress.position`（章内 0–1）。
- scroll 模式：position = `scrollY / maxScroll`（现状不变）。
- paginated 模式：position = `pageToFraction(currentPage)`（当前页首元素的字符占比）。
- 保存/恢复：进入章节时取服务端 `position`，paginated 模式 `goTo(fractionToPage(position), false)`；scroll 模式按现状 scrollTo。
- 重新分页后：记录重排前 `currentFraction = pageToFraction(currentPage)` → `paginate()` → `goTo(fractionToPage(currentFraction), false)`，位置不丢。
- 跨模式切换：position 含义近似（都为章内 0–1 单调推进），切换时按对方解释跳转，允许小幅偏差（个人站可接受）。
- 全书百分比：`(idx + position) / chapter.total`，不变。

## 重新分页触发

- 设置变更中影响排版度量的：`fontScale / lineHeight / letterSpacing / paragraph / font`（`theme`/`warmth` 不影响度量，跳过）。在 paginated 模式下，设置面板这些键改动后调用 `repaginate()`（保位重排）。
- 窗口 `resize` 与屏幕方向变化：节流（如 150ms）后 `repaginate()`。
- cleanup 时移除 resize 监听。

## 与第一期整合

- **顶部进度条**：paginated 模式宽度 = `(currentPage+1)/pageCount`；scroll 模式按现状。
- **剩余时间 ETA**：剩余字数 = `curWords * (1 - position)`（position 取当前页字符占比），复用 `estimateMinutes`；底部显示「第 X/Y 页 · 本章 N 分 · 全书约 M 分」（scroll 模式仍显示「本章 N 分 · 全书约 M 分」）。
- **CPM 校准**：paginated 模式以"翻过的页对应字符数 / 经过时间"采样（心跳里按 position 增量算，与 scroll 模式同公式 `updateCpm`）。
- **边缘渐隐**：paginated 模式隐藏（`.reader-fade` 不渲染或 display:none）；scroll 模式保留。
- **主题/字号/字间距/段落/预设/暖色**：全部照旧；改动若影响度量则在 paginated 模式触发重排。
- **章节淡入**：保留。

## CSS（styles.css 新增）

- `.pager-viewport`：`position:relative; overflow:hidden; height:100dvh;`（占满屏幕；文字上下左右留白由内层内边距提供，`pageWidth = viewport.clientWidth`、列高 = `viewport.clientHeight`，内边距吃进文本区）。
- `.pager-track`：`will-change:transform`；按 pageAnim：slide 用 transform 220ms 过渡、fade 用 opacity 过渡、none 无过渡。
- 分页正文：`.pager-content`（即多栏容器）每页内边距、首行缩进/段落变体复用 `[data-paragraph]` 规则、字号/行距/字间距复用现有变量。
- `slide`：track 平移带 transform 过渡。`fade`：translate 瞬时、靠 track opacity 淡出淡入（reader.js 翻页时切 opacity）。`none`：无过渡瞬时。
- 底部页码指示 `.pager-foot`（第 X / Y 页）。

## 错误处理

- 分页测量在隐藏/零尺寸视口时（pageWidth≤0）：pageCount 退化为 1，不崩。
- 章节内容为空：单页空内容，正常显示。
- 触摸与点击冲突：拖动超过阈值像素才视为滑动，否则视为点击（避免轻触被当滑动）。
- 重排期间用户正在拖动：以最近一次 paginate 结果为准，拖动结束后再校正。

## 测试

- **`paginator.js` 纯函数（vitest，node）**：
  - `pageCount`：scrollWidth 恰好整数页、非整数页向上取整、单页（scrollWidth≤pageWidth）→ 1、pageWidth 0 → 1（不崩）。
  - `pageForOffset`：offset 0 → 页 0、offset 接近一页宽 → 页 1、含 gap 的整数倍。
  - `nearestPageForFraction`：fraction 命中 anchor、落在两 anchor 间取前者、小于首个 → 0、空 anchors → 0。
- **`settings.js` 迁移**：增三键的默认补齐与非法值回退（扩充现有 settings.test.js）。
- DOM 驱动的 createPager / 手势 / 重排：真机冒烟（jsdom 无布局，不强测）。
- 真机验证清单：手机横滑+点击翻页、电脑方向键、改字号即时重排且不丢位置、翻页/滚动切换保位、章节边界过渡、三种动效、音效开关、5 主题在分页下正常、剩余时间与页码正确。
- 后端 44 + 既有前端测试保持绿。

## 部署

沿用 systemd 流程（`docs/deploy.md`）：rsync → 服务器 `npm run build` → `systemctl restart yantai`。无新依赖、无后端改动。

## 范围外

仿真卷页（WebGL）、桌面双栏、自动翻页、TTS、音量键翻页、硬件亮度。

## 成功标准

- 默认进入翻页模式，手机横滑/点击、电脑方向键都能顺畅翻页，动画跟手（slide 220ms）。
- 改字号/行距/字体后即时重新分页且回到原来读到的地方。
- 翻页/滚动可在设置切换，切换后停在原位置附近。
- 章节翻到末页自然过渡下一章。
- 顶部进度条、页码、剩余时间在分页模式下正确；5 主题/设置全部生效。
