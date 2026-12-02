#!/usr/bin/env node
/* 历法与排版自动校验：node tools/verify.mjs */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console };
ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['js/data/lunar-data.js', 'js/data/holidays.js', 'js/calendar-core.js', 'js/layout.js'])
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/typeof window !== 'undefined' \? window : globalThis/g, 'globalThis').replace(/window\./g, 'globalThis.'), ctx, { filename: f });
const C = ctx.CalCore, L = ctx.CalLayout;

let pass = 0, fail = 0;
const eq = (label, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(`✗ ${label}\n    得到 ${JSON.stringify(got)}\n    应为 ${JSON.stringify(want)}`); } };
const lun = (y, m, d) => { const l = C.lunarOf(y, m, d); return `${l.monthName}${l.dayName}`; };
const findEvent = (y, name) => { for (let m = 1; m <= 12; m++) for (let d = 1; d <= C.daysInMonth(y, m); d++) if (C.dayInfo(y, m, d).events.some((e) => e.name === name)) return C.ymd(y, m, d); return null; };

/* ---- 春节 / 闰月（与香港天文台、紫金山天文台历表一致） ---- */
const SPRING = { 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23', 2032: '2032-02-11' };
for (const [y, d] of Object.entries(SPRING)) eq(`${y} 春节`, findEvent(+y, '春节'), d);
eq('2028 闰五月起始', lun(2028, 6, 23), '闰五月初一');
eq('2031 闰三月起始', lun(2031, 4, 22), '闰三月初一');
eq('2028 闰五月初五不是端午', C.dayInfo(2028, 6, 27).events.map((e) => e.name), []);
eq('2028 端午（五月初五）', findEvent(2028, '端午节'), '2028-05-28');
/* ---- 重点节日、节气 ---- */
eq('2027 清明', findEvent(2027, '清明节'), '2027-04-05');
eq('2027 端午', findEvent(2027, '端午节'), '2027-06-09');
eq('2027 中秋', findEvent(2027, '中秋节'), '2027-09-15');
eq('2027 冬至', findEvent(2027, '冬至'), '2027-12-22');
eq('农历丁未年腊八（2028-01-04）', findEvent(2028, '腊八节'), '2028-01-04');
eq('2027 除夕', findEvent(2027, '除夕'), '2027-02-05');
eq('2027 立冬（近午夜，天文台与推算一致）', findEvent(2027, '立冬'), '2027-11-07');
eq('2030 中秋', findEvent(2030, '中秋节'), '2030-09-12');
eq('2032 冬至', findEvent(2032, '冬至'), '2032-12-21');
eq('2027-01-15 农历', lun(2027, 1, 15), '腊月初八');
eq('2027-01-15 事件', C.dayInfo(2027, 1, 15).events.map((e) => e.name), ['腊八节']);
eq('2027 立春', findEvent(2027, '立春'), '2027-02-04');
/* ---- 星期 ---- */
eq('2027-01-01 星期', C.dayInfo(2027, 1, 1).weekdayName, '星期五');
eq('2032-12-31 星期', C.dayInfo(2032, 12, 31).weekdayName, '星期五');
eq('2028 闰年 2 月', C.daysInMonth(2028, 2), 29);
eq('2027 2 月（周一起）4 行', C.monthGrid(2027, 2, 1).length, 4);
eq('2027 5 月（周一起）6 行', C.monthGrid(2027, 5, 1).length, 6);
/* ---- 2027 放假调休（国办发明电〔2026〕10号） ---- */
const rest = (y, m, d) => C.dayInfo(y, m, d).rest;
eq('2027-01-01 休', rest(2027, 1, 1), 'off');
eq('2027-01-31 班', rest(2027, 1, 31), 'work');
eq('2027-02-05 除夕休', rest(2027, 2, 5), 'off');
eq('2027-02-13 休', rest(2027, 2, 13), 'off');
eq('2027-02-14 班', rest(2027, 2, 14), 'work');
eq('2027-05-08 班', rest(2027, 5, 8), 'work');
eq('2027-09-26 班', rest(2027, 9, 26), 'work');
eq('2027-10-09 班', rest(2027, 10, 9), 'work');
eq('2027-10-08 平日', rest(2027, 10, 8), null);
let off = 0, work = 0;
for (let m = 1; m <= 12; m++) for (let d = 1; d <= C.daysInMonth(2027, m); d++) { const r = rest(2027, m, d); if (r === 'off') off++; if (r === 'work') work++; }
eq('2027 放假总天数', off, 3 + 9 + 3 + 5 + 1 + 1 + 7);
eq('2027 补班总天数', work, 5);
eq('2028 未公布：无休班', rest(2028, 10, 2), null);
eq('2028 法定节日仍标注', C.dayInfo(2028, 10, 2).legal, '国庆节');
eq('2027 法定春节 4 天', [...C.legalDays(2027).entries()].filter(([, n]) => n === '春节').length, 4);

/* ---- 排版矩阵：所有纸张 × 模式 × 配图位置 × 月份 ---- */
const papers = Object.keys(L.PAPERS).filter((k) => k !== 'custom');
const base = { theme: 'xuan', font: 'song', margin: 10, imgRatio: 0.45, weekStart: 1, textScale: 1, grid: 'rows', showRest: true };
let checked = 0; const problems = []; const summary = [];
const fakeImg = () => ({ w: 4000, h: 3000, previewUrl: 'x', exportUrl: 'x', crop: { zoom: 1, cx: 0.5, cy: 0.5 } });
for (const paper of papers) for (const orient of ['auto']) for (const imgPos of ['none', 'top', 'left', 'bottom', 'right']) {
  for (const year of [2027, 2028, 2031]) {
    for (const scale of [0.85, 1, 1.3]) {
      const s = { ...base, paper, orient, imgPos, year, textScale: scale };
      const pages = [{ kind: 'year' }, { kind: 'cover' }, ...Array.from({ length: 12 }, (_, i) => ({ kind: 'month', month: i + 1 }))];
      for (const pg of pages) {
        const r = L.renderPage(s, pg, { image: fakeImg });
        checked++;
        if (r.report.violations.length) problems.push({ paper, imgPos, year, scale, page: pg.kind === 'year' ? '全年' : pg.kind === 'cover' ? '封面' : pg.month + '月', v: r.report.violations.slice(0, 3) });
        if (year === 2027 && scale === 1 && (pg.kind !== 'month' || pg.month === 1)) summary.push([L.PAPERS[paper].name, imgPos, pg.kind === 'year' ? '全年一页' : pg.kind === 'cover' ? '封面' : '单月', r.report.sizes.datePt, r.report.sizes.subPt, r.report.hiddenSub, r.report.droppedLines.join('/')]);
      }
    }
  }
}
/* ---- 企业标志：各种形状的标志 × 所有纸张 × 配图位置，标志不得出安全区、不得压字，文字仍须达标 ---- */
const LOGOS = { 横长: { w: 1600, h: 400 }, 方形: { w: 800, h: 800 }, 竖长: { w: 500, h: 900 } };
let logoChecked = 0; const logoProblems = []; const headerDropped = [];
for (const paper of papers) for (const imgPos of ['none', 'top', 'left', 'bottom', 'right']) for (const imgFull of [false, true]) for (const mode of ['set', 'yearOne'])
  for (const [shape, dim] of Object.entries(LOGOS)) for (const headerText of ['', '星征程 · 气源稳行，岁岁相伴']) for (const logoSize of ['std', 'large', 'xl']) {
    const s = { ...base, paper, imgPos, imgFull, mode, year: 2027, headerText, logoSize };
    const lg = () => ({ ...dim, previewUrl: 'x', exportUrl: 'x' });
    const pages = mode === 'yearOne' ? [{ kind: 'year' }] : [{ kind: 'cover' }, ...Array.from({ length: 12 }, (_, i) => ({ kind: 'month', month: i + 1 }))];
    for (const pg of pages) {
      const r = L.renderPage(s, pg, { image: fakeImg, logo: lg, collect: true });
      logoChecked++;
      const where = `${L.PAPERS[paper].name}|${imgPos}${imgFull ? '铺满' : ''}|${pg.kind === 'month' ? pg.month + '月' : pg.kind}|${shape}${headerText ? '+页眉' : ''}${logoSize === 'std' ? '' : '|' + logoSize}`;
      if (r.report.violations.length) { logoProblems.push(`${where} 文字越界/过小：${r.report.violations[0].str}`); continue; }
      const g = r.report.logo;
      if (!g) { if (!r.report.logoDropped) logoProblems.push(`${where} 标志没有画出`); continue; }
      if (r.report.headerDropped) headerDropped.push(where);
      const R = r.regions; const e = 0.05;
      if (g.x < R.m - e || g.y < R.top - e || g.x + g.w > r.size.w - R.m + e || g.y + g.h > r.size.h - R.m + e) logoProblems.push(`${where} 标志超出安全区`);
      const hit = r.report.texts.find((t) => t.x < g.x + g.w - e && t.x + t.w > g.x + e && t.y < g.y + g.h - e && t.y + t.h > g.y + e);
      if (hit) logoProblems.push(`${where} 标志压到文字「${hit.str}」`);
      if (R.img && g.x < R.img.x + R.img.w - e && g.x + g.w > R.img.x + e && g.y < R.img.y + R.img.h - e && g.y + g.h > R.img.y + e) logoProblems.push(`${where} 标志压到照片`);
    }
  }
console.log(`\n企业标志检查 ${logoChecked} 页，问题 ${logoProblems.length} 处；放不下页眉文字而省略 ${headerDropped.length} 页（只允许小台历、方形台历的年历海报）`);
const smallOk = (w) => /^(小台历|方形台历)/.test(w) && w.includes('|year|');
if (headerDropped.some((w) => !smallOk(w))) { fail++; console.log('    省略页眉的页面超出预期：', headerDropped.filter((w) => !smallOk(w)).slice(0, 5)); }
for (const p of logoProblems.slice(0, 8)) console.log('   ', p);
if (logoProblems.length) fail++;

/* ---- 每月文字：最长的主题和一句话 × 所有纸张 × 配图位置 × 标志 / 页眉，不越界、不压字、字号达标 ---- */
const MT = [
  ['开篇启新', '启新岁，稳气源，开好新局'],
  ['八个字的主题词语', '这是一句二十四个字的长句子，用来测试最长的情况好不好'],
  ['', '只有一句话没有主题'],
  ['只有主题', '']
];
let mtChecked = 0; const mtProblems = []; const mtModes = {};
for (const paper of papers) for (const imgPos of ['none', 'top', 'left', 'bottom', 'right']) for (const imgFull of [false, true])
  for (const [ti, txt] of MT.entries()) for (const withLogo of [false, true]) for (const headerText of ['', '星征程 · 气源稳行，岁岁相伴']) for (const textScale of [0.85, 1, 1.3]) {
    const s = { ...base, paper, imgPos, imgFull, year: 2027, headerText, textScale, monthTexts: Array.from({ length: 12 }, () => txt) };
    const ctx = { image: fakeImg, collect: true, logo: withLogo ? () => ({ w: 1600, h: 400, previewUrl: 'x' }) : null };
    for (const month of [1, 2, 5, 9, 12]) {
      const r = L.renderPage(s, { kind: 'month', month }, ctx);
      mtChecked++;
      const where = `${L.PAPERS[paper].name}|${imgPos}${imgFull ? '铺满' : ''}|${month}月|文字${ti}${withLogo ? '+标志' : ''}${headerText ? '+页眉' : ''}|${textScale}`;
      if (r.report.violations.length) { mtProblems.push(`${where} 越界/过小：${r.report.violations[0].str}`); continue; }
      // 只允许：小台历 + 文字放大到 130% + 最长文字（印前检查会提示）
      if (r.report.imageHidden && !L.renderPage({ ...s, monthTexts: null }, { kind: 'month', month }, ctx).report.imageHidden && !(paper === 'deskS' && textScale > 1.15)) mtProblems.push(`${where} 为放文字隐藏了照片`);
      const mine = r.report.texts.filter((t) => t.role === 'mtheme' || t.role === 'mtline');
      const want = (txt[0] ? 1 : 0) + (txt[1] ? 1 : 0);
      if (mine.filter((t) => t.role === 'mtheme').length !== (txt[0] ? 1 : 0) || (txt[1] && !mine.some((t) => t.role === 'mtline'))) mtProblems.push(`${where} 每月文字没有完整画出`);
      const others = r.report.texts.filter((t) => t.role !== 'mtheme' && t.role !== 'mtline');
      const e = 0.05;
      for (const m of mine) { const hit = others.find((t) => t.x < m.x + m.w - e && t.x + t.w > m.x + e && t.y < m.y + m.h - e && t.y + t.h > m.y + e); if (hit) { mtProblems.push(`${where} 「${m.str}」压到「${hit.str}」`); break; } }
      const g = r.report.logo;
      if (g) for (const m of mine) if (m.x < g.x + g.w - e && m.x + m.w > g.x + e && m.y < g.y + g.h - e && m.y + m.h > g.y + e) { mtProblems.push(`${where} 压到标志`); break; }
      const mode = mine.length && mine[0].x + mine[0].w > r.regions.cal.x + r.regions.cal.w - 0.5 ? '标题右侧' : '标题下方';
      if (want) mtModes[mode] = (mtModes[mode] || 0) + 1;
    }
  }
console.log(`\n每月文字检查 ${mtChecked} 页，问题 ${mtProblems.length} 处；位置：${JSON.stringify(mtModes)}`);
for (const p of mtProblems.slice(0, 10)) console.log('   ', p);
if (mtProblems.length) fail++;

/* ---- 企业信息条：所有纸张 × 配图 × 大小 × 内容长短 × 标志 / 二维码，不越界、不压字、正文不进信息条 ---- */
const STRIPS = {
  短: { name: '星征程', slogan: '', phone: '0759-1234567', addr: '' },
  只有名称: { name: '星征程', slogan: '', phone: '', addr: '' },
  只有电话: { name: '', slogan: '', phone: '服务热线：0759-1234567', addr: '' },
  常见: { name: '湛江星征程气体有限公司', slogan: '气源稳行，岁岁相伴', phone: '服务热线：0759-1234567', addr: '湛江市赤坎区海滨大道北128号' },
  长: { name: '广东省湛江市星征程工业气体有限公司', slogan: '高纯气体 · 液氧液氮 · 全域配送', phone: '24 小时服务热线：0759-1234567', addr: '广东省湛江市赤坎区海滨大道北 128 号星征程大厦' }
};
let stChecked = 0; const stProblems = []; const stInfo = {}; let minNamePt = 99;
// 1) 打开信息条，内页必须和关闭时完全一样（信息条只印在底座 / 挂板上）
for (const paper of papers) for (const mode of ['set', 'yearOne']) {
  const s0 = { ...base, paper, imgPos: 'top', mode, year: 2027 };
  const pages = mode === 'yearOne' ? [{ kind: 'year' }] : [{ kind: 'cover' }, { kind: 'month', month: 1 }];
  for (const pg of pages) {
    const a = L.renderPage(s0, pg, { image: fakeImg }).svg, b = L.renderPage({ ...s0, strip: { on: true, style: 'wine', ...STRIPS.常见 } }, pg, { image: fakeImg }).svg;
    if (a !== b) stProblems.push(`${L.PAPERS[paper].name}|${pg.kind} 打开信息条后内页变了`);
  }
}
// 2) 底座 / 挂板本身：所有纸张 × 内容长短 × 标志 / 二维码 × 颜色
for (const paper of papers) for (const [cn, c] of Object.entries(STRIPS)) for (const withLogo of ['', 'std', 'large', 'xl']) for (const withQr of [false, true]) for (const style of ['wine', 'light']) for (const font of ['song', 'hei']) {
  const s = { ...base, paper, font, year: 2027, logoSize: withLogo || 'std', strip: { on: true, style, ...c } };
  const ctx = { collect: true, logo: withLogo ? () => ({ w: 1600, h: 400, previewUrl: 'x' }) : null, qr: withQr ? () => ({ w: 600, h: 600, previewUrl: 'x' }) : null };
  const r = L.renderStripPiece(s, ctx); stChecked++;
  const pc = r.piece; const where = `${L.PAPERS[paper].name}${pc.name}|${cn}${withLogo ? '+标志' + withLogo : ''}${withQr ? '+码' : ''}|${style}`;
  if (r.report.violations.length) { stProblems.push(`${where} 越界/过小：${r.report.violations[0].str}（${r.report.violations[0].role}）`); continue; }
  if (r.report.stripDropped) stInfo['省略' + r.report.stripDropped.join('')] = (stInfo['省略' + r.report.stripDropped.join('')] || 0) + 1;
  if (r.report.stripLayout) stInfo['排法' + r.report.stripLayout] = (stInfo['排法' + r.report.stripLayout] || 0) + 1;
  if (r.report.stripName) minNamePt = Math.min(minNamePt, r.report.stripName.pt);
  const e = 0.05;
  const boxes = [...r.report.texts.filter((t) => t.role && t.role.startsWith('strip')), ...(r.report.logo ? [{ str: '标志', ...r.report.logo }] : []), ...(r.report.qr ? [{ str: '二维码', ...r.report.qr }] : [])];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.x < b.x + b.w - e && a.x + a.w > b.x + e && a.y < b.y + b.h - e && a.y + a.h > b.y + e) { stProblems.push(`${where} 「${a.str}」与「${b.str}」重叠`); i = boxes.length; break; }
  }
  for (const b of boxes) {
    if (b.x < 3 - e || b.x + b.w > pc.W - 3 + e || b.y < 0 || b.y + b.h > pc.h + e) stProblems.push(`${where} 「${b.str}」离裁切边太近`);
    if (pc.kind === 'board') {
      if (b.y + b.h > pc.h - pc.botSafe + e) stProblems.push(`${where} 「${b.str}」压到装订孔`);
      if (b.x < pc.W / 2 + 4 && b.x + b.w > pc.W / 2 - 4 && b.y < 9) stProblems.push(`${where} 「${b.str}」压到挂钩孔`);
    }
  }
  if (withLogo && !(r.report.logo && r.report.logo.inStrip)) stProblems.push(`${where} 标志没有放上`);
  if (withQr && r.report.qr && r.report.qr.w < 15) stProblems.push(`${where} 二维码只有 ${r.report.qr.w} 毫米，太小`);
}
// 3) 福牌挂历：上牌、下牌（含整块印刷版），各种企业信息内容 × 标志 / 二维码 × 年份
for (const [cn, c] of Object.entries(STRIPS)) for (const withLogo of [false, true]) for (const withQr of [false, true]) for (const on of [false, true]) for (const year of [2027, 2030]) for (const font of ['song', 'hei', 'kai']) {
  const s = { ...base, paper: 'wallFu', font, year, strip: { on, style: 'wine', ...c } };
  const ctx = { collect: true, logo: withLogo ? () => ({ w: 1600, h: 400, previewUrl: 'x' }) : null, qr: withQr ? () => ({ w: 600, h: 600, previewUrl: 'x' }) : null };
  for (const [id, full] of [['fuTop', false], ['fuBottom', false], ['fuBottom', true]]) {
    const r = L.renderPiece(s, id, ctx, full); stChecked++;
    const where = `福牌挂历${id === 'fuTop' ? '上牌' : full ? '下牌（整块）' : '下牌'}|${cn}${withLogo ? '+标志' : ''}${withQr ? '+码' : ''}|${on ? '有' : '无'}企业信息|${year}|${font}`;
    if (r.report.violations.length) { stProblems.push(`${where} 越界：${r.report.violations[0].str}`); continue; }
    const e = 0.05, H = r.size.h;
    const boxes = [...r.report.texts.filter((t) => t.role && t.role.startsWith('strip')), ...(r.report.logo ? [{ str: '标志', ...r.report.logo }] : []), ...(r.report.qr ? [{ str: '二维码', ...r.report.qr }] : [])];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x < b.x + b.w - e && a.x + a.w > b.x + e && a.y < b.y + b.h - e && a.y + a.h > b.y + e) { stProblems.push(`${where} 「${a.str}」与「${b.str}」重叠`); i = boxes.length; break; }
    }
    if (id === 'fuBottom') for (const b of boxes) if (b.y < H - 100 - e) stProblems.push(`${where} 「${b.str}」跑到内页覆盖的区域`);
    if (withQr && on && id === 'fuBottom' && r.report.qr && r.report.qr.w < 15) stProblems.push(`${where} 二维码太小`);
    if (id === 'fuTop' && !r.report.texts.some((t) => t.str === '福')) stProblems.push(`${where} 没有福字`);
  }
}
console.log(`\n底座 / 挂板检查 ${stChecked} 件，问题 ${stProblems.length} 处；${JSON.stringify(stInfo)}；公司名称最小 ${minNamePt}pt`);
for (const p of stProblems.slice(0, 12)) console.log('   ', p);
if (stProblems.length) fail++;

