#!/usr/bin/env node
/**
 * 历法数据生成与交叉校验
 *
 * 1. 以天文算法（Meeus《天文算法》：朔日第 49 章、太阳视黄经第 25 章）独立推算
 *    北京时间（UTC+8）下的朔日、二十四节气，并按「冬至所在月为十一月、无中气置闰」
 *    规则排出农历月序。
 * 2. 读取香港天文台《公历与农历日期对照表》（UTC+8，与紫金山天文台历表一致）逐日比对。
 * 3. 两者完全一致才写出 js/data/lunar-data.js；如有分歧，以天文台历表为准并在输出中列明。
 *
 * 用法：node tools/build-lunar-data.mjs <天文台 T20xxc.txt 所在目录>
 * 历表下载：https://www.hko.gov.hk/tc/gts/time/calendar/text/files/T2027c.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'js', 'data', 'lunar-data.js');
const HKO_DIR = process.argv[2];
const RANGE_FROM = '2026-11-01';   // 覆盖 2027 年 1 月日历格中可能出现的上月日期
const RANGE_TO = '2033-02-28';     // 覆盖 2032 年 12 月日历格中可能出现的下月日期

const TERMS = ['小寒','大寒','立春','雨水','惊蛰','春分','清明','谷雨','立夏','小满','芒种','夏至',
  '小暑','大暑','立秋','处暑','白露','秋分','寒露','霜降','立冬','小雪','大雪','冬至'];
const T2S = { 驚蟄:'惊蛰', 穀雨:'谷雨', 小滿:'小满', 芒種:'芒种', 處暑:'处暑' };
const MONTH_NUM = { 正月:1, 二月:2, 三月:3, 四月:4, 五月:5, 六月:6, 七月:7, 八月:8, 九月:9, 十月:10, 十一月:11, 十二月:12 };

/* ---------- 日期工具（全部以“北京日期”整数天处理） ---------- */
const DAY = 86400000;
const ymdToDays = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
const daysToYmd = (n) => new Date(n * DAY).toISOString().slice(0, 10);
/** 儒略日(TT) → 北京日期天数 */
const DELTA_T = 72 / 86400; // 2027–2032 年 ΔT 约 70–75 秒
const jdeToBjDays = (jde) => Math.floor(jde - DELTA_T - 2440587.5 + 8 / 24);

/* ---------- 太阳视黄经（Meeus 第 25 章，含章动与光行差，精度约 0.01°） ---------- */
const rad = Math.PI / 180;
function sunApparentLongitude(jde) {
  const T = (jde - 2451545.0) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * rad;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M)
    + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const omega = (125.04 - 1934.136 * T) * rad;
  const lam = L0 + C - 0.00569 - 0.00478 * Math.sin(omega);
  return ((lam % 360) + 360) % 360;
}
function solarTermJde(year, index) {
  // index 0 = 小寒(285°)，依次 +15°
  const target = (285 + index * 15) % 360;
  let jde = 2451545.0 + (year - 2000) * 365.2422 + (index * 15.2184) + 4.5; // 粗估：小寒约 1 月 5 日
  for (let i = 0; i < 60; i++) {
    let diff = target - sunApparentLongitude(jde);
    diff = ((diff + 540) % 360) - 180;
    jde += diff * 365.2422 / 360;
    if (Math.abs(diff) < 1e-7) break;
  }
  return jde;
}

