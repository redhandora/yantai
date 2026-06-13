# 部署与日常更新

服务器：root@8.140.51.86（阿里云 Linux 3，Docker 已装）
站点：http://8.140.51.86:8080（80 被 derper 占用）

## 前置（手动一次）

阿里云控制台 → 安全组 → 入方向放行 TCP 8080。

## 首次部署

本地执行：

    rsync -av --exclude node_modules --exclude .git --exclude web/dist --exclude data --exclude .superpowers --exclude .claude --exclude docs \
      ./ root@8.140.51.86:/opt/novel-reading/app/
    scp docker-compose.yml root@8.140.51.86:/opt/novel-reading/

服务器执行：

    cd /opt/novel-reading
    mkdir -p library/markdown library/pdf data
    echo 'NOVEL_PASSWORD=<你的密码>' > .env && chmod 600 .env
    docker compose up -d --build
    curl -s localhost:8080/api/health    # {"ok":true}

然后本地跑 ./sync.sh 同步小说正文。

## 日常

- 同步小说：本地 ./sync.sh（60 秒内生效）
- 传 PDF：网页「上传」页，或 scp x.pdf root@8.140.51.86:/opt/novel-reading/library/pdf/
- 更新代码：重跑上面的 rsync，然后服务器 cd /opt/novel-reading && docker compose up -d --build
- 看日志：docker logs -f yantai

## 数据备份

进度/统计都在 /opt/novel-reading/data/novel.db，定期
scp root@8.140.51.86:/opt/novel-reading/data/novel.db ~/backup/ 即可。
