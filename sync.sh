#!/usr/bin/env bash
# 把本地小说正文同步到砚台服务器。
# 用法: ./sync.sh   （可用环境变量覆盖 NOVELS_DIR / REMOTE / REMOTE_DIR）
set -euo pipefail

NOVELS_DIR="${NOVELS_DIR:-$HOME/Projects/novels}"
REMOTE="${REMOTE:-root@8.140.51.86}"
REMOTE_DIR="${REMOTE_DIR:-/opt/novel-reading/library/markdown}"

synced=0
for book in "$NOVELS_DIR"/*/; do
  name="$(basename "$book")"
  [ -d "${book}正文" ] || continue   # 没有正文目录的不是书，跳过
  echo "==> 同步《${name}》"
  rsync -av --delete \
    --include='*.md' --exclude='*' \
    "${book}正文/" "${REMOTE}:${REMOTE_DIR}/${name}/"
  synced=$((synced + 1))
done

if [ "$synced" -eq 0 ]; then
  echo "在 $NOVELS_DIR 下没有找到包含 正文/ 的书目录" >&2
  exit 1
fi
echo "完成：同步了 $synced 本书。网站最多 60 秒后生效（书库缓存 TTL）。"