/* ---- 双面台历（13 张 26 页）：页序、背面无照片、全部页面字号达标 ---- */
let dxChecked = 0; const dxProblems = [];
for (const paper of papers.filter((k) => L.PAPERS[k].kind === 'desk')) for (const imgPos of ['top', 'left', 'right', 'bottom']) for (const year of [2027, 2031]) {
  const s = { ...base, paper, imgPos, year, mode: 'set', duplex: true, monthTexts: Array.from({ length: 12 }, () => ['开篇启新', '启新岁，稳气源，开好新局']) };
  const ps = L.pagesFor(s);
  if (ps.length !== 26) dxProblems.push(`${paper} 双面不是 26 页（${ps.length}）`);
  const order = ps.map((p) => p.label).join('|');
  if (!order.startsWith('封面|1月 背面|1月|2月 背面|2月') || !order.endsWith('12月 背面|12月|封底')) dxProblems.push(`${paper} 页序不对：${order.slice(0, 60)}`);
  for (const pg of ps) {
    const r = L.renderPage(s, pg, { image: fakeImg }); dxChecked++;
    if (r.report.violations.length || r.report.tooSmall) dxProblems.push(`${L.PAPERS[paper].name}|${imgPos}|${year}|${pg.label} 越界/过小`);
    if (pg.back && r.svg.includes('<image')) dxProblems.push(`${L.PAPERS[paper].name}|${pg.label} 背面出现了照片`);
  }
}
console.log(`\n双面台历检查 ${dxChecked} 页，问题 ${dxProblems.length} 处`);
for (const p of dxProblems.slice(0, 8)) console.log('   ', p);
if (dxProblems.length) fail++;

