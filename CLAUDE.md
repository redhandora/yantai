# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

「砚台」是一个**个人**小说阅读站：阅读自写的 markdown 小说与成品 PDF，单密码保护，部署在阿里云服务器（线上状态、密码、部署细节见 Claude 记忆与 `docs/deploy.md`）。

## 常用命令

```bash
npm test                       # vitest（watch）
npx vitest run                 # 跑全部测试一次
npx vitest run tests/auth.test.js          # 单个测试文件
npx vitest run web/src/paginator.test.js   # 前端纯函数测试
npm run build                  # Vite 构建前端 → web/dist（Fastify 在 dist 存在时才伺服前端）
npm run web                    # Vite 前端 dev server（代理 /api 到 localhost:8787）
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/lib DATA_DIR=/tmp/data PORT=8787 node src/index.js  # 起后端
```

测试分两类：后端在 `tests/`（node 环境，用 `tests/helpers.js` 的 `makeApp` 起内存 SQLite + 注入登录）；前端**纯函数**单测就近放在 `web/src/*.test.js`。`vitest.config.js` 排除了 `.claude/`（subagent 工作树会被误扫成重复测试）。前端的 DOM/手势逻辑无自动化测试，靠 `npm run build` + 真机冒烟。

## 架构大图

**单进程全栈**：一个 Fastify 进程（`src/index.js` → `src/app.js`）同时提供 `/api/*` 和前端静态资源。前端是 Vite 构建的**无框架原生 SPA**（hash 路由），构建产物 `web/dist` 由 `@fastify/static` 伺服，非 `/api` 路径回退到 `index.html`。**改了前端必须 `npm run build` 后端才看得到。**

**书库即文件系统**（`src/library.js`，核心领域逻辑）：`LIBRARY_DIR/markdown/<书名>/*.md` 和 `LIBRARY_DIR/pdf/*.pdf`。`createLibrary` 带 60s TTL + 文件指纹（路径+mtime+size）缓存：指纹变化才重扫，重扫触发 `onChange` → `rebuildIndex` 重建 FTS 索引。书 ID 约定贯穿前后端：markdown 书 `md:<文件夹名>`、PDF `pdf:<文件名>`；章节按文件名里的 `第NNN章` 数字排序，标题取正文首个 `# ` 标题。**注意没有「正文」层级**——`sync.sh` 同步时把本地 `<书>/正文/*.md` 拍平到服务器 `markdown/<书>/`。

**SQLite**（`src/db.js`，better-sqlite3）：表 `sessions / progress / reading_time / settings` + FTS5 虚拟表 `chapters_fts`（`tokenize='trigram'`）。书库内容本身不入库，只有阅读状态入库。

**鉴权**（`src/auth.js`）：单密码（`NOVEL_PASSWORD` 环境变量），sha256+timingSafeEqual 校验，签发 30 天 `sid` cookie；`onRequest` 钩子守卫所有 `/api/*`（白名单 `/api/login`、`/api/health`）；登录限速。直连部署默认不信任代理；前置反代时设 `TRUST_PROXY=1`，否则限速可被 `X-Forwarded-For` 伪造绕过。

**全文搜索**（`src/search.js`）：查询 ≥3 字走 FTS5 trigram `MATCH`，1–2 字（人名等）回退 `LIKE` 子串扫描——中文短词 trigram 索引不到。PDF 不做全文索引。

**配置**（`src/config.js`）：全部走环境变量。`NOVEL_PASSWORD` 必填（缺失即抛错），`PORT`(默认 8080) / `HOST` / `LIBRARY_DIR`(默认 `/opt/novel-reading/library`) / `DATA_DIR`(默认 `/opt/novel-reading/data`)。

### 前端要点（读多个文件才看得清的部分）

- **设置**（`web/src/settings.js`）：`migrate(raw)` 是**唯一的归一化入口**——`getSettings`/`saveSettings`/`pullServerSettings` 都过它，负责旧版迁移与非法值兜底。改设置模型时只在这里加键 + 校验。字号用**相对档位** `fontScale`（CSS 基准 `--reader-base-size` 手机 17 / 桌面 20 由媒体查询给，`applySettings` 写 `--reader-step`），所以一个设置在两种设备上自动一大一小。主题/段落/暖色/翻页动效通过 `<html>` 上的 `data-*` 属性驱动 CSS。
- **阅读页**（`web/src/views/reader.js`）：一个 `renderReader` 内有 `mount()`/`activeCleanup` 结构，按 `getSettings().mode` 分流**滚动**与**翻页**两套引擎，共用外壳/设置面板/进度/ETA/心跳。切模式调 `rerender(positionOf())` 先卸载再重挂、保位。阅读位置统一用章内 `position`(0–1)：滚动模式 = scrollY 占比，翻页模式 = 当前页首字符占比；章节边界跳转用模块级 `enterHint` 传递「进入末页」。
- **分页**（`web/src/paginator.js`）：CSS multi-column + `translateX` 平移（epub.js/Apple Books 同款）。纯计算函数（`pageCount`/`pageForOffset`/`nearestPageForFraction`）有单测；`createPager` 是 DOM 工厂。改字号等度量后必须 `paginate()` 再 `goTo(...)` 保位。
- **API 客户端**（`web/src/api.js`）：401 自动触发登录页；写请求带 `keepalive`（关标签页时进度仍能上报）。

## 流程与文档

需求/设计/计划都在 `docs/superpowers/specs/` 与 `docs/superpowers/plans/`（按日期+主题命名）。本项目用 brainstorm → 写 spec → 写计划 → subagent 驱动逐任务实现（每任务 spec 合规 + 代码质量两段审查）的流程开发。

## 部署（重要：不是 Docker）

仓库里有 `Dockerfile`/`docker-compose.yml`，但**线上没用 Docker**——服务器在中国大陆拉不动 Docker Hub 镜像。实际是**原生 Node 22 + systemd**（服务名 `yantai`），npm 走 npmmirror。完整部署/更新/重装步骤见 `docs/deploy.md`。日常更新：rsync 源码到服务器 → `npm run build` → `systemctl restart yantai`。本地写作目录用 `./sync.sh` 同步小说正文。
