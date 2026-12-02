#!/bin/sh
# 发布到阿里云 ECS
#   网页：/var/www/rili/releases/<时间戳>，current 软链接整体切换，保留最近 5 个版本可回滚
#   云端保存服务：/srv/rili-api/rili_api.py（rili-api.service），数据在 /var/lib/rili（发布不会动数据）
#   用法：sh tools/deploy-aliyun.sh            发布当前代码（网页 + 云端保存服务 + nginx 片段）
#        sh tools/deploy-aliyun.sh rollback   网页回滚到上一个版本
#        sh tools/deploy-aliyun.sh setup      第一次：建服务账号、数据目录、systemd 服务
set -eu
HOST="${RILI_HOST:-ubai-aliyun}"
BASE=/var/www/rili
cd "$(dirname "$0")/.."

if [ "${1:-}" = "rollback" ]; then
  ssh "$HOST" "cd $BASE && prev=\$(ls -1 releases | sort | tail -2 | head -1) && ln -sfn releases/\$prev current.tmp && mv -Tf current.tmp current && echo 已回滚到 \$prev"
  exit 0
fi
if [ "${1:-}" = "setup" ]; then
  ssh "$HOST" "mkdir -p /tmp/rili-setup" && scp -q server/setup.sh server/rili-api.service "$HOST:/tmp/rili-setup/"
  ssh "$HOST" "sh /tmp/rili-setup/setup.sh && rm -rf /tmp/rili-setup"
  exit 0
fi

for f in js/*.js js/data/*.js sw.js; do node --check "$f" || { echo "$f 有语法错误，已停止发布"; exit 1; }; done
node tools/verify.mjs > /dev/null || { echo '校验未通过，已停止发布'; exit 1; }
python3 -m py_compile server/rili_api.py server/wxpay.py
REL=$(date +%Y%m%d%H%M%S)
# 1) 云端保存服务
rsync -az server/rili_api.py server/wxpay.py server/backup.sh server/oss_put.py server/alert.py "$HOST:/srv/rili-api/"
scp -q server/rili.locations.conf "$HOST:/tmp/rili.locations.conf"
ssh "$HOST" "set -e; chmod 644 /srv/rili-api/rili_api.py /srv/rili-api/wxpay.py; chmod 755 /srv/rili-api/backup.sh; chmod 644 /srv/rili-api/oss_put.py /srv/rili-api/alert.py
  if ! cmp -s /tmp/rili.locations.conf /etc/nginx/snippets/rili.locations.conf; then
    cp /etc/nginx/snippets/rili.locations.conf /etc/nginx/snippets/rili.locations.conf.bak-$REL 2>/dev/null || true
    cp /tmp/rili.locations.conf /etc/nginx/snippets/rili.locations.conf
    if nginx -t 2>/dev/null; then systemctl reload nginx; echo 'nginx 片段已更新'; else cp /etc/nginx/snippets/rili.locations.conf.bak-$REL /etc/nginx/snippets/rili.locations.conf; echo 'nginx 片段有误，已恢复'; exit 1; fi
  fi
  rm -f /tmp/rili.locations.conf
  systemctl restart rili-api && sleep 1 && systemctl is-active rili-api >/dev/null && curl -sf http://127.0.0.1:8095/api/health >/dev/null && echo '云端保存服务正常'"
# 2) 网页
ssh "$HOST" "mkdir -p $BASE/releases/$REL"
rsync -az --delete --exclude '.*' --exclude 'tools' --exclude 'server' --exclude 'README.md' --exclude 'CLAUDE.md' ./ "$HOST:$BASE/releases/$REL/"
ssh "$HOST" "cd $BASE && chmod -R a+rX releases/$REL && ln -sfn releases/$REL current.tmp && mv -Tf current.tmp current \
  && ls -1 releases | sort | head -n -5 | xargs -r -I{} rm -rf releases/{} && echo 已发布 $REL"