/* ---- 7P 挂历（一页两个月）：页序、两个月都在、字号达标、不越界 ---- */
let bmChecked = 0; const bmProblems = []; const bmInfo = {};
for (const paper of papers.filter((k) => L.PAPERS[k].kind === 'wall' && !L.PAPERS[k].fu)) for (const imgPos of ['top', 'left', 'right', 'bottom', 'none']) for (const year of [2027, 2031]) for (const mt of [false, true]) for (const logo of [false, true]) {
  const s = { ...base, paper, imgPos, year, mode: 'set', bimonth: true, headerText: logo ? '星征程科技' : '', monthTexts: Array.from({ length: 12 }, () => mt ? ['开篇启新', '启新岁，稳气源，开好新局'] : ['', '']) };
  const ps = L.pagesFor(s);
  if (ps.map((p) => p.label).join('|') !== '封面|1–2月|3–4月|5–6月|7–8月|9–10月|11–12月') bmProblems.push(`${paper} 页序不对`);
  for (const pg of ps) {
    const r = L.renderPage(s, pg, { image: fakeImg, logo: logo ? () => ({ w: 400, h: 120, previewUrl: 'x', exportUrl: 'x' }) : null }); bmChecked++;
    const where = `${L.PAPERS[paper].name}|${imgPos}|${year}|${mt ? '有每月文字' : ''}|${logo ? '有标志' : ''}|${pg.label}`;
    if (r.report.violations.length || r.report.tooSmall) bmProblems.push(`${where} 越界/过小 ${JSON.stringify(r.report.violations[0] || '')}`);
    if (pg.pair) {
      for (const m of pg.months) if (!r.svg.includes(`>${C.GREG_MONTH_CN[m]}<`)) bmProblems.push(`${where} 缺 ${m} 月`);
      if (r.report.sizes.datePt < r.report.sizes.minDate - 0.01) bmProblems.push(`${where} 日期小于下限`);
      if (r.report.imageHidden) bmProblems.push(`${where} 照片被隐藏`);
      const k = `${paper}|${imgPos}`; bmInfo[k] = `${r.report.sizes.arrange} ${r.report.sizes.datePt}pt${r.report.ratioCapped ? ' 图' + r.report.ratioCapped + '%' : ''}`;
    }
  }
}
console.log(`\n7P 挂历检查 ${bmChecked} 页，问题 ${bmProblems.length} 处`);
for (const [k, v] of Object.entries(bmInfo)) console.log('   ', k, v);
for (const p of bmProblems.slice(0, 8)) console.log('   ', p);
if (bmProblems.length) fail++;

