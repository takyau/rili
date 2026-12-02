#!/usr/bin/env python3
"""备份出问题时发一封邮件提醒。借用 Mood 的阿里云邮件推送（发信地址 no-reply@mail.theubai.cn），只用 Python 标准库。

  python3 alert.py <标题> <正文>

配置 /etc/rili/alert.json（不进仓库）：
  {"to": "收件邮箱", "from": "no-reply@mail.theubai.cn", "role": "UBAI-Mood-DirectMail"}
没有这个文件就什么都不做。
"""
import base64
import datetime
import hashlib
import hmac
import html
import json
import os
import secrets
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oss_put import role_creds  # noqa: E402

CONF = os.environ.get('RILI_ALERT_CONF', '/etc/rili/alert.json')


def enc(s):
    return urllib.parse.quote(str(s), safe='-_.~')


def send(subject, text):
    if not os.path.exists(CONF):
        return False
    with open(CONF, encoding='utf-8') as f:
        c = json.load(f)
    akid, secret, token = role_creds(c.get('role', 'UBAI-Mood-DirectMail'))
    body = ('<div style="font-family:-apple-system,\'PingFang SC\',sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#4a0d1a">'
            '<p style="font-size:20px;font-weight:600;margin:0 0 14px">%s</p>'
            '<pre style="white-space:pre-wrap;font:15px/1.7 ui-monospace,Menlo,monospace;background:#fbf7f0;border:1px solid #ecd9b6;border-radius:10px;padding:14px;margin:0">%s</pre>'
            '<p style="color:#9a6b2c;font-size:14px;margin:18px 0 0">日历工房 · 服务器 theubai.cn</p></div>') % (html.escape(subject), html.escape(text))
    p = {
        'AccessKeyId': akid, 'Action': 'SingleSendMail', 'AccountName': c.get('from', 'no-reply@mail.theubai.cn'),
        'AddressType': '1', 'Format': 'JSON', 'FromAlias': '日历工房', 'HtmlBody': body, 'RegionId': 'cn-hangzhou',
        'ReplyToAddress': 'false', 'SignatureMethod': 'HMAC-SHA1', 'SignatureNonce': secrets.token_hex(16),
        'SignatureVersion': '1.0', 'Subject': subject, 'ToAddress': c['to'], 'Version': '2015-11-23',
        'Timestamp': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'SecurityToken': token,
    }
    q = '&'.join('%s=%s' % (enc(k), enc(p[k])) for k in sorted(p))
    sig = base64.b64encode(hmac.new((secret + '&').encode(), ('GET&%2F&' + enc(q)).encode(), hashlib.sha1).digest()).decode()
    with urllib.request.urlopen('https://dm.aliyuncs.com/?%s&Signature=%s' % (q, enc(sig)), timeout=15) as r:
        res = json.loads(r.read().decode() or '{}')
    if res.get('Code'):
        raise SystemExit('邮件没发出去：%s' % (res.get('Message') or res['Code']))
    return True


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    print('已发提醒' if send(sys.argv[1], sys.argv[2]) else '没有 alert.json，跳过')
