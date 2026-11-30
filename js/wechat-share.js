/* 日历工房的微信分享卡片：标题、简介、黑银拉丝 U 图标（与 theubai.cn 首页同一套签名服务）。
 * 只在微信内置浏览器里加载微信 JS-SDK；其他浏览器什么都不做。 */
(function () {
  'use strict';
  if (!/MicroMessenger/i.test(navigator.userAgent)) return;
  var origin = location.protocol + '//' + location.host;
  if (origin !== 'https://theubai.cn' && origin !== 'https://www.theubai.cn') return;
  var share = {
    title: '日历工房 · 做一本自己的台历',
    desc: '选尺寸、放照片，导出印刷厂直接能用的台历文件。UBAI 构建部 × UBAI 飞脚制作部',
    link: 'https://theubai.cn/rili/',
    imgUrl: 'https://theubai.cn/rili/img/share-rili.jpg'
  };
  var root = document.documentElement;
  function status(v) { root.setAttribute('data-wechat-share', v); }
  function setup() {
    var wx = window.wx; if (!wx) { status('sdk-unavailable'); return; }
    status('signing');
    wx.error(function () { status('config-error'); });
    wx.ready(function () {
      var done = 0;
      function ok() { if (++done === 2) status('ready'); }
      function fail() { status('share-error'); }
      wx.updateAppMessageShareData({ title: share.title, desc: share.desc, link: share.link, imgUrl: share.imgUrl, success: ok, fail: fail });
      wx.updateTimelineShareData({ title: share.title, link: share.link, imgUrl: share.imgUrl, success: ok, fail: fail });
    });
    var x = new XMLHttpRequest();
    x.open('GET', '/wechat/js-sdk-signature?url=' + encodeURIComponent(location.href.split('#')[0]));
    x.onload = function () {
      try {
        if (x.status !== 200) throw 0;
        var d = JSON.parse(x.responseText);
        if (!d.appId || !d.nonceStr || !d.timestamp || !d.signature) throw 0;
        wx.config({ debug: false, appId: d.appId, timestamp: d.timestamp, nonceStr: d.nonceStr, signature: d.signature, jsApiList: ['updateAppMessageShareData', 'updateTimelineShareData'] });
      } catch (e) { status('signature-error'); }
    };
    x.onerror = function () { status('signature-error'); };
    x.send();
  }
  var s = document.createElement('script');
  s.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js'; s.async = true; s.onload = setup; s.onerror = function () { status('sdk-unavailable'); };
  document.head.appendChild(s);
})();
