# 砚台

个人小说阅读站——把自己写的 markdown 小说和成品 PDF，做成一个读着舒服的网页。单密码保护，自部署。

> 名字取自项目里第一本小说的主角「陈砚」。设计走「宣纸 · 纸质书」气质：暖米纸色、宋体、首行缩进、朱砂点缀。

## 功能

- **两类书源**：markdown 小说（一本书一个文件夹、按 `第NNN章` 排序）+ 成品 PDF（pdf.js 渲染）。
- **舒适排版**：分设备字号（手机/桌面自动一大一小）、行距、字间距、段落样式（缩进/段距）、宋/黑/楷字体，外加三个一键预设（纸书/现代/大字）。
- **5 套护眼主题**：宣纸 / 米黄 Sepia / 护眼绿 / 墨夜 / 纯黑 OLED，支持跟随系统明暗、夜间暖色遮罩。
- **翻页 + 滚动双模式**：默认分页翻页（CSS multi-column + 平移/淡入/无 动效、横滑/点击/方向键翻页、章末自动续章）；可切回滚动模式，滚动模式下左右滑切上一章/下一章。
- **阅读陪伴**：跨设备阅读进度同步、顶部进度条、「本章/全书还需 X 分钟」估算（按实测阅读速度校准）、阅读时长统计。
- **全文搜索**：≥3 字走 SQLite FTS5 trigram，1–2 字（人名等）回退 LIKE 子串扫描，中文友好。
- **上传**：网页上传 .md/.pdf，或本地 `sync.sh` 批量 rsync 同步写作目录。

## 技术栈

单进程全栈：一个 **Fastify** 进程同时提供 `/api/*` 与前端静态资源。

- 后端：Node.js + Fastify、better-sqlite3（进度/统计/会话/FTS5 搜索）、marked 渲染。
- 前端：**Vite 构建的无框架原生 SPA**（hash 路由），pdf.js 渲染 PDF。
- 数据：书库即文件系统，只有阅读状态入 SQLite。
- 测试：vitest（后端集成测试 + 前端纯函数单测）。

## 本地开发

需要 Node 22+。

```bash
npm install
npm run build          # 构建前端 → web/dist（Fastify 在 dist 存在时才伺服前端）

# 起后端（环境变量配置；NOVEL_PASSWORD 必填）
NOVEL_PASSWORD=dev LIBRARY_DIR=/tmp/lib DATA_DIR=/tmp/data PORT=8787 node src/index.js

npm run web            # 另起 Vite 前端 dev server（代理 /api 到 localhost:8787）
npx vitest run         # 跑全部测试
```

## 书库组织方式

```
LIBRARY_DIR/
├── markdown/
│   └── <书名>/                 # 一本书一个文件夹
│       ├── 第001章_xxx.md      # 按文件名里的「第NNN章」排序
│       └── 第002章_yyy.md      # 标题取正文首个 `# ` 标题
└── pdf/
    └── <书名>.pdf
```

本地写作目录用 `sync.sh` 同步到服务器（只传各书 `正文/*.md`，拍平到 `markdown/<书名>/`）：

```bash
REMOTE=root@<你的服务器> ./sync.sh
```

## 配置（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `NOVEL_PASSWORD` | （必填） | 登录密码，缺失即报错 |
| `PORT` | `8080` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `LIBRARY_DIR` | `/opt/novel-reading/library` | 书库目录 |
| `DATA_DIR` | `/opt/novel-reading/data` | SQLite 数据目录 |
| `TRUST_PROXY` | 关 | 前置反向代理时设 `1`，否则登录限速可被伪造 IP 绕过 |

## 部署

仓库带 `Dockerfile`/`docker-compose.yml`，但实际线上用**原生 Node + systemd**（部分网络环境拉不动 Docker Hub）。完整部署/更新/重装步骤见 [`docs/deploy.md`](docs/deploy.md)。需求/设计/计划文档在 `docs/superpowers/`。

## 许可证

[MIT](LICENSE) © 钱晨 (redhandora)
