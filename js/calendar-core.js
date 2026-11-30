/*
 * 历法核心：公历、农历、节气、节日、法定节假日与国务院放假调休
 * 纯函数，不依赖 DOM；浏览器中挂到 window.CalCore，Node 测试中同样可用。
 * 所有日期均为北京时间（UTC+8）的日历日期，内部以 UTC 零点表示以避免本地时区干扰。
 */
(function (root) {
  'use strict';
  const LUNAR = root.LUNAR_DATA;
  const ARR = root.HOLIDAY_ARRANGEMENTS || {};
  const DAY = 86400000;

  const YEAR_MIN = 2027, YEAR_MAX = 2032;
  const STEMS = '甲乙丙丁戊己庚辛壬癸';
  const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
  const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
  const MONTH_CN = ['', '正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  const GREG_MONTH_CN = ['', '一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
  const DAY_CN = ['', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
  const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
  const DIGIT_CN = '〇一二三四五六七八九';

  /* 事件优先级：数值越大越优先显示 */
  const P = { legal: 100, trad: 90, solstice: 80, term: 70, tradMinor: 60, memorial: 50 };
  const SHORT = { 元宵节: '元宵', 中秋节: '中秋', 端午节: '端午', 国庆节: '国庆', 清明节: '清明', 重阳节: '重阳', 腊八节: '腊八', 七夕节: '七夕', 中元节: '中元' };

  const GREG_FESTIVALS = {
    '01-01': ['元旦', 'legal'],
    '03-08': ['妇女节', 'memorial'],
    '03-12': ['植树节', 'memorial'],
    '05-01': ['劳动节', 'legal'],
    '05-04': ['青年节', 'memorial'],
    '06-01': ['儿童节', 'memorial'],
    '07-01': ['建党节', 'memorial'],
    '08-01': ['建军节', 'memorial'],
    '09-10': ['教师节', 'memorial'],
    '10-01': ['国庆节', 'legal']
  };
  const LUNAR_FESTIVALS = {
    '1-1': ['春节', 'legal'],
    '1-15': ['元宵节', 'trad'],
    '2-2': ['龙抬头', 'tradMinor'],
    '5-5': ['端午节', 'legal'],
    '7-7': ['七夕节', 'trad'],
    '7-15': ['中元节', 'tradMinor'],
    '8-15': ['中秋节', 'legal'],
    '9-9': ['重阳节', 'trad'],
    '12-8': ['腊八节', 'trad'],
    '12-23': ['小年', 'tradMinor']
  };

  /* ---------- 基础日期 ---------- */
  const toDays = (y, m, d) => Date.UTC(y, m - 1, d) / DAY;
  const fromDays = (n) => { const t = new Date(n * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return toDays(y, m, d); };
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

  /* ---------- 农历索引 ---------- */
  const monthStarts = LUNAR.months.map(([s, ly, lm, leap, len]) => ({ start: parseYmd(s), ly, lm, leap: !!leap, len }));
  const termByDay = new Map(LUNAR.terms.map(([s, n]) => [parseYmd(s), n]));
  const RANGE = LUNAR.range.map(parseYmd);

  function lunarOf(n) {
    if (n < RANGE[0] || n > RANGE[1]) return null;
    let lo = 0, hi = monthStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (monthStarts[mid].start <= n) lo = mid; else hi = mid - 1; }
    const ms = monthStarts[lo];
    const day = n - ms.start + 1;
    return {
      year: ms.ly, month: ms.lm, day, leap: ms.leap, monthDays: ms.len,
      monthName: (ms.leap ? '闰' : '') + MONTH_CN[ms.lm],
      dayName: DAY_CN[day],
      ganzhi: ganzhiYear(ms.ly), zodiac: ZODIAC[(ms.ly - 4) % 12],
      isLastDayOfYear: ms.lm === 12 && !ms.leap && day === ms.len
    };
  }
  const ganzhiYear = (y) => STEMS[(y - 4) % 10] + BRANCHES[(y - 4) % 12];
  const yearCn = (y) => String(y).split('').map((c) => DIGIT_CN[+c]).join('');

  /* ---------- 法定节日（《全国年节及纪念日放假办法》2024 修订） ---------- */
  const legalCache = {};
  function legalDays(year) {
    if (legalCache[year]) return legalCache[year];
    const map = new Map();
    const add = (n, name) => map.set(n, name);
    add(toDays(year, 1, 1), '元旦');
    // 春节：除夕、正月初一至初三，共 4 天
    const spring = monthStarts.find((m) => m.lm === 1 && !m.leap && fromDays(m.start).y === year);
    if (spring) for (let i = -1; i <= 2; i++) add(spring.start + i, '春节');
    // 清明节：清明节气当日
    for (const [n, t] of termByDay) if (t === '清明' && fromDays(n).y === year) add(n, '清明节');
    add(toDays(year, 5, 1), '劳动节'); add(toDays(year, 5, 2), '劳动节');
    const lunarDate = (lm, ld) => { const ms = monthStarts.find((m) => m.lm === lm && !m.leap && m.ly === year); return ms ? ms.start + ld - 1 : null; };
    const dw = lunarDate(5, 5); if (dw !== null) add(dw, '端午节');
    const mid = lunarDate(8, 15); if (mid !== null) add(mid, '中秋节');
    for (let d = 1; d <= 3; d++) add(toDays(year, 10, d), '国庆节');
    legalCache[year] = map;
    return map;
  }

  /* ---------- 国务院放假调休 ---------- */
  const arrCache = {};
  function arrangement(year) {
    if (arrCache[year]) return arrCache[year];
    const a = ARR[year];
    const res = { year, status: a && a.status === 'published' ? 'published' : 'pending', doc: a && a.doc, title: a && a.title, date: a && a.date, url: a && a.url, off: new Map(), work: new Map() };
    if (res.status === 'published') {
      for (const it of a.items) {
        for (const [s, e] of it.off) for (let n = parseYmd(s); n <= parseYmd(e); n++) res.off.set(n, it.name);
        for (const w of it.work) res.work.set(parseYmd(w), it.name);
      }
    }
    arrCache[year] = res;
    return res;
  }

  /* ---------- 单日信息 ---------- */
  const infoCache = new Map();
  function dayInfo(y, m, d) {
    const n = toDays(y, m, d);
    if (infoCache.has(n)) return infoCache.get(n);
    const g = fromDays(n);
    const lunar = lunarOf(n);
    const events = [];
    const push = (name, type) => { if (!events.some((e) => e.name === name)) events.push({ name, type, short: SHORT[name] || null, priority: P[type] }); };

    const gk = `${String(g.m).padStart(2, '0')}-${String(g.d).padStart(2, '0')}`;
    if (GREG_FESTIVALS[gk]) push(...GREG_FESTIVALS[gk]);
    const term = termByDay.get(n) || null;
    if (lunar) {
      if (lunar.isLastDayOfYear) push('除夕', 'trad');
      if (!lunar.leap) { const lf = LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`]; if (lf) push(...lf); }
    }
    if (term) {
      if (term === '清明') push('清明节', 'legal');
      else push(term, term === '冬至' ? 'solstice' : 'term');
    }
    events.sort((a, b) => b.priority - a.priority);

    const legal = legalDays(g.y).get(n) || null;
    const arr = arrangement(g.y);
    let rest = null, restName = null;
    if (arr.status === 'published') {
      if (arr.off.has(n)) { rest = 'off'; restName = arr.off.get(n); }
      else if (arr.work.has(n)) { rest = 'work'; restName = arr.work.get(n); }
    }
    const wd = weekday(g.y, g.m, g.d);
    const info = {
      n, ymd: ymd(g.y, g.m, g.d), y: g.y, m: g.m, d: g.d, weekday: wd, weekdayName: '星期' + WEEK_CN[wd],
      isWeekend: wd === 0 || wd === 6,
      lunar, term, events, legal, rest, restName,
      arrangementStatus: arr.status,
      /** 格子中使用的农历文字：初一显示月名 */
      lunarText: lunar ? (lunar.day === 1 ? lunar.monthName : lunar.dayName) : ''
    };
    infoCache.set(n, info);
    return info;
  }

  /* ---------- 月历格 ---------- */
  function monthGrid(y, m, weekStart, fixedRows) {
    const first = weekday(y, m, 1);
    const lead = (first - weekStart + 7) % 7;
    const total = daysInMonth(y, m);
    const rows = fixedRows || Math.ceil((lead + total) / 7);
    const start = toDays(y, m, 1) - lead;
    const weeks = [];
    for (let r = 0; r < rows; r++) {
      const w = [];
      for (let c = 0; c < 7; c++) {
        const g = fromDays(start + r * 7 + c);
        const info = dayInfo(g.y, g.m, g.d);
        w.push({ ...info, inMonth: g.y === y && g.m === m });
      }
      weeks.push(w);
    }
    return weeks;
  }
  const weekHeader = (weekStart) => Array.from({ length: 7 }, (_, i) => { const wd = (i + weekStart) % 7; return { wd, name: WEEK_CN[wd], weekend: wd === 0 || wd === 6 }; });

  /** 月份对应的农历月份跨度，例如「丙午年腊月 · 丁未年正月」 */
  function lunarSpan(y, m) {
    const a = lunarOf(toDays(y, m, 1)); const b = lunarOf(toDays(y, m, daysInMonth(y, m)));
    if (!a || !b) return '';
    const parts = [];
    for (let n = toDays(y, m, 1); n <= toDays(y, m, daysInMonth(y, m)); n++) {
      const l = lunarOf(n); const key = `${l.year}-${l.monthName}`;
      if (!parts.some((p) => p.key === key)) parts.push({ key, year: l.year, name: l.monthName });
    }
    return parts.map((p, i) => (i === 0 || p.year !== parts[i - 1].year ? ganzhiYear(p.year) + '年' : '') + p.name).join(' · ');
  }

  const api = {
    YEAR_MIN, YEAR_MAX, GREG_MONTH_CN, WEEK_CN, MONTH_CN,
    toDays, fromDays, ymd, daysInMonth, weekday,
    lunarOf: (y, m, d) => lunarOf(toDays(y, m, d)),
    dayInfo, monthGrid, weekHeader, lunarSpan, arrangement, legalDays, ganzhiYear, yearCn,
    zodiacOf: (y) => ZODIAC[(y - 4) % 12]
  };
  root.CalCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