/* ---------- 朔（Meeus 第 49 章） ---------- */
function newMoonJde(k) {
  const T = k / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = (2.5534 + 29.10535670 * k - 0.0000014 * T * T - 0.00000011 * T ** 3) * rad;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T ** 3 - 0.000000058 * T ** 4) * rad;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T ** 3 + 0.000000011 * T ** 4) * rad;
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T ** 3) * rad;
  const s = Math.sin;
  jde += -0.40720 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F)
    + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M)
    - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M)
    - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
    - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(Om) - 0.00007 * s(Mp + 2 * M)
    + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(Mp + M - 2 * F)
    + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F)
    - 0.00002 * s(Mp - M - 2 * F) - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
  const A = [
    [299.77, 0.107408, -0.009173, 0.000325], [251.88, 0.016321, 0, 0.000165], [251.83, 26.651886, 0, 0.000164],
    [349.42, 36.412478, 0, 0.000126], [84.66, 18.206239, 0, 0.000110], [141.74, 53.303771, 0, 0.000062],
    [207.14, 2.453732, 0, 0.000060], [154.84, 7.306860, 0, 0.000056], [34.52, 27.261239, 0, 0.000047],
    [207.19, 0.121824, 0, 0.000042], [291.34, 1.844379, 0, 0.000040], [161.72, 24.198154, 0, 0.000037],
    [239.56, 25.513099, 0, 0.000035], [331.55, 3.592518, 0, 0.000023]];
  for (const [a, b, c, coef] of A) jde += coef * Math.sin((a + b * k + c * T * T) * rad);
  return jde;
}

/* ---------- 天文推算农历 ---------- */
function computeAstronomical() {
  const terms = new Map();             // 北京日期天数 → 节气名
  const termTimes = [];                // 用于临界检查
  const zhongqi = [];                  // 中气日期天数（含冬至）
  for (let y = 2024; y <= 2035; y++) {
    for (let i = 0; i < 24; i++) {
      const jde = solarTermJde(y, i);
      const d = jdeToBjDays(jde);
      terms.set(d, TERMS[i]);
      termTimes.push({ name: TERMS[i], jde, d });
      if (i % 2 === 1) zhongqi.push({ d, name: TERMS[i] });
    }
  }
  const moons = [];
  const k0 = Math.floor((2024 - 2000) * 12.3685) - 2;
  for (let k = k0; k < k0 + 150; k++) { const jde = newMoonJde(k); moons.push({ d: jdeToBjDays(jde), jde }); }
  moons.sort((a, b) => a.d - b.d);

  const solstices = zhongqi.filter((z) => z.name === '冬至').map((z) => z.d);
  const monthOf = (day) => { for (let i = moons.length - 2; i >= 0; i--) if (moons[i].d <= day) return i; return -1; };
  const months = [];
  for (let s = 0; s < solstices.length - 1; s++) {
    const a = monthOf(solstices[s]); const b = monthOf(solstices[s + 1]);
    const count = b - a; // 12 或 13
    let leapFound = false; let num = 11;
    for (let i = a; i < b; i++) {
      const start = moons[i].d; const end = moons[i + 1].d;
      const hasZq = zhongqi.some((z) => z.d >= start && z.d < end);
      let leap = false;
      if (i !== a) {
        if (count === 13 && !leapFound && !hasZq) { leap = true; leapFound = true; } else { num = num % 12 + 1; }
      }
      months.push({ start, days: end - start, m: num, leap });
    }
  }
  return { terms, termTimes, moons, months };
}

/* ---------- 解析天文台历表 ---------- */
function parseHko(dir) {
  const days = new Map(); // 天数 → { lunar, term }
  for (const f of fs.readdirSync(dir).filter((x) => /^T\d{4}c\.txt$/.test(x)).sort()) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s+(\S+)\s+星期\S\s*(\S*)/);
      if (!m) continue;
      const ymd = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      const term = m[5] ? (T2S[m[5]] || m[5]) : '';
      days.set(ymdToDays(ymd), { lunar: m[4].replace('閏', '闰'), term });
    }
  }
  return days;
}
function hkoMonths(hko) {
  const keys = [...hko.keys()].sort((a, b) => a - b);
  const starts = [];
  for (const d of keys) {
    const l = hko.get(d).lunar;
    const leap = l.startsWith('闰');
    const name = leap ? l.slice(1) : l;
    if (MONTH_NUM[name]) starts.push({ start: d, m: MONTH_NUM[name], leap });
  }
  const months = [];
  for (let i = 0; i < starts.length - 1; i++) months.push({ ...starts[i], days: starts[i + 1].start - starts[i].start });
  return months;
}

