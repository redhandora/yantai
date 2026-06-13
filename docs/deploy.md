# 部署与日常更新

服务器：root@8.140.51.86（阿里云 ECS，Alibaba Cloud Linux 3，cn-beijing，实例 i-2ze6vegt1u09dvwcez5x）
站点：http://8.140.51.86:8080（80 端口被 derper 占用）

## 实际采用的部署方式：原生 Node + systemd

> 原计划用 Docker，但该服务器在中国大陆，**无法拉取 Docker Hub 镜像**（manifest 能解析、blob 下载全部 EOF，试过 daocloud / 1panel / 1ms / rat.dev 均失败）。
> 改为原生部署：从 npmmirror（淘宝镜像，可达）装 Node，本机编译 better-sqlite3，systemd 托管进程。
> 仓库里的 `Dockerfile` / `docker-compose.yml` 保留，供日后有可用镜像源的环境使用。

服务器现状（已完成，无需重做）：
- Node v22.20.0 装在 `/usr/local`（来自 npmmirror），`/usr/bin/node`、`/usr/bin/npm` 已建软链
- 编译工具：`gcc-c++`、`make`、`python3.11`（node-gyp 需要 3.8+）
- 代码在 `/opt/novel-reading/app/`，含 `.npmrc`（registry/disturl 指向 npmmirror、python 指向 3.11）
- 密码在 `/opt/novel-reading/.env`（`NOVEL_PASSWORD=...`，权限 600）
- 书库 `/opt/novel-reading/library/{markdown,pdf}`，数据库 `/opt/novel-reading/data/novel.db`
- systemd 服务 `yantai`（开机自启，崩溃自动重启）

## ⚠️ 唯一待办（需你在阿里云控制台操作一次）

公网访问被安全组拦在 8080 端口。进入：
**阿里云控制台 → ECS → 实例 i-2ze6vegt1u09dvwcez5x → 安全组 → 配置规则 → 入方向 → 手动添加**
- 协议类型：自定义 TCP
- 端口范围：8080/8080
- 授权对象：0.0.0.0/0（仅你自己用、且有密码保护，可填 0.0.0.0/0；想更稳可只填你的家庭/手机出口 IP）

放行后浏览器打开 http://8.140.51.86:8080 即可。

> 不想动安全组也能临时访问：本地执行 `ssh -L 8080:localhost:8080 root@8.140.51.86`，
> 然后浏览器开 http://localhost:8080 —— 走 SSH 隧道，不暴露公网。

## 日常使用

- **同步小说**：本地写作目录跑 `./sync.sh`（把每本书的 `正文/*.md` 推到服务器，最多 60 秒生效）
- **传 PDF**：网页「上传」页直接传，或 `scp 某书.pdf root@8.140.51.86:/opt/novel-reading/library/pdf/`
- **看日志**：`ssh root@8.140.51.86 'journalctl -u yantai -f'`
- **重启服务**：`ssh root@8.140.51.86 'systemctl restart yantai'`
- **改密码**：编辑 `/opt/novel-reading/.env` 后 `systemctl restart yantai`

## 更新代码（改了前端/后端之后）

本地（在仓库根目录）：

    rsync -az --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers --exclude .claude --exclude docs \
      ./ root@8.140.51.86:/opt/novel-reading/app/

服务器：

    cd /opt/novel-reading/app
    npm ci          # 依赖有变动时才需要（.npmrc 已配好镜像与编译器）
    npm run build   # 前端有变动时重建 web/dist
    systemctl restart yantai
    curl -s localhost:8080/api/health   # 期望 {"ok":true}

## 数据备份

进度 / 阅读时长 / 设置都在 `/opt/novel-reading/data/novel.db`。定期：

    scp root@8.140.51.86:/opt/novel-reading/data/novel.db ~/backup/

## 首次部署做过的事（备查，重装系统时参考）

1. 装 rsync：`dnf install -y rsync`
2. 装 Node：从 `https://registry.npmmirror.com/-/binary/node/latest-v22.x/node-v22.20.0-linux-x64.tar.gz` 下载（注意 `curl -L` 跟随跳转），解压到 `/usr/local --strip-components=1`，软链到 `/usr/bin`
3. 装编译器：`dnf install -y gcc-c++ make python3.11`
4. 同步代码到 `/opt/novel-reading/app/`
5. 写 `app/.npmrc`：
   ```
   registry=https://registry.npmmirror.com
   disturl=https://registry.npmmirror.com/-/binary/node
   python=/usr/bin/python3.11
   ```
6. 写 `/opt/novel-reading/.env`：`NOVEL_PASSWORD=<密码>`（chmod 600）
7. `cd app && npm ci && npm run build`
8. 写 `/etc/systemd/system/yantai.service`（见下），`systemctl daemon-reload && systemctl enable --now yantai`
9. 阿里云安全组放行 TCP 8080

systemd 单元 `/etc/systemd/system/yantai.service`：

    [Unit]
    Description=Yantai novel reading site
    After=network.target

    [Service]
    Type=simple
    WorkingDirectory=/opt/novel-reading/app
    ExecStart=/usr/local/bin/node src/index.js
    EnvironmentFile=/opt/novel-reading/.env
    Environment=PORT=8080
    Environment=HOST=0.0.0.0
    Environment=LIBRARY_DIR=/opt/novel-reading/library
    Environment=DATA_DIR=/opt/novel-reading/data
    Environment=NODE_ENV=production
    Restart=always
    RestartSec=3
    User=root

    [Install]
    WantedBy=multi-user.target
