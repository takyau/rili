#!/usr/bin/env python3
"""日历工房 · 云端保存（只用 Python 标准库）

台历跟着 UBAI 账号走：设计（尺寸、配色、取景……）和用户自己上传的照片存在服务器上，换设备登录就能接着做。
模板配图不上传：国风配图按参数在新设备上重画，示范照片从网站重新取。

  python3 server/rili_api.py --port 8095 --state ./state      本机预览

上线：nginx 把 theubai.cn/rili/api/ 转到 127.0.0.1:8095/api/（见 server/rili.locations.conf）。
登录：不另设账号，把请求里的 UBAI 账号 Cookie（ubai_sid）转给本机账号服务 /api/me 核对身份。
存储：/var/lib/rili/u/<账号编号>/project.json 与 img/<sha256>；每个账号只能读写自己的目录。
会员：/var/lib/rili/members.json，{"<账号编号>": {"plan": "pro", "until": "2027-12-31", "note": "备注"}}；
      用 tools/member.sh 增删。到期日当天仍有效。前端用 GET /api/plan 查询（只查自己的）。
注销：账号服务删除账号时调用本机 /internal/purge，日历数据一并删除（这个地址 nginx 不转发，外网访问不到）。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ACCOUNT_API = os.environ.get('RILI_ACCOUNT_API', 'http://127.0.0.1:8094')
ORIGINS = {o.strip() for o in os.environ.get('RILI_ORIGINS', 'https://theubai.cn,https://www.theubai.cn').split(',') if o.strip()}
MAX_IMG = 25 * 1024 * 1024          # 单张照片上限
MAX_TOTAL = 400 * 1024 * 1024       # 每个账号的照片总量上限
MAX_JSON = 256 * 1024               # 设计数据上限
HASH_RE = re.compile(r'^[0-9a-f]{64}$')
KEY_RE = re.compile(r'^(all|cover|year|logo|qr|m([1-9]|1[0-2]))$')
SAMPLE_RE = re.compile(r'^img/samples/[a-z0-9-]{1,40}\.jpg$')
TYPES = {'image/jpeg': b'\xff\xd8\xff', 'image/png': b'\x89PNG', 'image/webp': b'RIFF'}

_locks = {}
_locks_guard = threading.Lock()
_auth_cache = {}
_hits = {}


def lock_for(uid):
    with _locks_guard:
        return _locks.setdefault(uid, threading.Lock())


def now():
    return int(time.time())


class ApiError(Exception):
    def __init__(self, code, msg):
        super().__init__(msg)
        self.code, self.msg = code, msg


# ---------------------------------------------------------------- 会员
_members = {'mtime': None, 'data': {}}


def plan_of(base, uid):
    """读会员名单（文件改了才重读），返回 {plan, until}；不在名单或已过期 = 免费"""
    path = os.path.join(base, 'members.json')
    try:
        mt = os.path.getmtime(path)
        if mt != _members['mtime']:
            with open(path, encoding='utf-8') as f:
                _members['data'] = json.load(f) or {}
            _members['mtime'] = mt
    except FileNotFoundError:
        _members['data'], _members['mtime'] = {}, None
    except (OSError, ValueError) as e:
        print('[会员名单读取失败] %r' % e, flush=True)
    m = _members['data'].get(str(int(uid))) or {}
    until = str(m.get('until') or '')
    if m.get('plan') in ('pro',) and re.match(r'^\d{4}-\d{2}-\d{2}$', until) and until >= time.strftime('%Y-%m-%d', time.localtime()):
        return {'plan': m['plan'], 'until': until}
    return {'plan': 'free', 'until': None}


# ---------------------------------------------------------------- 存储
class Store:
    def __init__(self, base):
        self.base = os.path.abspath(base)
        os.makedirs(os.path.join(self.base, 'u'), exist_ok=True)

    def udir(self, uid):
        return os.path.join(self.base, 'u', str(int(uid)))

    def project_path(self, uid):
        return os.path.join(self.udir(uid), 'project.json')

    def prev_path(self, uid):
        # 两台设备改法不同时，被替换下来的那一份：留着，可以一键换回（照片也一并保留）
        return os.path.join(self.udir(uid), 'project.prev.json')

    def load_prev(self, uid):
        try:
            with open(self.prev_path(uid), encoding='utf-8') as f:
                return json.load(f)
        except (FileNotFoundError, ValueError):
            return None

    def _prune(self, uid, *projs):
        used = set()
        for pr in projs:
            if pr:
                used |= {m['hash'] for m in pr['images'].values() if m.get('kind') == 'upload'}
        d = os.path.join(self.udir(uid), 'img')
        if os.path.isdir(d):  # 当前和备份都用不到的照片立即删除
            for e in os.scandir(d):
                if e.is_file() and e.name not in used:
                    os.remove(e.path)
        return used

    def img_path(self, uid, h):
        if not HASH_RE.match(h):
            raise ApiError(400, '图片编号不对')
        return os.path.join(self.udir(uid), 'img', h)

    def load(self, uid):
        try:
            with open(self.project_path(uid), encoding='utf-8') as f:
                return json.load(f)
        except FileNotFoundError:
            return None

    def has_img(self, uid, h):
        return os.path.exists(self.img_path(uid, h))

    def used(self, uid):
        d = os.path.join(self.udir(uid), 'img')
        try:
            return sum(e.stat().st_size for e in os.scandir(d) if e.is_file())
        except FileNotFoundError:
            return 0

    @staticmethod
    def _atomic_write(path, data):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
        os.replace(tmp, path)

    def save(self, uid, proj, base):
        with lock_for(uid):
            cur = self.load(uid)
            ver = cur['version'] if cur else 0
            if base is not None and int(base) != ver:
                raise ApiError(409, '账号里的台历在别的设备上更新过')
            proj['version'] = ver + 1
            proj['updated'] = now()
            if base is None and cur:  # 强制覆盖（两台设备改法不同）：被替换的那份存成备份
                self._atomic_write(self.prev_path(uid), json.dumps(cur, ensure_ascii=False).encode('utf-8'))
            self._atomic_write(self.project_path(uid), json.dumps(proj, ensure_ascii=False).encode('utf-8'))
            self._prune(uid, proj, self.load_prev(uid))
            used = {m['hash'] for m in proj['images'].values() if m.get('kind') == 'upload'}
            return proj, sorted(h for h in used if not self.has_img(uid, h))

    def swap(self, uid):
        """当前这份和备份互换（「换回另一份」）"""
        with lock_for(uid):
            cur, prev = self.load(uid), self.load_prev(uid)
            if not cur or not prev:
                raise ApiError(404, '没有可以换回的另一份')
            prev = dict(prev, version=cur['version'] + 1, updated=now())
            self._atomic_write(self.prev_path(uid), json.dumps(cur, ensure_ascii=False).encode('utf-8'))
            self._atomic_write(self.project_path(uid), json.dumps(prev, ensure_ascii=False).encode('utf-8'))
            return prev

    def put_img(self, uid, h, data, ctype):
        if hashlib.sha256(data).hexdigest() != h:
            raise ApiError(400, '照片在传输中损坏了，请重试')
        magic = TYPES.get(ctype)
        if not magic or not data.startswith(magic) or (ctype == 'image/webp' and data[8:12] != b'WEBP'):
            raise ApiError(415, '只能保存 JPG、PNG、WebP 照片')
        with lock_for(uid):
            proj = self.load(uid) or {'images': {}}
            if h not in {m.get('hash') for m in proj['images'].values()}:
                raise ApiError(409, '这张照片不在当前台历里')
            if self.has_img(uid, h):
                return
            if self.used(uid) + len(data) > MAX_TOTAL:
                raise ApiError(413, '账号里的照片太多了（上限 400 MB），请删掉一些再试')
            self._atomic_write(self.img_path(uid, h), data)

    def purge(self, uid):
        shutil.rmtree(self.udir(uid), ignore_errors=True)


# ---------------------------------------------------------------- 校验设计数据
def clean_project(body):
    st = body.get('state')
    imgs = body.get('images')
    if not isinstance(st, dict) or not isinstance(imgs, dict) or len(imgs) > 18:
        raise ApiError(400, '台历数据不完整')
    out = {}
    for k, m in imgs.items():
        if not KEY_RE.match(str(k)) or not isinstance(m, dict):
            raise ApiError(400, '台历数据不完整')
        crop = m.get('crop') or {}
        c = {'zoom': min(6.0, max(1.0, float(crop.get('zoom', 1)))), 'cx': min(1.0, max(0.0, float(crop.get('cx', .5)))), 'cy': min(1.0, max(0.0, float(crop.get('cy', .5))))}
        base = {'w': int(m.get('w') or 0), 'h': int(m.get('h') or 0), 'name': str(m.get('name') or '')[:80], 'crop': c}
        kind = m.get('kind')
        if kind == 'upload':
            h = str(m.get('hash') or '')
            if not HASH_RE.match(h) or m.get('type') not in TYPES:
                raise ApiError(400, '照片信息不对')
            out[k] = dict(base, kind='upload', hash=h, type=m['type'])
        elif kind == 'gen':
            out[k] = dict(base, kind='gen', seed=int(m.get('seed') or 1), month=min(12, max(0, int(m.get('month') or 0))), mood=str(m.get('mood') or 'qing')[:12])
        elif kind == 'sample':
            src = str(m.get('src') or '')
            if not SAMPLE_RE.match(src):
                raise ApiError(400, '示范照片地址不对')
            out[k] = dict(base, kind='sample', src=src)
        else:
            raise ApiError(400, '照片信息不对')
    return {'state': st, 'images': out}


# ---------------------------------------------------------------- 身份：问账号服务
def whoami(cookie_header):
    m = re.search(r'(?:^|;\s*)ubai_sid=([A-Za-z0-9_-]{16,80})', cookie_header or '')
    if not m:
        return None
    tok = m.group(1)
    key = hashlib.sha256(tok.encode()).hexdigest()
    hit = _auth_cache.get(key)
    if hit and hit[1] > time.time():
        return hit[0]
    req = urllib.request.Request(ACCOUNT_API + '/api/me', headers={'Cookie': 'ubai_sid=' + tok})
    try:
        with urllib.request.urlopen(req, timeout=4) as r:
            uid = int(json.loads(r.read())['user']['id'])
    except Exception:
        return None
    _auth_cache[key] = (uid, time.time() + 60)
    if len(_auth_cache) > 5000:
        _auth_cache.clear()
    return uid


def limit(key, n, per):
    t = time.time()
    q = [x for x in _hits.get(key, []) if x > t - per]
    if len(q) >= n:
        raise ApiError(429, '操作太频繁了，请稍后再试')
    q.append(t)
    _hits[key] = q


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = 'rili-api'
    store = None

    def log_message(self, fmt, *a):
        sys.stdout.write('%s %s\n' % (self.log_date_time_string(), fmt % a))

    def _send(self, code, obj=None, body=None, ctype='application/json; charset=utf-8', headers=None):
        data = body if body is not None else json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        if body is None:
            self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def _read(self, cap):
        n = int(self.headers.get('Content-Length') or 0)
        if n > cap:
            raise ApiError(413, '文件太大了（单张照片不超过 25 MB）' if cap == MAX_IMG else '数据太大了')
        return self.rfile.read(n) if n else b''

    def _user(self):
        uid = whoami(self.headers.get('Cookie'))
        if not uid:
            raise ApiError(401, '请先登录')
        return uid

    def _origin_ok(self):
        o = self.headers.get('Origin')
        if o and o not in ORIGINS:
            raise ApiError(403, '来源不对')

    def _ip(self):
        return self.headers.get('X-Real-IP') or self.client_address[0]

    def _dispatch(self, m):
        p = self.path.split('?', 1)[0]
        S = self.store
        try:
            if p == '/internal/purge' and m == 'POST':  # 只给本机账号服务用：nginx 不转发 /internal/
                if self.client_address[0] not in ('127.0.0.1', '::1') or self.headers.get('X-Real-IP'):
                    raise ApiError(404, 'not found')
                uid = int(json.loads(self._read(1024) or b'{}').get('uid') or 0)
                if uid > 0:
                    S.purge(uid)
                return self._send(200, {'ok': True})
            if p == '/api/health':
                return self._send(200, {'ok': True})
            if not p.startswith('/api/'):
                raise ApiError(404, 'not found')
            if m != 'GET':
                self._origin_ok()
            uid = self._user()
            limit('%s:%s' % (uid, m), 600, 600)
            if p == '/api/plan' and m == 'GET':
                return self._send(200, dict(plan_of(S.base, uid), uid=uid))
            if p == '/api/project' and m == 'GET':
                proj = S.load(uid)
                if proj:
                    missing = [x['hash'] for x in proj['images'].values() if x.get('kind') == 'upload' and not S.has_img(uid, x['hash'])]
                    proj = dict(proj, missing=missing)
                return self._send(200, {'project': proj})
            if p == '/api/project' and m == 'PUT':
                body = json.loads(self._read(MAX_JSON) or b'{}')
                proj, missing = S.save(uid, clean_project(body), None if body.get('force') else body.get('base', 0))
                return self._send(200, {'version': proj['version'], 'updated': proj['updated'], 'missing': missing})
            if p == '/api/project/swap' and m == 'POST':
                pr = S.swap(uid)
                return self._send(200, {'version': pr['version'], 'updated': pr['updated']})
            if p == '/api/project' and m == 'DELETE':
                S.purge(uid)
                return self._send(200, {'ok': True})
            if p.startswith('/api/img/'):
                h = p[len('/api/img/'):]
                if m == 'PUT':
                    S.put_img(uid, h, self._read(MAX_IMG), (self.headers.get('Content-Type') or '').split(';')[0].strip())
                    return self._send(200, {'ok': True})
                if m == 'GET':
                    path = S.img_path(uid, h)
                    proj = S.load(uid) or {'images': {}}
                    meta = next((x for x in proj['images'].values() if x.get('hash') == h), None)
                    if not meta or not os.path.exists(path):
                        raise ApiError(404, '照片不存在')
                    with open(path, 'rb') as f:
                        data = f.read()
                    return self._send(200, body=data, ctype=meta['type'], headers={'Cache-Control': 'private, max-age=31536000, immutable'})
            raise ApiError(404, 'not found')
        except ApiError as e:
            return self._send(e.code, {'error': e.msg})
        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            return self._send(400, {'error': '数据格式不对'})
        except Exception as e:  # noqa: BLE001
            print('[错误] %r' % e, flush=True)
            return self._send(500, {'error': '服务器出错了，请稍后再试'})

    def do_GET(self):
        self._dispatch('GET')

    def do_PUT(self):
        self._dispatch('PUT')

    def do_POST(self):
        self._dispatch('POST')

    def do_DELETE(self):
        self._dispatch('DELETE')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--port', type=int, default=8095)
    ap.add_argument('--state', default='/var/lib/rili')
    a = ap.parse_args()
    Handler.store = Store(a.state)
    print('日历工房云端保存 http://%s:%d  数据 %s  账号服务 %s' % (a.host, a.port, a.state, ACCOUNT_API), flush=True)
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()


if __name__ == '__main__':
    main()
