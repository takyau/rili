#!/bin/sh
# 日历工房 · 每天自动备份用户数据（作品、照片、会员名单、订单流水）
#   装在服务器 /srv/rili-api/backup.sh，由 /etc/cron.d/rili-backup 每天 03:30 运行；同时传一份到阿里云对象存储（异地副本）
#   备份放在 /var/backups/rili/rili-<日期>.tar.gz（只有 root 能读），保留最近 14 天
#   不备份 pay-keys/（那是从支付密钥文件临时生成的，密钥本身在 /etc/rili，不放进备份）
# 还原某一天（先停服务）：
#   systemctl stop rili-api && mv /var/lib/rili /var/lib/rili.before-restore \
#     && tar xzf /var/backups/rili/rili-YYYYMMDD.tar.gz -C /var/lib && systemctl start rili-api
set -eu
HERE=$(dirname "$0")
# 出问题就发邮件提醒（配置 /etc/rili/alert.json，见 alert.py）；提醒本身发不出去也只记一笔
alert() { /usr/bin/python3 "$HERE/alert.py" "日历工房备份出问题了" "$1" >> /var/backups/rili/backup.log 2>&1 || true; }
trap 'rc=$?; if [ $rc -ne 0 ]; then echo "$(date "+%F %T") 备份失败（退出码 $rc）" >> /var/backups/rili/backup.log; alert "$(date "+%F %T") 本机备份没做成（退出码 $rc）。看服务器 /var/backups/rili/backup.log"; fi' EXIT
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
# 异地副本：阿里云对象存储（配置 /etc/rili/oss.json，见 oss_put.py）。传不上去不影响本机备份，只记一笔
if [ -f /etc/rili/oss.json ]; then
  if out=$(/usr/bin/python3 "$HERE/oss_put.py" "$DEST/rili-$day.tar.gz" "rili/rili-$day.tar.gz" 2>&1); then
    echo "$(date '+%F %T') 异地副本已上传 rili/rili-$day.tar.gz" >> "$DEST/backup.log"
  else
    echo "$(date '+%F %T') 异地副本上传失败：$out" >> "$DEST/backup.log"
    alert "$(date '+%F %T') 本机备份已做好，但传到阿里云对象存储失败：
$out"
  fi
fi