/* ---------- 主流程 ---------- */
const from = ymdToDays(RANGE_FROM); const to = ymdToDays(RANGE_TO);
const astro = computeAstronomical();
const astroMonths = astro.months.filter((m) => m.start + m.days > from && m.start <= to);
let finalMonths = astroMonths; let finalTerms = astro.terms;
const issues = [];

if (HKO_DIR) {
  const hko = parseHko(HKO_DIR);
  const hMonths = hkoMonths(hko).filter((m) => m.start + m.days > from && m.start <= to);
  // 月份比对
  const key = (m) => `${daysToYmd(m.start)} ${m.leap ? '闰' : ''}${m.m}月 ${m.days}天`;
  const aSet = new Set(astroMonths.map(key)); const hSet = new Set(hMonths.map(key));
  for (const k of hSet) if (!aSet.has(k)) issues.push(`农历月：天文台 ${k}，天文推算不同`);
  for (const k of aSet) if (!hSet.has(k)) issues.push(`农历月：天文推算 ${k}，天文台无此记录`);
  // 节气比对
  for (let d = from; d <= to; d++) {
    const h = hko.get(d)?.term || ''; const a = astro.terms.get(d) || '';
    if (h !== a) issues.push(`节气：${daysToYmd(d)} 天文台「${h}」 推算「${a}」`);
  }
  finalMonths = hMonths;
  finalTerms = new Map(); for (let d = from; d <= to; d++) { const t = hko.get(d)?.term; if (t) finalTerms.set(d, t); }
}

// 节气临界提示：距北京时间午夜 30 分钟以内
const critical = astro.termTimes.filter((t) => {
  const frac = (t.jde - DELTA_T - 2440587.5 + 8 / 24) % 1; return t.d >= from && t.d <= to && (frac < 0.021 || frac > 0.979);
}).map((t) => `${t.name} ${daysToYmd(t.d)}`);

// 农历年：正月所在年
let lunarYear = null;
const out = finalMonths.map((m) => {
  const g = Number(daysToYmd(m.start).slice(0, 4));
  if (m.m === 1 && !m.leap) lunarYear = Number(daysToYmd(m.start).slice(0, 4));
  return { m, g };
});
// 年份推定：每个月归属的农历年 = 其后最近一个正月之前 → 用起始日期与春节比较
const springs = finalMonths.filter((m) => m.m === 1 && !m.leap).map((m) => m.start);
const rows = finalMonths.map((m) => {
  let ly = null; for (const s of springs) if (m.start >= s) ly = Number(daysToYmd(s).slice(0, 4));
  if (ly === null) ly = Number(daysToYmd(springs[0]).slice(0, 4)) - 1;
  return [daysToYmd(m.start), ly, m.m, m.leap ? 1 : 0, m.days];
});
const termRows = [...finalTerms.entries()].sort((a, b) => a[0] - b[0]).map(([d, n]) => [daysToYmd(d), n]);

const banner = `/* 自动生成：tools/build-lunar-data.mjs —— 请勿手工修改
 * 来源：天文推算（Meeus）与香港天文台《公历与农历日期对照表》逐日交叉校验，时区 UTC+8
 * 范围：${RANGE_FROM} 至 ${RANGE_TO}
 * 校验结果：${HKO_DIR ? (issues.length ? `存在 ${issues.length} 处分歧，已按天文台历表采用` : '天文推算与天文台历表完全一致') : '仅天文推算（未比对）'}
 */\n`;
const body = `window.LUNAR_DATA = ${JSON.stringify({ range: [RANGE_FROM, RANGE_TO], months: rows, terms: termRows })};\n`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, banner + body.replace(/\],\[/g, '],\n['));

console.log(`农历月 ${rows.length} 个，节气 ${termRows.length} 个 → ${path.relative(process.cwd(), OUT)}`);
console.log(issues.length ? `分歧 ${issues.length} 处：\n  ${issues.join('\n  ')}` : '交叉校验：完全一致');
console.log(`距午夜 30 分钟内的节气（重点人工复核）：${critical.join('、') || '无'}`);
void out; void lunarYear;
