#!/bin/sh
# 服务器第一次初始化（只需运行一次）：sh tools/deploy-aliyun.sh setup
set -eu
id rili >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin rili
mkdir -p /srv/rili-api /var/lib/rili && chown rili:rili /var/lib/rili && chmod 700 /var/lib/rili
cp /tmp/rili-setup/rili-api.service /etc/systemd/system/rili-api.service
systemctl daemon-reload && systemctl enable rili-api >/dev/null 2>&1
echo "初始化完成"
