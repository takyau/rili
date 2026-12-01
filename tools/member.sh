#!/bin/sh
# 会员名单（去掉封面署名等付费功能）。名单在服务器 /var/lib/rili/members.json，改完立即生效，不用重启。
#   sh tools/member.sh list                       看名单
#   sh tools/member.sh add 12 2027-12-31 某某印务   开通 / 续期：账号编号 到期日 备注
#   sh tools/member.sh del 12                     取消
# 账号编号：用户在网站「封面署名」里点会员功能时，弹窗会显示自己的账号编号。
set -eu
HOST="${RILI_HOST:-ubai-aliyun}"
cmd="${1:-list}"; uid="${2:-}"; until="${3:-}"; note="${4:-}"
case "$cmd" in
  list) ;;
  add) echo "$uid" | grep -Eq '^[0-9]+$' && echo "$until" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || { echo "用法：sh tools/member.sh add 账号编号 到期日(YYYY-MM-DD) 备注"; exit 1; } ;;
  del) echo "$uid" | grep -Eq '^[0-9]+$' || { echo "用法：sh tools/member.sh del 账号编号"; exit 1; } ;;
  *) echo "用法：list | add 编号 到期日 备注 | del 编号"; exit 1 ;;
esac
note_b64=$(printf '%s' "$note" | base64 | tr -d '\n')
ssh "$HOST" "python3 - '$cmd' '$uid' '$until' '$note_b64'" <<'PY'
import base64, json, os, sys, tempfile, time
cmd, uid, until, note = sys.argv[1], sys.argv[2], sys.argv[3], base64.b64decode(sys.argv[4]).decode('utf-8')
path = '/var/lib/rili/members.json'
try:
    data = json.load(open(path, encoding='utf-8'))
except FileNotFoundError:
    data = {}
if cmd == 'add':
    data[uid] = {'plan': 'pro', 'until': until, 'note': note or (data.get(uid) or {}).get('note', ''), 'set': time.strftime('%Y-%m-%d')}
elif cmd == 'del':
    data.pop(uid, None)
if cmd != 'list':
    fd, tmp = tempfile.mkstemp(dir='/var/lib/rili')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.chmod(tmp, 0o640)
    import pwd
    try:
        pw = pwd.getpwnam('rili'); os.chown(tmp, pw.pw_uid, pw.pw_gid)
    except KeyError:
        pass
    os.replace(tmp, path)
today = time.strftime('%Y-%m-%d')
if not data:
    print('（还没有会员）')
for k, v in sorted(data.items(), key=lambda x: int(x[0])):
    print('账号 %-6s 到期 %s%s  %s' % (k, v.get('until'), '' if v.get('until', '') >= today else '（已过期）', v.get('note', '')))
PY
