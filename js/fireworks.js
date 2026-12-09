/* 首页首屏烟花：酒红底上放香槟金、暖白、玫瑰色的烟花。
 * 打开时先连放一轮开场，之后每隔两三秒放一朵；点首屏空白处，在点的位置放一朵。
 * 画在照片上面、文字下面，并且避开文字那一块炸开；首屏看不见或切到后台时停下，系统设了「减少动态」不放。 */
(function () {
  'use strict';
  var hero = document.querySelector('.showcase .hero');
  if (!hero || !window.requestAnimationFrame) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cv = document.createElement('canvas');
  cv.className = 'fw';
  cv.setAttribute('aria-hidden', 'true');
  hero.insertBefore(cv, hero.firstChild);
  var cx = cv.getContext('2d');
  if (!cx) return;

  // 颜色：香槟金为主，配暖白、浅金、玫瑰（不用黑）
  var PAL = [[246, 223, 174], [241, 210, 155], [226, 181, 106], [255, 246, 228], [255, 190, 170], [250, 150, 160]];
  var W = 0, H = 0, dpr = 1, R = [], P = [], vis = true, run = false, last = 0, next = 0, opening = 0;

  function size() {
    var w = hero.clientWidth, h = hero.clientHeight;
    if (w === W && h === H) return;
    W = w; H = h; dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  function pick() { return PAL[(Math.random() * PAL.length) | 0]; }
  function small() { return W < 700; }

  // 升空的火箭：从底部斜着往上，到顶点炸开
  function rocket(tx, ty) {
    var x0 = tx + (Math.random() - 0.5) * W * 0.12, y0 = H + 10;
    var t = 0.9 + Math.random() * 0.35;
    R.push({ x: x0, y: y0, px: x0, py: y0, vx: (tx - x0) / t, vy: (ty - y0) / t, t: t, c: pick() });
  }
  function burst(x, y, c) {
    var kind = Math.random(), n = small() ? 70 : 120, sp = (small() ? 260 : 420) * (0.85 + Math.random() * 0.35), c2 = Math.random() < 0.4 ? pick() : c;
    if (kind < 0.28) {
      // 金柳：慢、长、往下垂的金色光尾
      for (var i = 0; i < n; i++) { var a = Math.random() * 6.2832, s = sp * (0.35 + Math.random() * 0.55); add(x, y, Math.cos(a) * s, Math.sin(a) * s, [241, 200, 130], 2.6 + Math.random() * 1.2, 0.968, 0.7, 1, 1); }
    } else if (kind < 0.5) {
      // 圆环 + 中心一团
      for (i = 0; i < n; i++) { a = i / n * 6.2832; add(x, y, Math.cos(a) * sp, Math.sin(a) * sp, c, 1.6 + Math.random() * 0.5, 0.958, 0.35, 0, 0); }
      for (i = 0; i < n / 3; i++) { a = Math.random() * 6.2832; s = sp * 0.35 * Math.random(); add(x, y, Math.cos(a) * s, Math.sin(a) * s, c2, 1.4, 0.95, 0.3, 0, 1); }
    } else {
      // 牡丹：满天星，尾部闪烁
      for (i = 0; i < n; i++) { a = Math.random() * 6.2832; s = sp * Math.pow(Math.random(), 0.45); add(x, y, Math.cos(a) * s, Math.sin(a) * s, i % 3 ? c : c2, 1.6 + Math.random() * 0.9, 0.958, 0.45, 0, Math.random() < 0.5 ? 1 : 0); }
    }
    P.push({ flash: 1, x: x, y: y, c: c, life: 0, max: 0.45 });
  }
  function add(x, y, vx, vy, c, max, drag, grav, willow, twinkle) {
    P.push({ x: x, y: y, h: [x, y, x, y, x, y], vx: vx, vy: vy, c: c, life: 0, max: max, drag: drag, grav: grav, willow: willow, tw: twinkle });
  }
  var txt = hero.querySelector('.hero-text');
  function spot() {
    // 避开左边文字（标题、按钮）那一块，可以炸在照片上空；试几次找不到就放在最上沿
    var hb = hero.getBoundingClientRect(), tb = txt ? txt.getBoundingClientRect() : null;
    for (var i = 0; i < 12; i++) {
      var x = W * (0.08 + Math.random() * 0.84), y = H * (0.08 + Math.random() * 0.6);
      if (!tb || x < tb.left - hb.left - 50 || x > tb.right - hb.left + 50 || y < tb.top - hb.top - 50 || y > tb.bottom - hb.top + 50) return [x, y];
    }
    return [W * (0.2 + Math.random() * 0.6), H * 0.08];
  }

  function frame(now) {
    if (!vis || document.hidden) { run = false; return; }
    requestAnimationFrame(frame);
    size();
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (now > next) {
      var q = spot(); rocket(q[0], q[1]);
      if (opening > 0) { opening--; next = now + 260 + Math.random() * 260; }
      else next = now + 1500 + Math.random() * 1700;
    }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, W, H);
    cx.globalCompositeOperation = 'lighter';
    cx.lineCap = 'round';
    for (var i = R.length - 1; i >= 0; i--) {
      var r = R[i]; r.t -= dt; r.px = r.x; r.py = r.y; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 60 * dt;
      cx.strokeStyle = 'rgba(255,236,200,.9)'; cx.lineWidth = 2;
      cx.beginPath(); cx.moveTo(r.x - r.vx * 0.05, r.y - r.vy * 0.05); cx.lineTo(r.x, r.y); cx.stroke();
      if (r.t <= 0) { burst(r.x, r.y, r.c); R.splice(i, 1); }
    }
    for (i = P.length - 1; i >= 0; i--) {
      var p = P[i]; p.life += dt;
      if (p.life >= p.max) { P.splice(i, 1); continue; }
      var q2 = p.life / p.max, c = p.c;
      if (p.flash) {
        var g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 140 * (1 - q2 * 0.4));
        g.addColorStop(0, 'rgba(255,248,232,' + (0.7 * (1 - q2)).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0)');
        cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, 140, 0, 6.2832); cx.fill(); continue;
      }
      p.vx *= p.drag; p.vy = p.vy * p.drag + p.grav * 120 * dt;
      p.h.unshift(p.x, p.y); p.h.length = p.willow ? 20 : 10;
      p.x += p.vx * dt; p.y += p.vy * dt;
      var a = (1 - q2) * (p.tw && Math.random() < 0.35 ? 0.25 : 1);
      cx.beginPath(); cx.moveTo(p.x, p.y);
      for (var k = 0; k < p.h.length; k += 2) cx.lineTo(p.h[k], p.h[k + 1]);
      // 先画一道宽而淡的光晕，再画细亮的芯
      cx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a * 0.22).toFixed(3) + ')'; cx.lineWidth = p.willow ? 5 : 6; cx.stroke();
      cx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')'; cx.lineWidth = p.willow ? 1.8 : 2.4; cx.stroke();
      if (q2 < 0.3) { cx.fillStyle = 'rgba(255,250,240,' + (0.8 * (1 - q2 / 0.3)).toFixed(3) + ')'; cx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
    }
    cx.globalCompositeOperation = 'source-over';
  }
  function go() { if (!run && vis && !document.hidden) { run = true; last = 0; requestAnimationFrame(frame); } }

  // 点首屏空白处放一朵（点按钮、链接、照片照常）
  hero.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('a,button,.hero-art,input,label')) return;
    var b = hero.getBoundingClientRect();
    rocket(e.clientX - b.left, Math.max(H * 0.1, e.clientY - b.top - 20));
    next = performance.now() + 1800;
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      var was = vis; vis = es[0].isIntersecting;
      if (vis && !was) { opening = 4; next = 0; }
      go();
    }).observe(hero);
  }
  document.addEventListener('visibilitychange', go);
  opening = 4; go();
})();
