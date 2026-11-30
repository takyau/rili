#!/bin/sh
# 发布到阿里云 ECS（nginx 静态站点）
#   网站目录：/var/www/rili/releases/<时间戳>，current 软链接整体切换，保留最近 5 个版本可回滚
#   用法：sh tools/deploy-aliyun.sh            # 发布当前代码
#        sh tools/deploy-aliyun.sh rollback   # 回滚到上一个版本
set -eu
HOST="${RILI_HOST:-ubai-aliyun}"
BASE=/var/www/rili
cd "$(dirname "$0")/.."

if [ "${1:-}" = "rollback" ]; then
  ssh "$HOST" "cd $BASE && prev=\$(ls -1 releases | sort | tail -2 | head -1) && ln -sfn releases/\$prev current.tmp && mv -Tf current.tmp current && echo 已回滚到 \$prev"
  exit 0
fi

node tools/verify.mjs > /dev/null || { echo '校验未通过，已停止发布'; exit 1; }
REL=$(date +%Y%m%d%H%M%S)
ssh "$HOST" "mkdir -p $BASE/releases/$REL"
rsync -az --delete --exclude '.*' --exclude 'tools' --exclude 'README.md' ./ "$HOST:$BASE/releases/$REL/"
ssh "$HOST" "cd $BASE && chmod -R a+rX releases/$REL && ln -sfn releases/$REL current.tmp && mv -Tf current.tmp current \
  && ls -1 releases | sort | head -n -5 | xargs -r -I{} rm -rf releases/{} && echo 已发布 $REL"