/* ---- 左标题右格子 + 每页落款：不越界、字号达标、落款在页底、放不下就退回标题在上 ---- */
let ltChecked = 0; const ltProblems = []; const ltInfo = { 左栏: 0, 退回上方: 0, 落款截断: 0 };
const FOOTS = [['', ''], ['本页画作由上颖人工智能UBAI生成 · 2027 · 创艺未来', '—— 驱动灵感，拓展无限边界'], ['出品：星征程', ''], ['', '岁岁相伴']];
for (const paper of papers) for (const imgPos of ['top', 'left', 'right', 'bottom', 'none']) for (const year of [2027, 2031]) for (const [fi, [footL, footR]] of FOOTS.entries()) for (const mt of [false, true]) {
  const s = { ...base, paper, imgPos, year, mode: 'set', titlePos: 'left', footL, footR, duplex: fi === 1 && L.PAPERS[paper].kind === 'desk', bimonth: fi === 2 && L.PAPERS[paper].kind === 'wall', monthTexts: Array.from({ length: 12 }, () => mt ? ['开篇启新', '启新岁，稳气源，开好新局'] : ['', '']) };
  for (const pg of L.pagesFor(s)) {
    if (pg.kind === 'cover') continue;
    const r = L.renderPage(s, pg, { image: fakeImg }); ltChecked++;
    const where = `${L.PAPERS[paper].name}|${imgPos}|${year}|落款${fi}|${mt ? '每月文字' : ''}|${pg.label}`;
    if (r.report.violations.length || r.report.tooSmall) ltProblems.push(`${where} 越界/过小 ${JSON.stringify(r.report.violations[0] || '')}`);
    if (pg.kind === 'month' && r.report.sizes.datePt < r.report.sizes.minDate - 0.01) ltProblems.push(`${where} 日期小于下限`);
    if (pg.kind === 'month' && !pg.pair) { if (r.report.sizes.titlePos === 'left') ltInfo.左栏++; else if (r.report.titleFallback) ltInfo.退回上方++; else ltProblems.push(`${where} 没用左栏也没说明`); }
    if (r.report.footCut) ltInfo.落款截断++;
    if (pg.kind === 'month' && (footL || footR)) {
      const want = [footL, footR].filter(Boolean);
      for (const w of want) if (!r.svg.includes('>' + w.slice(0, 6)) && !r.report.footCut) ltProblems.push(`${where} 缺落款「${w}」`);
    }
  }
}
// 落款必须在日期格子下方
{ const s = { ...base, paper: 'deskP', imgPos: 'top', year: 2027, mode: 'set', titlePos: 'left', footL: '落款左', footR: '落款右' };
  const r = L.renderPage(s, { kind: 'month', month: 9 }, { image: fakeImg, collect: true });
  const ft = r.report.texts.filter((x) => x.role === 'foot'), dt = r.report.texts.filter((x) => x.role === 'date');
  eq('落款在所有日期下方', ft.length === 2 && Math.min(...ft.map((x) => x.y)) > Math.max(...dt.map((x) => x.y + x.h)), true);
  eq('竖版台历上图：标题在左栏', r.report.sizes.titlePos, 'left'); }
