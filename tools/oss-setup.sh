#!/bin/sh
# 设置异地备份（阿里云对象存储 OSS）：在你自己的电脑上运行，按提示填。
# AccessKey Secret 输入时不显示，直接写到服务器 /etc/rili/oss.json（root 所有，权限 600），不留在本机。
#   sh tools/oss-setup.sh
set -eu
HOST="${RILI_HOST:-ubai-aliyun}"
cd "$(dirname "$0")/.."
printf '存储桶名称（如 ubai-rili-backup）：'; read -r BUCKET
printf 'AccessKey ID：'; read -r AKID
printf 'AccessKey Secret（输入时不显示）：'; stty -echo; read -r AKSECRET; stty echo; echo
[ -n "$BUCKET" ] && [ -n "$AKID" ] && [ -n "$AKSECRET" ] || { echo '有一项没填，已取消'; exit 1; }
scp -q server/backup.sh server/oss_put.py "$HOST:/srv/rili-api/"
printf '%s\n%s\n%s\n' "$BUCKET" "$AKID" "$AKSECRET" | ssh "$HOST" '/usr/bin/python3 -c "
import json, os, sys
b, i, s = [x.strip() for x in sys.stdin.read().split(chr(10))[:3]]
os.umask(0o077)
json.dump({\"endpoint\": \"oss-cn-hangzhou-internal.aliyuncs.com\", \"bucket\": b, \"access_key_id\": i, \"access_key_secret\": s}, open(\"/etc/rili/oss.json\", \"w\"))
os.chmod(\"/etc/rili/oss.json\", 0o600)
" && chmod 755 /srv/rili-api/backup.sh && /srv/rili-api/backup.sh && tail -2 /var/backups/rili/backup.log'
