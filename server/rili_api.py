#!/usr/bin/env python3
"""日历工房 · 云端保存（只用 Python 标准库）

台历跟着 UBAI 账号走：设计（尺寸、配色、取景……）和用户自己上传的照片存在服务器上，换设备登录就能接着做。
模板配图不上传：国风配图按参数在新设备上重画，示范照片从网站重新取。

  python3 server/rili_api.py --port 8095 --state ./state      本机预览

上线：nginx 把 theubai.cn/rili/api/ 转到 127.0.0.1:8095/api/（见 server/rili.locations.conf）。
登录：不另设账号，把请求里的 UBAI 账号 Cookie（ubai_sid）转给本机账号服务 /api/me 核对身份。
存储：/var/lib/rili/u/<账号编号>/p/<作品编号>.json（每份作品一个文件，另有 .prev.json 备份）与 img/<sha256>（各作品共用）；
      每个账号只能读写自己的目录。旧版只有一份 project.json，第一次访问时复制进 p/ 成为第一份作品（原文件留作回滚备份）。
      删除作品先进回收站（文件里记 deleted 时间），30 天后自动清掉。
送一份：/var/lib/rili/gifts/<链接编号>/gift.json + img/（作品当时的快照，照片用硬链接），30 天后自动清掉；
      对方登录后「收下」，在他的账号里新建一份副本。原作品之后怎么改都不影响链接里的那份。
会员：/var/lib/rili/members.json，{"<账号编号>": {"plan": "pro", "until": "2027-12-31", "note": "备注"}}；
      用 tools/member.sh 增删。到期日当天仍有效。前端用 GET /api/plan 查询（只查自己的）。
注销：账号服务删除账号时调用本机 /internal/purge，日历数据一并删除（这个地址 nginx 不转发，外网访问不到）。
会员支付：微信支付电脑扫码付（server/wxpay.py），和 UBAI Chat 共用商户号。密钥 /etc/rili/wechatpay.json（权限 600）；
      没有这个文件时，网页照旧显示「联系 UBAI 开通」。订单 /var/lib/rili/orders/<订单号>.json，流水 orders/log.txt。
      付款成功（微信通知或页面查单，谁先到算谁，只开通一次）→ members.json 里该账号到期日顺延一年。
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

ACCOUNT_API = os.environ.get('RILI_ACCOUNT_API', 'http://127.0.0.1:8094')
ORIGINS = {o.strip() for o in os.environ.get('RILI_ORIGINS', 'https://theubai.cn,https://www.theubai.cn').split(',') if o.strip()}
MAX_IMG = 25 * 1024 * 1024          # 单张照片上限
MAX_TOTAL = 400 * 1024 * 1024       # 每个账号的照片总量上限（免费）
MAX_TOTAL_PRO = 2048 * 1024 * 1024  # 会员：2 GB
MAX_JSON = 256 * 1024               # 设计数据上限
PRICE_FEN = int(os.environ.get('RILI_PRICE_FEN', '9900'))      # 年度会员价：分（99 元）
PLANS = {  # 年度 / 季度。台历是季节生意：旺季三个月，季度会员门槛低；四个季度 156 元，衬得年费划算
    'year': {'fen': PRICE_FEN, 'months': 12, 'name': '1 年'},
    'quarter': {'fen': int(os.environ.get('RILI_PRICE_Q_FEN', '3900')), 'months': 3, 'name': '1 季度'},
}
PAY_TEST_UIDS = {int(x) for x in os.environ.get('RILI_PAY_TEST_UIDS', '').split(',') if x.strip().isdigit()}  # 上线前真钱测试：这些账号只付 1 分钱


def price_for(uid, plan='year'):
    return 1 if int(uid) in PAY_TEST_UIDS else PLANS[plan]['fen']


PAY_FILE = os.environ.get('RILI_WECHATPAY_FILE', '/etc/rili/wechatpay.json')
PAY_NOTIFY = os.environ.get('RILI_PAY_NOTIFY', 'https://theubai.cn/rili/api/pay/notify')
PAY_API = os.environ.get('RILI_WECHATPAY_API', 'https://api.mch.weixin.qq.com')
ORDER_RE = re.compile(r'^RL\d{14}[0-9a-f]{8}$')
MAX_PROJECTS = 60                   # 每个账号最多存多少份作品（不算回收站）
TRASH_DAYS = 30                     # 回收站保留天数
MAX_THUMB = 80 * 1024               # 作品缩略图（JPEG data URL）上限
PID_RE = re.compile(r'^[0-9a-f]{12}$')
GIFT_RE = re.compile(r'^[A-Za-z0-9_-]{12}$')
GIFT_DAYS = 30                      # 「送一份」链接有效天数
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


# ---------------------------------------------------------------- 会员支付
_pay = {'mtime': None, 'obj': None}
_pay_lock = threading.Lock()


def pay_of(base):
    """微信支付：密钥文件在就开，文件改了自动重读；没有文件 = 没开通在线支付"""
    try:
        mt = os.path.getmtime(PAY_FILE)
    except OSError:
        _pay['mtime'], _pay['obj'] = None, None
        return None
    if mt != _pay['mtime']:
        try:
            import wxpay
            _pay['obj'] = wxpay.WxPay(PAY_FILE, os.path.join(base, 'pay-keys'), PAY_API)
        except Exception as e:  # noqa: BLE001
            print('[微信支付未启用] %r' % e, flush=True)
            _pay['obj'] = None
        _pay['mtime'] = mt
    return _pay['obj']


def _odir(base):
    d = os.path.join(base, 'orders')
    os.makedirs(d, exist_ok=True)
    return d


def _order_path(base, no):
    if not ORDER_RE.match(no or ''):
        raise ApiError(404, '订单不存在')
    return os.path.join(_odir(base), no + '.json')


def _read_order(base, no):
    try:
        with open(_order_path(base, no), encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        raise ApiError(404, '订单不存在')


def _write_json(path, obj, mode=0o640):
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def _plus_months(d, n):
    import calendar
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    return d.replace(year=y, month=m, day=min(d.day, calendar.monthrange(y, m)[1]))


def fulfil(base, no, txn, total, via):
    """付款成功：只开通一次（订单已是 paid 就直接返回）；到期日从「今天」或「还没到期的到期日」往后顺延一年"""
    import datetime
    with _pay_lock:
        o = _read_order(base, no)
        if o.get('status') == 'paid':
            return o
        if int(total) != int(o['total']):
            print('[支付金额不符] %s 应付 %s 实付 %s' % (no, o['total'], total), flush=True)
            raise ApiError(400, '金额不对')
        path = os.path.join(base, 'members.json')
        try:
            with open(path, encoding='utf-8') as f:
                members = json.load(f) or {}
        except FileNotFoundError:
            members = {}
        key = str(int(o['uid']))
        cur = members.get(key) or {}
        today = datetime.date.today()
        start = today
        try:
            u = datetime.date.fromisoformat(cur.get('until') or '')
            if cur.get('plan') == 'pro' and u >= today:
                start = u
        except ValueError:
            pass
        until = _plus_months(start, int(o.get('months') or 12)).isoformat()
        members[key] = {'plan': 'pro', 'until': until, 'note': cur.get('note') or '微信支付', 'set': today.isoformat(), 'order': no}
        _write_json(path, members)
        o.update(status='paid', paid=now(), txn=txn, via=via, until=until)
        _write_json(_order_path(base, no), o)
        with open(os.path.join(_odir(base), 'log.txt'), 'a', encoding='utf-8') as f:
            f.write('%s\t%s\t账号 %s\t%.2f 元\t%s\t到期 %s\t%s\t%s\n' % (time.strftime('%Y-%m-%d %H:%M:%S'), no, key, int(total) / 100, PLANS.get(o.get('plan') or 'year', PLANS['year'])['name'], until, txn, via))
        print('[会员开通] 账号 %s 订单 %s 到期 %s（%s）' % (key, no, until, via), flush=True)
        return o


# ---------------------------------------------------------------- 存储
class Store:
    def __init__(self, base):
        self.base = os.path.abspath(base)
        os.makedirs(os.path.join(self.base, 'u'), exist_ok=True)

    def udir(self, uid):
        return os.path.join(self.base, 'u', str(int(uid)))

    def pdir(self, uid):
        return os.path.join(self.udir(uid), 'p')

    def path(self, uid, pid, prev=False):
        if not PID_RE.match(pid or ''):
            raise ApiError(400, '作品编号不对')
        return os.path.join(self.pdir(uid), pid + ('.prev.json' if prev else '.json'))

    @staticmethod
    def _read(path):
        try:
            with open(path, encoding='utf-8') as f:
                return json.load(f)
        except (FileNotFoundError, ValueError):
            return None

    @staticmethod
    def _atomic_write(path, data):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
        os.replace(tmp, path)

    def _write(self, path, proj):
        self._atomic_write(path, json.dumps(proj, ensure_ascii=False).encode('utf-8'))

    def _migrate(self, uid):
        """旧版的一份 project.json → 复制成 p/<新编号>.json（调用方持锁）。
        原文件留着不动：万一回滚到旧版服务，用户仍能看到作品；p/ 目录一建好就不再迁移。"""
        old = os.path.join(self.udir(uid), 'project.json')
        if not os.path.exists(old) or os.path.isdir(self.pdir(uid)):
            return
        pid = secrets.token_hex(6)
        os.makedirs(self.pdir(uid) + '.tmp', exist_ok=True)
        oldprev = os.path.join(self.udir(uid), 'project.prev.json')
        if os.path.exists(oldprev):
            shutil.copyfile(oldprev, os.path.join(self.pdir(uid) + '.tmp', pid + '.prev.json'))
        shutil.copyfile(old, os.path.join(self.pdir(uid) + '.tmp', pid + '.json'))
        os.replace(self.pdir(uid) + '.tmp', self.pdir(uid))  # 整个目录一次到位，不会迁到一半

    def _ids(self, uid):
        try:
            return [e.name[:-5] for e in os.scandir(self.pdir(uid)) if e.name.endswith('.json') and not e.name.endswith('.prev.json') and PID_RE.match(e.name[:-5])]
        except FileNotFoundError:
            return []

    def _all(self, uid):
        """全部作品（含回收站）：[(pid, proj)]；顺手清掉回收站里过期的（调用方持锁）"""
        self._migrate(uid)
        out = []
        for pid in self._ids(uid):
            pr = self._read(self.path(uid, pid))
            if not pr:
                continue
            if pr.get('deleted') and pr['deleted'] < now() - TRASH_DAYS * 86400:
                for f in (self.path(uid, pid), self.path(uid, pid, True)):
                    try:
                        os.remove(f)
                    except FileNotFoundError:
                        pass
                continue
            out.append((pid, pr))
        return out

    def _used_hashes(self, uid, items=None):
        used = set()
        for pid, pr in (items if items is not None else self._all(uid)):
            for x in (pr, self._read(self.path(uid, pid, True))):
                if x:
                    used |= {m['hash'] for m in x['images'].values() if m.get('kind') == 'upload'}
        return used

    def _prune(self, uid):
        used = self._used_hashes(uid)
        d = os.path.join(self.udir(uid), 'img')
        if os.path.isdir(d):  # 哪份作品（含备份、回收站）都用不到的照片立即删除
            for e in os.scandir(d):
                if e.is_file() and e.name not in used:
                    os.remove(e.path)

    @staticmethod
    def summary(pid, pr):
        st = pr.get('state') or {}
        strip = st.get('strip') if isinstance(st.get('strip'), dict) else {}
        # 没起名时自动用的名字：企业信息条里的公司名 > 页眉文字（前端再退到「尺寸 · 日期」）
        auto = (strip.get('name') if strip.get('on') else '') or st.get('headerText') or ''
        return {'id': pid, 'name': pr.get('name') or '', 'auto': clean_name(auto), 'created': pr.get('created') or pr.get('updated'),
                'updated': pr.get('updated'), 'version': pr.get('version'),
                'deleted': pr.get('deleted'), 'thumb': pr.get('thumb') or '',
                'year': st.get('year'), 'paper': st.get('paper'), 'mode': st.get('mode')}

    def listing(self, uid):
        with lock_for(uid):
            items = sorted(self._all(uid), key=lambda x: -(x[1].get('updated') or 0))
        live = [self.summary(p, x) for p, x in items if not x.get('deleted')]
        trash = [self.summary(p, x) for p, x in items if x.get('deleted')]
        return live, trash

    def default_pid(self, uid):
        """没指定作品时（旧版页面）：最近改过的那份"""
        with lock_for(uid):
            items = [x for x in self._all(uid) if not x[1].get('deleted')]
        return max(items, key=lambda x: x[1].get('updated') or 0)[0] if items else None

    def load(self, uid, pid):
        with lock_for(uid):
            self._migrate(uid)
            pr = self._read(self.path(uid, pid))
        if not pr or pr.get('deleted'):
            return None
        return pr

    def has_img(self, uid, h):
        return os.path.exists(self.img_path(uid, h))

    def img_path(self, uid, h):
        if not HASH_RE.match(h):
            raise ApiError(400, '图片编号不对')
        return os.path.join(self.udir(uid), 'img', h)

    def cap(self, uid):
        """照片总量上限：会员 2 GB，免费 400 MB"""
        return MAX_TOTAL_PRO if plan_of(self.base, uid)['plan'] == 'pro' else MAX_TOTAL

    def full_msg(self, uid):
        if self.cap(uid) == MAX_TOTAL_PRO:
            return '账号里的照片已满 2 GB，请删掉一些作品再试'
        return '账号里的照片已满 400 MB，请删掉一些作品再试；开通会员可存 2 GB'

    def used(self, uid):
        d = os.path.join(self.udir(uid), 'img')
        try:
            return sum(e.stat().st_size for e in os.scandir(d) if e.is_file())
        except FileNotFoundError:
            return 0

    def _missing(self, uid, proj):
        used = {m['hash'] for m in proj['images'].values() if m.get('kind') == 'upload'}
        return sorted(h for h in used if not self.has_img(uid, h))

    def create(self, uid, proj):
        with lock_for(uid):
            if len([1 for _, x in self._all(uid) if not x.get('deleted')]) >= MAX_PROJECTS:
                raise ApiError(409, '作品太多了（最多 %d 份），请先删掉一些' % MAX_PROJECTS)
            pid = secrets.token_hex(6)
            proj = dict(proj, version=1, updated=now(), created=now())
            self._write(self.path(uid, pid), proj)
            return pid, proj, self._missing(uid, proj)

    def copy(self, uid, src, name):
        with lock_for(uid):
            pr = self._read(self.path(uid, src))
        if not pr or pr.get('deleted'):
            raise ApiError(404, '这份作品不存在')
        pr = {k: v for k, v in pr.items() if k not in ('version', 'updated', 'deleted', 'created')}
        pr['name'] = name
        return self.create(uid, pr)

    def save(self, uid, pid, proj, base):
        with lock_for(uid):
            self._migrate(uid)
            cur = self._read(self.path(uid, pid))
            if cur and cur.get('deleted'):
                raise ApiError(410, '这份作品已删除')
            ver = cur['version'] if cur else 0
            if base is not None and int(base) != ver:
                raise ApiError(409, '这份作品在别的设备上更新过')
            if not cur and len([1 for _, x in self._all(uid) if not x.get('deleted')]) >= MAX_PROJECTS:
                raise ApiError(409, '作品太多了（最多 %d 份），请先删掉一些' % MAX_PROJECTS)
            if cur:  # 名字、缩略图、新建时间没传就沿用
                for k in ('name', 'thumb', 'created'):
                    if k not in proj and k in cur:
                        proj[k] = cur[k]
            proj['version'] = ver + 1
            proj['updated'] = now()
            if base is None and cur:  # 强制覆盖（两台设备改法不同）：被替换的那份存成备份
                self._write(self.path(uid, pid, True), cur)
            self._write(self.path(uid, pid), proj)
            self._prune(uid)
            return proj, self._missing(uid, proj)

    def swap(self, uid, pid):
        """当前这份和备份互换（「换回另一份」）"""
        with lock_for(uid):
            cur, prev = self._read(self.path(uid, pid)), self._read(self.path(uid, pid, True))
            if not cur or not prev or cur.get('deleted'):
                raise ApiError(404, '没有可以换回的另一份')
            prev = dict(prev, version=cur['version'] + 1, updated=now(), name=cur.get('name', ''))
            self._write(self.path(uid, pid, True), cur)
            self._write(self.path(uid, pid), prev)
            return prev

    def update(self, uid, pid, fn):
        """改名、删除（进回收站）、恢复：不动设计内容，也不改版本号（正在编辑这份的设备照常保存，不会误判成冲突）"""
        with lock_for(uid):
            self._migrate(uid)
            pr = self._read(self.path(uid, pid))
            if not pr:
                raise ApiError(404, '这份作品不存在')
            fn(pr)
            self._write(self.path(uid, pid), pr)
            return pr

    def restore(self, uid, pid):
        with lock_for(uid):
            if len([1 for _, x in self._all(uid) if not x.get('deleted')]) >= MAX_PROJECTS:
                raise ApiError(409, '作品太多了（最多 %d 份），请先删掉一些' % MAX_PROJECTS)
        return self.update(uid, pid, lambda pr: pr.pop('deleted', None))

    def img_meta(self, uid, h):
        with lock_for(uid):
            items = self._all(uid)
        for pid, pr in items:
            for x in (pr, self._read(self.path(uid, pid, True))):
                if x:
                    m = next((m for m in x['images'].values() if m.get('hash') == h), None)
                    if m:
                        return m
        return None

    def put_img(self, uid, h, data, ctype):
        if hashlib.sha256(data).hexdigest() != h:
            raise ApiError(400, '照片在传输中损坏了，请重试')
        magic = TYPES.get(ctype)
        if not magic or not data.startswith(magic) or (ctype == 'image/webp' and data[8:12] != b'WEBP'):
            raise ApiError(415, '只能保存 JPG、PNG、WebP 照片')
        with lock_for(uid):
            if h not in self._used_hashes(uid):
                raise ApiError(409, '这张照片不在你的作品里')
            if self.has_img(uid, h):
                return
            if self.used(uid) + len(data) > self.cap(uid):
                raise ApiError(413, self.full_msg(uid))
            self._atomic_write(self.img_path(uid, h), data)

    def purge(self, uid):
        shutil.rmtree(self.udir(uid), ignore_errors=True)
        try:  # 注销账号：他送出去、还没过期的链接一并删掉
            for e in os.scandir(self.gdir()):
                g = self._read(os.path.join(e.path, 'gift.json'))
                if g and g.get('from') == int(uid):
                    shutil.rmtree(e.path, ignore_errors=True)
        except FileNotFoundError:
            pass

    # ------------------------------------------------ 送一份
    def gdir(self, token=None):
        d = os.path.join(self.base, 'gifts')
        if token is None:
            return d
        if not GIFT_RE.match(token or ''):
            raise ApiError(404, '链接不对')
        return os.path.join(d, token)

    @staticmethod
    def _link(src, dst):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if os.path.exists(dst):
            return
        try:
            os.link(src, dst)  # 同一块盘：不占额外空间
        except OSError:
            shutil.copyfile(src, dst)

    def _gift_prune(self):
        d = self.gdir()
        try:
            for e in os.scandir(d):
                g = self._read(os.path.join(e.path, 'gift.json'))
                if not g or g.get('created', 0) < now() - GIFT_DAYS * 86400:
                    shutil.rmtree(e.path, ignore_errors=True)
        except FileNotFoundError:
            pass

    def gift_create(self, uid, pid, name, sender):
        self._gift_prune()
        with lock_for(uid):
            pr = self._read(self.path(uid, pid))
            if not pr or pr.get('deleted'):
                raise ApiError(404, '这份作品不存在')
            token = secrets.token_urlsafe(9)
            tmp = self.gdir(token) + '.tmp'
            for m in pr['images'].values():
                if m.get('kind') == 'upload':
                    src = self.img_path(uid, m['hash'])
                    if not os.path.exists(src):
                        shutil.rmtree(tmp, ignore_errors=True)
                        raise ApiError(409, '照片还没传完，稍等几秒再送')
                    self._link(src, os.path.join(tmp, 'img', m['hash']))
            g = {'from': int(uid), 'sender': clean_name(sender), 'name': clean_name(name) or pr.get('name') or '',
                 'thumb': pr.get('thumb') or '', 'state': pr['state'], 'images': pr['images'], 'created': now()}
            os.makedirs(tmp, exist_ok=True)
            self._write(os.path.join(tmp, 'gift.json'), g)
            os.replace(tmp, self.gdir(token))
            return token

    def gift_load(self, token):
        g = self._read(os.path.join(self.gdir(token), 'gift.json'))
        if not g or g.get('created', 0) < now() - GIFT_DAYS * 86400:
            raise ApiError(404, '这个链接已经过期或不存在')
        return g

    def gift_accept(self, uid, token):
        g = self.gift_load(token)
        need = 0
        for m in g['images'].values():
            if m.get('kind') == 'upload' and not self.has_img(uid, m['hash']):
                f = os.path.join(self.gdir(token), 'img', m['hash'])
                need += os.path.getsize(f) if os.path.exists(f) else 0
        if self.used(uid) + need > self.cap(uid):
            raise ApiError(413, self.full_msg(uid))
        proj = {'state': g['state'], 'images': g['images'], 'name': g.get('name') or '', 'thumb': g.get('thumb') or '', 'from': g.get('sender') or ''}
        res = self.create(uid, proj)  # 先建作品再放照片：照片一放进来就有作品引用，不会被清理
        with lock_for(uid):
            for m in g['images'].values():
                if m.get('kind') == 'upload':
                    f = os.path.join(self.gdir(token), 'img', m['hash'])
                    if os.path.exists(f):
                        self._link(f, self.img_path(uid, m['hash']))
        return res[0], res[1], self._missing(uid, res[1])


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
    res = {'state': st, 'images': out}
    if 'name' in body:
        res['name'] = clean_name(body.get('name'))
    th = body.get('thumb')
    if isinstance(th, str) and th.startswith('data:image/jpeg;base64,') and len(th) <= MAX_THUMB:
        res['thumb'] = th
    return res


def clean_name(v):
    return re.sub(r'[\x00-\x1f<>]', '', str(v or '')).strip()[:30]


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
            if p == '/api/pay/notify' and m == 'POST':  # 微信支付通知：不用登录，靠签名认人
                return self._pay_notify()
            gm = re.match(r'^/api/gift/([A-Za-z0-9_-]{12})$', p)
            if gm and m == 'GET':  # 不用登录也能看：送的是什么、谁送的（拿到链接的人才看得到）
                limit('gift:%s' % self._ip(), 120, 600)
                g = S.gift_load(gm.group(1))
                st = g.get('state') or {}
                return self._send(200, {'name': g.get('name') or '', 'sender': g.get('sender') or '', 'thumb': g.get('thumb') or '',
                                        'paper': st.get('paper'), 'year': st.get('year'), 'mode': st.get('mode'), 'mine': whoami(self.headers.get('Cookie')) == g.get('from')})
            if m != 'GET':
                self._origin_ok()
            uid = self._user()
            limit('%s:%s' % (uid, m), 600, 600)
            if p == '/api/plan' and m == 'GET':
                return self._send(200, dict(plan_of(S.base, uid), uid=uid, pay={'on': pay_of(S.base) is not None, 'price': price_for(uid), 'plans': {k: price_for(uid, k) for k in PLANS}}))
            q = {k: v[0] for k, v in parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '').items()}
            if p == '/api/projects' and m == 'GET':
                live, trash = S.listing(uid)
                return self._send(200, {'projects': live, 'trash': trash})
            if p == '/api/projects' and m == 'POST':  # 新建（带设计数据）或复制一份（copyOf）
                body = json.loads(self._read(MAX_JSON) or b'{}')
                if body.get('copyOf'):
                    pid, pr, missing = S.copy(uid, str(body['copyOf']), clean_name(body.get('name')))
                else:
                    pid, pr, missing = S.create(uid, clean_project(body))
                return self._send(200, dict(S.summary(pid, pr), missing=missing))
            pid = q.get('id') or None
            if p == '/api/project' and m == 'GET':
                pid = pid or S.default_pid(uid)
                proj = S.load(uid, pid) if pid else None
                if proj:
                    proj = dict(proj, id=pid, missing=S._missing(uid, proj))
                return self._send(200, {'project': proj})
            if p == '/api/project' and m == 'PUT':
                body = json.loads(self._read(MAX_JSON) or b'{}')
                if not pid:  # 旧版页面：存进最近那份；一份都没有就新建
                    pid = S.default_pid(uid)
                    if not pid:
                        pid, proj, missing = S.create(uid, clean_project(body))
                        return self._send(200, {'id': pid, 'version': proj['version'], 'updated': proj['updated'], 'missing': missing})
                proj, missing = S.save(uid, pid, clean_project(body), None if body.get('force') else body.get('base', 0))
                return self._send(200, {'id': pid, 'version': proj['version'], 'updated': proj['updated'], 'missing': missing})
            if p == '/api/project/swap' and m == 'POST':
                pr = S.swap(uid, pid or S.default_pid(uid) or '')
                return self._send(200, {'version': pr['version'], 'updated': pr['updated']})
            if p == '/api/project/rename' and m == 'POST':
                name = clean_name(json.loads(self._read(4096) or b'{}').get('name'))
                pr = S.update(uid, pid or '', lambda x: x.__setitem__('name', name))
                return self._send(200, S.summary(pid, pr))
            if p == '/api/pay/order' and m == 'POST':  # 开通会员：下单，拿到付款二维码内容
                return self._pay_order(uid)
            om = re.match(r'^/api/pay/order/(RL\d{14}[0-9a-f]{8})$', p)
            if om and m == 'GET':  # 页面每隔两秒问一次：付了没有（顺便向微信查单，通知没到也能开通）
                return self._pay_status(uid, om.group(1))
            if p == '/api/gift' and m == 'POST':  # 送一份：给这份作品拍一张快照，生成链接
                limit('giftnew:%s' % uid, 60, 3600)
                body = json.loads(self._read(4096) or b'{}')
                token = S.gift_create(uid, pid or '', body.get('name'), body.get('sender'))
                return self._send(200, {'token': token, 'days': GIFT_DAYS})
            am = re.match(r'^/api/gift/([A-Za-z0-9_-]{12})/accept$', p)
            if am and m == 'POST':  # 收下：在自己的账号里新建一份副本
                pid2, pr, missing = S.gift_accept(uid, am.group(1))
                return self._send(200, S.summary(pid2, pr))
            if p == '/api/project/thumb' and m == 'POST':  # 补一张封面缩略图（旧作品还没有时，由页面画好传上来）
                th = json.loads(self._read(MAX_THUMB + 1024) or b'{}').get('thumb')
                if not (isinstance(th, str) and th.startswith('data:image/jpeg;base64,') and len(th) <= MAX_THUMB):
                    raise ApiError(400, '缩略图不对')
                S.update(uid, pid or '', lambda x: x.__setitem__('thumb', th))
                return self._send(200, {'ok': True})
            if p == '/api/project' and m == 'DELETE':  # 进回收站
                pr = S.update(uid, pid or '', lambda x: x.__setitem__('deleted', now()))
                return self._send(200, S.summary(pid, pr))
            if p == '/api/project/restore' and m == 'POST':
                pr = S.restore(uid, pid or '')
                return self._send(200, S.summary(pid, pr))
            if p.startswith('/api/img/'):
                h = p[len('/api/img/'):]
                if m == 'PUT':
                    S.put_img(uid, h, self._read(MAX_IMG), (self.headers.get('Content-Type') or '').split(';')[0].strip())
                    return self._send(200, {'ok': True})
                if m == 'GET':
                    path = S.img_path(uid, h)
                    meta = S.img_meta(uid, h)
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

    # ------------------------------------------------ 会员支付
    def _pay_order(self, uid):
        S = self.store
        pay = pay_of(S.base)
        if not pay:
            raise ApiError(503, '在线支付还没开通')
        limit('pay:%s' % uid, 30, 3600)
        plan = str(json.loads(self._read(1024) or b'{}').get('plan') or 'year')
        if plan not in PLANS:
            raise ApiError(400, '没有这种会员')
        total = price_for(uid, plan)
        # 两小时内没付的单接着用（二维码还有效），免得每次打开都新建
        d = _odir(S.base)
        for e in sorted(os.scandir(d), key=lambda x: -x.stat().st_mtime)[:200]:
            if not e.name.endswith('.json'):
                continue
            o = Store._read(e.path)
            if o and o.get('uid') == uid and o.get('status') == 'pending' and o.get('total') == total and (o.get('plan') or 'year') == plan and o.get('expire', 0) > now() + 600:
                return self._send(200, {'no': o['no'], 'code_url': o['code_url'], 'total': o['total']})
        no = 'RL' + time.strftime('%Y%m%d%H%M%S') + secrets.token_hex(4)
        expire = now() + 7200
        try:
            url = pay.native(no, total, '日历工房会员 · ' + PLANS[plan]['name'], PAY_NOTIFY, expire)
        except Exception as e:  # noqa: BLE001
            print('[下单失败] %r' % e, flush=True)
            raise ApiError(502, '微信支付暂时连不上，请稍后再试')
        _write_json(_order_path(S.base, no), {'no': no, 'uid': uid, 'plan': plan, 'months': PLANS[plan]['months'], 'total': total, 'status': 'pending', 'created': now(), 'expire': expire, 'code_url': url})
        return self._send(200, {'no': no, 'code_url': url, 'total': total, 'plan': plan})

    def _pay_status(self, uid, no):
        S = self.store
        o = _read_order(S.base, no)
        if o.get('uid') != uid:
            raise ApiError(404, '订单不存在')
        if o.get('status') != 'paid' and now() - o.get('created', 0) > 4 and now() - o.get('checked', 0) >= 4:
            pay = pay_of(S.base)
            if pay:
                try:
                    r = pay.query(no)
                    if r:
                        o = fulfil(S.base, no, r['transaction_id'], r['total'], '查单')
                    else:
                        o['checked'] = now()
                        _write_json(_order_path(S.base, no), o)
                except ApiError:
                    raise
                except Exception as e:  # noqa: BLE001
                    print('[查单失败] %s %r' % (no, e), flush=True)
        return self._send(200, {'status': o.get('status'), 'until': o.get('until')})

    def _pay_notify(self):
        S = self.store
        pay = pay_of(S.base)
        raw = self._read(65536)
        try:
            if not pay:
                raise ApiError(503, '在线支付还没开通')
            r = pay.notice(raw, self.headers)
            fulfil(S.base, r['out_trade_no'], r['transaction_id'], r['total'], '通知')
        except Exception as e:  # noqa: BLE001  失败就回非 200，微信会过一会儿再发
            print('[支付通知未处理] %r' % e, flush=True)
            return self._send(500, {'code': 'FAIL', 'message': '处理失败'})
        return self._send(200, {'code': 'SUCCESS', 'message': '成功'})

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