console.log(`\n左标题 / 落款检查 ${ltChecked} 页，问题 ${ltProblems.length} 处；${JSON.stringify(ltInfo)}`);
for (const p of ltProblems.slice(0, 8)) console.log('   ', p);
if (ltProblems.length) fail++;

/* ---- 署名：只在月历页（双面背面、封面不印）；会员可不印或换成自己的；不越界 ---- */
{ let n = 0; const bad = []; const st = { 全称: 0, 简称: 0, 放不下: 0 };
  for (const paper of papers) for (const imgPos of ['top', 'left', 'right', 'bottom', 'none']) for (const credit of [undefined, '', '某某印务 出品']) for (const variant of ['set', 'duplex', 'bimonth', 'yearOne', 'left']) for (const year of [2027, 2031]) {
    const P = L.PAPERS[paper];
    if (variant === 'duplex' && P.kind !== 'desk') continue;
    if (variant === 'bimonth' && (P.kind !== 'wall' || P.fu)) continue;
    const s = { ...base, paper, imgPos, year, mode: variant === 'yearOne' ? 'yearOne' : 'set', duplex: variant === 'duplex', bimonth: variant === 'bimonth', titlePos: variant === 'left' ? 'left' : 'top' };
    const cx = credit === undefined ? {} : { credit };
    for (const pg of L.pagesFor(s)) {
      const r = L.renderPage(s, pg, { image: fakeImg, collect: true, ...cx }); n++;
      const cr = r.report.texts.filter((x) => x.role === 'credit').map((x) => x.str);
      const where = `${P.name}|${imgPos}|${variant}|${year}|${JSON.stringify(credit)}|${pg.label}`;
      if (r.report.violations.length) bad.push(`${where} 越界 ${JSON.stringify(r.report.violations[0])}`);
      if (cr.length > 1) bad.push(`${where} 一页出现两处署名`);
      if ((pg.kind === 'cover' || (pg.back && pg.kind === 'month')) && cr.length) bad.push(`${where} 封面 / 背面不该有署名`);
      if (credit === '' && cr.length) bad.push(`${where} 会员不印署名，却印了`);
      if (credit && cr.some((x) => x !== credit)) bad.push(`${where} 会员页面仍印 UBAI 署名`);
      if (credit === undefined && pg.kind === 'month' && !pg.back) { if (cr[0] === L.CREDIT) st.全称++; else if (cr.length) st.简称++; else st.放不下++; }
    }
  }
  console.log(`\n署名检查 ${n} 页，问题 ${bad.length} 处；月历页 ${JSON.stringify(st)}`); for (const p of bad.slice(0, 8)) console.log('   ', p); if (bad.length) fail++; }

