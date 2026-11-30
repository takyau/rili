/*
 * 生成式中式山水配图（作品展示与模板用）：远山层叠、雾气、日月、飞鸟、纸纹。
 * 纯程序绘制，无版权问题；同一种子永远画出同一幅图，可按任意分辨率重绘（印刷级清晰）。
 */
(function (root) {
  'use strict';

  /** 可复现的伪随机数 */
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; };
  }
  const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;

  /*
   * 十二个月的季节色（色相、饱和度），封面用 0。
   * 冬（青灰）→ 早春（浅绿）→ 春（桃粉）→ 夏（青碧）→ 秋（赭黄、枫红）→ 冬（黛蓝）
   */
  const SEASON = [
    { h: 200, s: 18, sun: 8 },   // 封面
    { h: 205, s: 12, sun: 8 }, { h: 150, s: 16, sun: 10 }, { h: 345, s: 22, sun: 12 }, { h: 120, s: 22, sun: 20 },
    { h: 160, s: 26, sun: 30 }, { h: 180, s: 30, sun: 35 }, { h: 190, s: 28, sun: 28 }, { h: 45, s: 30, sun: 24 },
    { h: 32, s: 36, sun: 18 }, { h: 14, s: 34, sun: 10 }, { h: 220, s: 14, sun: 6 }, { h: 215, s: 10, sun: 4 }
  ];
  /** 模板风格：在季节色上整体调整 */
  const MOODS = {
    qing: { sat: 1, light: 0, night: false, red: true, warm: 0, ink: 52 },      // 清雅
    zhu: { sat: 1.25, light: 2, night: false, red: true, warm: 0.15, ink: 50 },  // 暖调，朱红日
    dai: { sat: 0.9, light: -4, night: true, red: false, warm: 0, ink: 52 },     // 夜色，月亮
    mo: { sat: 0, light: 2, night: false, red: true, warm: 0, ink: 68 },         // 水墨，只留朱砂日，近山更浓
    zhe: { sat: 1.05, light: -2, night: false, red: true, warm: 0.6, ink: 54 }   // 赭石：整体偏暖
  };

  function ridge(R, n, w, base, amp) {
    const pts = []; const k1 = 1 + R() * 2, k2 = 3 + R() * 4, k3 = 9 + R() * 8, p1 = R() * 6, p2 = R() * 6, p3 = R() * 6;
    for (let i = 0; i <= n; i++) {
      const x = i / n;
      const y = Math.sin(x * k1 * Math.PI + p1) * 0.55 + Math.sin(x * k2 * Math.PI + p2) * 0.3 + Math.sin(x * k3 * Math.PI + p3) * 0.12 + (R() - 0.5) * 0.06;
      pts.push([x * w, base - y * amp - amp * 0.4]);
    }
    return pts;
  }

  /**
   * 画一幅图。opts: { seed, month(0=封面,1..12), mood, w, h }
   * 返回 canvas
   */
  function paintCtx(g, opts) {
    const { seed = 1, month = 0, mood = 'qing', w = 1800, h = 1200 } = opts;
    const R = rng(seed * 7919 + month * 104729);
    const M = MOODS[mood] || MOODS.qing; const S = SEASON[month] || SEASON[0];
    const sat = (v) => Math.max(0, Math.min(100, v * M.sat));
    const warmH = 30 + (S.h > 200 ? 360 : 0);
    const H = S.h * (1 - M.warm) + warmH * M.warm + (R() - 0.5) * 10;

    // 天空
    const sky = g.createLinearGradient(0, 0, 0, h);
    if (M.night) { sky.addColorStop(0, hsl(225, 30, 14)); sky.addColorStop(0.7, hsl(220, 24, 30)); sky.addColorStop(1, hsl(215, 20, 42)); }
    else { sky.addColorStop(0, hsl(H + 15, sat(S.s * 0.7), 88 + M.light)); sky.addColorStop(0.65, hsl(H + 25, sat(S.s * 0.5), 94 + M.light)); sky.addColorStop(1, hsl(H, sat(S.s * 0.4), 96)); }
    g.fillStyle = sky; g.fillRect(0, 0, w, h);

    // 日 / 月
    const sx = w * (0.22 + R() * 0.56), sy = h * (0.16 + R() * 0.18), sr = Math.min(w, h) * (0.06 + R() * 0.035);
    if (M.night) {
      const glow = g.createRadialGradient(sx, sy, sr * 0.6, sx, sy, sr * 4);
      glow.addColorStop(0, 'rgba(255,248,225,.35)'); glow.addColorStop(1, 'rgba(255,248,225,0)');
      g.fillStyle = glow; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(250,244,222,.95)'; g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,240,${0.2 + R() * 0.5})`; g.fillRect(R() * w, R() * h * 0.5, 1 + R() * 2, 1 + R() * 2); }
    } else {
      const red = M.red ? hsl(8, 62, 50 + S.sun * 0.25) : hsl(40, 40, 85);
      const glow = g.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 3.2);
      glow.addColorStop(0, M.red ? 'rgba(220,110,80,.18)' : 'rgba(255,240,200,.3)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = glow; g.fillRect(0, 0, w, h);
      g.fillStyle = red; g.globalAlpha = 0.92; g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }

    // 远山层叠：由远到近，越近越深，底部渐隐于雾
    const layers = 5 + Math.floor(R() * 2);
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1);
      const base = h * (0.42 + t * 0.5);
      const amp = h * (0.18 - t * 0.07) * (0.8 + R() * 0.5);
      const pts = ridge(R, 160, w, base, amp);
      const L = M.night ? 34 - t * 24 : 78 - t * M.ink + M.light;
      const col = M.night ? hsl(220 + t * 5, 22 - t * 6, L) : hsl(H - t * 6, sat(S.s * (0.6 + t * 0.9)), L);
      const fade = g.createLinearGradient(0, base - amp * 1.4, 0, base + h * 0.25);
      fade.addColorStop(0, col); fade.addColorStop(0.55, col);
      fade.addColorStop(1, M.night ? hsl(220, 20, Math.max(10, L - 6), 0.6) : hsl(H, sat(S.s * 0.4), 94, 0.25));
      g.fillStyle = fade; g.beginPath(); g.moveTo(0, h);
      pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(w, h); g.closePath(); g.fill();
      // 层间雾：一团团横向舒展的云气，而不是整条雾带（避免条纹感）
      if (i < layers - 1) {
        const blobs = 4 + Math.floor(R() * 4);
        for (let k = 0; k < blobs; k++) {
          const cx = R() * w, cy = base + (R() - 0.3) * h * 0.05, rx = w * (0.18 + R() * 0.3), ry = h * (0.025 + R() * 0.035);
          g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
          const mg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
          const a0 = M.night ? 0.14 : 0.5;
          mg.addColorStop(0, M.night ? `rgba(170,185,215,${a0})` : `rgba(255,255,255,${a0})`); mg.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = mg; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
        }
      }
    }

    // 飞鸟
    const birds = 3 + Math.floor(R() * 5); const bx = w * (0.15 + R() * 0.6), by = h * (0.2 + R() * 0.18);
    g.strokeStyle = M.night ? 'rgba(230,230,240,.7)' : 'rgba(40,40,40,.62)'; g.lineCap = 'round';
    for (let i = 0; i < birds; i++) {
      const x = bx + (R() - 0.3) * w * 0.16, y = by + (R() - 0.5) * h * 0.08, s = Math.min(w, h) * (0.008 + R() * 0.008);
      g.lineWidth = Math.max(1, s * 0.22);
      g.beginPath(); g.moveTo(x - s, y - s * 0.25); g.quadraticCurveTo(x - s * 0.4, y - s * 0.55, x, y); g.quadraticCurveTo(x + s * 0.4, y - s * 0.55, x + s, y - s * 0.3); g.stroke();
    }

    // 宣纸纹理：极轻的颗粒，印刷时有纸感而不显脏
    const img = g.getImageData(0, 0, w, h); const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (R() - 0.5) * 7;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  }

  function paint(opts) {
    const cv = document.createElement('canvas'); cv.width = opts.w || 1800; cv.height = opts.h || 1200;
    paintCtx(cv.getContext('2d'), opts);
    return cv;
  }

  /* —— 后台线程池：绘制 + JPEG 编码都不占主线程，界面不卡；多核并行 —— */
  let pool = null, seq = 0; const waiting = new Map();
  function makePool() {
    if (pool !== null) return pool;
    pool = [];
    try {
      if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.convertToBlob) return pool;
      const src = `const rng=${rng.toString()};const hsl=${hsl.toString()};const SEASON=${JSON.stringify(SEASON)};const MOODS=${JSON.stringify(MOODS)};const ridge=${ridge.toString()};const paintCtx=${paintCtx.toString()};
self.onmessage=async(e)=>{const{id,opts,q,pw}=e.data;try{const c=new OffscreenCanvas(opts.w,opts.h);paintCtx(c.getContext('2d'),opts);const b=await c.convertToBlob({type:'image/jpeg',quality:q});let p=null;if(pw&&pw<opts.w){const s=new OffscreenCanvas(pw,Math.round(pw*opts.h/opts.w));s.getContext('2d').drawImage(c,0,0,s.width,s.height);p=await s.convertToBlob({type:'image/jpeg',quality:0.86});}self.postMessage({id,b,p});}catch(err){self.postMessage({id,err:String(err)});}};`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
      for (let i = 0; i < n; i++) {
        const wk = new Worker(url); wk.busy = 0;
        wk.onmessage = (e) => { const p = waiting.get(e.data.id); waiting.delete(e.data.id); wk.busy--; if (!p) return; e.data.err ? p.reject(new Error(e.data.err)) : p.resolve(p.pair ? { blob: e.data.b, preview: e.data.p } : e.data.b); };
        wk.onerror = () => { pool = []; };
        pool.push(wk);
      }
    } catch (e) { pool = []; }
    return pool;
  }
  /** 画成 JPEG Blob：优先后台线程，不支持时退回主线程 */
  function paintBlob(opts, quality = 0.9) {
    const P = makePool();
    if (P.length) {
      const wk = P.reduce((a, b) => (b.busy < a.busy ? b : a));
      const id = ++seq; wk.busy++;
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); wk.postMessage({ id, opts, q: quality }); })
        .catch(() => paintBlobMain(opts, quality));
    }
    return paintBlobMain(opts, quality);
  }
  /** 同时得到印刷用大图与预览小图（都在后台线程完成） */
  function paintPair(opts, quality = 0.92, previewW = 1400) {
    const P = makePool();
    if (P.length) {
      const wk = P.reduce((a, b) => (b.busy < a.busy ? b : a));
      const id = ++seq; wk.busy++;
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject, pair: true }); wk.postMessage({ id, opts, q: quality, pw: previewW }); })
        .catch(() => paintBlobMain(opts, quality).then((blob) => ({ blob, preview: null })));
    }
    return paintBlobMain(opts, quality).then((blob) => ({ blob, preview: null }));
  }
  function paintBlobMain(opts, quality) {
    const cv = paint(opts);
    return new Promise((res) => cv.toBlob((b) => { cv.width = cv.height = 0; res(b); }, 'image/jpeg', quality));
  }

  root.CalArt = { paint, paintBlob, paintPair, MOODS };
})(window);
