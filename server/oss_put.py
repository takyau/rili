#!/usr/bin/env python3
"""把一个文件上传到阿里云对象存储（OSS），只用 Python 标准库。给每天的备份做异地副本用。

  python3 oss_put.py <本地文件> <对象名>        例：python3 oss_put.py /var/backups/rili/rili-20261202.tar.gz rili/rili-20261202.tar.gz

配置 /etc/rili/oss.json：
  {"endpoint": "oss-cn-hangzhou-internal.aliyuncs.com", "bucket": "ubai-rili-backup", "role": "UBAI-Mood-DirectMail"}
  · role：服务器（ECS）绑定的 RAM 角色（和 Mood 发邮件共用，加了 rili-backup-write 这条权限）。上传时向本机元数据服务要一张临时通行证，服务器上不存任何密钥；
    也可以改用 "access_key_id" / "access_key_secret"。
  · endpoint 用「内网」地址（-internal），同地域的服务器上传不收流量费；
  · 备份这条权限只能「往这个桶的 rili/ 目录里放文件」，读不了、删不了——服务器万一被攻破，也动不了已有的异地备份。
"""
import base64
import email.utils
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.request

CONF = os.environ.get('RILI_OSS_CONF', '/etc/rili/oss.json')


def role_creds(role):
    """服务器角色的临时通行证（几小时有效），每次现取。先要一张元数据令牌（加固模式也能用）"""
    md = 'http://100.100.100.200/latest/'
    req = urllib.request.Request(md + 'api/token', method='PUT', headers={'X-aliyun-ecs-metadata-token-ttl-seconds': '600'})
    with urllib.request.urlopen(req, timeout=5) as r:
        tok = r.read().decode()
    req = urllib.request.Request(md + 'meta-data/ram/security-credentials/' + role, headers={'X-aliyun-ecs-metadata-token': tok})
    with urllib.request.urlopen(req, timeout=5) as r:
        t = json.loads(r.read().decode())
    return t['AccessKeyId'], t['AccessKeySecret'], t['SecurityToken']


def put(path, key):
    with open(CONF, encoding='utf-8') as f:
        c = json.load(f)
    akid, secret, token = c.get('access_key_id'), c.get('access_key_secret'), None
    if c.get('role'):
        akid, secret, token = role_creds(c['role'])
    with open(path, 'rb') as f:
        data = f.read()
    md5 = base64.b64encode(hashlib.md5(data).digest()).decode()
    ctype = 'application/gzip'
    date = email.utils.formatdate(usegmt=True)
    # OSS 签名（V1）：VERB \n Content-MD5 \n Content-Type \n Date \n [x-oss-* 头] /bucket/key
    oss_h = ('x-oss-security-token:%s\n' % token) if token else ''
    sts = 'PUT\n%s\n%s\n%s\n%s/%s/%s' % (md5, ctype, date, oss_h, c['bucket'], key)
    sig = base64.b64encode(hmac.new(secret.encode(), sts.encode(), hashlib.sha1).digest()).decode()
    url = 'https://%s.%s/%s' % (c['bucket'], c['endpoint'], key)
    headers = {'Content-MD5': md5, 'Content-Type': ctype, 'Date': date, 'Authorization': 'OSS %s:%s' % (akid, sig)}
    if token:
        headers['x-oss-security-token'] = token
    req = urllib.request.Request(url, data=data, method='PUT', headers=headers)
    with urllib.request.urlopen(req, timeout=120) as r:  # OSS 会核对 Content-MD5，传坏了会拒收
        if r.status != 200:
            raise SystemExit('上传失败：HTTP %s' % r.status)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    try:
        put(sys.argv[1], sys.argv[2])
    except urllib.error.HTTPError as e:
        raise SystemExit('上传失败：HTTP %s %s' % (e.code, e.read()[:300].decode('utf-8', 'replace')))
    print('已上传 %s' % sys.argv[2])