/* ---- 小字只用黑墨：10 磅以下的字不得用带色调的主题墨色（会四色套印发虚），须为纯灰 ---- */
{ let n = 0, small = 0; const bad = []; const PTMM = 25.4 / 72;
  for (const theme of Object.keys(L.THEMES)) for (const paper of papers) for (const imgPos of ['top', 'left', 'none']) {
    const th = L.THEMES[theme], tinted = new Set([th.ink, th.sub, th.faint].map((c) => c.toLowerCase()));
    const s = { ...base, theme, paper, imgPos, year: 2027, mode: 'set' };
    for (const pg of [...L.pagesFor(s), { kind: 'year' }]) {
      const svg = L.renderPage(s, pg, { image: fakeImg }).svg; n++;
      for (const m of svg.matchAll(/<text[^>]*font-size="([\d.]+)"[^>]*fill="(#[0-9a-fA-F]{6})"/g)) {
        if (+m[1] / PTMM >= 10) continue; small++;
        const c = m[2].toLowerCase(); const gray = c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7);
        if (tinted.has(c) && !gray) bad.push(`${th.name}|${L.PAPERS[paper].name}|${imgPos}|${pg.label || pg.kind} ${(+m[1] / PTMM).toFixed(1)} 磅 ${c}`);
      }
    }
  }
  console.log(`\n小字单黑检查 ${n} 页、小字 ${small} 处，问题 ${bad.length} 处`); for (const p of bad.slice(0, 8)) console.log('   ', p); if (bad.length) fail++; }

