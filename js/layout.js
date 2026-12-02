/*
 * 版式引擎：把「纸张 + 参数 + 历法数据」排成 SVG（单位 mm）。
 * 预览、SVG、PNG、PDF 全部使用同一份 SVG，从根本上保证导出与预览一致。
 *
 * 字号规则（pt）——不同纸张由格子实际尺寸动态推导，但不会低于下限：
 *   单月页  公历数字 ≥ 10pt，农历/节日 ≥ 6.5pt，休/班 ≥ 5.5pt
 *   全年一页 公历数字 ≥ 6pt， 节日/节气 ≥ 5.5pt（全年页不显示普通农历）
 * 空间不足时先减少次要信息（农历 → 节日简称 → 隐藏），绝不继续缩小字号。
 */
(function (root) {
  'use strict';
  const C = root.CalCore;
  const PT = 25.4 / 72; // 1pt = 0.3528mm

  /*
   * 常用成品尺寸（毫米）。台历、挂历均为顶部双线圈（W 圈）装订：
   * bindSafe = 顶部装订孔区域，此范围内不放任何文字（图片可以铺过去）。
   */
  const PAPERS = {
    // 排序按市场常见程度（印厂产品、电商与印刷厂资料里出现的频率）：小台历在前，大挂历在后
    deskL: { name: '横版台历', tag: '8 寸', w: 210, h: 140, kind: 'desk', bindSafe: 13, note: '最常见的桌面台历（8 寸横版）' },
    deskP: { name: '竖版台历', tag: '8 寸', w: 145, h: 205, kind: 'desk', bindSafe: 13, note: '竖版桌面台历（8 寸竖版，印厂常用 145×205）' },
    deskSq: { name: '方形台历', w: 145, h: 150, kind: 'desk', bindSafe: 13, note: '小巧的方形台历，照片台历、礼赠常用' },
    deskB: { name: '银行款台历', w: 240, h: 140, kind: 'desk', bindSafe: 13, note: '银行、企业常用' },
    desk10: { name: '10 寸台历', w: 254, h: 190, kind: 'desk', bindSafe: 14, note: '大号横版台历（10 寸，254×190）' },
    wallA3: { name: 'A3 挂历', w: 297, h: 420, kind: 'wall', bindSafe: 16, note: '主流商务挂历' },
    wallXL: { name: '大挂历', w: 420, h: 570, kind: 'wall', bindSafe: 18, note: '大挂历（420×570），客厅、办公室' },
    // 福牌挂历（大六开）：上牌福牌 + 12 张月历订在下牌上 + 下牌广告位。成品约 42×76 厘米（银行采购规格），内页尺寸以印厂为准
    wallFu: { name: '福牌挂历', w: 420, h: 390, kind: 'wall', fu: true, bindSafe: 15, note: '银行、企业常用：只设计 12 张内页，福牌用印厂现成款（成品约 42×76 厘米）' },
    wallA4: { name: 'A4 挂历', tag: '家用打印', w: 210, h: 297, kind: 'wall', bindSafe: 15, note: '家用打印机可直接打印' },
    // 旧尺寸：没找到市场依据，不再列出；之前选了它的作品照常打开
    deskS: { name: '小台历 · 横', w: 180, h: 120, kind: 'desk', bindSafe: 12, hidden: true, note: '旧尺寸' }
  };

  const BLEED = 3; // 印刷标准出血
  const SMALL_PT = 10; // 小于这个字号的文字只用黑墨（K）印
  /** 同样深浅的纯灰（按人眼亮度），印刷转换后只有 K */
  function grayOf(hex) {
    const n = parseInt(hex.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b).toString(16).padStart(2, '0');
    return `#${v}${v}${v}`;
  }
  const RED = '#B0372A';
  const THEMES = {
    xuan: { name: '宣纸', paper: '#F8F4EB', ink: '#2A2623', sub: '#6B635A', faint: '#B3A99C', rule: '#DCD3C5', accent: RED, weekend: '#9A4B3C', term: '#4D7262', tint: '#F1E2D9', place: '#EEE8DC' },
    qingci: { name: '青瓷', paper: '#F3F5F1', ink: '#22302C', sub: '#5F6D67', faint: '#AEB9B3', rule: '#CFD9D3', accent: RED, weekend: '#3F6F63', term: '#3F6F63', tint: '#EADFD8', place: '#E3EAE5' },
    dailan: { name: '黛蓝', paper: '#F5F5F2', ink: '#1E2838', sub: '#5B6270', faint: '#AEB3BC', rule: '#D5D8DD', accent: RED, weekend: '#3B5577', term: '#3B5577', tint: '#EDE0DA', place: '#E6E8EB' },
    sumo: { name: '素墨', paper: '#FFFFFF', ink: '#161616', sub: '#5E5E5E', faint: '#B5B5B5', rule: '#DADADA', accent: '#A8302A', weekend: '#5A5A5A', term: '#4A4A4A', tint: '#F3E4E1', place: '#EFEFEF' },
    zheshi: { name: '赭石', paper: '#F6EEE2', ink: '#3A2A20', sub: '#76604F', faint: '#C2AD99', rule: '#E0CFBC', accent: '#A63E2A', weekend: '#8A5A3B', term: '#5E6E4C', tint: '#EFD9CC', place: '#ECE0D0' }
  };

  const FONTS = {
    song: { name: '宋体', cjk: '"Songti SC","STSong","Source Han Serif SC","Noto Serif CJK SC","Noto Serif SC","SimSun","宋体",serif', num: '"Songti SC","STSong","Source Han Serif SC","Noto Serif CJK SC","Noto Serif SC","Times New Roman",serif' },
    hei: { name: '黑体', cjk: '"PingFang SC","Hiragino Sans GB","Source Han Sans SC","Noto Sans CJK SC","Noto Sans SC","Microsoft YaHei","微软雅黑",sans-serif', num: '"PingFang SC","Helvetica Neue","Source Han Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif' },
    kai: { name: '楷体', cjk: '"Kaiti SC","STKaiti","KaiTi","楷体","Songti SC","STSong",serif', num: '"Songti SC","STSong","Source Han Serif SC","Noto Serif CJK SC","Times New Roman",serif' }
  };


  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const f2 = (v) => Math.round(v * 1000) / 1000;
  const isCjk = (ch) => /[　-鿿＀-￯]/.test(ch);
  /** 文字宽度估算（em）：中文字符等宽 1em（所有中文字体一致），数字/西文保守估计 */
  function emWidth(str, letterSpacing = 0) {
    let w = 0;
    for (const ch of str) w += isCjk(ch) ? 1 : /[0-9]/.test(ch) ? 0.6 : ch === ' ' ? 0.3 : /[A-Z]/.test(ch) ? 0.72 : 0.56;
    return w + letterSpacing * Math.max(0, [...str].length - 1);
  }
  const SEP = 0.9; // 「·」分隔占位（em）

  function pageSize(s) {
    const p = PAPERS[s.paper] || PAPERS.deskL;
    return { w: p.w, h: p.h, paper: p };
  }


  /** 图片在裁切框内的位置：cover 基准 × 缩放，中心点归一化，并夹紧不露白 */
  function placeImage(frame, img, crop) {
    const zoom = clamp(crop && crop.zoom || 1, 1, 6);
    const s0 = Math.max(frame.w / img.w, frame.h / img.h);
    const dw = img.w * s0 * zoom, dh = img.h * s0 * zoom;
    let cx = crop && crop.cx != null ? crop.cx : 0.5, cy = crop && crop.cy != null ? crop.cy : 0.5;
    const hx = frame.w / 2 / dw, hy = frame.h / 2 / dh;
    cx = clamp(cx, hx, 1 - hx); cy = clamp(cy, hy, 1 - hy);
    return { x: frame.x + frame.w / 2 - cx * dw, y: frame.y + frame.h / 2 - cy * dh, w: dw, h: dh, cx, cy, zoom,
      dpi: img.w / (dw / 25.4) };
  }

  /* ------------------------------------------------------------------ */
  function Builder(s, kind, collect) {
    const theme = THEMES[s.theme] || THEMES.xuan;
    const font = FONTS[s.font] || FONTS.song;
    const out = [];
    const report = { kind, minPt: {}, violations: [], hiddenSub: 0, shortened: 0, droppedLines: [], texts: [] };
    const noteMin = (role, pt) => { report.minPt[role] = Math.min(report.minPt[role] ?? 99, f2(pt)); };
    // 小字（10 磅以下）只用黑墨印：主题里的墨色、灰色换成同样深浅的纯灰，印刷时只走 K 一色，不会因套印偏差发虚
    const neutral = new Set([theme.ink, theme.sub, theme.faint].map((c) => c.toLowerCase()));
    const inkFor = (fill, size) => (size / PT < SMALL_PT && neutral.has(fill.toLowerCase())) ? grayOf(fill) : fill;
    /**
     * 写出一段文字并登记边界，用于测试中的溢出检查。
     * size 为 mm 字号；anchor：start/middle/end；bounds：不得越出的矩形
     */
    function text(x, y, str, size, o = {}) {
      const anchor = o.anchor || 'start';
      const ls = o.ls || 0;
      const w = emWidth(str, ls) * size;
      const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      const top = y - (o.num ? 0.74 : 0.88) * size, bottom = y + (o.num ? 0.02 : 0.12) * size;
      if (o.role) noteMin(o.role, size / PT);
      if (o.bounds) {
        const b = o.bounds, eps = 0.05;
        if (x0 < b.x - eps || x0 + w > b.x + b.w + eps || top < b.y - eps || bottom > b.y + b.h + eps)
          report.violations.push({ str, role: o.role, box: [f2(x0), f2(top), f2(w), f2(bottom - top)], bounds: [f2(b.x), f2(b.y), f2(b.w), f2(b.h)] });
      }
      if (o.minPt && size / PT < o.minPt - 0.01) report.violations.push({ str, role: o.role, tooSmall: f2(size / PT) });
      if (collect) report.texts.push({ str, role: o.role, x: x0, y: top, w, h: bottom - top });
      out.push(`<text x="${f2(x)}" y="${f2(y)}" font-size="${f2(size)}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}`
        + ` font-family='${o.num ? font.num : font.cjk}'${o.weight ? ` font-weight="${o.weight}"` : ''}`
        + `${ls ? ` letter-spacing="${f2(ls * size)}"` : ''} fill="${inkFor(o.fill || theme.ink, size)}"${o.opacity ? ` opacity="${o.opacity}"` : ''}>${esc(str)}</text>`);
      return { x0, w, top, bottom };
    }
    const raw = (str) => out.push(str);
    return { theme, font, out, report, text, raw };
  }

  /** 页面区域：配图框 + 日历区 */
  function regions(s, W, H, bleed) {
    const m = clamp(+s.margin || 10, 5, 40);
    const gutter = clamp(Math.min(W, H) * 0.035, 4, 14);
    // 顶部装订孔区域不放文字（图片可铺过去）
    const top = Math.max(m, ((PAPERS[s.paper] || PAPERS.deskL).bindSafe || 0));
    const content = { x: m, y: top, w: W - 2 * m, h: H - top - m };
    const pos = s.imgPos || 'none';
    const r = clamp(+s.imgRatio || 0.45, 0.15, 0.75);
    if (pos === 'none') return { m, top, content, cal: content, img: null };
    const full = !!s.imgFull;
    let img, cal;
    if (pos === 'top' || pos === 'bottom') {
      const ih = full ? H * r : content.h * r;
      if (pos === 'top') {
        img = full ? { x: -bleed, y: -bleed, w: W + 2 * bleed, h: ih + bleed } : { x: m, y: top, w: content.w, h: ih };
        const y = Math.max(top, (full ? ih : top + ih) + gutter); cal = { x: m, y, w: content.w, h: H - m - y };
      } else {
        img = full ? { x: -bleed, y: H - ih, w: W + 2 * bleed, h: ih + bleed } : { x: m, y: H - m - ih, w: content.w, h: ih };
        cal = { x: m, y: top, w: content.w, h: img.y - gutter - top };
      }
    } else {
      const iw = full ? W * r : content.w * r;
      if (pos === 'left') {
        img = full ? { x: -bleed, y: -bleed, w: iw + bleed, h: H + 2 * bleed } : { x: m, y: top, w: iw, h: content.h };
        const x = (full ? iw : m + iw) + gutter; cal = { x, y: top, w: W - m - x, h: content.h };
      } else {
        img = full ? { x: W - iw, y: -bleed, w: iw + bleed, h: H + 2 * bleed } : { x: W - m - iw, y: top, w: iw, h: content.h };
        cal = { x: m, y: top, w: img.x - gutter - m, h: content.h };
      }
    }
    return { m, top, content, cal, img };
  }


  function drawImage(B, s, frame, imgRec, ctx, uid, pageKey) {
    const th = B.theme;
    if (!imgRec) {
      if (ctx.preview) {
        B.raw(`<rect x="${f2(frame.x)}" y="${f2(frame.y)}" width="${f2(frame.w)}" height="${f2(frame.h)}" fill="${th.place}"/>`);
        const fs = clamp(Math.min(frame.w, frame.h) * 0.06, 3, 9);
        B.raw(`<text x="${f2(frame.x + frame.w / 2)}" y="${f2(frame.y + frame.h / 2 + fs * 0.35)}" font-size="${f2(fs)}" text-anchor="middle" font-family='${B.font.cjk}' fill="${th.faint}" letter-spacing="${f2(fs * 0.2)}">配图区 · 点击上传</text>`);
      }
    } else {
      const p = placeImage(frame, imgRec, imgRec.crop);
      B.report.imageDpi = p.dpi;
      B.raw(`<defs><clipPath id="clip-${uid}"><rect x="${f2(frame.x)}" y="${f2(frame.y)}" width="${f2(frame.w)}" height="${f2(frame.h)}"/></clipPath></defs>`);
      B.raw(`<g clip-path="url(#clip-${uid})"><image data-img="${esc(pageKey)}" href="${esc(ctx.preview ? imgRec.previewUrl : imgRec.exportUrl)}" x="${f2(p.x)}" y="${f2(p.y)}" width="${f2(p.w)}" height="${f2(p.h)}" preserveAspectRatio="none"/></g>`);
    }
    if (ctx.interactive) {
      B.raw(`<rect class="img-hit" data-imgkey="${esc(pageKey)}" data-frame="${f2(frame.x)},${f2(frame.y)},${f2(frame.w)},${f2(frame.h)}" x="${f2(frame.x)}" y="${f2(frame.y)}" width="${f2(frame.w)}" height="${f2(frame.h)}" fill="transparent"/>`);
    }
  }

  /* ---------- 单元格文字选择 ---------- */
  function cellEvents(info, s) {
    return info.events.filter((e) => (e.type === 'term' || e.type === 'solstice') ? s.showTerms !== false : s.showFestivals !== false);
  }
  function eventColor(th, e) {
    if (e.type === 'legal' || e.type === 'trad') return th.accent;
    if (e.type === 'term' || e.type === 'solstice') return th.term;
    return th.sub;
  }
  /** 返回 [{str, color}] 数组；空数组表示不显示 */
  function chooseSubline(info, s, th, availEm, mode) {
    const ev = cellEvents(info, s);
    const top = ev[0];
    const lunarOn = s.showLunar !== false && mode === 'month';
    // 年历格子小，不放每天的农历；只在农历初一标出月名（正月、二月……），一眼看出农历月份从哪天开始
    const lunarT = lunarOn ? info.lunarText : (s.showLunar !== false && mode === 'year' && info.lunar && info.lunar.day === 1 ? info.lunar.monthName : '');
    const lunarColor = info.lunar && info.lunar.day === 1 ? th.ink : th.sub;
    const cands = [];
    if (top) {
      const c = eventColor(th, top);
      if (lunarT && top.name !== '春节' && top.name !== '除夕')
        cands.push({ parts: [{ str: lunarT, color: lunarColor }, { str: top.name, color: c }], full: true });
      cands.push({ parts: [{ str: top.name, color: c }], full: !lunarT });
      if (top.short) cands.push({ parts: [{ str: top.short, color: c }], short: true });
    } else if (lunarT) {
      cands.push({ parts: [{ str: lunarT, color: lunarColor }], full: true });
    }
    for (const cand of cands) {
      const w = cand.parts.reduce((a, p) => a + emWidth(p.str), 0) + (cand.parts.length - 1) * SEP;
      if (w <= availEm + 1e-6) return { ...cand, em: w, extra: ev.length > 1 || (!cand.full && !!top) };
    }
    return { parts: [], em: 0, extra: !!top || !!lunarT };
  }
  function drawSubline(B, cand, cx, baseline, size, bounds, role, minPt) {
    if (!cand.parts.length) return;
    let x = cx - cand.em * size / 2;
    cand.parts.forEach((p, i) => {
      if (i > 0) {
        B.raw(`<circle cx="${f2(x + SEP * size / 2)}" cy="${f2(baseline - 0.36 * size)}" r="${f2(size * 0.075)}" fill="${B.theme.faint}"/>`);
        x += SEP * size;
      }
      const r = B.text(x, baseline, p.str, size, { fill: p.color, bounds, role, minPt });
      x += r.w;
    });
  }

  function numeralColor(th, info, s) {
    if (s.showRest !== false && info.rest === 'off') return th.accent;
    if (s.showRest !== false && info.rest === 'work') return th.ink;
    if (info.legal && s.showFestivals !== false) return th.accent;
    if (info.isWeekend) return th.weekend;
    return th.ink;
  }

  /* ---------- 印刷字号体系 ----------
   * 按成品短边分档，对应实物的常见阅读距离：
   *   小台历 / 台历 40–60 厘米，A4 约 60 厘米，A3 约 1 米，挂历 1.5–2 米，大日历 2–3 米。
   * 每项为 [下限, 理想上限]（pt）。排版只在区间内取值；空间不足时先删减次要信息、再收窄配图，绝不继续缩字。
   */
  const TIERS = [
    { max: 130, name: '小台历', month: { date: [15, 22], sub: [7.5, 9], week: 8, meta: 8, title: 12, legend: 7, badge: 7 }, year: { date: 7, sub: 6, week: 6, mtitle: 8.5, meta: 8, legend: 7 } },
    { max: 165, name: '台历 · A5', month: { date: [17, 26], sub: [8, 10], week: 8.5, meta: 8.5, title: 13, legend: 7.5, badge: 7.5 }, year: { date: 7.5, sub: 6, week: 6.5, mtitle: 9, meta: 8.5, legend: 7.5 } },
    { max: 230, name: 'A4 · 方形', month: { date: [22, 34], sub: [9, 12], week: 10, meta: 10, title: 15, legend: 8.5, badge: 9 }, year: { date: 9, sub: 6.5, week: 7.5, mtitle: 11, meta: 10, legend: 8.5 } },
    { max: 330, name: 'A3', month: { date: [30, 48], sub: [11, 15], week: 12, meta: 12, title: 20, legend: 10, badge: 11 }, year: { date: 12, sub: 8, week: 9, mtitle: 14, meta: 12, legend: 10 } },
    { max: 500, name: '挂历', month: { date: [40, 72], sub: [14, 20], week: 16, meta: 16, title: 26, legend: 13, badge: 14 }, year: { date: 16, sub: 10.5, week: 12, mtitle: 19, meta: 16, legend: 13 } },
    { max: 1e9, name: '大日历', month: { date: [56, 110], sub: [20, 28], week: 22, meta: 22, title: 36, legend: 18, badge: 20 }, year: { date: 22, sub: 14, week: 16, mtitle: 26, meta: 22, legend: 18 } }
  ];
  const tierFor = (W, H) => { const m = Math.min(W, H); return TIERS.find((t) => m <= t.max); };
  const pt = (v) => v * PT;

  function fitHeader(B, header, x, y, w, size, mn) {
    let str = header; const ls = 0.3;
    while (str.length > 1 && emWidth(str, ls) * size > w) str = str.slice(0, -1);
    if (str !== header) str = str.slice(0, -1) + '…';
    B.text(x, y + size * 0.88, str, size, { fill: B.theme.sub, ls, bounds: { x, y, w, h: size * 1.2 }, role: 'header', minPt: mn });
  }

  /**
   * 出品署名（封面、年历海报）：一行小字，放在文字安全区之内、与正文拉开距离，不抢主体。
   */
  // 出品署名：只印在月历页（图例那一行的左端，摆一整年都看得到），封面保持干净；年历海报只有一页，印在它的图例行
  const CREDIT = '日历工房 · UBAI 构建部 × 飞脚制作部';
  const CREDIT_SHORT = '日历工房 · UBAI';
  /** 署名文字：ctx.credit 未给 = UBAI 出品；'' = 不印（会员）；其他字符串 = 换成自己的署名（会员） */
  const creditOf = (ctx) => (ctx && typeof ctx.credit === 'string' ? ctx.credit.trim() : CREDIT);
  function drawCredit(B, x, base, size, anchor, bounds, text = CREDIT) {
    B.text(x, base, text, size, { anchor, fill: B.theme.sub, opacity: 0.85, bounds, role: 'credit' });
    return emWidth(text) * size;
  }

  /**
   * 企业标志：放在固定的「标志区」，高度按纸张档位设定（与字号体系同一套阅读距离），宽度不超过 maxW。
   * 用正片叠底（multiply）：白底标志在浅色纸上不露白框。
   */
  const LOGO_H = { '小台历': 7, '台历 · A5': 8, 'A4 · 方形': 10, 'A3': 13, '挂历': 18, '大日历': 24 };
  /** 标志大小三档：标准 / 大一点 / 更大（免费、会员都能选）。每档一组系数：
   *  h = 标志区高度倍数，w = 月历页可用宽度（占日历宽），cw = 封面可用宽度，sw = 底座可用宽度（占纸宽），plate = 底座白衬板高（占二维码边长）。
   *  版面其余部分（标题、格子、文字）自动让位，verify 检查三档都不压字、不出界。 */
  const LOGO_SIZES = {
    std: { h: 1, w: 0.38, cw: 0.6, sw: 0.2, plate: 0.72 },
    large: { h: 1.35, w: 0.48, cw: 0.72, sw: 0.27, plate: 0.86 },
    xl: { h: 1.7, w: 0.58, cw: 0.84, sw: 0.34, plate: 1 },
  };
  const logoK = (s) => LOGO_SIZES[s && s.logoSize] || LOGO_SIZES.std;
  const logoHOf = (s, tier) => (LOGO_H[tier.name] || 8) * logoK(s).h;
  const logoWOf = (s) => logoK(s).w;
  function logoFit(lg, maxH, maxW) {
    if (!lg || !lg.w || !lg.h || maxH <= 0 || maxW <= 0) return null;
    const k = Math.min(maxH / lg.h, maxW / lg.w);
    return { w: lg.w * k, h: lg.h * k };
  }
  function drawLogo(B, lg, ctx, x, y, box) {
    const href = ctx.preview ? lg.previewUrl : (lg.exportUrl || lg.previewUrl);
    B.raw(`<image class="logo" href="${esc(href)}" x="${f2(x)}" y="${f2(y)}" width="${f2(box.w)}" height="${f2(box.h)}" preserveAspectRatio="xMidYMid meet" style="mix-blend-mode:multiply"/>`);
    B.report.logo = { x: f2(x), y: f2(y), w: f2(box.w), h: f2(box.h), dpi: lg.w / (box.w / 25.4) };
  }
  /** 页眉行：左侧页眉文字，右侧企业标志；返回占用高度 */
  function headerRow(B, s, ctx, cal, meta, minPt, lh) {
    const header = (s.headerText || '').trim();
    const lg = ctx.logo && ctx.logo();
    const box = lg ? logoFit(lg, lh, cal.w * logoWOf(s)) : null;
    if (!header && !box) return 0;
    const h = Math.max(header ? meta * 2.8 : 0, box ? box.h + meta * 1.1 : 0);
    if (box) drawLogo(B, lg, ctx, cal.x + cal.w - box.w, cal.y, box);
    if (header) {
      const w = box ? cal.w - box.w - meta * 1.5 : cal.w;
      const y = box ? cal.y + Math.max(0, (box.h - meta * 1.2) / 2) : cal.y;
      if (w > meta * 2) fitHeader(B, header, cal.x, y, w, meta, minPt);
    }
    return h;
  }

  /* ---------- 企业信息条：每页底部一条醒目的广告条（银行、保险等常见做法） ----------
   * 名称、宣传语、电话、地址、标志、二维码。正文区域整体让出信息条的高度，日历字号规则不变。 */
  // 信息条只给 3 种底色 + 素白：酒红、黛蓝、墨绿（饱和的大红、土黄不提供，免得拉低质感）
  const STRIP_COLORS = { wine: '#7B1A2C', blue: '#22385A', green: '#24493D' };
  const STRIP_NAME_FG = { wine: '#F1D29B', blue: '#FFFFFF', green: '#F1E6C8' };
  // 字数上限（编辑栏也按这个限制）：再多就只能缩成小字、挤成名片，宁可请客户用简称
  const STRIP_MAX = { name: 14, slogan: 12, phone: 18, addr: 20 };
  function stripHeight(size, W, H) { return size === 'big' ? clamp(H * 0.17, 21, 95) : size === 'slim' ? clamp(H * 0.085, 11.5, 40) : clamp(H * 0.11, 15, 62); }
  /** 有信息条时，正文排版用的「页面高度」：正文底边离信息条留一点空 */
  function contentH(s, H, ctx) {
    const SH = ctx.stripInfo ? ctx.stripInfo.h : 0; if (!SH) return H;
    const m = clamp(+s.margin || 10, 5, 40);
    return H - SH + m - clamp(SH * 0.2, 3.5, 9);
  }
  /**
   * 企业信息条（台历底座正面 / 挂历挂板 / 福牌下牌）。固定一套版式，不随内容「能塞多大就多大」：
   *   [标志]  公司名称（大）          [二维码]
   *           宣传语（小）
   *           电话 · 地址（小）
   * 比例全部按信息条高度 h 定：二维码约 0.66h（至少 16 毫米，扫得出），标志衬板约二维码的 0.72，
   * 名称字号约 0.25h，小字取本档印刷下限。放不下时依次：名称缩小（不小于下限）→ 省略宣传语 → 省略地址。
   */
  function drawStrip(B, s, W, H, bleed, ctx) {
    const st = s.strip || {}; const info = ctx.stripInfo; const h = info.h; const y0 = H - h;
    const th = B.theme; const T = info.tier || tierFor(W, H).month; const meta = pt(T.meta);
    const color = st.style === 'light' ? null : (STRIP_COLORS[st.style] || STRIP_COLORS.wine);
    const key = STRIP_COLORS[st.style] ? st.style : 'wine';
    B.raw(`<rect x="${-bleed}" y="${f2(y0 - bleed)}" width="${f2(W + 2 * bleed)}" height="${f2(h + 2 * bleed)}" fill="${color || th.paper}"/>`);
    if (!color) B.raw(`<rect x="1.5" y="${f2(y0 + 1.5)}" width="${f2(W - 3)}" height="${f2(h - 3)}" fill="none" stroke="${th.accent}" stroke-width="0.3" opacity="0.7"/>`);
    const fgName = color ? STRIP_NAME_FG[key] : th.accent;
    const fgText = color ? '#FFFFFF' : th.sub;
    const m = info.marginX || clamp(+s.margin || 10, 5, 40);
    const pad = clamp(h * 0.2, 4, 12);
    const tp = Math.max(pad, info.topSafe || 0), bp = Math.max(pad, info.botSafe || 0);
    const box = { x: m, y: y0 + tp, w: W - 2 * m, h: h - tp - bp };
    const cy = box.y + box.h / 2;
    const sb = { x: m - 0.05, y: y0 + Math.max(0.5, (info.topSafe || 0) - 0.5), w: W - 2 * m + 0.1, h: h - Math.max(0.5, (info.topSafe || 0) - 0.5) - Math.max(3, (info.botSafe || 0) - 0.5) };
    const gap = clamp(h * 0.3, 4, 14);
    const name = String(st.name || '').trim(), slogan0 = String(st.slogan || '').trim();
    const phone = String(st.phone || '').trim(), addr0 = String(st.addr || '').trim();
    const logo = info.logo && info.logo(), qr = info.qr && info.qr();
    const plate = (x, y, w, hh, r) => { if (color) B.raw(`<rect x="${f2(x)}" y="${f2(y)}" width="${f2(w)}" height="${f2(hh)}" rx="${f2(r)}" fill="#FFFFFF"/>`); };
    // —— 二维码（右）：边长约 0.66h，至少 16 毫米；挂板 / 福牌在两个安全区之间 ——
    // 二维码可以比文字区高：台历底座上下各留 2.5 毫米；挂板顶部离挂钩 3 毫米、底部让出装订孔；福牌下牌上下各留安全区的七成
    const qTop = y0 + (info.kind === 'board' ? 3 : Math.max(2.5, tp * 0.7)), qBot = H - Math.max(2.5, info.botSafe || 0);
    const q = Math.min(Math.max(16, h * 0.66), (qBot - qTop) / 1.12, W * 0.22, 40);
    let right = W - m;
    if (qr) {
      const qp = q * 0.06, qy = qTop + (qBot - qTop - q) / 2;
      plate(right - q - qp, qy - qp, q + 2 * qp, q + 2 * qp, q * 0.05);
      B.raw(`<image class="qr" href="${esc(ctx.preview ? qr.previewUrl : (qr.exportUrl || qr.previewUrl))}" x="${f2(right - q)}" y="${f2(qy)}" width="${f2(q)}" height="${f2(q)}" preserveAspectRatio="xMidYMid meet"/>`);
      B.report.qr = { x: f2(right - q), y: f2(qy), w: f2(q), h: f2(q) };
      right -= q + qp + gap;
    }
    // —— 标志（左）：白色衬板高约二维码的 0.72，标志在衬板里留 14% 边 ——
    let left = m;
    const plateH = Math.min(q * logoK(s).plate, box.h + pad * 0.9);
    const lp = plateH * 0.14;
    const lb = logo ? logoFit(logo, plateH - 2 * lp, Math.min(W * logoK(s).sw, Math.max(W * LOGO_SIZES.std.sw, (right - m - gap) * 0.3))) : null; // 放大的标志最多占二维码左边空间的三成，公司名称始终够大；标准档不受影响
    if (lb) {
      const pw = lb.w + 2 * lp, py = cy - plateH / 2;
      plate(m, py, pw, plateH, plateH * 0.08);
      drawLogo(B, logo, ctx, m + lp, cy - lb.h / 2, lb); B.report.logo.inStrip = true;
      left = m + pw + gap;
    }
    const avail = right - left;
    if (!name && !slogan0 && !phone && !addr0) {
      if (ctx.preview && !logo && !qr) B.text(W / 2, cy + meta * 0.35, '企业信息：在左侧填写公司名称、电话', meta, { anchor: 'middle', fill: fgText, opacity: 0.7 });
      return;
    }
    // —— 文字 ——
    const LS = 0.04, cs = meta, SEPS = '  ·  ';
    const ns0 = h * 0.25, nsMin = Math.max(cs * 1.6, meta * 1.4);
    const fitsW = (str) => emWidth(str) * cs <= avail + 0.01;
    const plans = [];
    for (const [slogan, addr, dropped] of [[slogan0, addr0, []], ['', addr0, ['宣传语']], [slogan0, '', ['地址']], ['', '', ['宣传语', '地址']]]) {
      if (dropped.includes('宣传语') && !slogan0) continue;
      if (dropped.includes('地址') && !addr0) continue;
      const rows = [slogan, [phone, addr].filter(Boolean).join(SEPS)].filter(Boolean);
      if (!rows.every(fitsW)) continue;
      const small = rows.length ? cs * 0.75 + cs * 0.88 + (rows.length - 1) * cs * 1.6 : 0;
      const nsH = name ? (box.h - small - (rows.length ? 0 : 0)) / (rows.length ? 1 : 0.88) : 0;
      const ns = name ? Math.min(ns0, nsH, avail / Math.max(1, emWidth(name, LS))) : 0;
      if (name && ns < nsMin - 1e-6) continue;
      plans.push({ rows, ns, dropped });
    }
    let P0 = plans[0];
    if (!P0) { // 名称太长：只留名称 + 电话，名称缩到本档下限为止，并提示用简称
      const rows = phone && fitsW(phone) ? [phone] : [];
      P0 = { rows, ns: Math.max(meta, Math.min(avail / Math.max(1, emWidth(name, 0)), ns0)), dropped: [slogan0 && '宣传语', addr0 && '地址', phone && !rows.length && '电话'].filter(Boolean), tight: true };
      if (name && emWidth(name) * P0.ns > avail) B.report.stripNameLong = true;
    }
    if (P0.dropped.length) B.report.stripDropped = P0.dropped;
    const ls = P0.tight ? 0 : LS;
    const under = name && P0.rows.length ? P0.ns * 0.12 + cs * 0.75 : 0;
    const total = (name ? P0.ns * 0.88 : 0) + (P0.rows.length ? under + cs * 0.88 + (P0.rows.length - 1) * cs * 1.6 : 0) + (name ? 0 : -0);
    let y = cy - total / 2;
    if (name) { y += P0.ns * 0.88; B.text(left, y, name, P0.ns, { ls, weight: 600, fill: fgName, bounds: sb, role: 'strip-name', minPt: T.meta }); }
    P0.rows.forEach((row, i) => {
      y += i === 0 ? (name ? under + cs * 0.88 : cs * 0.88) : cs * 1.6;
      B.text(left, y, row, cs, { fill: fgText, opacity: color ? 0.86 : 0, bounds: sb, role: 'strip', minPt: T.meta });
    });
    if (name) B.report.stripName = { pt: f2(P0.ns / PT) };
    B.report.stripLayout = `${(name ? 1 : 0) + P0.rows.length}行`;
  }

  /**
   * 台历底座 / 挂历挂板：企业信息印在不翻页的部分上（实物如此：内页翻来翻去，底座、挂板一直在）。
   *   台历：三角底座正面下方的广告位，宽同台历，高约宽度的 14.6%（银行常见 240×35 毫米的比例），25–40 毫米。
   *   挂历：顶部挂板，宽同挂历，高约宽度的 20%；顶部中央留挂钩孔，底部留双线圈装订孔。
   */
  function stripPiece(s) {
    const P = PAPERS[s.paper] || PAPERS.deskL; const W = P.w;
    if (P.fu) return { kind: 'fu', name: '下牌广告位', W, h: FU.band, topSafe: 15, botSafe: 15 };
    if (P.kind === 'wall') { const h = clamp(W * 0.2, 36, 80); return { kind: 'board', name: '挂板', W, h, topSafe: 10, botSafe: P.bindSafe }; }
    return { kind: 'base', name: '底座广告位', W, h: clamp(W * 0.146, 25, 40), topSafe: 0, botSafe: 0 };
  }
  function renderStripPiece(s, ctx = {}) {
    const pc = stripPiece(s); const { W, h } = pc; const bleed = BLEED;
    const P = PAPERS[s.paper] || PAPERS.deskL;
    const B = Builder(s, 'strip', ctx.collect);
    const info = { h, kind: pc.kind, topSafe: pc.topSafe, botSafe: pc.botSafe, logo: ctx.logo, qr: ctx.qr, tier: tierFor(P.w, P.h).month };
    drawStrip(B, s, W, h, bleed, { ...ctx, stripInfo: info });
    if (ctx.preview && pc.kind === 'board') {
      // 实物示意：顶部挂钩孔、底部装订孔
      const pitch = 8.47, n = Math.floor((W - 16) / pitch), x0 = (W - (n - 1) * pitch) / 2; let holes = '';
      for (let i = 0; i < n; i++) holes += `<rect x="${f2(x0 + i * pitch - 1.5)}" y="${f2(h - 7.3)}" width="3" height="3.6" rx="0.6"/>`;
      B.raw(`<g fill="#ffffff" opacity="0.55" pointer-events="none">${holes}<circle cx="${f2(W / 2)}" cy="5" r="2.6"/></g>`);
    }
    const tv = !!ctx.trimView;
    const vx = tv ? 0 : -bleed, vw = tv ? W : W + 2 * bleed, vh = tv ? h : h + 2 * bleed;
    const size = ctx.px ? `width="${Math.round(vw / 25.4 * ctx.px)}" height="${Math.round(vh / 25.4 * ctx.px)}"` : ctx.preview ? '' : `width="${f2(vw)}mm" height="${f2(vh)}mm"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ${size} viewBox="${vx} ${vx} ${f2(vw)} ${f2(vh)}" text-rendering="geometricPrecision" overflow="hidden">${B.out.join('')}</svg>`;
    return { svg, report: B.report, piece: pc, size: { w: W, h, bleed, tw: vw, th: vh, fullW: W + 2 * bleed, fullH: h + 2 * bleed } };
  }

  /* ---------- 福牌挂历：上牌（福牌）、下牌（广告位） ---------- */
  const FU = { top: 270, band: 100 };
  const fuColor = (s) => { const st = s.strip || {}; return st.on && st.style !== 'light' && STRIP_COLORS[st.style] ? STRIP_COLORS[st.style] : STRIP_COLORS.wine; };
  function wrapPiece(B, W, h, bleed, ctx, extra) {
    const tv = !!ctx.trimView;
    const vx = tv ? 0 : -bleed, vw = tv ? W : W + 2 * bleed, vh = tv ? h : h + 2 * bleed;
    const size = ctx.px ? `width="${Math.round(vw / 25.4 * ctx.px)}" height="${Math.round(vh / 25.4 * ctx.px)}"` : ctx.preview ? '' : `width="${f2(vw)}mm" height="${f2(vh)}mm"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ${size} viewBox="${vx} ${vx} ${f2(vw)} ${f2(vh)}" text-rendering="geometricPrecision" overflow="hidden">${B.out.join('')}</svg>`;
    return { svg, report: B.report, size: { w: W, h, bleed, tw: vw, th: vh, fullW: W + 2 * bleed, fullH: h + 2 * bleed }, ...extra };
  }
  /** 上牌（福牌）：底色 + 金色斗方「福」字 + 年份；顶部中央留挂钩孔 */
  function renderFuTop(s, ctx = {}) {
    const P = PAPERS[s.paper]; const W = P.w, h = FU.top, bleed = BLEED;
    const B = Builder(s, 'fuTop', ctx.collect); const col = fuColor(s), gold = '#F1D29B', goldDeep = '#C9954A';
    B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${h + 2 * bleed}" fill="${col}"/>`);
    B.raw(`<rect x="9" y="9" width="${W - 18}" height="${h - 18}" fill="none" stroke="${gold}" stroke-width="0.8" opacity="0.8"/>`);
    // 斗方（转 45 度的方块）+ 福
    const cx = W / 2, cy = 116, d = 78; // d = 斗方半对角线
    B.raw(`<path d="M${cx} ${cy - d} L${cx + d} ${cy} L${cx} ${cy + d} L${cx - d} ${cy} Z" fill="${gold}" stroke="${goldDeep}" stroke-width="1.2"/>`);
    const fs = 92; B.text(cx, cy + fs * 0.36, '福', fs, { anchor: 'middle', weight: 700, fill: col, bounds: { x: cx - d, y: cy - d, w: 2 * d, h: 2 * d }, role: 'fu' });
    const yr = `${C.yearCn(s.year)} · ${C.ganzhiYear(s.year)}${C.zodiacOf(s.year)}年`;
    B.text(cx, 236, yr, 14, { anchor: 'middle', ls: 0.2, fill: gold, bounds: { x: 12, y: 200, w: W - 24, h: h - 212 }, role: 'fu-year' });
    if (ctx.preview) B.raw(`<circle cx="${cx}" cy="5" r="2.6" fill="#ffffff" opacity="0.55"/>`);
    return wrapPiece(B, W, h, bleed, ctx, { piece: { id: 'fuTop', W, h } });
  }
  /** 下牌：月历订在下牌顶部，下牌露在内页下方的那一条是广告位（宽 350、高 70 左右，银行规格）。full = 整块下牌（印刷用） */
  function renderFuBottom(s, ctx = {}, full = false) {
    const P = PAPERS[s.paper]; const W = P.w, band = FU.band, H = full ? P.h + band : band, bleed = BLEED;
    const B = Builder(s, 'fuBottom', ctx.collect); const col = fuColor(s), gold = '#F1D29B';
    B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${H + 2 * bleed}" fill="${col}"/>`);
    if (full && !ctx.preview) B.raw(`<text x="${W / 2}" y="${P.h / 2}" font-size="9" text-anchor="middle" font-family='${B.font.cjk}' fill="#ffffff" opacity="0.35">此区域被月历内页覆盖</text>`);
    if (s.strip && s.strip.on) drawStrip(B, s, W, H, bleed, { ...ctx, stripInfo: { h: band, kind: 'fu', topSafe: 15, botSafe: 15, marginX: 35, logo: ctx.logo, qr: ctx.qr, tier: tierFor(P.w, P.h).month } });
    else B.raw(`<rect x="35" y="${f2(H - band + 15)}" width="${W - 70}" height="${band - 30}" fill="none" stroke="${gold}" stroke-width="0.6" opacity="0.7"/>`);
    return wrapPiece(B, W, H, bleed, ctx, { piece: { id: 'fuBottom', W, h: H } });
  }
  /** 不随内页翻动的部件：台历底座、挂板（打开企业信息时），福牌挂历的上牌、下牌（始终有） */
  function piecesFor(s) {
    const P = PAPERS[s.paper] || PAPERS.deskL;
    if (P.fu) return [
      { id: 'fuTop', pos: 'above', name: '上牌（福牌）', W: P.w, h: FU.top, printH: FU.top },
      { id: 'fuBottom', pos: 'below', name: '下牌', W: P.w, h: FU.band, printH: FU.band + P.h }
    ];
    if (!(s.strip && s.strip.on)) return [];
    const pc = stripPiece(s);
    return [{ id: pc.kind, pos: pc.kind === 'board' ? 'above' : 'below', name: pc.name, W: pc.W, h: pc.h, printH: pc.h }];
  }
  function renderPiece(s, id, ctx = {}, full = false) {
    if (id === 'fuTop') return renderFuTop(s, ctx);
    if (id === 'fuBottom') return renderFuBottom(s, ctx, full);
    return renderStripPiece(s, ctx);
  }

  /** 每月文字：{ t: 主题, s: 一句话 }，都没填则为 null */
  function monthText(s, month) {
    const m = Array.isArray(s.monthTexts) ? s.monthTexts[month - 1] : null;
    if (!m) return null;
    const t = String(m[0] || '').trim(), l = String(m[1] || '').trim();
    return t || l ? { t, l } : null;
  }
  /** 一句话太长时折成两行：优先在标点处断开，两行尽量等长 */
  function splitLine(str, maxEm) {
    if (emWidth(str) <= maxEm) return [str];
    const ch = [...str]; let best = null;
    for (let i = 1; i < ch.length; i++) {
      const a = ch.slice(0, i).join(''), b = ch.slice(i).join('');
      if (emWidth(a) > maxEm || emWidth(b) > maxEm) continue;
      const punct = /[，,、；;：:。！!？?　 ]/.test(ch[i - 1]);
      const score = Math.abs(emWidth(a) - emWidth(b)) - (punct ? 3 : 0);
      if (!best || score < best.score) best = { score, parts: [a.trim(), b.trim()] };
    }
    return best ? best.parts : null;
  }

  /* ------------------------------------------------------------------ */
  /**
   * 每页落款：页面底部一条细线，左边一行小字（作品说明、出品方），右边一句话（口号）。
   * 字号用本档图例字号（印刷可读下限）；一行放不下就分两行，再放不下才截断并提示。
   * 返回占用的高度（从 cal 底部往上）。
   */
  function footText(s) {
    const l = String(s.footL || '').trim(), r = String(s.footR || '').trim();
    return l || r ? { l, r } : null;
  }
  function drawFoot(B, s, cal, T) {
    const ft = footText(s); if (!ft) return 0;
    const th = B.theme, fs = pt(T.legend), w = cal.w;
    const lw = emWidth(ft.l) * fs, rw = emWidth(ft.r) * fs, gap = fs * 2;
    const two = ft.l && ft.r && lw + gap + rw > w;
    const h = fs * (two ? 4.3 : 2.75);
    const y0 = cal.y + cal.h - h;
    const box = { x: cal.x, y: y0, w, h: h + 0.1 };
    B.raw(`<line x1="${f2(cal.x)}" y1="${f2(y0 + fs * 0.35)}" x2="${f2(cal.x + w)}" y2="${f2(y0 + fs * 0.35)}" stroke="${th.sub}" stroke-width="${f2(clamp(fs * 0.06, 0.2, 0.45))}" opacity="0.7"/>`);
    const fit = (str) => { if (emWidth(str) * fs <= w) return str; let x = str; while (x.length > 1 && emWidth(x + '…') * fs > w) x = x.slice(0, -1); B.report.footCut = true; return x + '…'; };
    const b1 = y0 + fs * 0.35 + fs * 1.55;
    if (ft.l) B.text(cal.x, b1, fit(ft.l), fs, { fill: th.sub, bounds: box, role: 'foot', minPt: T.legend });
    if (ft.r) B.text(cal.x + w, two ? b1 + fs * 1.5 : b1, fit(ft.r), fs, { anchor: 'end', fill: th.sub, bounds: box, role: 'foot', minPt: T.legend });
    return h + fs * 0.6;
  }

  /* ------------------------------------------------------------------ */
  /** 单月页 */
  function renderMonth(s, month, ctx) {
    const { w: W, h: H } = pageSize(s);
    const bleed = BLEED;
    const B = ctx.into || Builder(s, 'month', ctx.collect);
    const th = B.theme; const R = ctx.into ? null : regions(s, W, contentH(s, H, ctx), bleed);
    const sc = clamp(+s.textScale || 1, 0.85, 1.3);
    const year = s.year; const ws = +s.weekStart === 0 ? 0 : 1;
    const weeks = C.monthGrid(year, month, ws);
    const rows = weeks.length;
    const BASIS = 6; // 12 张成套：一律按 6 行计算格高，各月标题位置与字号完全一致
    const arr = C.arrangement(year);
    const showRest = s.showRest !== false && arr.status === 'published';
    // 图例占位对全年各月一致（只要该年有放假安排）
    const hasRest = showRest && arr.off.size > 0;
    const monthHasRest = showRest && weeks.some((w) => w.some((d) => d.inMonth && d.rest));
    const uid = `${ctx.uid || 'p'}-${month}`;
    const pageKey = 'm' + month;
    const tier = tierFor(W, H); const T = tier.month;

    if (!ctx.into) {
      B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${H + 2 * bleed}" fill="${th.paper}"/>`);
      if (R.img) drawImage(B, s, R.img, ctx.image && ctx.image(pageKey), ctx, uid, pageKey);
    }

    let cal = ctx.box || R.cal;
    if (!ctx.into) { const fh = drawFoot(B, s, cal, T); if (fh) cal = { ...cal, h: cal.h - fh }; }
    // 左标题右格子：左边一栏放大号月份，右边是日期格子（照 UBAI 2025 台历）
    const leftT = s.titlePos === 'left';
    const colGap = leftT ? clamp(cal.w * 0.035, 3, 14) : 0;
    const colW = leftT ? cal.w * (cal.w / cal.h > 1.6 ? 0.2 : 0.24) : 0;
    const gx = cal.x + colW + colGap, gw = cal.w - colW - colGap;
    const cellW = gw / 7;
    const up = clamp(sc, 1, 1.15); // 缩小滑杆只作用于大字，辅助文字不低于本档下限
    const weekSize = Math.min(pt(T.week) * up, cellW * 0.42);
    const weekRowH = weekSize * 2.6;
    const legendSize = pt(T.legend);
    // 署名：单月页印在图例行左端；两月一页只印在第二个月；双面台历的背面不印（一张纸只露一次）
    const credit = ctx.into ? (ctx.pairCredit || '') : ctx.noCredit ? '' : creditOf(ctx);
    const legendH = hasRest || credit ? legendSize * 2.8 : 0;
    const meta = pt(T.meta) * up;
    const header = (s.headerText || '').trim();
    const logoRec = ctx.logo && ctx.logo();
    const logoH = logoHOf(s, tier);
    const logoBox = logoRec ? logoFit(logoRec, logoH, cal.w * logoWOf(s)) : null;
    const headerH = Math.max(header ? meta * 2.8 : 0, logoBox ? logoBox.h + meta * 1.1 : 0);
    const stackH = (t1) => t1 * 1.42 + meta * 2.5;
    const needCell = pt(T.date[0]) * 0.74 + pt(T.sub[0]) * 1.45 + 2.4;
    const titleMin = pt(T.title) * 2.2;
    // —— 每月文字：主题 + 一句话。inline = 标题行右侧（不占高度）；below = 标题下方单独一段 ——
    const mtx = monthText(s, month);
    const mtMode = mtx ? (leftT ? 'left' : ctx.mtMode || 'inline') : null;
    const mts = Math.max(meta * 1.3, pt(T.title) * 0.9 * up); // 主题字号
    const mtLines = mtx && mtx.l ? splitLine(mtx.l, cal.w / meta) || [mtx.l] : [];
    const mtH = mtMode === 'below' ? (mtx.t ? mts * 1.3 : 0) + mtLines.length * meta * 1.6 + meta * 0.9 : 0;

    // —— 标题块与网格高度：标题先让步，直到格子满足最低需求 ——
    let titleNum = clamp(Math.min(cal.h * 0.17, cal.w * 0.2) * sc, titleMin, 80);
    let L0;
    if (leftT) {
      // 左栏标题不占格子高度：格子区 = 整个日历区高度
      L0 = { t1: Math.max(pt(T.title) * up, 0), blockH: 0, titleH: 0, cellH: (cal.h - headerH - weekRowH - legendH) / BASIS };
    } else for (let i = 0; i < 16; i++) {
      const t1 = Math.max(pt(T.title) * up, titleNum * 0.26);
      const blockH = Math.max(titleNum * 0.74, stackH(t1));
      const titleH = blockH + Math.max(weekSize * 1.4, titleNum * 0.3);
      const gridH = cal.h - headerH - titleH - mtH - weekRowH - legendH;
      L0 = { t1, blockH, titleH, cellH: gridH / BASIS };
      if (L0.cellH >= needCell * 1.25 || titleNum <= titleMin) break;
      titleNum = Math.max(titleMin, titleNum * 0.9);
    }
    // 窄长版面：限制格子高宽比，余量作为标题上方留白，日期区与配图底边对齐
    const cellH = Math.min(L0.cellH, Math.max(cellW * 1.15, needCell));
    const spare = Math.max(0, (L0.cellH - cellH) * BASIS);

    // —— 格内字号 ——
    const padX = clamp(cellW * 0.06, 0.6, 3), padY = clamp(cellH * 0.08, 0.5, 3);
    const availH = cellH - 2 * padY, availW = cellW - 2 * padX;
    const wantSub = s.showLunar !== false || s.showFestivals !== false || s.showTerms !== false;
    let date = Math.min(cellH * 0.5, availW / 1.15, pt(T.date[1])) * sc;
    date = Math.min(Math.max(date, pt(T.date[0])), availW / 1.15);
    let sub = clamp(date * 0.38, pt(T.sub[0]), pt(T.sub[1]) * up);
    let gap = sub * 0.45;
    let showSub = wantSub;
    if (showSub && date * 0.74 + gap + sub > availH) {
      let m = (availH - gap - sub) / 0.74;
      if (m < pt(T.date[0])) { sub = pt(T.sub[0]); gap = sub * 0.45; m = (availH - gap - sub) / 0.74; }
      if (m >= pt(T.date[0]) - 1e-6) date = Math.min(date, m);
      else { showSub = false; B.report.subDropped = true; B.report.droppedLines.push('农历与节日行（格子过矮）'); }
    }
    if (!showSub) date = Math.min(date, availH / 0.76);
    const badgeSize = pt(T.badge);
    const topSlack = padY + (availH - (date * 0.74 + (showSub ? gap + sub : 0))) / 2;
    let badgeMode = 'none';
    let blockOffset = null; // 全格统一的数字顶部位置（null = 垂直居中）
    const needTop = padY * 0.5 + badgeSize + 0.35;
    const blockH0 = date * 0.74 + (showSub ? gap + sub : 0);
    if (showRest) {
      if (topSlack >= needTop) badgeMode = 'corner';           // 角标位于数字上方，互不干扰
      else if (cellH - padY * 0.6 - needTop >= blockH0) { badgeMode = 'corner'; blockOffset = needTop; } // 整组文字略下移，为角标让位
      else {
        const dCorner = (cellW / 2 - padX * 0.5 - badgeSize - 0.5) / 0.62;
        if (dCorner >= date) badgeMode = 'corner';
        else if (dCorner >= Math.max(pt(T.date[0]), date * 0.82)) { date = dCorner; badgeMode = 'corner'; } // 数字略收，保留「休 / 班」字样
        else badgeMode = 'tint';
      }
    }
    const blockH = date * 0.74 + (showSub ? gap + sub : 0);
    const subAvailEm = availW / sub;

    // —— 页眉 ——
    let y = cal.y;
    if (headerH) { headerRow(B, s, ctx, cal, meta, T.meta, logoH); y += headerH; }
    y += spare;

    if (leftT) {
      // —— 左栏：两位数月份（下面一道主题色色块）/ 月名 / 公历年 / 农历月份 / 每月文字，顶端与星期行对齐 ——
      const col = { x: cal.x, y: y - 0.2, w: colW, h: weekRowH + BASIS * cellH + 0.4 };
      const numStr = String(month).padStart(2, '0');
      const tn = Math.min(colW * 0.94 / emWidth(numStr), (weekRowH + BASIS * cellH) * 0.3, 90) * clamp(sc, 0.9, 1.1);
      let cy = y + tn * 0.74 + weekRowH * 0.2;
      if (tn < titleMin) B.report.titleLeftFail = true;
      const nw = emWidth(numStr) * tn;
      B.raw(`<rect x="${f2(cal.x + nw * 0.06)}" y="${f2(cy - tn * 0.2)}" width="${f2(nw * 0.9)}" height="${f2(tn * 0.17)}" fill="${th.accent}" opacity="0.85"/>`);
      B.text(cal.x, cy, numStr, tn, { num: true, bounds: { ...col, x: cal.x - tn * 0.06, w: colW + tn * 0.06 }, role: 'title' });
      let t1 = Math.max(pt(T.title) * up, tn * 0.22);
      const monthCn = C.GREG_MONTH_CN[month];
      while (emWidth(monthCn, 0.15) * t1 > colW && t1 > pt(T.meta)) t1 *= 0.94;
      if (emWidth(monthCn, 0.15) * t1 > colW) B.report.titleLeftFail = true;
      cy += tn * 0.22 + t1 * 1.05;
      B.text(cal.x, cy, monthCn, t1, { ls: 0.15, weight: s.font === 'hei' ? 500 : 600, bounds: col, role: 'title' });
      const l2 = C.yearCn(year) + '年';
      let l3 = C.lunarSpan(year, month);
      if (emWidth(l3) * meta > colW) l3 = l3.replace(/[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]年/g, '');
      cy += meta * 1.75;
      if (emWidth(l2, 0.08) * meta <= colW) B.text(cal.x, cy, l2, meta, { ls: 0.08, fill: th.sub, bounds: col, role: 'meta', minPt: T.meta });
      if (emWidth(l3) * meta <= colW) { cy += meta * 1.5; B.text(cal.x, cy, l3, meta, { fill: th.sub, bounds: col, role: 'meta', minPt: T.meta }); }
      else B.report.droppedLines.push('标题旁农历月份（宽度不足）');
      if (mtx) {
        // 每月文字放在左栏下部：主题一行，一句话最多折成两行
        const lines = mtx.l ? splitLine(mtx.l, colW / meta) : [];
        const themeOk = !mtx.t || emWidth(mtx.t, 0.12) * mts <= colW;
        if (!lines || !themeOk) B.report.titleLeftFail = true;
        else {
          cy += meta * 1.4;
          if (mtx.t) { cy += mts * 1.15; B.text(cal.x, cy, mtx.t, mts, { ls: 0.12, weight: s.font === 'hei' ? 500 : 600, bounds: col, role: 'mtheme', minPt: T.meta }); }
          lines.forEach((ln, i) => { cy += i || mtx.t ? meta * 1.6 : meta * 1.1; B.text(cal.x, cy, ln, meta, { fill: th.sub, bounds: col, role: 'mtline', minPt: T.meta }); });
        }
      }
      if (cy > col.y + col.h) B.report.titleLeftFail = true;
    }
    // —— 标题：大号月份数字 + 右侧三行（月名 / 公历年 / 农历月份），底边对齐 ——
    if (!leftT) {
    const blockTop = y, blockBottom = y + L0.blockH;
    const nr = B.text(cal.x - titleNum * 0.04, blockBottom, String(month), titleNum, { num: true, bounds: { x: cal.x - titleNum * 0.06, y: blockTop - 0.1, w: cal.w, h: L0.blockH + titleNum * 0.05 }, role: 'title' });
    const tx = nr.x0 + nr.w + titleNum * 0.24;
    const tAvail = cal.x + cal.w - tx;
    const tb = { x: tx, y: blockTop - 0.2, w: tAvail, h: L0.blockH + 0.4 };
    let t1 = L0.t1;
    const monthCn = C.GREG_MONTH_CN[month];
    while (emWidth(monthCn, 0.15) * t1 > tAvail && t1 > meta) t1 *= 0.94;
    const sTop = blockBottom - stackH(t1);
    let stackW = 0;
    if (emWidth(monthCn, 0.15) * t1 <= tAvail) {
      B.text(tx, sTop + t1 * 0.88, monthCn, t1, { ls: 0.15, weight: s.font === 'hei' ? 500 : 600, bounds: tb, role: 'title' });
      stackW = emWidth(monthCn, 0.15) * t1;
      const l2 = C.yearCn(year) + '年';
      let l3 = C.lunarSpan(year, month);
      if (emWidth(l3) * meta > tAvail) l3 = l3.replace(/[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]年/g, '');
      const b2 = sTop + t1 * 1.42 + meta * 0.88, b3 = b2 + meta * 1.5;
      if (emWidth(l2, 0.08) * meta <= tAvail) { B.text(tx, b2, l2, meta, { ls: 0.08, fill: th.sub, bounds: tb, role: 'meta', minPt: T.meta }); stackW = Math.max(stackW, emWidth(l2, 0.08) * meta); }
      if (emWidth(l3) * meta <= tAvail) { B.text(tx, b3, l3, meta, { fill: th.sub, bounds: tb, role: 'meta', minPt: T.meta }); stackW = Math.max(stackW, emWidth(l3) * meta); }
      else B.report.droppedLines.push('标题旁农历月份（宽度不足）');
    }
    if (mtMode === 'inline') {
      // 右栏：主题在上、一句话在下，右对齐，底边与标题块对齐
      const right = cal.x + cal.w, left = (stackW ? tx + stackW : nr.x0 + nr.w) + meta * 2.2, room = right - left;
      const lines = mtx.l ? splitLine(mtx.l, room / meta) : [];
      const themeW = mtx.t ? emWidth(mtx.t, 0.12) * mts : 0;
      const needH = (mtx.t ? mts : 0) + (lines && lines.length ? meta + (lines.length - 1) * meta * 1.55 : 0) + (mtx.t && lines && lines.length ? meta * 0.35 : 0) + 0.4;
      if (room <= meta * 3 || !lines || themeW > room || needH > L0.blockH) B.report.needMtBelow = true;
      else {
        const mb = { x: left, y: blockTop - 0.2, w: room, h: L0.blockH + 0.4 };
        const lastBase = blockBottom - meta * 0.12;
        lines.forEach((ln, i) => B.text(right, lastBase - (lines.length - 1 - i) * meta * 1.55, ln, meta, { anchor: 'end', fill: th.sub, bounds: mb, role: 'mtline', minPt: T.meta }));
        // 主题基线：在第一行一句话的字顶之上留 0.35 行距；没有一句话时与标题块底边对齐
        const themeBase = lines.length ? lastBase - (lines.length - 1) * meta * 1.55 - meta * 0.88 - meta * 0.35 - mts * 0.12 : blockBottom - mts * 0.12;
        if (mtx.t) B.text(right, themeBase, mtx.t, mts, { anchor: 'end', ls: 0.12, weight: s.font === 'hei' ? 500 : 600, bounds: mb, role: 'mtheme', minPt: T.meta });
      }
    }
    }
    y += L0.titleH;
    if (mtMode === 'below') {
      const mb = { x: cal.x, y: y - 0.2, w: cal.w, h: mtH + 0.4 };
      let by = y + (mtx.t ? mts * 0.9 : 0);
      if (mtx.t) B.text(cal.x, by, mtx.t, mts, { ls: 0.12, weight: s.font === 'hei' ? 500 : 600, bounds: mb, role: 'mtheme', minPt: T.meta });
      for (const ln of mtLines) { by += mtx.t || ln !== mtLines[0] ? meta * 1.6 : meta * 0.9; B.text(cal.x, by, ln, meta, { fill: th.sub, bounds: mb, role: 'mtline', minPt: T.meta }); }
      y += mtH;
    }

    // —— 星期行 ——
    C.weekHeader(ws).forEach((d, i) => {
      B.text(gx + cellW * (i + 0.5), y + weekRowH * 0.5 + weekSize * 0.36, d.name, weekSize, { anchor: 'middle', fill: d.weekend ? th.weekend : th.sub, bounds: { x: gx + cellW * i, y, w: cellW, h: weekRowH }, role: 'week', minPt: T.week * 0.999 });
    });
    y += weekRowH;
    B.raw(`<line x1="${f2(gx)}" y1="${f2(y)}" x2="${f2(gx + gw)}" y2="${f2(y)}" stroke="${th.ink}" stroke-width="${f2(clamp(cellW * 0.012, 0.2, 0.6))}"/>`);
    const gridTop = y;
    const hair = f2(clamp(cellW * 0.006, 0.1, 0.3));

    // —— 日期格 ——
    const hits = [];
    weeks.forEach((wk, r) => {
      const ry = gridTop + r * cellH;
      if (s.grid !== 'none' && r > 0) B.raw(`<line x1="${f2(gx)}" y1="${f2(ry)}" x2="${f2(gx + gw)}" y2="${f2(ry)}" stroke="${th.rule}" stroke-width="${hair}"/>`);
      wk.forEach((info, c) => {
        const cx0 = gx + c * cellW;
        const cell = { x: cx0, y: ry, w: cellW, h: cellH };
        if (s.grid === 'box' && c > 0) B.raw(`<line x1="${f2(cx0)}" y1="${f2(ry)}" x2="${f2(cx0)}" y2="${f2(ry + cellH)}" stroke="${th.rule}" stroke-width="${hair}"/>`);
        const top = blockOffset !== null ? ry + blockOffset : ry + padY + (availH - blockH) / 2;
        const base = top + date * 0.74;
        if (!info.inMonth) {
          if (s.showAdjacent) B.text(cx0 + cellW / 2, base, String(info.d), date, { num: true, anchor: 'middle', fill: th.faint, opacity: 0.7, bounds: cell, role: 'date' });
          return;
        }
        if (showRest && info.rest === 'off' && (badgeMode === 'tint' || s.restTint !== false)) {
          const ins = Math.min(cellW, cellH) * 0.06;
          B.raw(`<rect x="${f2(cx0 + ins)}" y="${f2(ry + ins)}" width="${f2(cellW - 2 * ins)}" height="${f2(cellH - 2 * ins)}" rx="${f2(ins * 1.2)}" fill="${th.tint}" opacity="0.75"/>`);
        }
        if (showRest && info.rest === 'work' && badgeMode === 'tint') {
          const ins = Math.min(cellW, cellH) * 0.08;
          B.raw(`<rect x="${f2(cx0 + ins)}" y="${f2(ry + ins)}" width="${f2(cellW - 2 * ins)}" height="${f2(cellH - 2 * ins)}" rx="${f2(ins)}" fill="none" stroke="${th.faint}" stroke-width="0.2"/>`);
        }
        B.text(cx0 + cellW / 2, base, String(info.d), date, { num: true, anchor: 'middle', fill: numeralColor(th, info, s), bounds: cell, role: 'date', minPt: T.date[0] });
        if (showSub) {
          const cand = chooseSubline(info, s, th, subAvailEm, 'month');
          if (!cand.parts.length && (info.events.length || info.lunarText)) B.report.hiddenSub++;
          if (cand.short || (cand.parts.length && !cand.full)) B.report.shortened++;
          drawSubline(B, cand, cx0 + cellW / 2, base + gap + sub * 0.88, sub, { x: cx0 + padX * 0.5, y: ry, w: cellW - padX, h: cellH }, 'sub', T.sub[0]);
        }
        if (showRest && info.rest && badgeMode === 'corner') {
          const bx = cx0 + cellW - padX * 0.5 - badgeSize, by = ry + padY * 0.5;
          B.text(bx, by + badgeSize * 0.88, info.rest === 'off' ? '休' : '班', badgeSize, { fill: info.rest === 'off' ? th.accent : th.sub, bounds: cell, role: 'badge', minPt: T.badge });
        }
        hits.push(`<rect class="day-hit" data-ymd="${info.ymd}" x="${f2(cx0)}" y="${f2(ry)}" width="${f2(cellW)}" height="${f2(cellH)}" fill="transparent"/>`);
      });
    });
    const gridBottom = gridTop + rows * cellH;
    if (s.grid !== 'none') B.raw(`<line x1="${f2(gx)}" y1="${f2(gridBottom)}" x2="${f2(gx + gw)}" y2="${f2(gridBottom)}" stroke="${th.rule}" stroke-width="${hair}"/>`);

    // —— 图例（右）与署名（左），同一行 ——
    {
      const legendTop = gridTop + BASIS * cellH;
      const ly = legendTop + legendH * 0.66 + legendSize * 0.3;
      const lb = { x: gx, y: legendTop, w: gw, h: legendH + 0.5 };
      let x = cal.x + cal.w;
      if (monthHasRest) {
      if (badgeMode === 'tint') {
        // 与格内底色 / 描边标记一致的图例
        const sw = legendSize * 1.1;
        for (const [k, label] of [['work', '调休上班'], ['off', '放假']]) {
          x -= emWidth(label) * legendSize; B.text(x, ly, label, legendSize, { fill: th.sub, bounds: lb, role: 'legend', minPt: T.legend });
          x -= sw + legendSize * 0.45;
          B.raw(k === 'off' ? `<rect x="${f2(x)}" y="${f2(ly - sw * 0.82)}" width="${f2(sw)}" height="${f2(sw)}" rx="${f2(sw * 0.18)}" fill="${th.tint}"/>`
            : `<rect x="${f2(x)}" y="${f2(ly - sw * 0.82)}" width="${f2(sw)}" height="${f2(sw)}" rx="${f2(sw * 0.18)}" fill="none" stroke="${th.faint}" stroke-width="0.2"/>`);
          x -= legendSize * 1.8;
        }
      } else {
        const items = [['休', th.accent, '放假'], ['班', th.sub, '调休上班']];
        const parts = [];
        for (let i = items.length - 1; i >= 0; i--) {
          const [k, col, label] = items[i];
          x -= emWidth(label) * legendSize; parts.unshift([x, label, th.sub]);
          x -= legendSize * 1.3; parts.unshift([x, k, col]);
          x -= legendSize * 1.8;
        }
        if (x >= gx) parts.forEach(([px, str, col]) => B.text(px, ly, str, legendSize, { fill: col, bounds: lb, role: 'legend', minPt: T.legend }));
      }
      }
      if (credit) {
        const room = x - gx - legendSize * 2;
        const str = [credit, credit === CREDIT ? CREDIT_SHORT : null].find((c) => c && emWidth(c) * legendSize <= room);
        if (str) drawCredit(B, gx, ly, legendSize, 'start', lb, str);
        else B.report.creditDropped = true;
      }
    }

    if (ctx.interactive) B.raw(hits.join(''));
    B.report.sizes = { tier: tier.name, datePt: f2(date / PT), subPt: showSub ? f2(sub / PT) : 0, weekPt: f2(weekSize / PT), metaPt: f2(meta / PT), titlePt: f2(titleNum / PT), cellW: f2(cellW), cellH: f2(cellH), rows, badgeMode, minDate: T.date[0], titlePos: leftT ? 'left' : 'top' };
    if (ctx.into) return B.report;
    return finish(B, s, W, H, bleed, R, ctx);
  }

  /* ------------------------------------------------------------------ */
  /**
   * 一页两个月（7P 挂历：封面 + 6 张）。照片在上，两个月并排或上下排，
   * 哪种排法日期字号更大就用哪种；两个月的字号、标题位置完全一致。
   */
  function renderPair(s, month, ctx) {
    const { w: W, h: H } = pageSize(s);
    const bleed = BLEED;
    const B = Builder(s, 'month', ctx.collect);
    const th = B.theme; const R = regions(s, W, contentH(s, H, ctx), bleed);
    const tier = tierFor(W, H); const T = tier.month;
    const uid = `${ctx.uid || 'p'}-p${month}`, pageKey = 'm' + month;
    B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${H + 2 * bleed}" fill="${th.paper}"/>`);
    if (R.img) drawImage(B, s, R.img, ctx.image && ctx.image(pageKey), ctx, uid, pageKey);
    let cal = R.cal;
    { const fh = drawFoot(B, s, cal, T); if (fh) cal = { ...cal, h: cal.h - fh }; }
    // 页眉（标志 / 页眉文字）整页只放一次
    const header = (s.headerText || '').trim();
    const logoRec = ctx.logo && ctx.logo();
    const meta = pt(T.meta);
    const logoH = logoHOf(s, tier);
    const logoBox = logoRec ? logoFit(logoRec, logoH, cal.w * logoWOf(s)) : null;
    const headerH = Math.max(header ? meta * 2.8 : 0, logoBox ? logoBox.h + meta * 1.1 : 0);
    if (headerH) { headerRow(B, s, ctx, cal, meta, T.meta, logoH); cal = { ...cal, y: cal.y + headerH, h: cal.h - headerH }; }
    const gap = clamp(Math.min(W, H) * 0.04, 6, 18);
    const boxes = {
      side: [{ x: cal.x, y: cal.y, w: (cal.w - gap) / 2, h: cal.h }, { x: cal.x + (cal.w + gap) / 2, y: cal.y, w: (cal.w - gap) / 2, h: cal.h }],
      stack: [{ x: cal.x, y: cal.y, w: cal.w, h: (cal.h - gap) / 2 }, { x: cal.x, y: cal.y + (cal.h + gap) / 2, w: cal.w, h: (cal.h - gap) / 2 }]
    };
    const s2 = { ...s, headerText: '', footL: '', footR: '', titlePos: 'top' };
    const one = (m, box, mtMode) => {
      const into = Builder(s, 'month', ctx.collect);
      const rp = renderMonth(s2, m, { ...ctx, into, box, logo: null, mtMode, uid: `${uid}-${m}`, pairCredit: m === month + 1 ? creditOf(ctx) : '' });
      return { into, rp };
    };
    const monthIn = (m, box) => {
      if (!monthText(s, m)) return one(m, box, null);
      const a = one(m, box, 'inline');
      return a.rp.needMtBelow ? one(m, box, 'below') : a;
    };
    const score = (L) => Math.min(...L.map((x) => x.rp.sizes.datePt)) - (L.some((x) => x.rp.violations.length || x.rp.subDropped) ? 100 : 0);
    let best = null;
    for (const k of ['side', 'stack']) {
      const L = [month, month + 1].map((m, i) => monthIn(m, boxes[k][i]));
      if (!best || score(L) > score(best.L)) best = { k, L };
    }
    for (const { into, rp } of best.L) {
      B.out.push(...into.out);
      rp.violations.forEach((v) => B.report.violations.push(v));
      rp.droppedLines.forEach((v) => B.report.droppedLines.push(v));
      rp.texts.forEach((v) => B.report.texts.push(v));
      for (const [k, v] of Object.entries(rp.minPt)) B.report.minPt[k] = Math.min(B.report.minPt[k] ?? 99, v);
      B.report.hiddenSub += rp.hiddenSub; B.report.shortened += rp.shortened;
      if (rp.subDropped) B.report.subDropped = true;
      if (rp.footCut) B.report.footCut = true;
      if (rp.creditDropped) B.report.creditDropped = true;
    }
    const sz = best.L.map((x) => x.rp.sizes).sort((a, b) => a.datePt - b.datePt)[0];
    B.report.sizes = { ...sz, arrange: best.k };
    B.report.pair = [month, month + 1];
    return finish(B, s, W, H, bleed, R, ctx);
  }

  /* ------------------------------------------------------------------ */
  /** 全年一页：高密度精简规则——不显示普通农历，只保留节日 / 节气，并统一 6 行 */
  function renderYear(s, ctx) {
    const { w: W, h: H } = pageSize(s);
    const bleed = BLEED;
    const B = Builder(s, 'year', ctx.collect);
    const th = B.theme; const R = regions(s, W, contentH(s, H, ctx), bleed);
    const sc = clamp(+s.textScale || 1, 0.85, 1.3);
    const year = s.year; const ws = +s.weekStart === 0 ? 0 : 1;
    const arr = C.arrangement(year);
    const showRest = s.showRest !== false && arr.status === 'published';
    const tier = tierFor(W, H); const T = tier.year;
    const uid = `${ctx.uid || 'p'}-y`;
    B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${H + 2 * bleed}" fill="${th.paper}"/>`);
    if (R.img) drawImage(B, s, R.img, ctx.image && ctx.image('year'), ctx, uid, 'year');
    const cal = R.cal;

    const header = (s.headerText || '').trim();
    const meta = pt(T.meta);
    const logoRec = ctx.logo && ctx.logo();
    const logoH = logoHOf(s, tier);
    const logoBox = logoRec ? logoFit(logoRec, logoH, cal.w * logoWOf(s)) : null;
    // yearMode = 'inline'：标志与页眉文字放在标题行右侧（不占高度）；'above'：单独占一行（不放标志时的原版式）
    const inline = !!(header || logoBox) && ctx.yearMode === 'inline';
    const headerH = inline ? 0 : Math.max(header ? meta * 2.8 : 0, logoBox ? logoBox.h + meta * 1.1 : 0);
    const legendSize = pt(T.legend);
    const legendH = legendSize * 2.8;
    const mTitle = pt(T.mtitle);
    const wSize0 = pt(T.week);
    const titleMin = pt(T.mtitle) * 2.6;
    let titleNum = clamp(Math.min(cal.h * 0.1, cal.w * 0.11) * sc, titleMin, 70);
    let t1, stackH, blockH, gridBox, best;
    // —— 版面：标题先让步，再选 列 × 行（以可达到的数字字号最大为准，且须满足下限） ——
    for (let it = 0; it < 12; it++) {
      t1 = Math.max(pt(T.mtitle) * 1.25, titleNum * 0.28);
      stackH = t1 * 1.42 + meta;
      blockH = Math.max(titleNum * 0.74, stackH);
      const gy0top = cal.y + headerH + blockH + Math.max(meta * 2, titleNum * 0.32);
      gridBox = { x: cal.x, y: gy0top, w: cal.w, h: cal.y + cal.h - gy0top - legendH };
      best = null;
      for (const [cols, rws] of [[2, 6], [3, 4], [4, 3], [6, 2]]) {
        const gx = gridBox.w * 0.045, gy0 = mTitle * 0.9;
        const mw = (gridBox.w - gx * (cols - 1)) / cols, mh = (gridBox.h - gy0 * (rws - 1)) / rws;
        const titleH = mTitle * 1.75, weekH = wSize0 * 1.9;
        const cw = mw / 7, ch = (mh - titleH - weekH) / 6;
        const score = Math.min(cw / 1.22, ch / 0.95);
        const ok = cw * 0.8 >= wSize0 - 1e-6 && Math.min(cw / 1.22, ch / 0.82) >= pt(T.date) - 1e-6;
        const cand = { cols, rws, gx, gy: gy0, mw, mh, cw, ch, titleH, weekH, score, ok };
        if (!best || (cand.ok && !best.ok) || (cand.ok === best.ok && score > best.score)) best = cand;
      }
      if (best.ok || titleNum <= titleMin) break;
      titleNum = Math.max(titleMin, titleNum * 0.88);
    }
    if (!best.ok) B.report.tooSmall = true;

    // —— 标题 ——
    let y = cal.y;
    if (headerH) { headerRow(B, s, ctx, cal, meta, T.meta, logoH); y += headerH; }
    const bb = y + blockH;
    let inlineOk = true, hdrBottom = false;
    const nr = B.text(cal.x - titleNum * 0.03, bb, String(year), titleNum, { num: true, bounds: { x: cal.x - titleNum * 0.05, y: y - 0.1, w: cal.w, h: blockH + titleNum * 0.05 }, role: 'title' });
    const tx = nr.x0 + nr.w + titleNum * 0.28; const tAvail = cal.x + cal.w - tx;
    const tb = { x: tx, y: y - 0.2, w: tAvail, h: blockH + 0.4 };
    const l1 = C.yearCn(year) + '年', l2 = `农历${C.ganzhiYear(year)}年 · 生肖${C.zodiacOf(year)}`;
    const sTop = bb - stackH;
    const w1 = emWidth(l1, 0.12) * t1 <= tAvail ? emWidth(l1, 0.12) * t1 : 0, w2 = emWidth(l2) * meta <= tAvail ? emWidth(l2) * meta : 0;
    if (w1) B.text(tx, sTop + t1 * 0.88, l1, t1, { ls: 0.12, weight: 600, bounds: tb, role: 'title' });
    if (w2) B.text(tx, sTop + t1 * 1.42 + meta * 0.88, l2, meta, { fill: th.sub, bounds: tb, role: 'meta', minPt: T.meta });
    if (inline) {
      // 右栏：标志在上、页眉文字在下，右对齐，底边与标题块对齐
      const gap = meta * 2, right = cal.x + cal.w, left = tx + Math.max(w1, w2) + gap;
      const room = right - left;
      // 页眉文字在右栏放不下：挪到底部图例行左侧（见下方）
      hdrBottom = !!header && emWidth(header, 0.3) * meta > room;
      const hIn = header && !hdrBottom;
      const hdrW = hIn ? emWidth(header, 0.3) * meta : 0;
      const hdrH = hIn ? meta * 1.6 : 0;
      const lb = logoBox ? logoFit(logoRec, Math.min(logoH, blockH - hdrH - (hIn ? meta * 0.5 : 0)), Math.min(room, cal.w * logoWOf(s))) : null;
      if ((logoBox || hIn) && room < meta * 4) inlineOk = false;
      else if (logoBox && (!lb || lb.h < Math.min(logoH, 5))) inlineOk = false;
      else {
        if (lb) drawLogo(B, logoRec, ctx, right - lb.w, bb - hdrH - (hIn ? meta * 0.5 : 0) - lb.h, lb);
        if (hIn) B.text(right, bb - meta * 0.12, header, meta, { anchor: 'end', ls: 0.3, fill: th.sub, bounds: { x: left, y: bb - hdrH - 0.2, w: room, h: hdrH + 0.4 }, role: 'header', minPt: T.meta });
      }
    }

    const { cols, rws, gx, mw, cw, titleH, weekH } = best;
    let { gy, mh, ch } = best;
    // 格子不要太高（宽高比好看）；要放节日行时允许略高一点，让节日字整齐落在放假底色框里
    const chCap = cw * ((s.showFestivals !== false || s.showTerms !== false || s.showLunar !== false) ? 1.06 : 0.9);
    if (ch > chCap) {
      const ch2 = chCap; const mh2 = titleH + weekH + 6 * ch2;
      gy += (mh - mh2) * rws / Math.max(1, rws - 1);
      mh = mh2; ch = ch2;
    }
    let date = Math.min(ch * 0.62, cw * 0.46) * sc;
    date = Math.min(Math.max(date, pt(T.date)), cw / 1.22, ch / 0.82);
    const wSize = Math.min(wSize0, cw * 0.8);
    const sub = Math.max(pt(T.sub), date * 0.5);
    const subGap = sub * 0.3;
    const wantSub = s.showFestivals !== false || s.showTerms !== false || s.showLunar !== false;
    // 节日行要完整落在放假底色框里（有节日行时框四周各缩进 4.5%），框内上下还要各留约 5% 的呼吸；汉字下沿比基线再低约 0.1 字高
    const showSub = wantSub && ch * 0.81 - 0.1 >= date * 0.74 + subGap + sub * 1.1 && (cw - 0.4) / sub >= 2;
    if (wantSub && !showSub) B.report.yearSubOff = true;
    const blockC = date * 0.74 + (showSub ? subGap + sub : 0);
    for (let i = 0; i < 12; i++) {
      const month = i + 1;
      const mx = gridBox.x + (i % cols) * (mw + gx), my = gridBox.y + Math.floor(i / cols) * (mh + gy);
      const mb = { x: mx, y: my, w: mw, h: mh };
      B.text(mx + (cw - wSize) / 2, my + titleH * 0.66, C.GREG_MONTH_CN[month], mTitle, { ls: 0.12, weight: 600, bounds: mb, role: 'mtitle', minPt: T.mtitle * 0.999 });
      const wy = my + titleH;
      C.weekHeader(ws).forEach((d, c) => B.text(mx + cw * (c + 0.5), wy + weekH * 0.5 + wSize * 0.36, d.name, wSize, { anchor: 'middle', fill: d.weekend ? th.weekend : th.sub, bounds: { x: mx + cw * c, y: wy, w: cw, h: weekH }, role: 'week', minPt: T.week * 0.999 }));
      B.raw(`<line x1="${f2(mx + cw * 0.12)}" y1="${f2(wy + weekH)}" x2="${f2(mx + mw - cw * 0.12)}" y2="${f2(wy + weekH)}" stroke="${th.rule}" stroke-width="0.18"/>`);
      C.monthGrid(year, month, ws, 6).forEach((wk, r) => wk.forEach((info, c) => {
        if (!info.inMonth) return;
        const x0 = mx + c * cw, y0 = wy + weekH + r * ch;
        const cell = { x: x0, y: y0, w: cw, h: ch };
        if (showRest && info.rest) {
          const ins = Math.min(cw, ch) * (showSub ? 0.045 : 0.07);
          if (info.rest === 'off') B.raw(`<rect x="${f2(x0 + ins)}" y="${f2(y0 + ins)}" width="${f2(cw - 2 * ins)}" height="${f2(ch - 2 * ins)}" rx="${f2(ins * 1.5)}" fill="${th.tint}"/>`);
          else B.raw(`<rect x="${f2(x0 + ins)}" y="${f2(y0 + ins)}" width="${f2(cw - 2 * ins)}" height="${f2(ch - 2 * ins)}" rx="${f2(ins * 1.5)}" fill="none" stroke="${th.sub}" stroke-width="0.18"/>`);
        }
        const base = y0 + (ch - blockC) / 2 + date * 0.74;
        B.text(x0 + cw / 2, base, String(info.d), date, { num: true, anchor: 'middle', fill: numeralColor(th, info, s), bounds: cell, role: 'date', minPt: T.date });
        if (showSub) {
          const cand = chooseSubline(info, s, th, (cw - 0.4) / sub, 'year');
          drawSubline(B, cand, x0 + cw / 2, base + subGap + sub * 0.88, sub, { x: x0 + 0.1, y: y0, w: cw - 0.2, h: ch }, 'sub', T.sub);
        }
        if (ctx.interactive) B.raw(`<rect class="day-hit" data-ymd="${info.ymd}" x="${f2(x0)}" y="${f2(y0)}" width="${f2(cw)}" height="${f2(ch)}" fill="transparent"/>`);
      }));
    }
    // —— 图例 ——
    const lyb = cal.y + cal.h - legendH * 0.3;
    const lb = { x: cal.x, y: cal.y + cal.h - legendH, w: cal.w, h: legendH };
    const sw = legendSize * 1.1;
    let x = cal.x + cal.w;
    const legendText = showRest ? '' : (arr.status === 'pending' ? '红色为法定节日，放假调休以国务院通知为准' : '');
    if (legendText) {
      if (emWidth(legendText) * legendSize <= cal.w) { B.text(cal.x + cal.w, lyb, legendText, legendSize, { anchor: 'end', fill: th.sub, bounds: lb, role: 'legend', minPt: T.legend }); x -= emWidth(legendText) * legendSize; }
    } else if (showRest) {
      for (const [k, label] of [['work', '调休上班'], ['off', '放假']]) {
        x -= emWidth(label) * legendSize; B.text(x, lyb, label, legendSize, { fill: th.sub, bounds: lb, role: 'legend', minPt: T.legend });
        x -= sw + legendSize * 0.45;
        B.raw(k === 'off' ? `<rect x="${f2(x)}" y="${f2(lyb - sw * 0.82)}" width="${f2(sw)}" height="${f2(sw)}" rx="${f2(sw * 0.18)}" fill="${th.tint}"/>`
          : `<rect x="${f2(x)}" y="${f2(lyb - sw * 0.82)}" width="${f2(sw)}" height="${f2(sw)}" rx="${f2(sw * 0.18)}" fill="none" stroke="${th.sub}" stroke-width="0.18"/>`);
        x -= legendSize * 1.8;
      }
    }
    if (inline && hdrBottom && inlineOk) {
      const hw = emWidth(header, 0.3) * meta;
      if (x - cal.x >= hw + legendSize * 2) B.text(cal.x, lyb, header, meta, { ls: 0.3, fill: th.sub, bounds: { ...lb, y: lb.y - 0.5, h: lb.h + 1 }, role: 'header', minPt: T.meta });
      else inlineOk = false;
    } else if (creditOf(ctx)) {
      const c = creditOf(ctx), str = [c, c === CREDIT ? CREDIT_SHORT : null].find((v) => v && x - cal.x > emWidth(v) * legendSize + legendSize * 2);
      if (str) drawCredit(B, cal.x, lyb, legendSize, 'start', lb, str);
    }
    B.report.sizes = { tier: tier.name, datePt: f2(date / PT), subPt: showSub ? f2(sub / PT) : 0, weekPt: f2(wSize / PT), metaPt: f2(meta / PT), cols, cellW: f2(cw), cellH: f2(ch), minDate: T.date };
    if (!inlineOk) B.report.needHeaderAbove = true;
    return finish(B, s, W, H, bleed, R, ctx);
  }

  /**
   * 所有输出统一按「含 3 毫米出血」的几何排版；
   * ctx.trimView = true 时只显示成品裁切范围（预览、家用打印、图片），印刷文件则包含出血。
   * 这样预览、打印、印刷文件的图片裁切与文字位置完全一致。
   */
  function finish(B, s, W, H, bleed, R, ctx) {
    if (ctx.preview && s.guides !== false) {
      const P = PAPERS[s.paper] || PAPERS.deskL;
      // 安全区（蓝色虚线）：文字不出此线
      B.raw(`<rect x="${R.m}" y="${f2(R.top)}" width="${f2(W - 2 * R.m)}" height="${f2(H - R.top - R.m)}" fill="none" stroke="#3B82F6" stroke-width="0.18" stroke-dasharray="0.9 0.9" opacity="0.5" pointer-events="none"/>`);
      // 装订孔示意（双线圈，3:1 孔距 8.47 毫米）
      const pitch = 8.47, hw = 3, hh = 3.6, hy = P.kind === 'wall' ? 5.5 : 5;
      const n = Math.floor((W - 16) / pitch); const x0 = (W - (n - 1) * pitch) / 2;
      let holes = '';
      for (let i = 0; i < n; i++) holes += `<rect x="${f2(x0 + i * pitch - hw / 2)}" y="${f2(hy - hh / 2)}" width="${hw}" height="${hh}" rx="0.6"/>`;
      B.raw(`<g fill="#1f1f1f" opacity="0.16" pointer-events="none">${holes}</g>`);
    }
    const tv = !!ctx.trimView;
    const vx = tv ? 0 : -bleed, vw = tv ? W : W + 2 * bleed, vh = tv ? H : H + 2 * bleed;
    const size = ctx.px ? `width="${Math.round(vw / 25.4 * ctx.px)}" height="${Math.round(vh / 25.4 * ctx.px)}"` : ctx.preview ? '' : `width="${f2(vw)}mm" height="${f2(vh)}mm"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ${size} viewBox="${vx} ${vx} ${f2(vw)} ${f2(vh)}" data-w="${f2(vw)}" data-h="${f2(vh)}" text-rendering="geometricPrecision" overflow="hidden">`
      + (ctx.title ? `<title>${esc(ctx.title)}</title>` : '') + B.out.join('') + '</svg>';
    return { svg, report: B.report, size: { w: W, h: H, bleed, tw: vw, th: vh, fullW: W + 2 * bleed, fullH: H + 2 * bleed }, regions: R };
  }
  /* ------------------------------------------------------------------ */
  /** 封面：大幅配图 + 年份。图片区至少占 62%，文字底边与图片对齐 */
  function renderCover(s, ctx) {
    const { w: W, h: H } = pageSize(s);
    const bleed = BLEED;
    const B = Builder(s, 'cover', ctx.collect);
    const th = B.theme;
    const cr = ctx.coverRatio != null ? ctx.coverRatio : Math.max(+s.imgRatio || 0.45, 0.62);
    const s2 = s.imgPos && s.imgPos !== 'none' ? { ...s, imgRatio: cr } : s;
    const Hc = contentH(s, H, ctx);
    const R = regions(s2, W, Hc, bleed);
    const T = tierFor(W, H).month;
    const year = s.year;
    B.raw(`<rect x="${-bleed}" y="${-bleed}" width="${W + 2 * bleed}" height="${H + 2 * bleed}" fill="${th.paper}"/>`);
    if (R.img) drawImage(B, s2, R.img, ctx.image && ctx.image('cover'), ctx, `${ctx.uid || 'p'}-c`, 'cover');
    const cal = R.cal;
    const header = (s.headerText || '').trim();
    const meta = pt(T.meta) * 1.1;
    const yStr = String(year);
    let big = Math.min(cal.h * (R.img ? 0.5 : 0.32), cal.w * 0.96 / emWidth(yStr), 110);
    const line1 = `${C.ganzhiYear(year)}年 · 生肖${C.zodiacOf(year)}`;
    const line2 = C.yearCn(year) + '年';
    const credit = ''; // 封面不印署名（署名在月历页），保持干净
    const cSize = pt(T.legend), cReserve = credit ? cSize * 3 : 0;
    const logoRec = ctx.logo && ctx.logo();
    let logoBox = logoRec ? logoFit(logoRec, logoHOf(s, tierFor(W, H)) * 1.6, cal.w * logoK(s).cw) : null;
    let logoR = logoBox ? logoBox.h + meta * 1.5 : 0;
    let t1, stack;
    for (let i = 0; i < 20; i++) {
      t1 = Math.max(pt(T.title), big * 0.2);
      while (emWidth(line1, 0.15) * t1 > cal.w && t1 > meta) t1 *= 0.94;
      stack = big * 0.74 + big * 0.24 + t1 + meta * 1.7 + (header ? meta * 2.6 : 0);
      if (stack + cReserve + logoR <= cal.h || big < pt(T.title) * 2) break;
      big *= 0.92;
    }
    if (logoBox && stack + cReserve + logoR > cal.h) { // 实在放不下：标志缩小，太小就不放封面
      const room = cal.h - stack - cReserve - meta * 1.5;
      logoBox = room >= 4 ? logoFit(logoRec, room, cal.w * logoK(s).cw) : null;
      logoR = logoBox ? logoBox.h + meta * 1.5 : 0;
      if (!logoBox) B.report.logoDropped = true;
    }
    if (logoBox) drawLogo(B, logoRec, ctx, cal.x, cal.y, logoBox);
    const top = R.img ? cal.y + cal.h - cReserve - stack : cal.y + logoR + (cal.h - logoR - cReserve - stack) / 2;
    const bx = { ...cal, x: cal.x - big * 0.06, y: cal.y - 0.2, w: cal.w + big * 0.06, h: cal.h + 0.4 };
    let y = top + big * 0.74;
    B.text(cal.x - big * 0.04, y, yStr, big, { num: true, bounds: bx, role: 'title' });
    y += big * 0.24 + t1 * 0.88;
    if (emWidth(line1, 0.15) * t1 <= cal.w) B.text(cal.x, y, line1, t1, { ls: 0.15, weight: s.font === 'hei' ? 500 : 600, bounds: bx, role: 'title' });
    y += t1 * 0.12 + meta * 1.7 - meta * 0.12;
    B.text(cal.x, y, line2, meta, { ls: 0.3, fill: th.sub, bounds: bx, role: 'meta', minPt: T.meta });
    if (header) fitHeader(B, header, cal.x, y + meta * 1.5, cal.w, meta, T.meta);
    if (!credit) { /* 会员：不印署名 */ }
    else if (emWidth(credit) * cSize <= cal.w) drawCredit(B, cal.x + cal.w, cal.y + cal.h - cSize * 0.12, cSize, 'end', cal, credit);
    else { // 文字栏太窄：放到底部留白（有企业信息条时，紧贴在信息条上方）
      const base = ctx.stripInfo ? H - ctx.stripInfo.h - 1.2 : Hc - Math.max(5, R.m * 0.5) - cSize * 0.12;
      drawCredit(B, R.content.x + R.content.w, base, cSize, 'end', { x: 3, y: 3, w: W - 6, h: base + 0.5 - 3 }, credit);
    }
    B.report.sizes = { tier: tierFor(W, H).name, datePt: f2(big / PT), subPt: 0, weekPt: 0, metaPt: f2(meta / PT), minDate: 0 };
    return finish(B, s, W, H, bleed, R, ctx);
  }

  /**
   * 渲染一页。配图挤占空间导致文字达不到本档下限时，自动收窄配图比例；
   * 收窄到 15% 仍不够则暂时隐藏配图——文字可读性优先于图片面积。
   */
  function renderPage(s, page, ctx = {}) {
    // 双面台历的背面：不放照片，方格大格子方便记事；最后一张背面是全年一览
    if (page.back && !ctx.backDone) {
      const sb = { ...s, imgPos: 'none', imgFull: false, grid: page.kind === 'month' ? 'box' : s.grid, monthTexts: page.kind === 'month' ? s.monthTexts : s.monthTexts };
      const r = renderPage(sb, { ...page, back: false }, { ...ctx, backDone: true, noCredit: page.kind === 'month', image: () => null });
      r.report.back = true; return r;
    }
    // 全年一页：放了标志 → 先试标题行右侧；没放标志 → 保持原版式（页眉单独一行），放不下才改到右侧
    if (page.kind === 'year' && !ctx.yearMode) {
      const hasLogo = !!(ctx.logo && ctx.logo());
      const header = (s.headerText || '').trim();
      if (!hasLogo && !header) return renderPage(s, page, { ...ctx, yearMode: 'above' });
      const ok = (r) => !r.report.violations.length && !r.report.tooSmall && !r.report.imageHidden && !r.report.needHeaderAbove;
      let first = null;
      for (const m of hasLogo ? ['inline', 'above'] : ['above', 'inline']) {
        const r = renderPage(s, page, { ...ctx, yearMode: m });
        if (ok(r)) return r;
        if (!first) first = r;
      }
      if (!header) return first;
      // 实在放不下：省略页眉文字（字号下限优先），由印前检查提示
      const r2 = renderPage({ ...s, headerText: '' }, page, { ...ctx, yearMode: hasLogo ? 'inline' : 'above' });
      r2.report.headerDropped = true; return r2;
    }
    // 封面：文字放不下时，逐步缩小图片区（至少保留 30%）
    if (page.kind === 'cover' && ctx.coverRatio == null && s.imgPos && s.imgPos !== 'none') {
      let r0 = renderCover(s, ctx);
      for (const cr of [0.56, 0.5, 0.45, 0.4, 0.35, 0.3]) {
        if (!r0.report.violations.length) break;
        r0 = renderCover(s, { ...ctx, coverRatio: Math.min(cr, Math.max(+s.imgRatio || 0.45, 0.62)) });
      }
      return r0;
    }
    // 左标题右格子：放不下（字号、每月文字）就退回标题在上，并在印前检查里说明
    if (page.kind === 'month' && !page.pair && s.titlePos === 'left' && !ctx.leftTried) {
      const r = renderPage(s, page, { ...ctx, leftTried: true });
      const rp = r.report;
      if (!rp.titleLeftFail && !rp.violations.length && !rp.imageHidden && rp.ratioCapped == null) return r;
      const t2 = renderPage({ ...s, titlePos: 'top' }, page, { ...ctx, leftTried: true });
      if (rp.titleLeftFail || rp.violations.length || (t2.report.ratioCapped == null && !t2.report.imageHidden)) { t2.report.titleFallback = true; return t2; }
      return r;
    }
    // 单月页每月文字：先试标题行右侧，放不下再放到标题下方（两月一页另行处理）
    if (page.kind === 'month' && !page.pair && !ctx.mtMode && monthText(s, page.month)) {
      if (s.titlePos === 'left') return renderPage(s, page, { ...ctx, mtMode: 'left' });
      const r0 = renderPage(s, page, { ...ctx, mtMode: 'inline' });
      return r0.report.needMtBelow ? renderPage(s, page, { ...ctx, mtMode: 'below' }) : r0;
    }
    const run = (st) => page.kind === 'year' ? renderYear(st, ctx) : page.kind === 'cover' ? renderCover(st, ctx) : page.pair ? renderPair(st, page.month, ctx) : renderMonth(st, page.month, ctx);
    const bad = (r) => r.report.sizes.datePt < r.report.sizes.minDate - 0.01 || r.report.subDropped || r.report.tooSmall;
    let r = run(s);
    // 年历：节日、节气、农历月份比照片更有用。有照片而这行放不下时，照片让一点位置（只影响这一页）；用户选了「照片大」就不让
    if (page.kind === 'year' && s.yearInfo !== 'photo' && r.report.yearSubOff && s.imgPos && s.imgPos !== 'none' && !bad(r)) {
      const r0 = +s.imgRatio || 0.45, floor = Math.max(0.28, r0 - 0.15);
      for (let k = r0 - 0.025; k >= floor - 1e-9; k -= 0.025) {
        const t = run({ ...s, imgRatio: k });
        if (!t.report.yearSubOff && !bad(t)) { t.report.yearPhotoTrim = Math.round(k * 1000) / 10; r = t; break; }
      }
    }
    if (!bad(r) || !s.imgPos || s.imgPos === 'none') return r;
    let ratio = clamp(+s.imgRatio || 0.45, 0.15, 0.75);
    while (ratio > 0.15 && bad(r)) {
      ratio = Math.max(0.15, ratio - 0.025);
      r = run({ ...s, imgRatio: ratio });
    }
    r.report.ratioCapped = Math.round(ratio * 1000) / 10;
    if (bad(r)) { r = run({ ...s, imgPos: 'none' }); r.report.imageHidden = true; }
    return r;
  }

  /** 整套台历：封面 + 12 个月；年历海报：全年一页 */
  function pagesFor(s) {
    if (s.mode === 'yearOne') return [{ kind: 'year', key: 'year', label: '全年' }];
    // 双面台历（13 张 26 页）：封面 → 1 月背面（大格子记事）→ 1 月正面 → … → 12 月正面 → 最后一张背面（全年一览）
    if (s.duplex && (PAPERS[s.paper] || {}).kind === 'desk') {
      const out = [{ kind: 'cover', key: 'cover', label: '封面', sheet: 1 }];
      for (let m = 1; m <= 12; m++) {
        out.push({ kind: 'month', month: m, key: 'm' + m, label: m + '月 背面', back: true, sheet: m });
        out.push({ kind: 'month', month: m, key: 'm' + m, label: m + '月', sheet: m + 1 });
      }
      out.push({ kind: 'year', key: 'yearBack', label: '封底', back: true, sheet: 13 }); // 最后一张的背面 = 封底（印全年一览）
      return out;
    }
    // 7P 挂历：封面 + 6 张，每张两个月（照片取单数月那张）
    if (s.bimonth && (PAPERS[s.paper] || {}).kind === 'wall' && !(PAPERS[s.paper] || {}).fu) {
      return [{ kind: 'cover', key: 'cover', label: '封面' }].concat(Array.from({ length: 6 }, (_, i) => ({ kind: 'month', pair: true, month: 2 * i + 1, months: [2 * i + 1, 2 * i + 2], key: 'm' + (2 * i + 1), label: `${2 * i + 1}–${2 * i + 2}月` })));
    }
    if ((PAPERS[s.paper] || {}).fu) return Array.from({ length: 12 }, (_, i) => ({ kind: 'month', month: i + 1, key: 'm' + (i + 1), label: (i + 1) + '月' })); // 福牌就是封面
    return [{ kind: 'cover', key: 'cover', label: '封面' }].concat(Array.from({ length: 12 }, (_, i) => ({ kind: 'month', month: i + 1, key: 'm' + (i + 1), label: (i + 1) + '月' })));
  }


  root.CalLayout = { PAPERS, THEMES, FONTS, TIERS, tierFor, PT, pageSize, placeImage, renderPage, pagesFor, regions, emWidth, CREDIT, STRIP_COLORS, STRIP_MAX, stripHeight, stripPiece, renderStripPiece, piecesFor, renderPiece, FU };
})(typeof window !== 'undefined' ? window : globalThis);
