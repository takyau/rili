"""日历工房 · 微信支付（APIv3，电脑扫码付 Native）

和 UBAI Chat 共用同一个商户号；密钥文件格式也一样（JSON，键名 PAYMENT_WECHAT_*），
放在服务器 /etc/rili/wechatpay.json（只有 rili 账号能读，权限 600）。

不用第三方库：签名、验签、解密都交给系统自带的 openssl 命令行。
  · 请求签名：RSA-SHA256（PKCS#1 v1.5），用商户私钥
  · 验签：微信支付回给我们的应答和通知，用微信支付平台公钥（或平台证书）核对
  · 解密通知：AES-256-GCM。GCM 的加密部分就是 CTR 模式（计数器从 2 开始），
    用 openssl 的 aes-256-ctr 解出明文；完整性已经由整条通知的 RSA 签名保证。
"""
import base64
import json
import os
import secrets
import subprocess
import time
import urllib.error
import urllib.request

KEYS = ['PAYMENT_WECHAT_MCHID', 'PAYMENT_WECHAT_APPID', 'PAYMENT_WECHAT_CERT_SERIAL', 'PAYMENT_WECHAT_PRIVATE_KEY_PEM',
        'PAYMENT_WECHAT_API_V3_KEY', 'PAYMENT_WECHAT_PLATFORM_KEY_ID', 'PAYMENT_WECHAT_PLATFORM_KEY_PEM']


class PayError(Exception):
    pass


