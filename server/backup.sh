#!/bin/sh
# 日历工房 · 每天自动备份用户数据（作品、照片、会员名单、订单流水）
#   装在服务器 /srv/rili-api/backup.sh，由 /etc/cron.d/rili-backup 每天 03:30 运行
#   备份放在 /var/backups/rili/rili-<日期>.tar.gz（只有 root 能读），保留最近 14 天
#   不备份 pay-keys/（那是从支付密钥文件临时生成的，密钥本身在 /etc/rili，不放进备份）
# 还原某一天（先停服务）：
#   systemctl stop rili-api && mv /var/lib/rili /var/lib/rili.before-restore \
#     && tar xzf /var/backups/rili/rili-YYYYMMDD.tar.gz -C /var/lib && systemctl start rili-api
set -eu
SRC=/var/lib/rili
DEST=/var/backups/rili
KEEP_DAYS=14
umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"
day=$(date +%Y%m%d)
tmp="$DEST/.rili-$day.tar.gz.tmp"
tar czf "$tmp" -C /var/lib --exclude='rili/pay-keys' rili
tar tzf "$tmp" > /dev/null   # 能完整读出来才算数
mv -f "$tmp" "$DEST/rili-$day.tar.gz"
find "$DEST" -name 'rili-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date '+%F %T') 备份完成 $(du -h "$DEST/rili-$day.tar.gz" | cut -f1)" >> "$DEST/backup.log"
