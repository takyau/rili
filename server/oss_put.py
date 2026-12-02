#!/usr/bin/env python3
"""把一个文件上传到阿里云对象存储（OSS），只用 Python 标准库。给每天的备份做异地副本用。

  python3 oss_put.py <本地文件> <对象名>        例：python3 oss_put.py /var/backups/rili/rili-20261202.tar.gz rili/rili-20261202.tar.gz

配置 /etc/rili/oss.json（root 所有，权限 600）：
  {"endpoint": "oss-cn-hangzhou-internal.aliyuncs.com", "bucket": "存储桶名", "access_key_id": "...", "access_key_secret": "..."}
  · endpoint 用「内网」地址（-internal），同地域的服务器上传不收流量费；
  · 这个 AccessKey 只给「往这个桶的 rili/ 目录里放文件」的权限，读不了、删不了——服务器万一被攻破，也动不了已有的异地备份。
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


def put(path, key):
    with open(CONF, encoding='utf-8') as f:
        c = json.load(f)
    with open(path, 'rb') as f:
        data = f.read()
    md5 = base64.b64encode(hashlib.md5(data).digest()).decode()
    ctype = 'application/gzip'
    date = email.utils.formatdate(usegmt=True)
    # OSS 签名（V1）：VERB \n Content-MD5 \n Content-Type \n Date \n /bucket/key
    sts = 'PUT\n%s\n%s\n%s\n/%s/%s' % (md5, ctype, date, c['bucket'], key)
    sig = base64.b64encode(hmac.new(c['access_key_secret'].encode(), sts.encode(), hashlib.sha1).digest()).decode()
    url = 'https://%s.%s/%s' % (c['bucket'], c['endpoint'], key)
    req = urllib.request.Request(url, data=data, method='PUT', headers={
        'Content-MD5': md5, 'Content-Type': ctype, 'Date': date,
        'Authorization': 'OSS %s:%s' % (c['access_key_id'], sig)})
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