// 典型冲突：2027 年 1 月 15 日「初八 · 腊八节」在小台历横版中应为单行
const r1 = L.renderPage({ ...base, paper: 'deskS', imgPos: 'left', year: 2027 }, { kind: 'month', month: 1 }, {});
const r2 = L.renderPage({ ...base, paper: 'wallA4', imgPos: 'top', year: 2027 }, { kind: 'month', month: 1 }, {});
eq('小台历横 1 月 腊八单行（无“初八”单独换行）', /初八<\/text><circle[^>]*\/><text[^>]*>腊八节|>腊八节</.test(r1.svg), true);
eq('A4 挂历 1 月显示「初八 · 腊八节」', /初八<\/text><circle[^>]*\/><text[^>]*>腊八节/.test(r2.svg), true);
// 无英文装饰语
const all = L.renderPage({ ...base, paper: 'wallA4', imgPos: 'top', year: 2027 }, { kind: 'year' }, {}).svg + r2.svg;
eq('成品不含英文装饰语', /YEAR TO REMEMBER|GREGORIAN|LUNAR|SOLAR TERMS/i.test(all), false);

console.log('\n纸张 · 配图 · 模式 · 公历pt · 农历/节日pt · 隐藏次要信息格数 · 省略行');
for (const row of summary) console.log('  ' + row.join(' · '));
console.log(`\n排版检查 ${checked} 页，越界/过小 ${problems.length} 页`);
const agg = {}; for (const p of problems) for (const v of p.v) { const k = `${p.paper}|${p.imgPos}|${p.page}|${v.role}|${v.tooSmall ? "小" : "越界"}`; agg[k] = (agg[k] || 0) + 1; }
for (const [k, n] of Object.entries(agg)) console.log("   ", n, k);
for (const p of problems.slice(0, 3)) console.log('  ', JSON.stringify(p));
if (problems.length) fail++;
console.log(`\n历法断言：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