class WxPay:
    def __init__(self, cred_path, workdir, api_base='https://api.mch.weixin.qq.com'):
        if os.path.getsize(cred_path) > 131072:
            raise PayError('密钥文件不对')
        with open(cred_path, encoding='utf-8') as f:
            c = json.load(f)
        for k in KEYS:
            if not isinstance(c.get(k), str) or not c[k]:
                raise PayError('密钥文件缺少 ' + k)
        self.mchid, self.appid = c['PAYMENT_WECHAT_MCHID'], c['PAYMENT_WECHAT_APPID']
        self.serial, self.platform_id = c['PAYMENT_WECHAT_CERT_SERIAL'], c['PAYMENT_WECHAT_PLATFORM_KEY_ID']
        self.v3key = c['PAYMENT_WECHAT_API_V3_KEY'].encode('utf-8')
        if len(self.v3key) != 32:
            raise PayError('APIv3 密钥长度不对')
        self.api = api_base.rstrip('/')
        # openssl 要从文件读密钥：放在只有本服务能进的目录里
        os.makedirs(workdir, mode=0o700, exist_ok=True)
        os.chmod(workdir, 0o700)
        self.work = workdir
        self.priv = os.path.join(workdir, 'merchant.pem')
        self._write(self.priv, c['PAYMENT_WECHAT_PRIVATE_KEY_PEM'].encode('utf-8'))
        self.pub = os.path.join(workdir, 'platform.pem')
        pem = c['PAYMENT_WECHAT_PLATFORM_KEY_PEM'].encode('utf-8')
        if b'CERTIFICATE' in pem:  # 平台证书：取出公钥
            pem = self._ssl(['x509', '-pubkey', '-noout'], pem)
        self._write(self.pub, pem)
        self.sign(b'self-test')  # 私钥读不出来就在启动时报错，不要等到用户付款

    @staticmethod
    def _write(path, data):
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'wb') as f:
            f.write(data)

    @staticmethod
    def _ssl(args, data):
        r = subprocess.run(['openssl'] + args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
        if r.returncode != 0:
            raise PayError('openssl 出错')
        return r.stdout

    def sign(self, msg):
        return base64.b64encode(self._ssl(['dgst', '-sha256', '-sign', self.priv], msg)).decode('ascii')

    def verify(self, msg, sig_b64, serial):
        if serial != self.platform_id or not sig_b64:
            return False
        sig = os.path.join(self.work, 'sig-%s' % secrets.token_hex(8))
        try:
            self._write(sig, base64.b64decode(sig_b64))
            r = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', self.pub, '-signature', sig], input=msg,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
            return r.returncode == 0
        except (ValueError, OSError):
            return False
        finally:
            try:
                os.remove(sig)
            except OSError:
                pass

    def decrypt(self, nonce, ciphertext_b64):
        ct = base64.b64decode(ciphertext_b64)
        if len(nonce) != 12 or len(ct) < 17:
            raise PayError('通知格式不对')
        iv = nonce.encode('ascii').hex() + '00000002'
        return self._ssl(['enc', '-d', '-aes-256-ctr', '-K', self.v3key.hex(), '-iv', iv, '-nopad'], ct[:-16])

    def _checked(self, raw, h):
        ts, nonce = h.get('Wechatpay-Timestamp', ''), h.get('Wechatpay-Nonce', '')
        if len(raw) > 65536 or not ts.isdigit() or abs(time.time() - int(ts)) > 300 or not nonce:
            return False
        return self.verify(('%s\n%s\n' % (ts, nonce)).encode('utf-8') + raw + b'\n', h.get('Wechatpay-Signature', ''), h.get('Wechatpay-Serial', ''))

    def _req(self, method, path, body=None):
        data = json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode('utf-8') if body is not None else b''
        ts, nonce = str(int(time.time())), secrets.token_hex(16)
        msg = ('%s\n%s\n%s\n%s\n' % (method, path, ts, nonce)).encode('utf-8') + data + b'\n'
        auth = 'WECHATPAY2-SHA256-RSA2048 mchid="%s",nonce_str="%s",timestamp="%s",serial_no="%s",signature="%s"' % (
            self.mchid, nonce, ts, self.serial, self.sign(msg))
        req = urllib.request.Request(self.api + path, data=data if body is not None else None, method=method, headers={
            'Authorization': auth, 'Accept': 'application/json', 'Content-Type': 'application/json',
            'Accept-Language': 'zh-CN', 'User-Agent': 'rili-pay/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                status, raw, hdr = r.status, r.read(65537), r.headers
        except urllib.error.HTTPError as e:
            status, raw, hdr = e.code, e.read(65537), e.headers
        if not self._checked(raw, hdr):  # 应答也要验签：防止有人冒充微信支付
            raise PayError('微信支付应答签名不对')
        return status, (json.loads(raw.decode('utf-8')) if raw else {})

    def native(self, no, total, desc, notify_url, expire_ts):
        status, v = self._req('POST', '/v3/pay/transactions/native', {
            'appid': self.appid, 'mchid': self.mchid, 'description': desc, 'out_trade_no': no,
            'time_expire': time.strftime('%Y-%m-%dT%H:%M:%S+08:00', time.gmtime(expire_ts + 8 * 3600)),  # 北京时间
            'notify_url': notify_url, 'amount': {'total': int(total), 'currency': 'CNY'}})
        url = v.get('code_url')
        if status != 200 or not isinstance(url, str) or not url.startswith('weixin://'):
            raise PayError('下单失败（%s）' % (v.get('message') or status))
        return url

    def query(self, no):
        """查单：付成功返回 {transaction_id, total}，还没付返回 None"""
        status, v = self._req('GET', '/v3/pay/transactions/out-trade-no/%s?mchid=%s' % (no, self.mchid))
        if status == 404:
            return None
        if status != 200:
            raise PayError('查单失败（%s）' % status)
        if v.get('mchid') != self.mchid or v.get('appid') != self.appid or v.get('out_trade_no') != no:
            raise PayError('查单结果对不上')
        if v.get('trade_state') != 'SUCCESS':
            return None
        return self._paid(v)

    def notice(self, raw, headers):
        """支付成功通知：验签 → 解密 → 核对商户号、应用号 → {out_trade_no, transaction_id, total}"""
        if not self._checked(raw, headers):
            raise PayError('通知签名不对')
        env = json.loads(raw.decode('utf-8'))
        res = env.get('resource') or {}
        if env.get('event_type') != 'TRANSACTION.SUCCESS' or res.get('algorithm') != 'AEAD_AES_256_GCM':
            raise PayError('不是支付成功通知')
        v = json.loads(self.decrypt(res.get('nonce', ''), res.get('ciphertext', '')).decode('utf-8'))
        if v.get('mchid') != self.mchid or v.get('appid') != self.appid or v.get('trade_state') != 'SUCCESS':
            raise PayError('通知内容对不上')
        return self._paid(v)

    @staticmethod
    def _paid(v):
        amt = v.get('amount') or {}
        total = amt.get('total')
        if amt.get('currency', 'CNY') != 'CNY' or not isinstance(total, int) or total <= 0 or not v.get('transaction_id'):
            raise PayError('金额不对')
        return {'out_trade_no': v.get('out_trade_no'), 'transaction_id': str(v['transaction_id'])[:64], 'total': total}
