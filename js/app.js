/*
 * 日历工房 · 交互层
 * 状态 → CalLayout.renderPage → SVG。预览、家用打印、图片、印刷文件共用同一套排版几何。
 */
(function () {
  'use strict';
  const C = window.CalCore, L = window.CalLayout, X = window.CalExport, PR = window.CalPrint;
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'rlgf.settings.v3';

  /* ================= 设置与旧缓存清理 ================= */
  const RECOMMEND = { deskL: ['left', 0.42], deskB: ['left', 0.4], deskS: ['left', 0.42], deskSq: ['top', 0.45], deskP: ['top', 0.45], desk10: ['left', 0.42], wallXL: ['top', 0.45], wallA4: ['top', 0.45], wallA3: ['top', 0.45], wallFu: ['top', 0.45] };
  const DEFAULTS = {
    year: 2027, mode: 'set', duplex: false, bimonth: false, page: 0, paper: 'deskL', weekStart: 1, margin: 10, grid: 'rows', logoSize: 'std', yearInfo: 'full',
    imgPos: 'left', imgRatio: 0.42, imgFull: false,
    strip: { on: true, size: 'std', style: 'wine', name: '', slogan: '', phone: '', addr: '' }, // 企业信息默认打开：台历一眼看得到底座、挂历看得到挂板；不要可以手动关掉
    titlePos: 'top', footL: '', footR: '', credit: { mode: 'ubai', text: '' },
    headerText: '', monthTexts: Array.from({ length: 12 }, () => ['', '']), font: 'song', theme: 'xuan', textScale: 1,
    showLunar: true, showFestivals: true, showTerms: true, showRest: true, restTint: true, guides: true,
    dpi: 300
  };
  /** 旧版本遗留的英文装饰语：无论出现在哪个缓存里都清除 */
  const LEGACY = /A\s*YEAR\s*TO\s*REMEMBER|GREGORIAN|LUNAR\s*CALENDAR|\bLUNAR\b|SOLAR\s*TERMS/i;
  function scrub(v) {
    if (typeof v === 'string') return LEGACY.test(v) ? '' : v;
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = scrub(v[k]); return o; }
    return v;
  }
  function purgeLegacyStorage() {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i); const val = localStorage.getItem(k);
        if (!val || !LEGACY.test(val)) continue;
        try { localStorage.setItem(k, JSON.stringify(scrub(JSON.parse(val)))); } catch (e) { localStorage.setItem(k, ''); }
      }
    } catch (e) { /* 隐私模式 */ }
  }
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const MT_MAX = [8, 24];
  const cleanText = (v, n) => [...(typeof v === 'string' ? v : '').replace(/[\r\n\t]+/g, ' ')].slice(0, n).join('');
  const num = (v, a, b, d) => { const n = +v; return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
  function sanitize(raw) {
    const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
    s.year = num(s.year, C.YEAR_MIN, C.YEAR_MAX, 2027) | 0;
    s.mode = pick(s.mode, ['set', 'yearOne'], 'set');
    s.page = num(s.page, 0, 25, 0) | 0;
    s.paper = L.PAPERS[s.paper] ? s.paper : DEFAULTS.paper;
    s.weekStart = +s.weekStart === 0 ? 0 : 1;
    s.margin = num(s.margin, 8, 20, 10);
    s.grid = pick(s.grid, ['rows', 'box', 'none'], 'rows');
    s.yearInfo = pick(s.yearInfo, ['full', 'photo'], 'full');
    s.imgPos = pick(s.imgPos, ['top', 'bottom', 'left', 'right', 'none'], 'left');
    s.imgRatio = num(s.imgRatio, 0.25, 0.7, 0.42);
    s.font = pick(s.font, ['song', 'hei', 'kai'], 'song');
    s.theme = L.THEMES[s.theme] ? s.theme : 'xuan';
    s.textScale = num(s.textScale, 0.85, 1.3, 1);
    s.dpi = pick(+s.dpi, [300, 350], 300);
    s.headerText = typeof s.headerText === 'string' ? s.headerText.slice(0, 30) : '';
    if (LEGACY.test(s.headerText)) s.headerText = '';
    // 企业信息条
    const sp = s.strip && typeof s.strip === 'object' ? s.strip : {};
    s.strip = { on: !!sp.on, size: pick(sp.size, ['std', 'big'], 'std'), style: pick(sp.style, ['wine', 'blue', 'green', 'light'], 'wine'), // 旧的大红、土黄已不提供，统一改成酒红
      name: cleanText(sp.name, 24), slogan: cleanText(sp.slogan, 20), phone: cleanText(sp.phone, 24), addr: cleanText(sp.addr, 32) };
    // 每月文字：[主题（≤8 字）, 一句话（≤24 字）] × 12
    const mt = Array.isArray(s.monthTexts) ? s.monthTexts : [];
    s.monthTexts = Array.from({ length: 12 }, (_, i) => {
      const m = Array.isArray(mt[i]) ? mt[i] : ['', ''];
      return [cleanText(m[0], MT_MAX[0]), cleanText(m[1], MT_MAX[1])];
    });
    s.duplex = !!s.duplex; s.bimonth = !!s.bimonth;
    s.titlePos = s.titlePos === 'left' ? 'left' : 'top';
    s.footL = cleanText(s.footL, 30); s.footR = cleanText(s.footR, 20);
    { const c = s.credit && typeof s.credit === 'object' ? s.credit : {}; s.credit = { mode: ['ubai', 'none', 'own'].includes(c.mode) ? c.mode : 'ubai', text: cleanText(c.text, 20) }; }
    for (const k of ['imgFull', 'showLunar', 'showFestivals', 'showTerms', 'showRest', 'restTint', 'guides']) s[k] = !!s[k];
    const clean = {}; for (const k in DEFAULTS) clean[k] = s[k];
    return clean;
  }
  purgeLegacyStorage();
  let state;
  try { state = sanitize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); } catch (e) { state = sanitize(null); }
  let saveTimer = 0;
  const sig = () => { const o = { ...state }; delete o.page; delete o.guides; return JSON.stringify(o); };
  let lastSig = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 存储满 */ } }, 200);
    const g = sig(); if (lastSig !== null && g !== lastSig) onLocalChange(); lastSig = g;
  };

  /* ================= 照片（IndexedDB：本机缓存；登录后与账号同步，见「云端保存」） ================= */
  const images = {}; // 'all' | 'cover' | 'year' | 'm1'..'m12'
  const DB = (() => {
    let p = null;
    const open = () => p || (p = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('rlgf-images', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('images', { keyPath: 'key' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('images', mode); const out = fn(t.objectStore('images')); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
    return {
      put: (r, quiet) => { if (!quiet) { saveTipShown = ''; onLocalChange(); } return tx('readwrite', (st) => st.put({ key: r.key, blob: r.blob, w: r.w, h: r.h, name: r.name, crop: r.crop, origin: r.origin || null })).catch(() => {}); },
      del: (key) => { onLocalChange(); return tx('readwrite', (st) => st.delete(key)).catch(() => {}); },
      clear: () => tx('readwrite', (st) => st.clear()).catch(() => {}),
      all: () => tx('readonly', (st) => st.getAll()).catch(() => [])
    };
  })();
  /**
   * 从账号取回、或这台设备传上去的照片，按指纹（hash）留一份在本机，连同缩好的预览图。
   * 再切回这份作品、或别的作品用了同一张，就直接用，不重新下载、不重新缩图。最多留 60 张，先进先出。
   */
  const PHOTOS = (() => {
    let p = null; const CAP = 60;
    const open = () => p || (p = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('rlgf-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'hash' }).createIndex('at', 'at');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('photos', mode); const out = fn(t.objectStore('photos')); t.oncomplete = () => res(out && out.result); t.onerror = t.onabort = () => rej(t.error); }); };
    return {
      get: (hash) => tx('readonly', (st) => st.get(hash)).catch(() => null),
      put: (o) => tx('readwrite', (st) => {
        st.put({ hash: o.hash, blob: o.blob, w: o.w, h: o.h, preview: o.preview || null, at: Date.now() });
        const n = st.count();
        n.onsuccess = () => { let extra = n.result - CAP; if (extra <= 0) return; const c = st.index('at').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur && extra-- > 0) { cur.delete(); cur.continue(); } }; };
      }).catch(() => {})
    };
  })();
  const keepPhoto = (hash, r) => { if (hash && r && r.blob) PHOTOS.put({ hash, blob: r.blob, w: r.w, h: r.h, preview: r.previewBlob }); };
  async function makeRecord(key, blob, name, crop, known) {
    if (known && known.w) { // 已知尺寸并带预览图（模板配图）：主线程不解码大图
      const url = URL.createObjectURL(blob);
      return { key, blob, name, w: known.w, h: known.h, url, previewUrl: known.preview ? URL.createObjectURL(known.preview) : url, exportUrl: null, crop: crop || { zoom: 1, cx: 0.5, cy: 0.5 } };
    }
    const url = URL.createObjectURL(blob);
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('这张图片无法读取')); i.src = url; });
    const w = im.naturalWidth, h = im.naturalHeight;
    let previewUrl = url, previewBlob = null;
    const MAXP = 2400;
    if (Math.max(w, h) > MAXP) {
      const k = MAXP / Math.max(w, h);
      const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      const small = await new Promise((res) => cv.toBlob(res, blob.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
      if (small) { previewUrl = URL.createObjectURL(small); previewBlob = small; }
    }
    return { key, blob, name, w, h, url, previewUrl, previewBlob, exportUrl: null, crop: crop || { zoom: 1, cx: 0.5, cy: 0.5 } };
  }
  function dropRecord(key) {
    const r = images[key]; if (!r) return;
    if (!Object.values(images).some((o) => o !== r && o.url === r.url)) { URL.revokeObjectURL(r.url); if (r.previewUrl !== r.url) URL.revokeObjectURL(r.previewUrl); }
    delete images[key]; DB.del(key);
  }
  const resolveImg = (key) => images[key] || images.all || null;
  /** 企业标志：单独一条记录（images.logo），不参与「通用照片」回退 */
  const logoRec = () => images.logo || null;
  const qrRec = () => images.qr || null;
  const photoKeys = () => Object.keys(images).filter((k) => k !== 'logo' && k !== 'qr');

  /* ================= 页面 ================= */
  const pages = () => L.pagesFor(state);
  const curPage = () => { const ps = pages(); return ps[Math.min(state.page, ps.length - 1)]; };
  function goPage(i) {
    const n = pages().length; const p = Math.max(0, Math.min(n - 1, i));
    if (p === state.page) return;
    const dir = p > state.page ? 1 : -1;
    state.page = p; save(); renderMain(); markFilm(); updateInfo(); syncers.forEach((f) => f());
    const pgEl = $('canvas').querySelector('.page'); if (pgEl) { pgEl.style.setProperty('--dir', dir); pgEl.classList.add('turn'); }
    const t = $('film').children[p]; if (t) t.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  /* ================= 控件 ================= */
  const syncers = [];
  function segment(id, key, cast = (v) => v) {
    const el = $(id);
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state[key] = cast(b.dataset.v); onChange(key); });
    syncers.push(() => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(cast(b.dataset.v)) === String(state[key]))));
  }
  function buildControls() {
    // 尺寸卡片
    const sz = $('sizes');
    // 分「台历」「挂历」两组，按常见程度排；一行一个：图形 · 名称 …… 尺寸
    let lastKind = '';
    for (const [k, p] of Object.entries(L.PAPERS)) {
      if (p.kind !== lastKind && !p.hidden) { lastKind = p.kind; const g = document.createElement('p'); g.className = 'size-group'; g.innerHTML = p.kind === 'desk' ? '<span>台历</span><span>内页尺寸</span>' : '<span>挂历</span>'; /* 挂历按行业习惯标成品尺寸，不写「内页尺寸」 */ sz.appendChild(g); }
      const b = document.createElement('button'); b.type = 'button'; b.className = 'size'; b.dataset.v = k;
      const sc = 30 / Math.max(p.w, p.h);
      b.innerHTML = `<span class="shape" style="width:${Math.round(p.w * sc)}px;height:${Math.round(p.h * sc)}px"></span><span class="sz-t"><b>${p.name}${p.tag ? `<em>${p.tag}</em>` : ''}</b><small>${p.w / 10}×${p.h / 10} 厘米</small></span>`;
      sz.appendChild(b); // 不加鼠标悬停说明：悬停弹字打扰页面；说明写在印前检查和印刷说明里
    }
    sz.addEventListener('click', (e) => {
      const b = e.target.closest('.size'); if (!b || b.dataset.v === state.paper) return;
      captureMorph();
      state.paper = b.dataset.v; [state.imgPos, state.imgRatio] = RECOMMEND[state.paper] || ['top', 0.45]; onChange('paper');
    });
    syncers.push(() => sz.querySelectorAll('.size').forEach((b) => { b.classList.toggle('on', b.dataset.v === state.paper); b.hidden = !!L.PAPERS[b.dataset.v].hidden && b.dataset.v !== state.paper; }));

    for (let y = C.YEAR_MIN; y <= C.YEAR_MAX; y++) $('year').add(new Option(`${y} ${C.zodiacOf(y)}年`, y));
    $('year').addEventListener('change', (e) => { state.year = +e.target.value; onChange('year'); });
    syncers.push(() => { $('year').value = state.year; });

    segment('mode', 'mode');
    /* 页数：直接写「13 页」，并说清楚封面、封底在哪里（不用 13P 这种行话）
     *   台历：单面 13 页（封面 + 1～12 月）/ 双面 26 页（13 张纸两面印，最后一张背面是封底）
     *   挂历：每月一页 13 页 / 两月一页 7 页；福牌挂历固定 12 页（上牌就是封面） */
    const PAGE_OPTS = {
      desk: [['single', '单面 · 13 页', '封面 + 12 个月'], ['duplex', '双面 · 26 页', '背面印记事格子，最后一页是封底']],
      wall: [['single', '每月一页 · 13 页', '封面 + 12 个月'], ['bimonth', '两月一页 · 7 页', '封面 + 6 页']]
    };
    const pageKind = () => { const P = L.PAPERS[state.paper]; return P.fu ? 'fu' : P.kind; };
    const curOpt = () => (pageKind() === 'desk' ? (state.duplex ? 'duplex' : 'single') : state.bimonth ? 'bimonth' : 'single');
    $('pagesSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || b.dataset.v === curOpt()) return;
      const pg = curPage(); const m = pg && pg.kind === 'month' ? pg.month : 0; // 切换后停在同一个月
      if (pageKind() === 'desk') state.duplex = b.dataset.v === 'duplex'; else state.bimonth = b.dataset.v === 'bimonth';
      const ps = L.pagesFor({ ...state });
      const j = m ? ps.findIndex((p) => p.kind === 'month' && !p.back && (p.months ? p.months.includes(m) : p.month === m)) : 0;
      state.page = j >= 0 ? j : 0; onChange(pageKind() === 'desk' ? 'duplex' : 'bimonth');
    });
    syncers.push(() => {
      const k = pageKind(), set = state.mode === 'set';
      $('pagesWrap').hidden = !set;
      if (!set) return;
      if (k === 'fu') { $('pagesSeg').hidden = true; $('pagesHint').textContent = '12 页，上牌就是封面'; return; }
      const opts = PAGE_OPTS[k], cur = curOpt();
      $('pagesSeg').hidden = false;
      if ($('pagesSeg').dataset.k !== k) { $('pagesSeg').dataset.k = k; $('pagesSeg').innerHTML = opts.map(([v, label]) => `<button type="button" data-v="${v}">${label}</button>`).join(''); }
      $('pagesSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
      $('pagesHint').textContent = opts.find(([v]) => v === cur)[2];
    });
    segment('imgPos', 'imgPos'); segment('font', 'font'); segment('titlePos', 'titlePos'); segment('weekStart', 'weekStart', Number); segment('grid', 'grid'); segment('logoSize', 'logoSize'); segment('yearInfo', 'yearInfo');

    // 滑杆：走过的部分涂成酒红（--p）
    const paint = (el) => el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100) + '%');
    const range = (id, key, out, fmt) => {
      $(id).addEventListener('input', (e) => { state[key] = +e.target.value; paint(e.target); onChange(key); });
      syncers.push(() => { $(id).value = state[key]; paint($(id)); if (out) $(out).textContent = fmt(state[key]); });
    };
    // 照片大小：上限由版式决定（再大日期字号就低于印刷可读下限）。滑杆上画出上限，拖到头时停住并说明
    $('imgRatio').addEventListener('input', (e) => {
      const mx = ratioMax(); let v = +e.target.value;
      if (v > mx + 0.001) { v = mx; e.target.value = mx; hitLimit(); }
      state.imgRatio = v; paint(e.target); onChange('imgRatio');
    });
    $('imgRatio').addEventListener('change', () => { if (+$('imgRatio').value < ratioMax() - 0.005) $('ratioTip').hidden = true; });
    syncers.push(() => { $('imgRatio').value = Math.min(state.imgRatio, rmCache.val); paint($('imgRatio')); $('ratioOut').textContent = Math.round(Math.min(state.imgRatio, rmCache.val) * 100) + '%'; scheduleLimit(); });
    range('textScale', 'textScale', 'scaleOut', (v) => Math.round(v * 100) + '%');
    const check = (id) => { $(id).addEventListener('change', (e) => { state[id] = e.target.checked; onChange(id); }); syncers.push(() => { $(id).checked = state[id]; }); };
    ['imgFull', 'showLunar', 'showFestivals', 'showTerms', 'showRest', 'restTint', 'guides'].forEach(check);
    [['footL', 30], ['footR', 20]].forEach(([id, n]) => {
      $(id).addEventListener('input', (e) => { state[id] = cleanText(e.target.value, n); onChange(id); });
      syncers.push(() => { if (document.activeElement !== $(id)) $(id).value = state[id]; });
    });
    syncers.push(() => {
      $('footField').hidden = state.mode !== 'set';
      $('footSt').textContent = state.footL || state.footR ? '已填' : '不印';
      $('stripSt').textContent = state.strip.on ? '已开' : '关';
      $('creditSt').textContent = !isPro() || state.credit.mode === 'ubai' ? '日历工房' : state.credit.mode === 'none' ? '不印' : (state.credit.text || '我的署名');
    });
    // 出品署名：免费用户点「不印 / 换成我的」弹出会员说明，不改设置
    $('creditMode').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.v !== 'ubai' && !isPro()) return proDialog(b.dataset.v);
      state.credit = { ...state.credit, mode: b.dataset.v }; onChange('credit');
      if (b.dataset.v === 'own') setTimeout(() => $('creditText').focus(), 50);
    });
    // 「会员功能」小标签：免费用户点了直接开通；已是会员点了没反应也合理，不做事
    $('creditTag').addEventListener('click', () => { if (!isPro()) proDialog(); });
    $('creditText').addEventListener('input', (e) => { state.credit = { ...state.credit, text: cleanText(e.target.value, 20) }; onChange('credit'); });
    syncers.push(() => {
      const pro = isPro(), mode = pro ? state.credit.mode : 'ubai';
      $('creditMode').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === mode); b.classList.toggle('locked', !pro && b.dataset.v !== 'ubai'); });
      $('creditText').hidden = mode !== 'own';
      if (document.activeElement !== $('creditText')) $('creditText').value = state.credit.text;
      $('creditTag').textContent = pro ? `会员 · 至 ${PLAN.until}` : '会员功能';
      $('creditTag').classList.toggle('on', pro);
      $('creditHint').textContent = mode === 'own' && pro ? '印在每月页左下角' : ''; // 按钮已经说清楚，不再重复
    });
    $('headerText').addEventListener('input', (e) => { state.headerText = e.target.value.replace(/[\r\n]/g, '').slice(0, 30); onChange('headerText'); });
    syncers.push(() => { if (document.activeElement !== $('headerText')) $('headerText').value = state.headerText; });
    // 每月文字：翻到哪个月就写哪个月
    const mtIdx = () => { const pg = curPage(); return pg && pg.kind === 'month' ? pg.month - 1 : -1; };
    [['mtTheme', 0], ['mtLine', 1]].forEach(([id, j]) => $(id).addEventListener('input', (e) => {
      const i = mtIdx(); if (i < 0) return;
      const mt = state.monthTexts.map((x) => x.slice()); mt[i][j] = cleanText(e.target.value, MT_MAX[j]); state.monthTexts = mt; onChange('monthTexts');
    }));
    syncers.push(() => {
      const i = mtIdx(), on = i >= 0;
      $('mtLabel').textContent = on ? `${i + 1} 月${curPage().pair ? `（${i + 2} 月请用右边「一次填好」）` : ''}` : '每月一句';
      ['mtTheme', 'mtLine'].forEach((id, j) => { const el = $(id); el.disabled = !on; if (document.activeElement !== el) el.value = on ? state.monthTexts[i][j] : ''; });
      const filled = state.monthTexts.filter((m) => m[0] || m[1]).length;
      $('mtHint').textContent = state.mode !== 'set' ? '年历海报不显示每月文字' : on ? (filled ? `已写 ${filled} / 12 个月` : '翻到哪个月，就写哪个月') : '翻到月份页就能写';
      $('mtAll').disabled = state.mode !== 'set';
    });
    $('mtAll').addEventListener('click', monthTextsDialog);
    // 企业信息条
    const setStrip = (patch) => { state.strip = { ...state.strip, ...patch }; onChange('strip'); };
    $('stripOn').addEventListener('change', (e) => { setStrip({ on: e.target.checked }); if (e.target.checked) setTimeout(() => $('stName').focus(), 50); });
    [['stName', 'name', L.STRIP_MAX.name], ['stSlogan', 'slogan', L.STRIP_MAX.slogan], ['stPhone', 'phone', L.STRIP_MAX.phone], ['stAddr', 'addr', L.STRIP_MAX.addr]].forEach(([id, k, n]) => $(id).addEventListener('input', (e) => setStrip({ [k]: cleanText(e.target.value, n) })));
    $('stStyle').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStrip({ style: b.dataset.v }); });
    syncers.push(() => {
      const st = state.strip; $('stripOn').checked = st.on; $('stripBody').hidden = !st.on;
      [['stName', 'name'], ['stSlogan', 'slogan'], ['stPhone', 'phone'], ['stAddr', 'addr']].forEach(([id, k]) => { if (document.activeElement !== $(id)) $(id).value = st[k]; });
      $('stStyle').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.style));
      const PP = L.PAPERS[state.paper];
      $('stripHint').textContent = PP.fu ? '印在下牌的广告位' : PP.kind === 'wall' ? '印在挂历顶部的挂板上' : '印在台历底座正面';
    });
    // 二维码（印在信息条右侧）
    $('qrAdd').addEventListener('click', () => $('qrFile').click());
    $('qrFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast('二维码请用 PNG、JPG 或 WebP 图片'); return; }
      try {
        const rec = await makeRecord('qr', f, f.name); rec.origin = { kind: 'upload', type: f.type };
        if (images.qr) dropRecord('qr');
        images.qr = rec; DB.put(rec); syncQr(); renderAll(); toast('已放上二维码');
      } catch (err) { toast(err.message || '这张图片无法读取'); }
    });
    $('qrDel').addEventListener('click', () => { if (!images.qr) return; dropRecord('qr'); syncQr(); renderAll(); toast('已移除二维码'); });
    syncers.push(syncQr);
    $('dpi').addEventListener('change', (e) => { state.dpi = +e.target.value; onChange('dpi'); });
    syncers.push(() => { $('dpi').value = state.dpi; });

    const th = $('theme');
    for (const [k, t] of Object.entries(L.THEMES)) {
      const b = document.createElement('button'); b.className = 'swatch'; b.dataset.v = k; b.type = 'button';
      b.innerHTML = `<i style="background:${t.paper};--c2:${t.weekend}"></i>${t.name}`; th.appendChild(b);
    }
    th.addEventListener('click', (e) => { const b = e.target.closest('.swatch'); if (!b) return; state.theme = b.dataset.v; onChange('theme'); });
    syncers.push(() => th.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('on', b.dataset.v === state.theme)));

    // 照片
    $('addPhotos').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', async (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await placeFiles(fs); });
    $('zoom').addEventListener('input', (e) => setZoom(+e.target.value));
    $('zoomIn').addEventListener('click', () => setZoom(zoomOf() * 1.15));
    $('zoomOut').addEventListener('click', () => setZoom(zoomOf() / 1.15));
    $('zoomReset').addEventListener('click', () => { const r = resolveImg(curPage().key); if (!r) return; r.crop = { zoom: 1, cx: 0.5, cy: 0.5 }; DB.put(r); renderAll(); });
    $('imgRemove').addEventListener('click', () => {
      const key = images[curPage().key] ? curPage().key : null;
      if (!key) { toast(images.all ? '本页用的是通用照片；为本页选一张新照片即可替换' : '本页还没有照片'); return; }
      dropRecord(key); toast('已移除本页照片'); renderAll();
    });
    $('useForAll').addEventListener('click', async () => {
      const r = resolveImg(curPage().key); if (!r) { toast('请先为本页放一张照片'); return; }
      const rec = await makeRecord('all', r.blob, r.name, { ...r.crop }); rec.origin = r.origin ? { ...r.origin } : null; if (images.all) dropRecord('all');
      images.all = rec; DB.put(rec); toast('已用于所有还没有照片的页面'); renderAll();
    });

    // 企业标志
    $('logoAdd').addEventListener('click', () => $('logoFile').click());
    $('logoFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast('标志请用 PNG、JPG 或 WebP 图片'); return; }
      try {
        const rec = await makeRecord('logo', f, f.name); rec.origin = { kind: 'upload', type: f.type };
        if (images.logo) dropRecord('logo');
        images.logo = rec; DB.put(rec); syncLogo(); renderAll();
        toast(rec.w < 400 ? '已放上标志。这张图片偏小，印出来可能发虚，最好换一张更大的' : '已放上标志，每一页都会显示');
      } catch (err) { toast(err.message || '这张图片无法读取'); }
    });
    $('logoDel').addEventListener('click', () => { if (!images.logo) return; dropRecord('logo'); syncLogo(); renderAll(); toast('已移除标志'); });
    syncers.push(syncLogo);

    $('prev').addEventListener('click', () => goPage(state.page - 1));
    $('next').addEventListener('click', () => goPage(state.page + 1));
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea') || !$('modal').hidden || !$('v3d').hidden) return;
      if (e.key === 'ArrowLeft') goPage(state.page - 1);
      if (e.key === 'ArrowRight') goPage(state.page + 1);
      if (e.key === 'Escape') hidePop();
      if (!e.ctrlKey && !e.metaKey && !e.altKey && $('viewer').hidden && !document.body.classList.contains('guest')) {
        if (e.key === '+' || e.key === '=') stepView(1);
        else if (e.key === '-' || e.key === '_') stepView(-1);
        else if (e.key === '0') setView(1);
      }
    });
    $('film').addEventListener('click', (e) => { const t = e.target.closest('.thumb'); if (t && !filmDragged) goPage(+t.dataset.i); });
    /* 缩略图条：鼠标按住左右拖（松手带一点惯性，慢慢停下）；滚轮上下滚也会横向移动。手机本来就能用手指划。 */
    let filmDragged = false;
    {
      const f = $('film'); let d = null, raf = 0;
      const stopGlide = () => { cancelAnimationFrame(raf); raf = 0; };
      f.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        stopGlide(); filmDragged = false;
        d = { x: e.clientX, sl: f.scrollLeft, lx: e.clientX, lt: performance.now(), v: 0 };
      });
      window.addEventListener('pointermove', (e) => {
        if (!d) return;
        const dx = e.clientX - d.x;
        if (!filmDragged && Math.abs(dx) > 5) { filmDragged = true; f.classList.add('dragging'); f.setPointerCapture && f.setPointerCapture(e.pointerId); }
        if (!filmDragged) return;
        f.scrollLeft = d.sl - dx;
        const now = performance.now(), dt = Math.max(1, now - d.lt);
        d.v = 0.8 * ((d.lx - e.clientX) / dt) + 0.2 * d.v; d.lx = e.clientX; d.lt = now; // 像素 / 毫秒，平滑一下
      });
      window.addEventListener('pointerup', () => {
        if (!d) return;
        const was = filmDragged; let v = d.v * 16; d = null; f.classList.remove('dragging');
        if (was) { // 惯性：每帧减速，速度很小时停下
          const step = () => { f.scrollLeft += v; v *= 0.92; if (Math.abs(v) > 0.4) raf = requestAnimationFrame(step); else raf = 0; };
          if (Math.abs(v) > 1) raf = requestAnimationFrame(step);
          setTimeout(() => { filmDragged = false; }, 0); // 拖完松手不算点击
        }
      });
      // 滚轮：上下滚 → 横向移动（触控板本来就能横向滑，不干预）
      f.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || e.ctrlKey) return;
        e.preventDefault(); stopGlide(); f.scrollBy({ left: e.deltaY, behavior: 'auto' });
      }, { passive: false });
      f.addEventListener('dragstart', (e) => e.preventDefault()); // 不拖出缩略图图片
    }

    document.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => runExport(b.dataset.export)));
  }

  /* ================= 照片大小的上限 =================
   * 在当前版式下，照片能放多大而日期字号仍不低于印刷下限：对相关页面二分查找（结果按版式缓存）。 */
  const RMIN = 0.25, RMAX = 0.7;
  const rmCache = { sig: null, val: RMAX };
  function ratioMax() {
    const st = { ...state }; delete st.imgRatio; delete st.page; delete st.guides;
    const sig = JSON.stringify(st) + (images.logo ? '|L' : '');
    if (sig === rmCache.sig) return rmCache.val;
    let val = RMAX;
    if (state.imgPos !== 'none') {
      const ps = pages().filter((pg) => pg.kind !== 'cover' && (pg.kind !== 'month' || pg.month === 1 || (state.monthTexts[pg.month - 1] || []).some((x) => x)));
      const ok = (r) => ps.every((pg) => { const rp = L.renderPage({ ...state, imgRatio: r }, pg, { logo: logoRec }).report; return !rp.ratioCapped && !rp.imageHidden; });
      if (!ok(RMAX)) {
        if (!ok(RMIN)) val = RMIN;
        else { let lo = RMIN, hi = RMAX; for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } val = Math.floor(lo * 100) / 100; }
      }
    }
    rmCache.sig = sig; rmCache.val = val;
    return val;
  }
  /** 把上限画在滑杆上（--lim），并更新说明；版式一变就重算（稍等片刻，打字时不卡） */
  let limTimer = 0;
  function scheduleLimit() { clearTimeout(limTimer); limTimer = setTimeout(paintLimit, 180); }
  function paintLimit() {
    const el = $('imgRatio'); const mx = ratioMax();
    el.style.setProperty('--lim', ((mx - RMIN) / (RMAX - RMIN) * 100) + '%');
    el.closest('.slide-row').classList.toggle('capped', mx < RMAX - 0.001);
    el.closest('.slide-row').classList.toggle('locked', mx <= RMIN + 0.001);
    if (+el.value > mx + 0.001 || state.imgRatio > mx + 0.001) { el.value = mx; $('ratioOut').textContent = Math.round(mx * 100) + '%'; el.style.setProperty('--p', ((mx - RMIN) / (RMAX - RMIN) * 100) + '%'); }
    if (mx <= RMIN + 0.001 && state.imgPos !== 'none') showRatioTip('这个版式照片已经最大了。想要大照片，可以把照片放到左边或右边。', true);
    else if ($('ratioTip').dataset.stay) { $('ratioTip').hidden = true; delete $('ratioTip').dataset.stay; }
  }
  let tipTimer = 0;
  function showRatioTip(msg, stay) {
    const t = $('ratioTip'); t.textContent = msg; t.hidden = false;
    if (stay) t.dataset.stay = '1'; else delete t.dataset.stay;
    clearTimeout(tipTimer); if (!stay) tipTimer = setTimeout(() => { t.hidden = true; }, 4200);
  }
  function hitLimit() {
    const row = $('imgRatio').closest('.slide-row');
    row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump');
    const side = state.imgPos === 'top' || state.imgPos === 'bottom';
    showRatioTip(`已到上限 ${Math.round(ratioMax() * 100)}%：再大，日期会小于印刷可读的字号。${side ? '想要更大的照片，可以放到左边或右边试试。' : ''}`);
  }

  /* ================= 立体预览：模拟实物翻页、360 度旋转 =================
   * 照实物搭：台历是三角支架（前后两面各后仰 TILT 度，顶部线圈装订），内页挂在前面，翻过顶部落到支架背面；
   * 挂历是平挂，顶部挂板 + 线圈，内页往上翻过顶部挂到后面。底座 / 挂板不随翻页。只是预览，不影响导出。 */
  // 支架前后面与竖直方向的夹角：实测台历支架约 19.5 厘米高、占桌面深 8 厘米，约 12 度
  const TILT = 12;
  const V3 = { ry: -26, rx: -12, c: 0, busy: false, spin: 0, desk: true };
  const v3px = (mm) => (mm * V3.k).toFixed(2) + 'px';
  function v3Sheet(cls, pg, ang, z, backPg) {
    const P = L.PAPERS[state.paper];
    const svgOf = (p, tag) => p ? L.renderPage({ ...state, guides: false }, p, { preview: true, trimView: true, image: resolveImg, logo: logoRec, uid: 'v3' + cls + tag + p.key, ...creditCtx() }).svg : '';
    // 双面台历：纸背印着背面（大格子记事 / 全年一览），翻到支架背面时看得到；单面就是纸背
    return `<div class="v3-pg ${cls}" data-ang="${ang}" data-z="${z}" style="width:${v3px(P.w)};height:${v3px(P.h)};left:${v3px(-P.w / 2)};transform:rotateX(${ang}deg) translateZ(${z}px)"><div class="v3-f">${svgOf(pg, 'f')}</div><div class="v3-b${backPg ? ' printed' : ''}">${backPg ? `<div class="v3-flipY">${svgOf(backPg, 'b')}</div>` : ''}</div></div>`;
  }
  /** 立体预览按「张」翻：双面台历一张纸 = 正面 + 背面 */
  function v3Sheets() {
    const ps = pages(); const duplex = ps.some((p) => p.back);
    if (!duplex) return { list: ps.map((p) => ({ front: p, back: null, idx: ps.indexOf(p) })), cur: Math.min(state.page, ps.length - 1) };
    const list = []; for (let k = 0; k * 2 < ps.length; k++) list.push({ front: ps[2 * k], back: ps[2 * k + 1] || null, idx: 2 * k });
    return { list, cur: Math.floor(Math.min(state.page, ps.length - 1) / 2) };
  }
  function build3d() {
    const P = L.PAPERS[state.paper]; const desk = P.kind === 'desk'; V3.desk = desk;
    const ps = pages(); const i = Math.min(state.page, ps.length - 1);
    const pr = state.strip.on ? L.renderStripPiece(state, { preview: false, trimView: true, logo: logoRec, qr: qrRec }) : null;
    const W = P.w, Hp = P.h, Hs = pr ? pr.piece.h : 0, t = TILT * Math.PI / 180;
    const st = $('v3dStage'); const sw = st.clientWidth, sh = st.clientHeight;
    let html = '';
    if (desk) {
      /* 照实物（侧面看是个封闭的三角盒）：
       *   顶部线圈 → 前斜面（内页挂在上面，后仰 TILT 度）→ 底座正面（竖直的一截，广告印在这里）
       *   → 底面（平放桌上）→ 后斜面 → 回到顶部线圈。翻过去的页挂在后斜面上。
       * 银行款（24×14）：内页 140 + 底座正面 35 ≈ 成品 175 高；支架占桌面深度约为高度的 0.41（19.5 厘米高 × 8 厘米深）。 */
      const Ls = Hp + 3;                          // 前斜面比内页长一点，内页下沿不碰底座
      const hL = pr ? Hs : 20;                    // 底座正面高度：放企业信息时 = 广告位高度；不放时是一截 2 厘米的白边
      const yF = Ls * Math.cos(t), zF = Ls * Math.sin(t);
      const Ht = yF + hL, D = Ht * 0.41;
      const run = Math.max(D - zF, Ht * 0.12), tb = Math.atan(run / Ht), Lb = Math.hypot(Ht, run);
      V3.back = 360 - tb * 180 / Math.PI;
      V3.k = Math.min(sw * (sw < 600 ? 0.84 : 0.62) / W, sh * 0.66 / Ht); V3.c = Ht * V3.k / 2;
      const k = V3.k, px = (v) => (v * k).toFixed(2) + 'px';
      const panel = (cls, h, tr, inner = '') => `<div class="v3-panel stand ${cls}" style="width:${px(W)};height:${px(h)};left:${px(-W / 2)};transform:${tr}"><div class="v3-f">${inner}</div><div class="v3-b"></div></div>`;
      html += panel('front', Ls, `rotateX(${TILT}deg)`);
      html += panel('lip', hL, `translateY(${px(yF)}) translateZ(${px(zF)})`, pr ? `<div class="v3-strip" style="height:100%">${pr.svg}</div>` : '');
      html += panel('bottom', zF + run, `translateY(${px(Ht)}) translateZ(${px(zF)}) rotateX(-90deg)`);
      html += panel('back', Lb, `rotateX(${(-tb * 180 / Math.PI).toFixed(2)}deg) rotateY(180deg)`);
      const fw = W * 1.2, fd = (zF + run) * 1.8;
      html += `<div class="v3-floor" style="width:${px(fw)};height:${px(fd)};left:${px(-fw / 2)};top:${px(Ht - fd / 2)};transform:translateZ(${px((zF - run) / 2)}) rotateX(90deg)"></div>`;
      const SH = v3Sheets(), c = SH.cur, L3 = SH.list;
      // 后面还没翻的页：叠成一沓，看得出厚度
      const rest = Math.min(L3.length - c - 1, 6);
      for (let q = rest; q >= 2; q--) html += `<div class="v3-pg stackp" style="width:${px(W)};height:${px(Hp)};left:${px(-W / 2)};transform:rotateX(${TILT}deg) translateZ(${(q * 0.45).toFixed(2)}px)"><div class="v3-f"></div></div>`;
      if (c + 1 < L3.length) html += v3Sheet('next', L3[c + 1].front, TILT, 1.2, L3[c + 1].back);
      html += v3Sheet('cur', L3[c].front, TILT, 3.2, L3[c].back);
      // 已经翻过去的页：在后斜面上也叠成一沓
      for (let q = Math.min(c - 1, 6); q >= 1; q--) html += `<div class="v3-pg stackp" style="width:${px(W)};height:${px(Hp)};left:${px(-W / 2)};transform:rotateX(${V3.back}deg) translateZ(${(-0.6 - q * 0.45).toFixed(2)}px)"><div class="v3-f" style="transform:rotateY(180deg)"></div></div>`;
      if (c > 0) html += v3Sheet('prev', L3[c - 1].front, V3.back, -0.4 - Math.min(c, 7) * 0.45 - 0.6, L3[c - 1].back);
    } else if (P.fu) {
      // 福牌挂历：上牌在上（顶部挂钩），月历订在下牌顶部（钉条），下牌比内页长，露出的一截是广告位；翻页往上翻到下牌后面
      const FU = L.FU, top = FU.top, botH = Hp + FU.band;
      V3.k = Math.min(sw * (sw < 600 ? 0.62 : 0.4) / W, sh * 0.8 / (top + botH + 12)); V3.c = (botH - top) * V3.k / 2;
      const up = L.renderPiece(state, 'fuTop', { preview: true, trimView: true, logo: logoRec, qr: qrRec });
      const low = L.renderPiece(state, 'fuBottom', { preview: true, trimView: true, logo: logoRec, qr: qrRec }, true);
      html += `<div class="v3-panel fu-top" style="width:${v3px(W)};height:${v3px(top)};left:${v3px(-W / 2)};top:${v3px(-top)}"><div class="v3-f">${up.svg}</div><div class="v3-b"></div></div>`;
      html += `<div class="v3-hook" style="top:${(-top * V3.k - 26).toFixed(1)}px"></div>`;
      html += `<div class="v3-panel fu-bottom" style="width:${v3px(W)};height:${v3px(botH)};left:${v3px(-W / 2)};transform:translateZ(-3px)"><div class="v3-f">${low.svg}</div><div class="v3-b"></div></div>`;
      if (i + 1 < ps.length) html += v3Sheet('next', ps[i + 1], 0, -1);
      html += v3Sheet('cur', ps[i], 0, 0);
      if (i > 0) html += v3Sheet('prev', ps[i - 1], 358, -5);
      html += `<div class="v3-clip" style="width:${v3px(W * 0.96)};left:${v3px(-W * 0.48)}"></div>`;
    } else {
      V3.k = Math.min(sw * (sw < 600 ? 0.8 : 0.62) / W, sh * 0.74 / (Hp + Hs + 10)); V3.c = (Hp - Hs) * V3.k / 2;
      if (pr) html += `<div class="v3-panel board" style="width:${v3px(W)};height:${v3px(Hs)};left:${v3px(-W / 2)};top:${v3px(-Hs)}"><div class="v3-f">${pr.svg}</div><div class="v3-b"></div></div>`;
      else html += `<div class="v3-hook" style="top:-26px"></div>`;
      if (i + 1 < ps.length) html += v3Sheet('next', ps[i + 1], 0, -1);
      html += v3Sheet('cur', ps[i], 0, 0);
      if (i > 0) html += v3Sheet('prev', ps[i - 1], 358, -2.5);
    }
    // 顶部双线圈（W 圈）：一圈圈包住顶边，从哪个角度看都是圆的。孔距 8.47 毫米（3:1），每孔两根线
    if (!P.fu) {
      const k = V3.k, pitch = 8.47, n = Math.floor((W - 16) / pitch), cw = (n - 1) * pitch + 3.2, r = desk ? 4.8 : 4.2, N = 14;
      const fh = 2 * r * Math.tan(Math.PI / N) * k + 0.6;
      const bg = `repeating-linear-gradient(90deg, var(--wire) 0 ${(1.1 * k).toFixed(2)}px, transparent ${(1.1 * k).toFixed(2)}px ${(2.1 * k).toFixed(2)}px, var(--wire) ${(2.1 * k).toFixed(2)}px ${(3.2 * k).toFixed(2)}px, transparent ${(3.2 * k).toFixed(2)}px ${(pitch * k).toFixed(2)}px)`;
      let rings = '';
      for (let q = 0; q < N; q++) {
        const a = q * 360 / N, lit = 0.62 + 0.38 * Math.cos((a - 20) * Math.PI / 180);
        rings += `<i style="height:${fh.toFixed(2)}px;top:${(-fh / 2).toFixed(2)}px;background:${bg};--wire:hsl(40 8% ${Math.round(58 + lit * 36)}%);transform:rotateX(${a}deg) translateZ(${(r * k).toFixed(2)}px)"></i>`;
      }
      html += `<div class="v3-coil" style="width:${(cw * k).toFixed(2)}px;left:${(-cw * k / 2).toFixed(2)}px;top:${(1.2 * k).toFixed(2)}px">${rings}</div>`;
    }
    $('v3dObj').innerHTML = html;
    $('v3dObj').classList.toggle('wall', !desk);
    v3Apply();
    const SH2 = v3Sheets();
    $('v3dLabel').textContent = SH2.list.length !== ps.length ? `${SH2.list[SH2.cur].front.label}　第 ${SH2.cur + 1} / ${SH2.list.length} 张` : `${ps[i].label}　${i + 1} / ${ps.length}`;
    $('v3dPrev').disabled = SH2.cur === 0; $('v3dNext').disabled = SH2.cur >= SH2.list.length - 1;
    $('v3dHint').textContent = desk ? '拖动旋转 · 点页面，翻到支架背面' : P.fu ? '拖动旋转 · 点页面，往上翻到下牌后面' : '拖动旋转 · 点页面，往上翻过顶部';
  }
  function v3Apply() { $('v3dObj').style.transform = `rotateX(${V3.rx}deg) rotateY(${V3.ry}deg) translateY(${-V3.c}px)`; }
  function flip3d(dir) {
    if (V3.busy) return;
    const SH = v3Sheets(); const jS = SH.cur + dir;
    if (jS < 0 || jS >= SH.list.length) return;
    const j = SH.list[jS].idx;
    const el = $('v3dObj').querySelector(dir > 0 ? '.v3-pg.cur' : '.v3-pg.prev'); if (!el) return;
    V3.busy = true;
    const front = V3.desk ? TILT : 0, back = V3.desk ? V3.back : 358;
    const [a0, a1] = dir > 0 ? [front, back] : [back, front];
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const an = el.animate([{ transform: `rotateX(${a0}deg) translateZ(3px)` }, { transform: `rotateX(${a1}deg) translateZ(3px)` }],
      { duration: reduce ? 1 : 950, easing: 'cubic-bezier(.4,.05,.2,1)', fill: 'forwards' });
    an.onfinish = () => { goPage(j); build3d(); V3.busy = false; };
  }
  function v3Spin(on) {
    if (on === undefined) on = !V3.spin;
    if (V3.spin) cancelAnimationFrame(V3.spin);
    V3.spin = 0; $('v3dSpin').textContent = on ? '停止旋转' : '自动旋转';
    if (!on) return;
    const step = () => { V3.ry += 0.4; v3Apply(); V3.spin = requestAnimationFrame(step); };
    V3.spin = requestAnimationFrame(step);
  }
  function open3d() {
    $('v3d').hidden = false; document.documentElement.classList.add('d-lock');
    V3.ry = -26; V3.rx = -12; requestAnimationFrame(build3d);
  }
  function close3d() { v3Spin(false); $('v3d').hidden = true; document.documentElement.classList.remove('d-lock'); }
  (() => {
    $('open3d').addEventListener('click', open3d);
    $('v3dClose').addEventListener('click', close3d);
    $('v3dPrev').addEventListener('click', () => flip3d(-1));
    $('v3dNext').addEventListener('click', () => flip3d(1));
    $('v3dSpin').addEventListener('click', () => v3Spin());
    $('v3dReset').addEventListener('click', () => {
      v3Spin(false); const o = $('v3dObj'); o.classList.add('ease'); V3.ry = Math.round(V3.ry / 360) * 360; V3.rx = -8; v3Apply();
      setTimeout(() => o.classList.remove('ease'), 650);
    });
    // 拖动旋转；没拖动就是点击：点当前页翻到下一页
    const stg = $('v3dStage'); let d = null;
    stg.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY, ry: V3.ry, rx: V3.rx, moved: false, target: e.target }; stg.setPointerCapture(e.pointerId); v3Spin(false); });
    stg.addEventListener('pointermove', (e) => {
      if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
      if (!d.moved) return;
      V3.ry = d.ry + dx * 0.45; V3.rx = Math.max(-45, Math.min(30, d.rx - dy * 0.3)); v3Apply();
    });
    stg.addEventListener('pointerup', () => { if (d && !d.moved && d.target.closest && d.target.closest('.v3-pg.cur')) flip3d(1); d = null; });
    stg.addEventListener('pointercancel', () => { d = null; });
    document.addEventListener('keydown', (e) => {
      if ($('v3d').hidden) return;
      if (e.key === 'Escape') close3d();
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') flip3d(1);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') flip3d(-1);
    });
    window.addEventListener('resize', () => { if (!$('v3d').hidden) build3d(); });
  })();

  /* ================= 一次填好 12 个月：可整段粘贴，自动识别 ================= */
  const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
  const EN_MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12 };
  /** 识别客户给的文字：「1. 一月｜01 JAN 开篇启新 / 短句：…」「一月：主题」「1月 主题」等写法都可以 */
  function parseMonthTexts(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
    const out = Array.from({ length: 12 }, () => ['', '']); let cover = '', cur = -1; const seen = new Set();
    const HEAD = /^(?:第?\s*(\d{1,2})\s*[.、．)）:：]?\s*)?(?:(十[一二]?|[一二三四五六七八九])\s*月|(\d{1,2})\s*月|(?:0?(\d{1,2})\s*)?\b(JAN|FEB|MAR|APR|MAY|JUNE?|JULY?|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*\b)/i;
    const LABEL = /^(短句|标语|文案|一句话|口号|slogan|副标题)\s*[：:]\s*/i, SKIP = /^(配图|关键词|图片|素材|备注|说明|画面|风格)\s*[：:]/;
    for (const raw of lines) {
      if (!raw) continue;
      const m = raw.match(HEAD);
      let mon = 0;
      if (m) mon = m[2] ? CN_NUM[m[2]] : m[3] ? +m[3] : m[5] ? EN_MON[m[5].toUpperCase().slice(0, m[5].toUpperCase().startsWith('SEPT') ? 4 : 3)] : 0;
      if (m && mon >= 1 && mon <= 12 && !(m[1] && +m[1] !== mon && !m[2] && !m[3] && !m[5])) {
        cur = mon - 1; seen.add(cur);
        // 去掉月份记号，剩下的就是主题
        let rest = raw.slice(m[0].length).replace(/^[\s｜|:：\-—·、.]+/, '');
        rest = rest.replace(/^(0?\d{1,2}\s*)?(JAN|FEB|MAR|APR|MAY|JUNE?|JULY?|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*\b/i, '').replace(/^[\s｜|:：\-—·、.]+/, '');
        rest = rest.replace(/^(主题|标题)\s*[：:]\s*/, '');
        if (rest) out[cur][0] = cleanText(rest, MT_MAX[0]);
        continue;
      }
      if (cur < 0) { const c = raw.match(/^(整体主线|主线|年度主题|全年主题|主题|封面)\s*[：:]\s*(.+)$/); if (c && !cover) cover = c[2].trim().slice(0, 30); continue; }
      if (SKIP.test(raw)) continue;
      const lb = raw.match(LABEL);
      if (lb) { out[cur][1] = cleanText(raw.slice(lb[0].length), MT_MAX[1]); continue; }
      const th = raw.match(/^(主题|标题)\s*[：:]\s*(.+)$/);
      if (th) { out[cur][0] = cleanText(th[2], MT_MAX[0]); continue; }
      if (!out[cur][1] && !/[：:]/.test(raw.slice(0, 6))) out[cur][1] = cleanText(raw, MT_MAX[1]);
    }
    return { months: out, cover, found: seen.size };
  }
  function monthTextsDialog() {
    const rows = state.monthTexts.map((m, i) => `<div class="mt-row"><b>${i + 1}月</b><input type="text" data-i="${i}" data-j="0" maxlength="8" placeholder="主题" value="${esc(m[0])}"><input type="text" data-i="${i}" data-j="1" maxlength="24" placeholder="一句话" value="${esc(m[1])}"></div>`).join('');
    modal('一次填好 12 个月', `<p>可以把客户给的文字整段粘贴进来，自动分到每个月；也可以直接在下面逐月填写。</p>
      <textarea id="mtPaste" rows="4" placeholder="例如：\n1. 一月｜01 JAN 开篇启新\n短句：启新岁，稳气源，开好新局\n2. 二月｜02 FEB 新春守责\n……"></textarea>
      <div class="mt-paste-acts"><button class="btn" type="button" id="mtParse">识别并填入</button><span class="hint" id="mtParseMsg"></span></div>
      <div class="mt-grid" id="mtGrid">${rows}</div>
      <p class="hint">主题最多 8 个字，一句话最多 24 个字；太长的一句话会自动分成两行。不填的月份不显示。</p>`,
      [['取消', 'ghost', closeModal], ['填好了', 'primary', () => {
        const mt = Array.from({ length: 12 }, () => ['', '']);
        $('mtGrid').querySelectorAll('input').forEach((el) => { mt[+el.dataset.i][+el.dataset.j] = cleanText(el.value, MT_MAX[+el.dataset.j]); });
        state.monthTexts = mt; closeModal(); onChange('monthTexts');
        const n = mt.filter((m) => m[0] || m[1]).length;
        toast(n ? `已填好 ${n} 个月的文字` : '已清空每月文字');
      }]]);
    $('mtParse').onclick = () => {
      const r = parseMonthTexts($('mtPaste').value);
      if (!r.found) { $('mtParseMsg').textContent = '没有认出月份。请确认每个月以「一月」「1月」或「JAN」开头。'; return; }
      $('mtGrid').querySelectorAll('input').forEach((el) => { const v = r.months[+el.dataset.i][+el.dataset.j]; if (v) el.value = v; });
      let msg = `认出 ${r.found} 个月，请检查一下再点「填好了」。`;
      if (r.cover && !state.headerText) { state.headerText = r.cover; onChange('headerText'); msg += `封面文字已填为「${r.cover}」。`; }
      $('mtParseMsg').textContent = msg;
    };
  }

  function syncQr() {
    const r = images.qr;
    $('qrPrev').hidden = !r; $('qrDel').hidden = !r; $('qrAddTxt').textContent = r ? '' : '二维码';
    $('qrAdd').classList.toggle('has', !!r);
    if (r) $('qrImg').src = r.previewUrl;
  }

  function syncLogo() {
    const r = images.logo;
    $('logoPrev').hidden = !r; $('logoDel').hidden = !r; $('logoSize').hidden = !r;
    $('logoAddTxt').textContent = r ? '' : '企业标志';
    $('logoAdd').classList.toggle('has', !!r); $('logoAdd').setAttribute('aria-label', r ? '更换企业标志' : '上传企业标志');
    if (r) $('logoImg').src = r.previewUrl;
  }

  /** 选多张照片：从当前页开始依次放入 */
  async function placeFiles(files) {
    const ok = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (!ok.length) { toast('请选择 JPG、PNG 或 WebP 照片'); return; }
    ok.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    const all = pages(); const ps = all.filter((p) => !p.back); // 双面台历的背面不放照片
    let i = Math.max(0, ps.findIndex((p) => all.indexOf(p) >= state.page)); if (i < 0) i = 0; let placed = 0;
    for (const f of ok) {
      if (i >= ps.length) break;
      try {
        const key = ps[i].key; const rec = await makeRecord(key, f, f.name); rec.origin = { kind: 'upload', type: f.type };
        if (images[key]) dropRecord(key);
        images[key] = rec; DB.put(rec); placed++; i++;
      } catch (err) { toast(`「${f.name}」${err.message}`); }
    }
    if (state.imgPos === 'none') { state.imgPos = RECOMMEND[state.paper][0]; save(); syncers.forEach((f) => f()); }
    const skipped = ok.length - placed;
    const i0 = i - placed;
    toast(placed > 1 ? `已放入 ${placed} 张照片：${ps[i0].label} 至 ${ps[Math.min(ps.length - 1, i0 + placed - 1)].label}${skipped ? `，另有 ${skipped} 张超出页数未使用` : ''}` : placed ? `已放入${ps[i0].label}` : '没有放入照片');
    renderAll();
  }
  const zoomOf = () => { const r = resolveImg(curPage().key); return r ? r.crop.zoom : 1; };
  function setZoom(z) {
    const r = resolveImg(curPage().key); if (!r) return;
    r.crop = { ...r.crop, zoom: Math.min(5, Math.max(1, z)) };
    updateImagesFor(r); $('zoom').value = r.crop.zoom; scheduleSaveImg(r); scheduleFilm();
  }
  let imgSaveTimer = 0;
  const scheduleSaveImg = (r) => { clearTimeout(imgSaveTimer); imgSaveTimer = setTimeout(() => DB.put(r), 300); };

  /* ================= 渲染 ================= */
  let queued = false;
  function onChange(key) {
    save();
    if (key === 'mode' || key === 'paper') state.page = Math.min(state.page, pages().length - 1);
    syncers.forEach((f) => f());
    if (!queued) { queued = true; Promise.resolve().then(() => { queued = false; renderAll(); }); }
  }
  let mainReport = null, pieceReports = []; const filmReports = [];
  /** 全年页有照片、节日行放不下时，才出现「照片大 / 节日全」两张小图让用户选；其他时候不出现 */
  function yearInfoFor(pg, r) {
    const el = $('yearInfo'); if (!el) return;
    let show = false;
    if (pg.kind === 'year' && state.imgPos !== 'none') {
      const full = state.yearInfo === 'full' ? r : L.renderPage({ ...state, yearInfo: 'full' }, pg, { image: resolveImg, logo: logoRec, qr: qrRec });
      show = full.report.yearPhotoTrim != null;
    }
    el.hidden = !show;
    // 全年页照片为节日让了位置：滑杆旁的数字显示这一页照片实际占多少，其他页照旧
    const trim = pg.kind === 'year' ? r.report.yearPhotoTrim : null;
    $('ratioOut').textContent = (trim != null ? Math.round(trim) : Math.round(Math.min(state.imgRatio, rmCache.val) * 100)) + '%';
  }
  function renderAll() { renderMain(); renderFilm(); updateInfo(); }
  function renderMain() {
    hidePop();
    const pg = curPage();
    const r = L.renderPage(state, pg, { preview: true, interactive: true, trimView: true, image: resolveImg, logo: logoRec, qr: qrRec, uid: 'main', ...creditCtx() });
    mainReport = r;
    yearInfoFor(pg, r);
    const div = document.createElement('div'); div.className = 'page'; div.innerHTML = r.svg;
    // 不随翻页的部件（台历底座、挂板、福牌挂历的上牌和下牌）：画在页面上方 / 下方，像实物一样分开
    const stack = document.createElement('div'); stack.className = 'stack'; stack.append(div);
    pieceReports = []; const P = L.PAPERS[state.paper];
    const defs = L.piecesFor(state);
    for (const d of defs) {
      const pr = L.renderPiece(state, d.id, { preview: true, trimView: true, logo: logoRec, qr: qrRec });
      pieceReports.push({ def: d, r: pr });
      const pd = document.createElement('div'); pd.className = 'piece ' + d.id; pd.innerHTML = pr.svg; pd.dataset.h = pr.size.th;
      if (d.pos === 'above') {
        stack.prepend(pd);
        if (d.id === 'board') { const coil = document.createElement('div'); coil.className = 'coil'; pd.after(coil); }
        if (d.id === 'fuTop') { const clip = document.createElement('div'); clip.className = 'clip'; pd.after(clip); }
      } else stack.append(pd);
    }
    if (defs.length) {
      // 画面上不放说明文字（会挡住编辑）：底座 / 挂板与内页之间留缝、加阴影，已经看得出是独立部件；说明在印前检查和「企业信息」里
      stack.classList.add('has-' + (P.fu ? 'fu' : defs[0].id));
    }
    $('canvas').replaceChildren(stack);
    fitMain();
    if (morphFrom) { const m = morphFrom; morphFrom = null; runMorph(m, stack); }
  }
  /* ================= 换尺寸的转场：纸张变形 =================
   * 一块纸色的底卡从旧尺寸平滑地变成新尺寸；旧台历跟着它走、淡出，新台历从旧的位置长出来、淡入。
   * 只有一种速度、一条缓动曲线，没有回弹、没有模糊；系统开了「减少动态效果」就直接换。 */
  let morphFrom = null, morphLayer = null;
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function captureMorph() {
    if (reduceMotion() || view > 1) return;
    const old = $('canvas').querySelector('.stack'); if (!old) return;
    const r = old.getBoundingClientRect(); if (!r.width) return;
    morphFrom = { el: old, rect: r };
  }
  /** 旧台历和新台历同时在页面上：把旧的里面的 id 改名，免得裁切路径互相串 */
  function renameIds(root, p) {
    const map = {};
    root.querySelectorAll('[id]').forEach((e) => { map[e.id] = p + e.id; e.id = p + e.id; });
    root.querySelectorAll('*').forEach((e) => {
      for (const at of ['clip-path', 'mask', 'filter', 'fill', 'href', 'xlink:href']) {
        const v = e.getAttribute(at); if (!v || !v.includes('#')) continue;
        const nv = v.replace(/url\(#([^)]+)\)/g, (m0, id) => (map[id] ? `url(#${map[id]})` : m0)).replace(/^#(.+)$/, (m0, id) => (map[id] ? '#' + map[id] : m0));
        if (nv !== v) e.setAttribute(at, nv);
      }
    });
  }
  function runMorph(m, neu) {
    const wrap = $('canvas').closest('.canvas-wrap');
    if (morphLayer) { morphLayer.forEach((l) => l.remove()); morphLayer = null; }
    const W = wrap.getBoundingClientRect(), a = m.rect, b = neu.getBoundingClientRect();
    if (!b.width || !a.width) return;
    /* 三拍，一气呵成（约 0.8 秒），任何时刻画面上只有一本台历，不会两本叠在一起发糊：
     *   1. 退场：旧台历轻轻淡出（0.16 秒）；
     *   2. 换纸：纸张从旧尺寸平稳地变成新尺寸（先慢后快再慢）；
     *   3. 印上：新内容像印刷一样，从上往下一道柔和的边缘扫过，显现出来。 */
    const EASE = 'cubic-bezier(.65,0,.35,1)';
    const box = (r) => ({ left: (r.left - W.left) + 'px', top: (r.top - W.top) + 'px', width: r.width + 'px', height: r.height + 'px' });
    // 纸卡在台历下面（底层），旧台历在上面（顶层，很快淡出）
    const under = document.createElement('div'); under.className = 'morph-layer under';
    const layer = document.createElement('div'); layer.className = 'morph-layer'; morphLayer = [under, layer];
    const card = document.createElement('div'); card.className = 'morph-card'; Object.assign(card.style, box(a));
    const old = m.el; renameIds(old, 'mo' + Date.now().toString(36) + '-');
    Object.assign(old.style, box(a), { position: 'absolute', margin: '0', transformOrigin: '50% 50%' });
    under.append(card); layer.append(old); wrap.prepend(under); wrap.append(layer);
    old.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.985)' }], { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    card.animate([box(a), box(b)], { duration: 460, delay: 90, easing: EASE, fill: 'both' });
    card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 820, easing: 'ease-out', fill: 'forwards' });
    // 新内容：用渐变遮罩从上往下扫出来（遮罩高 3 倍：上 1/3 不透明、中 1/3 渐变、下 1/3 透明）
    const MASK = 'linear-gradient(to bottom, #000 0%, #000 33.3%, transparent 66.6%, transparent 100%)';
    Object.assign(neu.style, { webkitMaskImage: MASK, maskImage: MASK, webkitMaskSize: '100% 300%', maskSize: '100% 300%', webkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' });
    const an = neu.animate([{ webkitMaskPosition: '0 100%', maskPosition: '0 100%' }, { webkitMaskPosition: '0 0%', maskPosition: '0 0%' }], { duration: 520, delay: 420, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'backwards' });
    const clearMask = () => { for (const k of ['webkitMaskImage', 'maskImage', 'webkitMaskSize', 'maskSize', 'webkitMaskRepeat', 'maskRepeat']) neu.style[k] = ''; };
    an.addEventListener('finish', clearMask); an.addEventListener('cancel', clearMask);
    const done = morphLayer;
    an.onfinish = an.oncancel = () => { setTimeout(() => { if (morphLayer === done) { done.forEach((l) => l.remove()); morphLayer = null; } }, 60); };
  }
  function fitMain() {
    const cv = $('canvas'); const page = cv.querySelector('.page'); if (!page || !mainReport) return;
    const { tw, th } = mainReport.size; const cs = getComputedStyle(cv);
    const ph = pieceReports.reduce((a, p) => a + p.r.size.th, 0), tot = th + ph;
    const extra = pieceReports.length ? 4 + (cv.querySelector('.coil') ? 14 : 0) + (cv.querySelector('.clip') ? 8 : 0) + (cv.querySelector('.piece.base') ? 12 : 0) : 0; // 说明文字、缝隙、线圈占的像素
    const aw = cv.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const mobile = window.innerWidth <= 900;
    // 手机：画布高度随页面比例收放，不留大片空白
    const ah = mobile ? Math.min(window.innerHeight * 0.66, aw * tot / tw + extra) : cv.clientHeight - padV;
    const w0 = Math.max(120, Math.min(aw, (ah - extra) * tw / tot));
    cv.style.height = mobile ? Math.ceil(w0 * tot / tw + extra + padV) + 'px' : '';
    const w = w0 * view; // 放大查看：只放大显示，台历本身不变
    page.style.width = w + 'px'; page.style.height = (w * th / tw) + 'px';
    cv.querySelectorAll('.piece').forEach((pc) => { pc.style.width = w + 'px'; pc.style.height = (w * +pc.dataset.h / tw) + 'px'; });
    cv.classList.toggle('zoomed', view > 1);
  }

  /* ================= 画布缩放（查看细节） ================= */
  const VMAX = 6; let view = 1; let vAnchor = null;
  /** 缩放到 z 倍（1 = 整页），(cx, cy) 处的内容保持在原位不动 */
  function setView(z, cx, cy) {
    z = Math.min(VMAX, Math.max(1, z)); if (z < 1.03) z = 1;
    const cv = $('canvas'); const page = cv.querySelector('.page');
    if (!page) { view = z; syncViewZoom(); return; }
    const cr = cv.getBoundingClientRect();
    if (cx == null) { cx = cr.left + cr.width / 2; cy = cr.top + cr.height / 2; }
    // 同一次捏合 / 滚动手势里锚点固定：页面还没超出画布时无法滚动，等超出后再把锚点拉回指针处
    const r = page.getBoundingClientRect(); const t = performance.now();
    if (!(vAnchor && t - vAnchor.t < 300 && Math.abs(vAnchor.cx - cx) < 4 && Math.abs(vAnchor.cy - cy) < 4)) vAnchor = { fx: (cx - r.left) / r.width, fy: (cy - r.top) / r.height, cx, cy };
    vAnchor.t = t; const { fx, fy } = vAnchor;
    view = z; fitMain(); hidePop();
    const r2 = page.getBoundingClientRect();
    cv.scrollLeft += r2.left + fx * r2.width - cx; cv.scrollTop += r2.top + fy * r2.height - cy;
    syncViewZoom();
  }
  const VSTEPS = [1, 1.5, 2, 3, 4, 6];
  const stepView = (dir) => setView(dir > 0 ? (VSTEPS.find((v) => v > view + 0.01) || VMAX) : ([...VSTEPS].reverse().find((v) => v < view - 0.01) || 1));
  let vzTimer = 0;
  function syncViewZoom() {
    // 缩放按钮平时隐藏：鼠标移到画面上、或刚缩放过才出现；放大着的时候一直留着（方便回到整页）
    const wrap = $('vzVal').closest('.canvas-wrap');
    if (wrap) { wrap.classList.add('vz-live'); clearTimeout(vzTimer); vzTimer = setTimeout(() => wrap.classList.remove('vz-live'), 1600); wrap.classList.toggle('vz-zoomed', view > 1); }
    $('vzVal').textContent = Math.round(view * 100) + '%';
    $('vzVal').title = view === 1 ? '当前为 100%（整页）' : '点一下回到 100%';
    $('vzOut').disabled = view <= 1; $('vzIn').disabled = view >= VMAX;
  }
  function bindViewZoom() {
    const cv = $('canvas');
    $('vzIn').addEventListener('click', () => stepView(1));
    $('vzOut').addEventListener('click', () => stepView(-1));
    $('vzVal').addEventListener('click', () => setView(1));
    // 触控板捏合 / Ctrl（⌘）+ 滚轮：以指针处为中心缩放
    // 捏合落在照片上（页面没放大时）：缩放照片本身，不缩放页面
    const onPhoto = (t) => view <= 1 && t && t.closest && t.closest('.img-hit');
    cv.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const hit = onPhoto(e.target);
      if (hit) return zoomPhoto(hit, (z) => z * Math.exp(-e.deltaY * 0.01));
      setView(view * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, { passive: false });
    // Safari 触控板捏合
    let g0 = 1, gHit = null, gz = 1;
    cv.addEventListener('gesturestart', (e) => {
      e.preventDefault(); g0 = view; gHit = onPhoto(e.target) || null;
      const rec = gHit && resolveImg(gHit.dataset.imgkey); gz = rec ? rec.crop.zoom : 1; if (!rec) gHit = null;
    });
    cv.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (gHit) return zoomPhoto(gHit, () => gz * e.scale);
      setView(g0 * e.scale, e.clientX, e.clientY);
    });
    // 手机：双指捏合（不在照片上时；在照片上是缩放照片）
    let tp = null;
    const mid = (a, b) => [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
    cv.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 2) { tp = null; return; }
      const [a, b] = e.touches;
      if ([a, b].some((t) => t.target.closest && t.target.closest('.img-hit'))) { tp = null; return; }
      tp = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: view };
    }, { passive: true });
    cv.addEventListener('touchmove', (e) => {
      if (!tp || e.touches.length < 2) return;
      e.preventDefault();
      const [a, b] = e.touches;
      setView(tp.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / Math.max(1, tp.d), ...mid(a, b));
    }, { passive: false });
    cv.addEventListener('touchend', (e) => { if (e.touches.length < 2) tp = null; }, { passive: true });
    syncViewZoom();
  }
  window.addEventListener('resize', () => requestAnimationFrame(fitMain));
  // 画布大小一变（收起/展开左侧、窗口缩放）就重新排版
  if (window.ResizeObserver) { let ro = 0; new ResizeObserver(() => { cancelAnimationFrame(ro); ro = requestAnimationFrame(fitMain); }).observe($('canvas')); }

  /* ================= 左侧设置：竖栏 + 抽屉 =================
   * 竖栏上点哪一项，抽屉里就只显示哪一项（不再是一长串表单）；再点一次当前项收起，画面变大。
   * 电脑：竖栏在左，抽屉在竖栏右侧；手机：竖栏变成底部标签栏，抽屉从底部升起。快捷键 \ 收起 / 展开。 */
  const FOLD_KEY = 'rili.panelFolded', TAB_KEY = 'rili.tab';
  const mobileUI = () => window.innerWidth <= 900;
  let curTab = 'size';
  function setFold(on, save = true) {
    document.body.classList.toggle('folded', on);
    $('panel').inert = on;
    $('rail').querySelectorAll('button').forEach((b) => { const open = !on && b.dataset.tab === curTab; b.setAttribute('aria-expanded', String(open)); b.title = open ? '收起设置' : ''; });
    if (save && !mobileUI()) try { localStorage.setItem(FOLD_KEY, on ? '1' : ''); } catch (e) { /* ignore */ }
  }
  function openTab(tab, fold) {
    curTab = tab;
    document.querySelectorAll('#panel .step').forEach((s) => { s.hidden = s.dataset.tab !== tab; });
    $('rail').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('panel').scrollTop = 0;
    try { localStorage.setItem(TAB_KEY, tab); } catch (e) { /* ignore */ }
    setFold(fold === undefined ? false : fold);
    // 手机：抽屉升起时把画面滚到顶部，台历留在抽屉上方看得见
    if (mobileUI() && !document.body.classList.contains('folded') && !document.body.classList.contains('boot'))
      requestAnimationFrame(() => window.scrollTo({ top: $('canvas').closest('.stage').getBoundingClientRect().top + window.scrollY, behavior: 'smooth' }));
  }
  $('rail').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]'); if (!b) return;
    if (b.dataset.tab === curTab && !document.body.classList.contains('folded')) setFold(true);
    else openTab(b.dataset.tab);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '\\' || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input, select, textarea, [contenteditable]'))) return;
    if (document.body.classList.contains('guest') || !$('viewer').hidden) return;
    setFold(!document.body.classList.contains('folded'));
  });
  // 手机：点画面上方空白处收起抽屉
  $('canvas').addEventListener('click', (e) => { if (mobileUI() && !document.body.classList.contains('folded') && e.target === $('canvas')) setFold(true); });
  {
    let t0 = 'size', f0 = false;
    try { t0 = localStorage.getItem(TAB_KEY) || 'size'; f0 = !!localStorage.getItem(FOLD_KEY); } catch (e) { /* ignore */ }
    if (!document.querySelector(`#panel .step[data-tab="${t0}"]`)) t0 = 'size';
    document.body.classList.add('boot'); // 打开网页时不播放抽屉动画
    openTab(t0, mobileUI() ? true : f0);
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('boot')));
  }
  let wasMobile = mobileUI();
  window.addEventListener('resize', () => { const m = mobileUI(); if (m !== wasMobile) { wasMobile = m; setFold(m, false); } });
  // 电脑：每组标题右端一个简洁的「«」收起按钮（常规做法）；收起后点竖栏任一项展开
  document.querySelectorAll('#panel .step > h2').forEach((h) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'panel-fold'; b.title = '收起'; b.setAttribute('aria-label', '收起设置');
    b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10.5 5.5L6 10l4.5 4.5M15 5.5L10.5 10l4.5 4.5"/></svg>';
    b.addEventListener('click', () => setFold(true)); h.append(b);
  });
  // 手机：按住抽屉顶部（小横条、标题一带）往下拖就收起；拖不到三分之一会弹回去
  {
    const pnl = $('panel'); let dr = null;
    pnl.addEventListener('touchstart', (e) => {
      if (!mobileUI() || document.body.classList.contains('folded') || e.touches.length !== 1) return;
      const y = e.touches[0].clientY, top = pnl.getBoundingClientRect().top;
      if (y - top > 64 && pnl.scrollTop > 0) return;     // 内容区：滚到最顶时也能往下拖
      if (y - top > 64 && e.target.closest('input, select, textarea, button, label, summary, .size, .layouts, .seg, .swatches, .strip-colors')) return;
      dr = { y0: y, t0: performance.now(), dy: 0, h: pnl.offsetHeight };
    }, { passive: true });
    pnl.addEventListener('touchmove', (e) => {
      if (!dr) return;
      dr.dy = Math.max(0, e.touches[0].clientY - dr.y0);
      if (dr.dy > 4) { e.preventDefault(); pnl.style.transition = 'none'; pnl.style.transform = `translateY(${dr.dy}px)`; }
    }, { passive: false });
    const end = () => {
      if (!dr) return;
      const v = dr.dy / Math.max(1, performance.now() - dr.t0); // 像素 / 毫秒
      const close = dr.dy > dr.h * 0.33 || (v > 0.6 && dr.dy > 30);
      pnl.style.transition = ''; pnl.style.transform = '';
      if (close) setFold(true);
      dr = null;
    };
    pnl.addEventListener('touchend', end); pnl.addEventListener('touchcancel', end);
  }
  /** 文字页里的折叠项：一次只展开一项；收着时右边显示当前状态 */
  document.querySelectorAll('#panel .fold-row').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) document.querySelectorAll('#panel .fold-row').forEach((o) => { if (o !== d) o.open = false; });
  }));
  let filmTimer = 0;
  const scheduleFilm = () => { clearTimeout(filmTimer); filmTimer = setTimeout(renderFilm, 160); };
  function renderFilm() {
    const film = $('film'); const ps = pages();
    const st = { ...state, guides: false };
    const frag = document.createDocumentFragment(); filmReports.length = 0;
    ps.forEach((pg, i) => {
      const r = L.renderPage(st, pg, { preview: true, trimView: true, image: resolveImg, logo: logoRec, qr: qrRec, uid: 'f' + i, ...creditCtx() });
      filmReports.push({ pg, r });
      const b = document.createElement('button'); b.type = 'button'; b.className = 'thumb' + (i === state.page ? ' on' : ''); b.dataset.i = i;
      const h = 50, w = Math.round(h * r.size.tw / r.size.th);
      const missing = state.imgPos !== 'none' && !pg.back && !resolveImg(pg.key);
      b.innerHTML = `<div class="tp" style="width:${w}px;height:${h}px">${r.svg}</div><span>${pg.label}${missing ? '<i class="dot" title="还没有照片"></i>' : ''}</span>`;
      frag.appendChild(b);
    });
    film.replaceChildren(frag);
    film.hidden = ps.length < 2;
    updatePreflight();
  }
  function markFilm() { [...$('film').children].forEach((t, i) => t.classList.toggle('on', i === state.page)); }

  function updateInfo() {
    const ps = pages(); const pg = curPage(); const P = L.PAPERS[state.paper];
    const nm = syncUid ? curName() : null; // 有名字时显示作品名，一眼知道在改哪一份
    $('stageTitle').innerHTML = `<b><span class="t-y">${nm ? esc(nm) : `${state.year} 年${state.mode === 'set' ? (P.kind === 'desk' ? '台历' : '挂历') : '年历'}`} · </span>${pg.label}</b><small>${P.name} ${state.mode === 'set' && (P.kind === 'desk' || P.fu) ? '内页 ' : ''}${P.w}×${P.h} 毫米</small>`;
    $('prev').disabled = state.page <= 0; $('next').disabled = state.page >= ps.length - 1;
    $('imgControls').style.display = state.imgPos === 'none' ? 'none' : '';
    const rec = resolveImg(pg.key);
    $('zoom').value = rec ? rec.crop.zoom : 1;
    ['zoom', 'zoomIn', 'zoomOut', 'zoomReset'].forEach((id) => { $(id).disabled = !rec; });
    $('photoHint').textContent = ''; // 点「放照片」本来就能多选，不再写说明
    $('photoTools').classList.toggle('off', !rec);
  }

  /** 印前检查：汇总全部页面 */
  function updatePreflight() {
    const items = []; const P = L.PAPERS[state.paper];
    items.push(['ok', `${state.mode === 'set' ? sizeShort(P) : `成品 ${P.w}×${P.h} 毫米`}，出血 3 毫米`]);
    items.push(['ok', '文字已避开装订孔与裁切边']);
    const viol = filmReports.some(({ r }) => r.report.violations.length);
    items.push([viol ? 'warn' : 'ok', viol ? '有文字超出版面，请减小照片' : `字号达到「${filmReports[0] ? filmReports[0].r.report.sizes.tier : ''}」印刷标准`]);
    if (state.imgPos !== 'none') {
      const missing = filmReports.filter(({ pg }) => !pg.back && !resolveImg(pg.key)).map(({ pg }) => pg.label);
      if (missing.length) items.push(['warn', missing.length === filmReports.filter(({ pg }) => !pg.back).length ? '还没有放照片' : `${missing.slice(0, 4).join('、')}${missing.length > 4 ? ` 等 ${missing.length} 页` : ''}还没有照片`]);
      const low = filmReports.filter(({ pg, r }) => resolveImg(pg.key) && r.report.imageDpi && r.report.imageDpi < 220);
      if (low.length) items.push(['warn', `${low.slice(0, 3).map(({ pg }) => pg.label).join('、')}的照片偏小，印出来可能发虚，建议换更清晰的原图`]);
      else if (filmReports.some(({ pg }) => resolveImg(pg.key))) items.push(['ok', '照片清晰度足够印刷']);
      const hidden = filmReports.filter(({ r }) => r.report.imageHidden);
      const mtHidden = hidden.filter(({ pg }) => pg.kind === 'month' && (state.monthTexts[pg.month - 1] || []).some((x) => x));
      if (mtHidden.length) items.push(['warn', `${mtHidden.slice(0, 3).map(({ pg }) => pg.label).join('、')}的文字较长，放不下照片，已隐藏照片；请缩短文字或把文字大小调回 100%`]);
      else if (hidden.length) items.push(['warn', `这个尺寸放不下照片和日历，已隐藏照片，建议把照片放到左侧或右侧`]);
    }
    if (logoRec()) {
      const lo = filmReports.map(({ r }) => r.report.logo).filter(Boolean);
      const minDpi = lo.length ? Math.min(...lo.map((g) => g.dpi)) : 0;
      if (minDpi && minDpi < 220) items.push(['warn', '标志图片偏小，印出来可能发虚，建议换一张更大的']);
      else if (lo.length) items.push(['ok', '每一页都已放上标志']);
      if (filmReports.some(({ r }) => r.report.logoDropped)) items.push(['warn', '封面放不下标志，已省略；可以把照片调小一点']);
    }
    { const fb = filmReports.filter(({ r }) => r.report.titleFallback).map(({ pg }) => pg.label);
      if (state.titlePos === 'left' && fb.length) items.push(['warn', `${fb.length === filmReports.filter(({ pg }) => pg.kind === 'month' && !pg.pair).length ? '这个尺寸' : fb.slice(0, 3).join('、') + (fb.length > 3 ? ` 等 ${fb.length} 页` : '')}左边放不下月份标题，已改回标题在上方（字号不能再小）；把照片放到上面或下面就能放左边`]); }
    if (filmReports.some(({ r }) => r.report.footCut)) items.push(['warn', '落款文字太长，一行放不下已截断；请缩短一点']);
    if (filmReports.some(({ r }) => r.report.headerDropped)) items.push(['warn', '这个尺寸放不下页眉文字，已省略；可换大一点的尺寸或缩短文字']);
    if (state.duplex && L.PAPERS[state.paper].kind === 'desk' && state.mode === 'set') items.push(['ok', '双面台历：13 张 26 页，正面照片月历，背面大格子记事月历，最后一张背面是全年一览']);
    if (pages().some((p) => p.pair)) items.push(['ok', '7P 挂历：封面 + 6 张，每张两个月']);
    if (isPro() && state.credit.mode !== 'ubai') items.push(['ok', state.credit.mode === 'own' && state.credit.text.trim() ? `署名：${state.credit.text.trim()}（会员）` : '不印出品署名（会员）']);
    if (state.strip.on || L.PAPERS[state.paper].fu) {
      const P = L.PAPERS[state.paper];
      const prs = pieceReports.length ? pieceReports : L.piecesFor(state).map((d) => ({ def: d, r: L.renderPiece(state, d.id, { logo: logoRec, qr: qrRec }) }));
      if (P.fu) items.push(['ok', '福牌挂历：只印 12 张内页，福牌用印厂现成款，画面上的福牌只是示意']);
      for (const { def, r } of prs) {
        const rp = r.report;
        if (state.strip.on && (def.id === 'base' || def.id === 'board' || def.id === 'fuBottom')) items.push(['ok', `企业信息印在${def.id === 'base' ? '台历底座' : def.id === 'board' ? '挂历挂板' : '下牌广告位'}上，内页保持干净`]);
        if (rp.stripNameLong) items.push(['warn', `公司名称太长，${def.name}上只能缩成小字；请改用简称（最多 ${L.STRIP_MAX.name} 字）`]);
        else if (rp.stripDropped) items.push(['warn', `${def.name}放不下${rp.stripDropped.join('和')}，已省略（版面要留白才好看）；可以缩短文字`]);
        if (rp.qr) items.push([rp.qr.w < 15 ? 'warn' : 'ok', `二维码约 ${Math.round(rp.qr.w)} 毫米${rp.qr.w < 15 ? '，偏小，扫码可能不灵' : '，扫码清楚'}`]);
      }
      if (state.strip.on && !state.strip.name && !state.strip.phone) items.push(['warn', '企业信息还没填公司名称和电话']);
    }
    const arr = C.arrangement(state.year);
    if (arr.status !== 'published') items.push(['', `${state.year} 年放假安排尚未公布，只标注法定节日`]);
    items.push(['tip', '点日历上任意一天，查看农历和放假安排']);
    // 平时只显示一个小徽章；点开才看完整清单（浮在预览上方，不挤占画面）
    const warns = items.filter(([c]) => c === 'warn').length;
    const ORDER = { warn: 0, ok: 1, '': 2, tip: 3 }; // 需要注意的排最前
    $('preflight').innerHTML = `<button type="button" class="pf-chip ${warns ? 'warn' : 'ok'}" aria-expanded="${pfOpen}" title="${warns ? `印前检查：${warns} 项需要注意` : '印前检查通过'}" aria-label="${warns ? `印前检查：${warns} 项需要注意` : '印前检查通过'}">${warns ? `<b>${warns}</b>` : ''}</button>
      <div class="pf-card"${pfOpen ? '' : ' hidden'}>${[...items].sort((a, b) => ORDER[a[0]] - ORDER[b[0]]).map(([c, t]) => `<span class="${c}">${t}</span>`).join('')}</div>`;
  }

  // 印前检查：点徽章展开 / 收起，点别处或 Esc 收起
  let pfOpen = false;
  const setPf = (on) => { pfOpen = on; const c = $('preflight').querySelector('.pf-card'), b = $('preflight').querySelector('.pf-chip'); if (c) c.hidden = !on; if (b) b.setAttribute('aria-expanded', String(on)); };
  $('preflight').addEventListener('click', (e) => { if (e.target.closest('.pf-chip')) setPf(!pfOpen); });
  document.addEventListener('pointerdown', (e) => { if (pfOpen && !e.target.closest('#preflight')) setPf(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pfOpen) setPf(false); });

  /* ================= 照片拖动 / 缩放 ================= */
  /** 缩放页面上的一张照片（滚轮、触控板捏合共用）：f 由当前倍数算出新倍数，限制在 1–5 倍 */
  function zoomPhoto(hit, f) {
    const rec = resolveImg(hit.dataset.imgkey); if (!rec) return;
    rec.crop = { ...rec.crop, zoom: Math.min(5, Math.max(1, f(rec.crop.zoom))) };
    const p = L.placeImage(frameOf(hit), rec, rec.crop); rec.crop = { zoom: p.zoom, cx: p.cx, cy: p.cy };
    updateImagesFor(rec); $('zoom').value = rec.crop.zoom; scheduleSaveImg(rec); scheduleFilm();
  }
  function frameOf(hit) { const [x, y, w, h] = hit.dataset.frame.split(',').map(Number); return { x, y, w, h }; }
  function updateImagesFor(rec) {
    document.querySelectorAll('#canvas svg, #film svg').forEach((svg) => {
      svg.querySelectorAll('image[data-img]').forEach((im) => {
        const k = im.dataset.img; if (resolveImg(k) !== rec) return;
        const hit = svg.querySelector(`.img-hit[data-imgkey="${k}"]`) || $('canvas').querySelector(`.img-hit[data-imgkey="${k}"]`); if (!hit) return;
        const p = L.placeImage(frameOf(hit), rec, rec.crop);
        im.setAttribute('x', p.x); im.setAttribute('y', p.y); im.setAttribute('width', p.w); im.setAttribute('height', p.h);
      });
    });
  }
  const pointers = new Map(); let drag = null;
  function bindCanvas() {
    const cv = $('canvas');
    cv.addEventListener('pointerdown', (e) => {
      if (e.isPrimary) { pointers.clear(); drag = null; }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const hit = e.target.closest('.img-hit'); const day = e.target.closest('.day-hit');
      if (hit) {
        const key = hit.dataset.imgkey; const rec = resolveImg(key);
        const m = hit.ownerSVGElement.getScreenCTM(); const frame = frameOf(hit);
        if (!drag || drag.rec !== rec) drag = { key, rec, frame, scale: m ? m.a : 1, sx: e.clientX, sy: e.clientY, moved: false, start: rec ? L.placeImage(frame, rec, rec.crop) : null, pinch: null };
        if (rec && pointers.size === 2) { const [a, b] = [...pointers.values()]; drag.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: rec.crop.zoom }; }
        try { hit.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
        e.preventDefault();
      } else if (day) drag = { day: day.dataset.ymd, sx: e.clientX, sy: e.clientY, moved: false };
    });
    cv.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) drag.moved = true;
      if (!drag.rec) return;
      const rec = drag.rec;
      if (drag.pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        rec.crop = { ...rec.crop, zoom: Math.min(5, Math.max(1, drag.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, drag.pinch.d))) };
      } else if (!drag.pinch) {
        const dx = (e.clientX - drag.sx) / drag.scale, dy = (e.clientY - drag.sy) / drag.scale; const st = drag.start;
        const p = L.placeImage(drag.frame, rec, { zoom: rec.crop.zoom, cx: st.cx - dx / st.w, cy: st.cy - dy / st.h });
        rec.crop = { zoom: p.zoom, cx: p.cx, cy: p.cy };
      }
      updateImagesFor(rec);
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (!drag) return;
      if (pointers.size > 0 && drag.rec) { drag.pinch = null; const p = [...pointers.values()][0]; drag.sx = p.x; drag.sy = p.y; drag.start = L.placeImage(drag.frame, drag.rec, drag.rec.crop); return; }
      const d = drag; drag = null;
      if (d.rec) { const p = L.placeImage(d.frame, d.rec, d.rec.crop); d.rec.crop = { zoom: p.zoom, cx: p.cx, cy: p.cy }; DB.put(d.rec); $('zoom').value = d.rec.crop.zoom; if (d.moved) scheduleFilm(); }
      else if (d.key !== undefined && !d.moved && e.type === 'pointerup') $('file').click();
      else if (d.day && !d.moved && e.type === 'pointerup') showPop(d.day, e.clientX, e.clientY);
    };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => {
      const hit = e.target.closest('.img-hit'); if (!hit || view > 1 || !resolveImg(hit.dataset.imgkey)) return;
      e.preventDefault();
      zoomPhoto(hit, (z) => z * Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    // 拖入照片
    let dc = 0;
    cv.addEventListener('dragenter', (e) => { e.preventDefault(); dc++; cv.classList.add('dragover'); });
    cv.addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; cv.classList.remove('dragover'); } });
    cv.addEventListener('dragover', (e) => e.preventDefault());
    cv.addEventListener('drop', (e) => { e.preventDefault(); dc = 0; cv.classList.remove('dragover'); const fs = [...e.dataTransfer.files]; if (fs.length) placeFiles(fs); });
    // 手机左右滑动翻页（不在照片上时）
    let sw = null;
    cv.addEventListener('touchstart', (e) => { sw = e.target.closest('.img-hit') || e.touches.length > 1 ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
    cv.addEventListener('touchend', (e) => { if (!sw || view > 1) { sw = null; return; } const t = e.changedTouches[0]; const dx = t.clientX - sw.x, dy = t.clientY - sw.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) goPage(state.page + (dx < 0 ? 1 : -1)); sw = null; }, { passive: true });
  }

  /* ================= 日期详情 ================= */
  function dayDetailHtml(ymdStr) {
    const [y, m, d] = ymdStr.split('-').map(Number);
    if (y < C.YEAR_MIN || y > C.YEAR_MAX) return '<p class="hint">支持 2027–2032 年。</p>';
    const info = C.dayInfo(y, m, d); const l = info.lunar;
    // 精简：节日、节气、放假 / 调休都做成小标签放一行，不重复写同一个节日
    const tags = info.events.map((e) => `<span class="tag${e.type === 'term' || e.type === 'solstice' ? ' term' : e.type === 'memorial' || e.type === 'tradMinor' ? ' minor' : ''}">${e.name}</span>`);
    const arr = C.arrangement(y); const pub = arr.status === 'published';
    if (pub && info.rest === 'off') tags.push('<span class="tag rest">放假</span>');
    if (pub && info.rest === 'work') tags.push('<span class="tag work">调休上班</span>');
    return `<h3>${y}年${m}月${d}日　${info.weekdayName}</h3>
      <p class="lk">农历 ${l.ganzhi}年${l.monthName}${l.dayName}</p>
      ${tags.length ? `<p class="lk-tags">${tags.join('')}</p>` : ''}
      ${pub && info.rest ? `<div class="src">依据 ${arr.doc}</div>` : ''}`;
  }
  function showPop(ymdStr, x, y) {
    const pop = $('pop'); pop.innerHTML = dayDetailHtml(ymdStr); pop.hidden = false;
    const r = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(window.innerWidth - r.width - 8, x + 12)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - r.height - 8, y + 12)) + 'px';
  }
  function hidePop() { $('pop').hidden = true; }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#pop') && !e.target.closest('.day-hit')) hidePop(); });

  /* ================= 云端保存：台历跟着账号走 =================
   * 设计数据与用户自己的照片存在 /rili/api/（只有本人能读写）；模板配图不上传，换设备时按参数重画或从网站重新取。
   * 本机副本只是缓存：sync = { uid: 本机缓存属于哪个账号, pid: 正在编辑哪份作品, version: 最后一次同步的云端版本, dirty: 有没有还没保存的改动 }
   * 一个账号可以存多份作品（「我的作品」）；本机只缓存正在编辑的那一份。
   */
  const API = '/rili/api/', SYNC_KEY = 'rili.sync';
  let sync = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || 'null') || {}; } catch (e) { return {}; } })();
  let syncUid = null, pulling = false, pushing = false, pushAgain = false, pushTimer = 0, retryTimer = 0, gone = false;
  const pq = (path = 'project') => sync.pid ? `${path}?id=${sync.pid}` : path; // 正在编辑的那份作品
  const saveSync = () => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (e) { /* ignore */ } };
  function onLocalChange() {
    if (pulling) return;
    // 未登录时：只记下「这台设备上有改动」，登录后再与账号对齐
    if (!syncUid) { if (!sync.uid && !document.body.classList.contains('guest')) { sync.dirty = true; sync.at = Date.now(); saveSync(); } return; }
    sync.dirty = true; sync.at = Date.now(); saveSync(); setSyncState('pending');
    clearTimeout(pushTimer); pushTimer = setTimeout(push, 1500);
  }
  async function api(method, path, body, ctype) {
    const o = { method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (body !== undefined) { if (body instanceof Blob) { o.body = body; o.headers['Content-Type'] = ctype; } else { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); } }
    const r = await fetch(API + path, o); let j = null; try { j = await r.json(); } catch (e) { /* ignore */ }
    return { status: r.status, json: j };
  }
  let syncText = '', saveTipShown = '';
  function setSyncState(s, detail) {
    const el = $('syncState'); if (!el) return;
    const map = { saved: ['已保存到账号', 'ok'], pending: ['有改动，稍后自动保存', ''], saving: [detail || '正在保存到账号…', 'busy'], offline: ['网络断开，恢复后自动保存', 'warn'], error: [detail || '保存失败，稍后自动重试', 'warn'], '': ['', ''] };
    const [t, c] = map[s] || map['']; syncText = t;
    // 一切正常时不说话：「已保存」「稍后保存」「正在保存」都不显示；只在断网、保存失败、上传照片 / 载入台历（要等一会儿）时出现
    const speak = s === 'offline' || s === 'error' || (s === 'saving' && !!detail);
    el.textContent = t; el.className = 'sync ' + c; el.hidden = !t || !syncUid || !speak;
    if (!syncUid && !loggedIn() && !document.body.classList.contains('guest')) { el.textContent = '未登录 · 只存在这台设备'; el.className = 'sync local'; el.hidden = false; }
    const dc = $('dChip'); if (dc) dc.innerHTML = syncBadge();
  }
  async function sha256(blob) {
    const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
  }
  async function payload() {
    const imgs = {};
    for (const [k, r] of Object.entries(images)) {
      let o = r.origin;
      if (!o) o = r.origin = { kind: 'upload', type: /^image\/(jpeg|png|webp)$/.test(r.blob.type) ? r.blob.type : 'image/jpeg' };
      if (o.kind === 'upload' && !o.hash) { o.hash = await sha256(r.blob); DB.put(r, true); }
      imgs[k] = { ...o, w: r.w, h: r.h, name: r.name || '', crop: r.crop };
    }
    const out = { state: { ...state }, images: imgs };
    const th = await thumbIfDue(); if (th) out.thumb = th;
    return out;
  }
  /** 作品缩略图（封面，长边 360 像素）：内容变了才重画，随保存一起存进云端，「我的作品」里显示 */
  let thumbSig = '';
  async function thumbIfDue() {
    const pg = pages()[0], rec = resolveImg(pg.key);
    const key = sig() + '|' + (rec ? rec.url + JSON.stringify(rec.crop) : '');
    if (key === thumbSig) return null;
    try {
      const url = await coverThumb(state, rec, rec ? await smallUrl(rec.previewUrl) : null);
      if (url) thumbSig = key;
      return url;
    } catch (e) { return null; }
  }
  /** 图片缩成长边 520 像素的 data URL（只给缩略图用） */
  async function smallUrl(src) {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const k = Math.min(1, 520 / Math.max(im.naturalWidth, im.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); const u = cv.toDataURL('image/jpeg', 0.8); cv.width = cv.height = 0;
    return u;
  }
  /** 任意一份作品的封面缩略图（长边 360 像素 JPEG data URL）；rec 只需 w、h、crop */
  async function coverThumb(st, rec, small) {
    const pg = L.pagesFor(st)[0];
    const P = L.PAPERS[st.paper], k = 360 / Math.max(P.w, P.h);
    const r = L.renderPage(st, pg, { preview: false, interactive: false, trimView: true, px: k * 25.4, uid: 'th', image: () => (rec && small ? { ...rec, exportUrl: small } : null), logo: () => null, qr: () => null, ...creditCtx() });
    const w = Math.round(r.size.tw * k), h = Math.round(r.size.th * k);
    const url = await X.blobToDataUrl(await X.composeJpeg([{ svg: r.svg, y: 0, h }], w, h, 0.8));
    return url.length > 78000 ? null : url;
  }
  /** 旧作品（「我的作品」上线前存的、或从没改过的）还没有缩略图：后台取来画一张，存回云端，以后直接显示 */
  const thumbTried = new Set();
  async function backfillThumbs(list) {
    for (const w of list) {
      if (w.thumb || thumbTried.has(w.id)) continue;
      thumbTried.add(w.id);
      try {
        const g = await api('GET', `project?id=${w.id}`); const p = g.json && g.json.project; if (!p) continue;
        const st = sanitize({ ...DEFAULTS, ...p.state }); const pg = L.pagesFor(st)[0];
        const m = p.images[pg.key] || p.images.all; let small = null;
        if (m && st.imgPos !== 'none') {
          let src = null;
          if (m.kind === 'upload') src = URL.createObjectURL(await (await fetch(API + 'img/' + m.hash, { credentials: 'same-origin' })).blob());
          else if (m.kind === 'sample') src = m.src;
          else { const pr = await ART.paintPair({ seed: m.seed, month: m.month, mood: m.mood, w: 600, h: 400 }, 0.85, 600); src = URL.createObjectURL(pr.blob); }
          try { small = await smallUrl(src); } finally { if (src.startsWith('blob:')) URL.revokeObjectURL(src); }
        }
        const url = await coverThumb(st, m ? { w: m.w, h: m.h, crop: m.crop } : null, small); if (!url) continue;
        await api('POST', `project/thumb?id=${w.id}`, { thumb: url });
        w.thumb = url;
        const cv = document.querySelector(`#works [data-id="${w.id}"] .sh-cover`);
        if (cv) { cv.innerHTML = `<img src="${url}" alt="" draggable="false" class="fade-in">`; placeMore(cv.querySelector('img')); }
      } catch (e) { /* 下次打开再试 */ thumbTried.delete(w.id); }
    }
  }
  async function push(force) {
    if (!syncUid || pulling || gone) return;
    if (pushing) { pushAgain = true; return; }
    pushing = true; clearTimeout(retryTimer);
    const started = Date.now();
    try {
      setSyncState('saving');
      const r = await api('PUT', pq(), { ...(await payload()), base: sync.version || 0, force: !!force });
      if (r.status === 409 && r.json && /作品太多/.test(r.json.error || '')) { gone = true; setSyncState('error', r.json.error); return; }
      if (r.status === 409) { pushing = false; const g = await api('GET', pq()); return onConflict(g.json && g.json.project); }
      if (r.status === 410) { // 这份作品在别的设备上删掉了：不再自动保存，可以一键恢复
        gone = true; setSyncState('error', '这份作品已删除');
        toast('这份作品已在别的设备上删除', 0, ['恢复', async () => { const x = await api('POST', pq('project/restore')); if (x.status === 200) { gone = false; push(); if (drawerOn()) renderWorks(); } }]);
        return;
      }
      if (r.json.id && r.json.id !== sync.pid) { sync.pid = r.json.id; }
      if (r.status === 401) { setSyncState('error', '登录已失效，请重新登录'); return; }
      if (r.status !== 200) throw new Error((r.json && r.json.error) || '保存失败，稍后自动重试');
      sync.version = r.json.version; sync.updated = r.json.updated; saveSync();
      const miss = r.json.missing || [];
      for (let i = 0; i < miss.length; i++) {
        const rec = Object.values(images).find((x) => x.origin && x.origin.hash === miss[i]); if (!rec) continue;
        setSyncState('saving', `正在上传照片 ${i + 1} / ${miss.length}…`);
        const u = await api('PUT', 'img/' + miss[i], rec.blob, rec.origin.type);
        if (u.status !== 200 && u.status !== 409) throw new Error((u.json && u.json.error) || '照片上传失败，稍后自动重试');
        keepPhoto(miss[i], rec);
      }
      if (!sync.at || sync.at <= started) { sync.dirty = false; saveSync(); }
      setSyncState(sync.dirty ? 'pending' : 'saved'); saveTipShown = '';
      if (drawerOn()) renderWorks(false);
    } catch (e) {
      // 顶栏那一格只放得下短短一句：长的原因（比如照片空间满了）顶栏写「没存进账号」，整句在下方提示一次，不每次重试都弹
      const msg = e.message || '', long = msg.length > 16;
      setSyncState(navigator.onLine === false ? 'offline' : 'error', long ? '没存进账号' : msg);
      if (long && navigator.onLine !== false && msg !== saveTipShown) { saveTipShown = msg; toast(msg, 9000); }
      retryTimer = setTimeout(push, 20000);
    } finally {
      pushing = false;
      if (pushAgain) { pushAgain = false; push(); } else if (sync.dirty && !retryTimer) { pushTimer = setTimeout(push, 1500); }
    }
  }
  window.addEventListener('online', () => { if (syncUid && sync.dirty) push(); });
  window.addEventListener('beforeunload', (e) => { if (syncUid && (sync.dirty || pushing)) { e.preventDefault(); e.returnValue = ''; } });
  /** 从账号载入台历（换设备、或别的设备上改过） */
  /** 按云端记录取回一张图（自己的照片从账号取，示范照片从网站取，国风配图按参数重画） */
  /**
   * 正在下载的照片按指纹记着：同一张只下一次（几份作品共用、来回切换都接着下，不从头来）。
   * 换去别的作品时，只停掉新作品用不到的那些，把网速让出来。mine：是「我的作品」里点开时发起的，可以停。
   */
  const inflight = new Map();
  function fetchPhoto(hash, mine) {
    let f = inflight.get(hash);
    if (f) { if (!mine) f.mine = false; return f.p; }
    const ctl = window.AbortController ? new AbortController() : null;
    f = { ctl, mine: !!mine };
    const forget = () => { if (inflight.get(hash) === f) inflight.delete(hash); };
    f.p = fetch(API + 'img/' + hash, { credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then((r) => (r.ok ? r.blob() : null))
      // 下完后再记一分钟：缩预览图、存进本机要一点时间，这期间切回来也不用重下
      .then((b) => { if (b) { f.done = true; setTimeout(forget, 60000); } else forget(); return b; }, (e) => { forget(); throw e; });
    inflight.set(hash, f); return f.p;
  }
  const stopPhotos = (keep) => inflight.forEach((f, h) => { if (f.mine && !f.done && !(keep && keep.has(h))) { inflight.delete(h); if (f.ctl) f.ctl.abort(); } });
  // 不马上停：用户可能来回乱点，停在某一份上 2.5 秒才算选定，再停掉这一份用不到的
  let wantPhotos = new Set(), stopTimer = 0;
  const settlePhotos = (want) => { wantPhotos = want; clearTimeout(stopTimer); stopTimer = setTimeout(() => stopPhotos(wantPhotos), 2500); };
  async function loadRec(k, m, mine) {
    let blob, known = null, fresh = false;
    if (m.kind === 'upload') {
      const c = await PHOTOS.get(m.hash);
      if (c && c.blob) { blob = c.blob; if (c.w) known = { w: c.w, h: c.h, preview: c.preview }; }
      else { blob = await fetchPhoto(m.hash, mine); if (!blob) return null; fresh = true; }
    }
    else if (m.kind === 'sample') { const r = await fetch(m.src); if (!r.ok) return null; blob = await r.blob(); }
    else { const pr = await ART.paintPair({ seed: m.seed, month: m.month, mood: m.mood, w: m.w, h: m.h }, 0.92, 1400); blob = pr.blob; known = { w: m.w, h: m.h, preview: pr.preview }; }
    const rec = await makeRecord(k, blob, m.name, m.crop, known);
    rec.origin = m.kind === 'upload' ? { kind: 'upload', hash: m.hash, type: m.type } : m.kind === 'sample' ? { kind: 'sample', src: m.src } : { kind: 'gen', seed: m.seed, month: m.month, mood: m.mood };
    if (fresh) keepPhoto(m.hash, rec);
    return rec;
  }
  /**
   * 从账号载入一份作品（换设备、别的设备上改过、或在「我的作品」里切换）。
   * smooth：先在后台把照片都取好，再一次换上，配一段和换尺寸一样的转场——不会先出现一本没照片的空台历。
   */
  async function pull(p, doneMsg = '已载入你账号里的台历', smooth = false, beforeSwap = null, pre = null) {
    pulling = true;
    try {
      const keys = Object.keys(p.images); let done = 0;
      const dropAll = async () => { for (const k of Object.keys(images)) { const r = images[k]; delete images[k]; try { URL.revokeObjectURL(r.url); } catch (e) { /* ignore */ } } await DB.clear(); };
      if (smooth) {
        const recs = pre || await Promise.all(keys.map((k) => loadRec(k, p.images[k]).catch(() => null)));
        if (beforeSwap) await beforeSwap();
        captureMorph();
        await dropAll();
        state = sanitize({ ...DEFAULTS, ...p.state }); lastSig = sig();
        keys.forEach((k, i) => { if (recs[i]) { images[k] = recs[i]; DB.put(recs[i], true); } });
        syncers.forEach((f) => f());
      } else {
        setSyncState('saving', '正在从账号载入台历…');
        state = sanitize({ ...DEFAULTS, ...p.state }); lastSig = sig();
        await dropAll();
        syncers.forEach((f) => f()); renderAll();
        await Promise.all(keys.map(async (k) => {
          const rec = await loadRec(k, p.images[k]).catch(() => null); if (!rec) return; // 某张照片坏了：跳过，不影响其余
          images[k] = rec; DB.put(rec, true); done++;
          toast(`正在载入你的台历 ${done} / ${keys.length}…`, 0);
          if (k === curPage().key) renderMain();
        }));
      }
      if (p.id) sync.pid = p.id;
      sync.version = p.version; sync.updated = p.updated; sync.dirty = false; gone = false; thumbSig = ''; saveSync();
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); localStorage.setItem(STARTED, '1'); } catch (e) { /* ignore */ }
      renderAll(); if (doneMsg) toast(doneMsg); else $('toast').hidden = true;
    } finally { pulling = false; setSyncState('saved'); }
  }
  /**
   * 两份不一样（这台设备上有没存进账号的改动，账号里也被别处更新过）：不打扰用户，
   * 自动留下较新的那一份；另一份存在账号里做备份（照片一起留着），右下角小提示里可以一键「换回另一份」。
   */
  let resolving = false;
  async function onConflict(p) {
    if (!p || resolving) return;
    resolving = true;
    try {
      const localNewer = (sync.at || 0) >= (p.updated || 0) * 1000;
      await push(true);                       // 这台设备的存进账号，账号里原来那份成为备份
      if (sync.dirty) return;                 // 没存上（断网等）：稍后自动重试，不打扰
      if (!localNewer) await swapCopies(true); // 账号里那份更新：换成它，这台设备的留作备份
      toast(`已保留较新的一份（${localNewer ? '这台设备上改的' : '账号里的'}）`, 9000, ['换回另一份', () => swapCopies(false)]);
    } finally { resolving = false; }
  }
  async function swapCopies(quiet) {
    const r = await api('POST', pq('project/swap'));
    if (r.status !== 200) { if (!quiet) toast('没有可以换回的另一份'); return; }
    const g = await api('GET', pq());
    if (g.status === 200 && g.json.project) await pull(g.json.project, quiet ? '' : '已换回另一份');
  }
  /** 清掉本机缓存（退出登录、或换了别的账号） */
  async function clearLocal() {
    pulling = true;
    for (const k of Object.keys(images)) { const r = images[k]; delete images[k]; try { URL.revokeObjectURL(r.url); } catch (e) { /* ignore */ } }
    await DB.clear();
    state = sanitize(null); lastSig = sig();
    try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(STARTED); } catch (e) { /* ignore */ }
    sync = {}; saveSync(); syncUid = null; pulling = false;
    syncers.forEach((f) => f()); setSyncState(''); works = null;
    if (drawerOn()) renderWorks();
  }
  /** 登录后：对齐本机与账号里的作品 */
  async function syncOnLogin() {
    const A = ACC(); const u = A ? await A.me() : null; if (!u) return;
    if (sync.uid && sync.uid !== u.id) await clearLocal(); // 本机缓存是别的账号的：不混用
    syncUid = u.id; sync.uid = u.id; saveSync();
    const has = Object.keys(images).length > 0;
    // 这台设备上做的、还从没存进账号的（比如登录前先做了一本）：存成一份新作品，不覆盖账号里已有的
    if (!sync.pid && !sync.version && has && sync.dirty) return createFromLocal();
    let r;
    try { r = await api('GET', pq()); } catch (e) { setSyncState('offline'); return; }
    if (r.status !== 200) { setSyncState('error', '暂时连不上账号保存，改动先存在本机'); return; }
    let p = r.json.project;
    if (!p && sync.pid) { // 正在编辑的那份在别的设备上删掉了
      if (has && sync.dirty) return createFromLocal();
      sync.pid = null; sync.version = 0; saveSync();
      try { r = await api('GET', 'project'); } catch (e) { setSyncState('offline'); return; }
      p = r.status === 200 ? r.json.project : null;
    }
    if (!p) { if (has) return createFromLocal(); return setSyncState('saved'); }
    sync.pid = p.id; saveSync();
    if (!has) return pull(p);
    if (!sync.dirty) { if (sync.version !== p.version) return pull(p); if (p.missing && p.missing.length) return push(); return setSyncState('saved'); }
    if (sync.version === p.version) return push();
    return onConflict(p);
  }
  async function createFromLocal() {
    const c = await api('POST', 'projects', await payload());
    if (c.status !== 200) { setSyncState('error', (c.json && c.json.error) || '暂时连不上账号保存，改动先存在本机'); return; }
    sync.pid = c.json.id; sync.version = c.json.version; sync.dirty = true; saveSync();
    await push(); // 顺带上传照片
  }

  /* ================= 我的作品：一个账号在云端存多份，换设备登录都在 ================= */
  let works = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** 作品名：自己起的名字 > 企业信息条里的公司名 > 页眉文字 > 「横版台历 · 12月2日」（不用用户多打字也分得清） */
  const dayOf = (t, time) => { const d = t ? new Date(t * 1000) : new Date(); return `${d.getMonth() + 1}月${d.getDate()}日${time ? ` ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : ''}`; };
  const kindName = (paper, mode) => (mode === 'yearOne' ? '年历海报' : (L.PAPERS[paper] || {}).name || '台历');
  const workTitle = (w) => w.name || w.auto || `${kindName(w.paper, w.mode)} · ${dayOf(w.created || w.updated, dupDay.has(w.id))}`;
  let dupDay = new Set(); // 同一天新建的同尺寸作品：自动名字再带上时间，免得重名
  const curEntry = () => works && works.projects.find((w) => w.id === sync.pid);
  const autoName = () => ((state.strip.on && state.strip.name) || state.headerText || '').trim();
  /** 正在编辑这份的「真名字」（自己起的或自动取的）；都没有时 null */
  const curName = () => { const cw = curEntry(); return (cw && cw.name) || autoName() || null; };
  const curTitle = () => { const cw = curEntry(); return curName() || `${kindName(state.paper, state.mode)} · ${dayOf(cw && (cw.created || cw.updated))}`; };
  function ago(t) {
    const d = Date.now() / 1000 - (t || 0);
    if (d < 60) return '刚刚';
    if (d < 3600) return `${Math.floor(d / 60)} 分钟前`;
    if (d < 86400) return `${Math.floor(d / 3600)} 小时前`;
    if (d < 86400 * 7) return `${Math.floor(d / 86400)} 天前`;
    const a = new Date(t * 1000), n = new Date();
    return `${a.getFullYear() !== n.getFullYear() ? a.getFullYear() + ' 年' : ''}${a.getMonth() + 1} 月 ${a.getDate()} 日`;
  }
  /** 切换作品前：把正在编辑的这份先存进云端 */
  async function flush() {
    clearTimeout(pushTimer);
    if (sync.dirty || pushing) { await push(); while (pushing) await sleep(80); }
    if (sync.dirty && !gone) { toast('网络不太好，当前作品还没存进云端，稍后再试'); return false; }
    return true;
  }
  async function loadWorks() {
    const r = await api('GET', 'projects');
    if (r.status === 200) {
      works = r.json; dupDay = new Set();
      const seen = {};
      for (const w of works.projects.concat(works.trash)) if (!w.name && !w.auto) { const k = workTitle(w); (seen[k] = seen[k] || []).push(w.id); }
      for (const ids of Object.values(seen)) if (ids.length > 1) ids.forEach((id) => dupDay.add(id));
      updateInfo();
    }
    return works;
  }
  const MORE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
  const drawerOn = () => { const w = $('acctDrawer'); return !!w && !w.hidden; };
  let shelfDragged = false;
  /** 账号面板顶部：正在编辑的这份（封面与页面同一套排版） */
  function renderCur() {
    const box = $('dCur'); if (!box) return;
    const P = L.PAPERS[state.paper]; const ps = pages();
    const cw = works && works.projects.find((w) => w.id === sync.pid);
    box.dataset.id = sync.pid || '';
    box.innerHTML = `<div class="d-thumb" id="dThumb"></div>
      <div class="d-cal-info">
        <small>正在编辑</small>
        <b class="w-name"${syncUid && sync.pid ? ' role="button" tabindex="0" title="点一下改名"' : ''}>${esc(syncUid ? curTitle() : `${state.year} 年${state.mode === 'set' ? (P.kind === 'desk' ? '台历' : '挂历') : '年历海报'}`)}</b>
        <span>${esc(P.name)} · ${ps.length} 页</span>
        <div class="d-cal-acts"><button class="btn primary small" type="button" data-act="close">继续制作</button>${syncUid && sync.pid ? `<button class="btn small${giftKnown() ? '' : ' is-new'}" type="button" data-wact="gift"><svg class="gift-ico" viewBox="0 0 20 20" aria-hidden="true"><rect class="gi-back" x="3" y="6" width="10" height="11" rx="2"/><rect class="gi-front" x="7" y="3" width="10" height="11" rx="2"/><path class="gi-arrow" d="M10.2 10.6l3.6-3.6M11 7h2.8v2.8"/></svg>送一份</button><button type="button" class="w-more" aria-label="改名、复制、删除">${MORE_ICON}</button>` : ''}</div>
      </div>`;
    try {
      const r = L.renderPage({ ...state, guides: false }, ps[0], { preview: true, trimView: true, image: resolveImg, logo: logoRec, qr: qrRec, uid: 'drw', ...creditCtx() });
      const sm = innerWidth <= 480; // 手机：封面小一点，给「继续制作」「送一份」并排留出地方
      const k = Math.min((sm ? 80 : 96) / r.size.tw, (sm ? 100 : 120) / r.size.th);
      const t = $('dThumb'); t.style.width = Math.round(r.size.tw * k) + 'px'; t.style.height = Math.round(r.size.th * k) + 'px'; t.innerHTML = r.svg;
    } catch (e) { /* ignore */ }
  }
  /* 「送一份」很多人不知道：第一次导出完成、点「好的」之后，从头像那里落下一张小卡片，演示一遍「复制一份、送到对方手里」。
   * 只出现一次；用过送一份就再也不提示。手机上从底部升起。 */
  const KNOWS_GIFT = 'rili.knows.gift';
  function giftKnown(set) {
    try { if (set) localStorage.setItem(KNOWS_GIFT, '1'); return !!localStorage.getItem(KNOWS_GIFT); } catch (e) { return true; }
  }
  function giftTip() {
    if (!syncUid || !sync.pid || giftKnown() || $('giftTip')) return;
    giftKnown(true);
    setTimeout(() => {
      if (!$('modal').hidden) return;
      const el = document.createElement('div');
      el.className = 'gift-tip-card'; el.id = 'giftTip'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '送一份');
      el.innerHTML = `<div class="gt-stage" aria-hidden="true">
          <i class="gt-cal gt-a"><em></em></i><i class="gt-cal gt-b"><em></em></i>
          <i class="gt-trail"></i><i class="gt-to">接</i>
        </div>
        <b class="gt-title">送一份，接着改</b>
        <p class="gt-line">同事收下的是副本，你这份不动</p>
        <div class="gt-acts"><button type="button" class="btn ghost small" data-v="no">知道了</button><button type="button" class="btn primary small" data-v="go">试试</button></div>`;
      document.body.append(el);
      const wb = $('whoBtn');
      if (wb && !mobileUI()) { const r = wb.getBoundingClientRect(); el.style.top = Math.round(r.bottom + 14) + 'px'; el.style.right = Math.max(12, Math.round(innerWidth - r.right)) + 'px'; el.style.setProperty('--tip-x', Math.round(r.width / 2) + 'px'); }
      requestAnimationFrame(() => el.classList.add('in'));
      const bye = () => { el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 380); };
      el.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; bye(); if (b.dataset.v === 'go') setTimeout(() => giftOut(sync.pid), 200); };
    }, 700);
  }
  /** 我的作品：一排封面，左右滑动；第一张是「新建」。字只有作品名 */
  async function renderWorks(fetchList = true) {
    const box = $('works'); if (!box) return;
    if (!syncUid) { $('dWorks').hidden = true; return; }
    if (fetchList || !works) { try { await loadWorks(); } catch (e) { /* 断网：沿用上次的列表 */ } }
    if (!works || !$('works')) return;
    renderCur(); hideActs();
    // 正在编辑的这份也放进来，排第一个、描一圈香槟金（不写字）；点它就是继续编辑
    const curW = works.projects.find((w) => w.id === sync.pid);
    const others = (curW ? [curW] : []).concat(works.projects.filter((w) => w.id !== sync.pid));
    $('dWorksN').textContent = works.projects.length > 1 ? works.projects.length : '';
    const keep = box.scrollLeft;
    box.innerHTML = `<button type="button" class="sh-new" id="worksNew" aria-label="新建一份作品"><span class="sh-cover"><i aria-hidden="true"></i></span><b>新建</b></button>`
      + others.map((w) => `<div class="sh-item${w === curW ? ' is-cur' : ''}" data-id="${w.id}"${w === curW ? ' aria-current="true"' : ''}>
        <button type="button" class="w-open" title="${esc(workTitle(w))}"><span class="sh-cover">${w.thumb ? `<img src="${w.thumb}" alt="" draggable="false">` : ''}</span><b>${esc(workTitle(w))}</b></button>
        <button type="button" class="w-more" aria-label="改名、复制、删除">${MORE_ICON}</button>
      </div>`).join('');
    box.scrollLeft = keep;
    // ⋯ 贴在每张封面自己的右上角（封面有横有竖，高低不一）
    box.querySelectorAll('.sh-item img').forEach(placeMore);
    markOpening();
    backfillThumbs(works.projects);
    const tt = $('trashT'); tt.hidden = !works.trash.length; tt.textContent = `回收站 ${works.trash.length}`;
    const tl = $('trashList');
    if (!works.trash.length) tl.hidden = true;
    tl.innerHTML = works.trash.map((w) => `<div class="w-del" data-id="${w.id}"><span class="sh-cover">${w.thumb ? `<img src="${w.thumb}" alt="">` : ''}</span><b>${esc(workTitle(w))}</b><button type="button" class="btn small ghost" data-wact="restore">恢复</button></div>`).join('');
  }
  function placeMore(im) {
    const place = () => { const it = im.closest('.sh-item'); if (!it) return; const m = it.querySelector('.w-more'); m.style.top = (im.parentNode.clientHeight - im.offsetHeight - 10) + 'px'; m.style.right = ((it.clientWidth - im.offsetWidth) / 2 - 10) + 'px'; };
    if (im.complete && im.naturalWidth) place(); else im.addEventListener('load', place, { once: true });
  }
  /** ⋯：在封面下方展开「改名 · 复制 · 删除」，选中的封面描一圈金边；再点一次收起 */
  function hideActs() { const a = $('wActs'); if (a) a.hidden = true; document.querySelectorAll('#dBody .sel').forEach((x) => x.classList.remove('sel')); }
  function toggleActs(it) {
    const a = $('wActs'); const same = !a.hidden && a.dataset.id === it.dataset.id;
    hideActs(); if (same) return;
    a.dataset.id = it.dataset.id; it.classList.add('sel');
    // 正在编辑的那张卡片下方 / 书架下方
    (it.id === 'dCur' ? it.after(a) : $('works').after(a)); a.hidden = false;
  }
  /**
   * 打开中的那一份：封面上扫一道金光；照片多、要等一会儿时，封面下方一条细金线，取一张走一截，走满就换过去（不写字）。
   * 面板重画（renderWorks）后照样标回去。
   */
  let openSeq = 0, openingId = null, openProg = null, swapChain = Promise.resolve(), closingForSwap = false;
  function markOpening() {
    document.querySelectorAll('#works .sh-item').forEach((it) => {
      const on = it.dataset.id === openingId; it.classList.toggle('loading', on);
      const cv = it.querySelector('.sh-cover'); let t = cv && cv.querySelector('.sh-prog');
      if (on && openProg !== null && cv) {
        if (!t) { t = document.createElement('i'); t.className = 'sh-prog'; t.setAttribute('aria-hidden', 'true'); t.innerHTML = '<span></span>'; cv.appendChild(t); }
        const img = cv.querySelector('img'); t.style.width = `${img ? img.offsetWidth : 78}px`; // 和封面一样宽
        t.firstChild.style.width = `${Math.round(openProg * 1000) / 10}%`;
      } else if (t) t.remove();
    });
  }
  /** 不换了（点回正在编辑的这份、点「继续制作」、新建、关掉面板）：正在取的那份停下，不会过一会儿突然换过去 */
  function cancelOpen() { if (!openingId) return; ++openSeq; openingId = null; openProg = null; settlePhotos(new Set()); markOpening(); }
  const dropRecs = (recs) => recs.forEach((r) => { if (r) { URL.revokeObjectURL(r.url); if (r.previewUrl !== r.url) URL.revokeObjectURL(r.previewUrl); } });
  async function openWork(id, stay) {
    if (id === sync.pid) { cancelOpen(); closeDrawer(); return; }
    if (id === openingId) return; // 同一份已经在取了
    // 正在取别的那份时又点了这一份：改成打开这一份（随便来回点都行，已下完的照片留在本机，下到一半的接着下）
    const my = ++openSeq; const live = () => my === openSeq;
    openingId = id; openProg = null; markOpening();
    try {
      if (!await flush()) return;
      const g = await api('GET', `project?id=${id}`);
      if (!live()) return;
      if (g.status !== 200 || !g.json.project) { toast('打不开这份作品，请稍后再试'); return renderWorks(); }
      const p = g.json.project; const keys = Object.keys(p.images); let done = 0; const t0 = Date.now();
      // 本机已有的照片一眨眼就好，不出进度条；要等的才出
      const tick = () => { if (live() && keys.length > 1 && Date.now() - t0 > 400) { openProg = done / keys.length; markOpening(); } };
      const timer = setTimeout(tick, 420);
      settlePhotos(new Set(keys.map((k) => p.images[k].hash).filter(Boolean))); // 前一份用不到的过一会儿停掉，用得到的接着下
      const recs = await Promise.all(keys.map((k) => loadRec(k, p.images[k], true).catch(() => null).then((r) => { done++; tick(); return r; })));
      clearTimeout(timer);
      if (!live()) return dropRecs(recs);
      // 等照片这会儿，用户可能还在改正在编辑的这份：换之前再存一次，一点不丢
      if (!await flush() || !live()) return dropRecs(recs);
      const w = works && works.projects.find((x) => x.id === id);
      // 照片都到了再换：收起面板、换上新作品（和换尺寸同一段转场）。两次换作品不会叠在一起
      const run = swapChain.then(() => (stay ? pull(p, `已打开「${workTitle(w || p)}」`, true, null, recs) : pull(p, '', true, async () => { closingForSwap = true; closeDrawer(); closingForSwap = false; await sleep(260); }, recs)));
      swapChain = run.catch(() => {});
      await run;
      if (drawerOn()) renderWorks(false);
    } finally { if (live()) { openingId = null; openProg = null; markOpening(); } }
  }
  let newBusy = false;  // 连点「新建」只建一份
  async function newWork() {
    if (newBusy) return; newBusy = true;
    try { await newWork0(); } finally { newBusy = false; }
  }
  async function newWork0() {
    if (!await flush()) return;
    closeDrawer();
    const blank = sanitize(null);
    const c = await api('POST', 'projects', { state: blank, images: {}, name: '' });
    if (c.status !== 200) { toast((c.json && c.json.error) || '新建失败，请稍后再试'); return; }
    pulling = true; captureMorph();
    for (const k of Object.keys(images)) { const r = images[k]; delete images[k]; try { URL.revokeObjectURL(r.url); } catch (e) { /* ignore */ } }
    await DB.clear();
    state = blank; lastSig = sig();
    sync.pid = c.json.id; sync.version = c.json.version; sync.dirty = false; gone = false; thumbSig = ''; saveSync();
    pulling = false;
    syncers.forEach((f) => f()); renderAll();
    // 新的一份从最常见的横版台历（21×14）开始，先给一本好看的样子，再换照片、换尺寸
    const t0 = TPL.find((t) => t.s && t.s.paper === 'deskL') || TPL[0];
    if (t0) await applyTemplate(t0);
    toast('新的一份，从这里开始', 3000);
  }
  /* ---------- 送一份：把作品此刻的样子拍成快照，生成链接；对方登录后收下，得到一份副本（接力创作） ---------- */
  const GIFT_KEY = 'rili.gift';
  const pendingGift = () => { try { const j = JSON.parse(localStorage.getItem(GIFT_KEY) || 'null'); return j && Date.now() - j.at < 86400000 ? j : null; } catch (e) { return null; } };
  const setPendingGift = (j) => { try { if (j) localStorage.setItem(GIFT_KEY, JSON.stringify({ ...j, at: Date.now() })); else localStorage.removeItem(GIFT_KEY); } catch (e) { /* ignore */ } };
  const giftCard = (thumb, name, sub) => `<div class="gift-card"><span class="gift-cover">${thumb ? `<img src="${thumb}" alt="">` : ''}</span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  async function giftOut(id) {
    giftKnown(true);
    if (id === sync.pid && !await flush()) return;
    const w = works && works.projects.find((x) => x.id === id);
    const name = id === sync.pid ? curTitle() : workTitle(w || {});
    const real = id === sync.pid ? curName() || '' : (w && (w.name || w.auto)) || ''; // 只带真名字；「尺寸 · 日期」这种对方那边会按自己的日期重新取
    toast('正在生成链接…', 0);
    const r = await api('POST', `gift?id=${id}`, { name: real, sender: (ME && (ME.name || (ME.email || '').split('@')[0])) || '' });
    if (r.status !== 200) return toast((r.json && r.json.error) || '没生成链接，请稍后再试');
    $('toast').hidden = true;
    const url = `${location.origin}/rili/?gift=${r.json.token}`;
    modal('送一份', `${giftCard(w && w.thumb, name)}
      <div class="gift-tip gift-out">
        <p class="go-main"><span>对方打开链接，</span><span>就能收下<b>一模一样</b>的一份</span></p>
        <p class="go-sub"><span>没账号也能收，注册后自动带入</span><span><i class="go-dot">&nbsp;·&nbsp;</i>你这份不动</span></p>
        <span class="go-clock"><svg viewBox="0 0 20 20" aria-hidden="true"><circle class="go-ring" cx="10" cy="10" r="8"/><path class="go-hand" d="M10 10V5.2"/><circle cx="10" cy="10" r="1.1"/></svg>${r.json.days} 天内有效</span>
      </div>
      <input type="text" class="gift-link" id="giftLink" readonly value="${esc(url)}">`,
      [['复制链接', 'primary', async (e) => {
          const b = e.target;
          try { await navigator.clipboard.writeText(url); b.textContent = '已复制 ✓'; setTimeout(() => { if (!$('modal').hidden) closeModal(); toast('链接已复制，发给对方就行'); }, 700); }
          catch (err) { const i = $('giftLink'); i.focus(); i.select(); toast('长按上面的链接复制'); }
        }]]);
    $('giftLink').onclick = (e) => e.target.select();
  }
  /** 打开别人送的链接：先看一眼是什么、谁送的，点「收下」 */
  async function giftIn(token) {
    let j = null;
    try { const r = await fetch(API + 'gift/' + token, { credentials: 'same-origin', cache: 'no-store' }); j = await r.json(); if (!r.ok) throw new Error(j && j.error); }
    catch (e) { setPendingGift(null); return toast((e && e.message) || '这个链接已经过期或不存在', 5000); }
    const title = j.name || `${kindName(j.paper, j.mode)}`;
    modal(j.mine ? '这是你送出的作品' : '送你一份台历', `${giftCard(j.thumb, title, j.sender && !j.mine ? `来自 ${j.sender}` : '')}
      <p class="tip gift-tip">${j.mine ? '收下会在你的作品里多一份副本。' : '收下后存进你的作品，可以接着改；改了不影响对方那份。'}</p>`,
      [['不用了', 'ghost', () => { setPendingGift(null); closeModal(); }], ['收下', 'primary', () => acceptGift(token)]]);
  }
  /**
   * 收下：不用小字提示，用一段仪式——
   *   1. 封面上扫过一道香槟金的光（在后台收下、取好照片）；
   *   2. 盖下一枚酒红色的「收」字印章；
   *   3. 封面缩小、飞进右上角的头像（存进「我的作品」），头像亮一圈金边；
   *   4. 同时台历用换尺寸同一段转场，换成收到的这一本。
   */
  let giftBusy = false;  // 连点「收下」只收一份
  async function acceptGift(token) {
    if (giftBusy) return; giftBusy = true;
    try { await acceptGift0(token); } finally { giftBusy = false; }
  }
  async function acceptGift0(token) {
    if (!loggedIn()) { closeModal(); setPendingGift({ token, accept: true }); return openAuth('login'); } // 登录后自动收下
    setPendingGift(null);
    if (document.body.classList.contains('guest')) enterEditor();
    // 登录回来自动收下时，先把礼物卡片摆出来，仪式照样走
    if (!document.querySelector('#modal:not([hidden]) .gift-card')) {
      try { const j = await (await fetch(API + 'gift/' + token, { credentials: 'same-origin', cache: 'no-store' })).json(); modal('送你一份台历', giftCard(j.thumb, j.name || kindName(j.paper, j.mode), j.sender && !j.mine ? `来自 ${j.sender}` : ''), []); } catch (e) { /* 卡片摆不出来也照样收下 */ }
    }
    const box = $('modal').querySelector('.modal-card'); if (box) box.classList.add('accepting');
    const fail = (msg) => { if (box) box.classList.remove('accepting'); closeModal(); toast(msg, 5000); };
    if (syncUid && !await flush()) return fail('网络不太好，稍后再收');
    const r = await api('POST', `gift/${token}/accept`);
    if (r.status !== 200) return fail((r.json && r.json.error) || '没收下，请稍后再试');
    await loadWorks();
    const g = await api('GET', `project?id=${r.json.id}`);
    if (g.status !== 200 || !g.json.project) return fail('收下了，但暂时打不开，请在「我的作品」里找');
    await pull(g.json.project, '', true, giftCeremony);
    if (!$('modal').hidden) closeModal();
  }
  async function giftCeremony() {
    const card = document.querySelector('#modal:not([hidden]) .gift-card');
    const img = card && card.querySelector('.gift-cover img');
    const end = () => { $('modal').classList.remove('leaving'); const b = $('modal').querySelector('.modal-card'); if (b) b.classList.remove('accepting'); closeModal(); };
    if (!img || reduceMotion()) return end();
    // 盖印
    const seal = document.createElement('i'); seal.className = 'gift-seal'; seal.textContent = '收';
    img.parentNode.append(seal);
    await sleep(720);
    // 封面飞进头像
    const from = img.getBoundingClientRect(); const av = ($('whoBtn') && $('whoBtn').querySelector('.av')) || $('whoBtn');
    const to = av ? av.getBoundingClientRect() : { left: window.innerWidth - 40, top: 20, width: 30, height: 30 };
    const fly = document.createElement('div'); fly.className = 'gift-fly';
    fly.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
    fly.append(img.cloneNode(), seal.cloneNode(true));
    document.body.append(fly); img.style.visibility = 'hidden'; seal.style.visibility = 'hidden';
    $('modal').classList.add('leaving');
    const k = Math.min(to.width / from.width, to.height / from.height) * 0.9;
    const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
    await fly.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 40}px) scale(${0.6 + k * 0.4}) rotate(-4deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(${k}) rotate(-8deg)`, opacity: 0.15 }
    ], { duration: 820, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' }).finished.catch(() => {});
    fly.remove();
    const wb = $('whoBtn'); if (wb) { wb.classList.remove('got'); void wb.offsetWidth; wb.classList.add('got'); setTimeout(() => wb.classList.remove('got'), 1300); }
    end();
  }
  /** 改名：名字原地变成输入框，回车或点别处保存，Esc 取消；清空就回到自动名字 */
  function startRename(b, id) {
    const w = works && works.projects.find((x) => x.id === id); if (!w || b.dataset.editing) return;
    b.dataset.editing = '1';
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'w-name-in'; inp.maxLength = 30;
    inp.value = w.name || ''; inp.placeholder = workTitle({ ...w, name: '' });
    const inShelf = !!b.closest('.w-open');
    if (inShelf) { b.hidden = true; b.closest('.w-open').after(inp); } else b.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      const name = inp.value.trim();
      if (save && name !== (w.name || '')) {
        w.name = name; // 先显示新名字，再存进云端
        api('POST', `project/rename?id=${id}`, { name }).then((r) => { if (r.status !== 200) toast('改名没保存上，请稍后再试'); });
      }
      if (drawerOn()) renderWorks(false); updateInfo();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
    inp.onblur = () => finish(true);
    inp.onclick = (e) => e.stopPropagation();
  }
  async function workAction(act, id) {
    const w = works && works.projects.find((x) => x.id === id);
    if (act === 'rename') {
      const b = id === sync.pid ? $('dCur') && $('dCur').querySelector('.w-name') : document.querySelector(`#works [data-id="${id}"] .w-open b`);
      if (b) startRename(b, id);
    }
    if (act === 'gift') return giftOut(id);
    if (act === 'copy') {
      if (id === sync.pid && !await flush()) return;
      const c = await api('POST', 'projects', { copyOf: id, name: `${workTitle(w || {})} 副本`.slice(0, 30) });
      if (c.status !== 200) return toast((c.json && c.json.error) || '复制失败，请稍后再试');
      toast('已复制一份'); if (drawerOn()) renderWorks();
    }
    if (act === 'del') {
      const r = await api('DELETE', `project?id=${id}`);
      if (r.status !== 200) return toast('删除失败，请稍后再试');
      const wasCur = id === sync.pid;
      await loadWorks();
      if (wasCur) { // 删的是正在编辑的：打开下一份，没有了就新建一份
        clearTimeout(pushTimer); sync.dirty = false; gone = true;
        const next = works.projects[0];
        if (next) { gone = false; sync.pid = null; await openWork(next.id, true); } else { gone = false; await newWork(); }
      }
      if (drawerOn()) renderWorks();
      toast(`已删除「${workTitle(w || {})}」，可在回收站恢复`, 6000, ['撤销', async () => { await api('POST', `project/restore?id=${id}`); if (wasCur) await openWork(id, true); if (drawerOn()) renderWorks(); }]);
    }
    if (act === 'restore') {
      const r = await api('POST', `project/restore?id=${id}`);
      if (r.status !== 200) return toast((r.json && r.json.error) || '恢复失败，请稍后再试');
      toast('已恢复'); if (drawerOn()) renderWorks();
    }
  }


  /* ================= UBAI 账号（theubai.cn/account，全站统一） ================= */
  const ACC = () => window.UBAIAccount || null;
  const loggedIn = () => { const A = ACC(); return A ? A.on() : /(?:^|;\s*)ubai_in=1(?:;|$)/.test(document.cookie); };
  const SRC = 'rili';
  let pendingExport = null; // 未登录时点的导出（press / image / home），登录后接着做
  /**
   * 页头账号：点头像不离开日历，弹出小菜单——我的台历（同步状态）、账号资料（在本页盖一层账号页）、
   * UBAI 账号中心、退出登录（退出后回到日历首页）。
   */
  /* ================= 会员：去掉 / 换掉出品署名 =================
   * 名单在服务器（tools/member.sh 管理）；这里只查自己的。免费用户的月历页底部印一行「日历工房 · UBAI 构建部 × 飞脚制作部」。 */
  let PLAN = { plan: 'free', until: null, uid: null };
  const isPro = () => loggedIn() && PLAN.plan === 'pro';
  async function loadPlan() {
    if (!loggedIn()) { PLAN = { plan: 'free', until: null, uid: null }; syncers.forEach((f) => f()); renderAll(); return; }
    try { const r = await api('GET', 'plan'); if (r.status === 200 && r.json) { PLAN = { plan: r.json.plan, until: r.json.until, uid: r.json.uid, pay: r.json.pay || null }; syncers.forEach((f) => f()); renderAll(); if ($('dPro')) renderPro(); markPro(); } } catch (e) { /* 网络不通：按免费处理 */ }
  }
  /** 渲染用的署名：会员按设置；免费用户一律印 UBAI 署名 */
  function creditCtx() {
    if (!isPro() || state.credit.mode === 'ubai') return {};
    return { credit: state.credit.mode === 'own' ? state.credit.text.trim() : '' };
  }
  /** 会员的头像：一圈慢慢流动的香槟金光环（顶栏小头像、个人中心大头像都有） */
  function markPro() {
    const pro = isPro();
    const wb = $('whoBtn'); if (wb) wb.classList.toggle('is-pro', pro);
    document.querySelectorAll('.d-av').forEach((a) => a.classList.toggle('is-pro', pro));
  }
  /** 个人中心里的会员一行：免费 →「开通会员 · 99 元 / 年」；会员 →「会员 · 到 某年某月某日」，点了续费一年 */
  function renderPro() {
    const box = $('dPro'); if (!box) return;
    const on = !!(PLAN.pay && PLAN.pay.on), pro = isPro();
    box.hidden = !on && !pro;
    $('dProLb').textContent = pro ? '会员' : '开通会员';
    $('dProVal').textContent = pro ? `到 ${cnDate(PLAN.until)}${on ? ' · 续费' : ''}` : on ? `${yuan(PLAN.pay.price)} 元 / 年` : ''; // 季度价在付款卡片里选
    box.classList.toggle('is-pro', pro);
    $('dProBtn').onclick = () => { if (!on) return; closeDrawer(); setTimeout(() => payDialog(), 260); };
  }
  /** 免费用户点「不印 / 我的署名」：开通会员。want = 付完款直接切到用户刚才点的那一项 */
  function proDialog(want) {
    if (!loggedIn()) return modal('去掉署名是会员功能', '<p>先登录 UBAI 前线部署账号，再开通会员。</p>', [['以后再说', 'ghost', closeModal], ['登录', 'primary', () => { closeModal(); openAuth('login'); }]]);
    if (PLAN.pay && PLAN.pay.on) return payDialog(want);
    modal('去掉署名是会员功能', `<p>开通会员后，月历页上可以<b>不印署名</b>，或换成<b>你自己的署名</b>（如「某某印务 出品」）。</p><p>开通请联系 UBAI，并告诉我们你的账号编号：<b class="acct-no">${PLAN.uid || '（正在查询）'}</b></p>`, [['知道了', 'primary', closeModal]]);
  }
  /* ---------- 会员：微信扫码付（电脑上扫；手机上截图后用微信扫一扫识别相册） ---------- */
  let qrLib = null;
  const loadQr = () => qrLib || (qrLib = new Promise((res, rej) => {
    const v = ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').match(/v=(\d+)/);
    const sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js' + (v ? '?v=' + v[1] : '');
    sc.onload = () => res(window.qrcode); sc.onerror = () => { qrLib = null; rej(new Error('二维码没加载出来')); }; document.head.append(sc);
  }));
  const yuan = (fen) => (fen % 100 ? (fen / 100).toFixed(2) : String(fen / 100));
  const cnDate = (d) => { const [y, m, dd] = String(d || '').split('-').map(Number); return y ? `${y} 年 ${m} 月 ${dd} 日` : ''; };
  // 会员有什么：两行，各一句（不用列表、不加图标）
  const PERKS = '<span>月历页不印署名，或换成你自己的</span><span>照片可存 2 GB</span>';
  async function payDialog(want, plan = 'year') {
    const plans = PLAN.pay.plans || { year: PLAN.pay.price };
    const save = plans.quarter ? plans.quarter * 4 - plans.year : 0;
    const renew = isPro();
    const far = farPay();
    modal(renew ? '续费会员' : '开通会员', `<div class="pay-card${far ? ' is-far' : ''}">
        ${plans.quarter ? `<div class="seg pay-plans" id="payPlans"><button type="button" data-v="quarter">季度</button><button type="button" data-v="year">年度${save > 0 ? `<em>省 ${yuan(save)} 元</em>` : ''}</button></div>` : ''}
        <div class="pay-price"><b id="payAmt"></b><span id="payUnit"></span></div>
        <p class="pay-perk" id="payPerk"></p>
        ${far ? `<div class="pay-qr pay-far" id="payQr">${FAR_ART}</div>
        <button type="button" class="pay-url" id="payUrl">theubai.cn/rili</button>
        <p class="pay-tip" id="payTip">在电脑上打开，扫码开通<br>付好了，这里会一起亮起来</p>`
        : `<div class="pay-qr" id="payQr"><i class="pay-wait" aria-hidden="true"></i></div>
        <p class="pay-tip" id="payTip">微信扫一扫，付款后自动开通</p>`}
      </div>`, [['以后再说', 'ghost', closeModal]]);
    let turn = 0;
    if (far) return payFar(plans, plan, want, renew);
    const load = async (pl) => {
      const my = ++turn;
      if ($('payPlans')) $('payPlans').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === pl));
      $('payAmt').textContent = yuan(plans[pl]); $('payUnit').textContent = pl === 'quarter' ? '元 / 季度' : '元 / 年';
      $('payPerk').innerHTML = renew ? esc(`现在到 ${cnDate(PLAN.until)}，续费后再加${pl === 'quarter' ? '三个月' : '一年'}`) : PERKS;
      const box = $('payQr'), tip = $('payTip');
      box.classList.remove('off'); delete box.dataset.no; box.innerHTML = '<i class="pay-wait" aria-hidden="true"></i>';
      let r;
      try { r = await api('POST', 'pay/order', { plan: pl }); } catch (e) { r = { status: 0, json: null }; }
      if (my !== turn || !$('payQr')) return;
      if (r.status !== 200 || !r.json || !r.json.code_url) { tip.textContent = (r.json && r.json.error) || '暂时连不上微信支付，请稍后再试'; box.classList.add('off'); return; }
      const no = r.json.no;
      try {
        const q = (await loadQr())(0, 'M'); q.addData(r.json.code_url); q.make();
        if (my !== turn) return;
        box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: '微信支付二维码' }); box.dataset.no = no;
      } catch (e) { tip.textContent = '二维码没加载出来，请刷新页面再试'; return; }
      // 每两秒问一次付了没有；对话框关了、换了季度 / 年度就停
      const alive = () => !$('modal').hidden && $('payQr') && $('payQr').dataset.no === no;
      for (let i = 0; i < 3600 && alive(); i++) {
        await sleep(2000); if (!alive()) return;
        let st = null; try { st = await api('GET', `pay/order/${no}`); } catch (e) { continue; }
        if (st.status === 200 && st.json && st.json.status === 'paid') return paidCeremony(st.json.until, want);
      }
    };
    if ($('payPlans')) $('payPlans').onclick = (e) => { const b = e.target.closest('button'); if (b && !b.classList.contains('on')) load(b.dataset.v); };
    load(plans[plan] ? plan : 'year');
  }
  /* 手机、平板（只有触屏、没有鼠标）：自己扫不了自己的二维码 → 请用户到电脑上扫；电脑上付好，手机这边一起盖印 */
  const farPay = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches);
  const FAR_ART = `<svg class="far-art" viewBox="0 0 160 120" aria-hidden="true">
      <rect class="far-scr" x="30" y="22" width="100" height="64" rx="5"/>
      <path class="far-base" d="M18 92h124l-8 8H26z"/>
      <g class="far-qr"><rect x="66" y="36" width="12" height="12"/><rect x="82" y="36" width="12" height="12"/><rect x="66" y="52" width="12" height="12"/><rect x="84" y="54" width="4" height="4"/><rect x="90" y="60" width="4" height="4"/><rect x="84" y="62" width="4" height="4"/></g>
      <path class="far-beam" d="M48 30h64"/>
    </svg>`;
  function payFar(plans, plan, want, renew) {
    const pick = (pl) => {
      if ($('payPlans')) $('payPlans').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === pl));
      $('payAmt').textContent = yuan(plans[pl]); $('payUnit').textContent = pl === 'quarter' ? '元 / 季度' : '元 / 年';
      $('payPerk').innerHTML = renew ? esc(`现在到 ${cnDate(PLAN.until)}，续费后再加${pl === 'quarter' ? '三个月' : '一年'}`) : PERKS;
    };
    if ($('payPlans')) $('payPlans').onclick = (e) => { const b = e.target.closest('button'); if (b && !b.classList.contains('on')) pick(b.dataset.v); };
    pick(plans[plan] ? plan : 'year');
    const u = $('payUrl');
    u.onclick = async () => {
      try { await navigator.clipboard.writeText('https://theubai.cn/rili/'); } catch (e) { return; }
      u.classList.remove('copied'); void u.offsetWidth; u.classList.add('copied');
    };
    // 电脑上付款成功后，这边每三秒看一眼会员状态，一变就盖印
    const was = PLAN.until, box = $('payQr');
    (async () => {
      for (let i = 0; i < 1200; i++) {
        await sleep(3000); if ($('modal').hidden || $('payQr') !== box) return;
        let r = null; try { r = await api('GET', 'plan'); } catch (e) { continue; }
        if (r.status === 200 && r.json && r.json.plan === 'pro' && r.json.until !== was) return paidCeremony(r.json.until, want);
      }
    })();
  }
  /** 到账：二维码淡去，盖一枚「会员」印，写上到期日；然后把用户刚才点的选项切过去 */
  async function paidCeremony(until, want) {
    const box = $('payQr'); if (!box) return;
    box.classList.add('done');
    const seal = document.createElement('i'); seal.className = 'gift-seal pay-seal'; seal.textContent = '会员'; box.append(seal);
    const tip = $('payTip'); tip.classList.add('ok'); tip.textContent = `${$('modalTitle').textContent === '续费会员' ? '已续费' : '已开通'} · 到 ${cnDate(until)}`;
    if ($('payPlans')) $('payPlans').style.visibility = 'hidden';
    const acts = $('modalActions'); if (acts) acts.style.visibility = 'hidden';
    await loadPlan();
    if (want && want !== 'ubai' && isPro()) { state.credit = { ...state.credit, mode: want }; onChange('credit'); syncers.forEach((f) => f()); }
    const wb = $('whoBtn'); if (wb) { wb.classList.remove('got'); void wb.offsetWidth; wb.classList.add('got'); setTimeout(() => wb.classList.remove('got'), 1300); }
    await sleep(2400);
    if (acts) acts.style.visibility = '';
    if ($('payQr') && $('payQr').classList.contains('done')) closeModal();
    if (want === 'own') setTimeout(() => { const t = $('creditText'); if (t) t.focus(); }, 300);
  }
  function renderAcct() {
    const el = $('acct'); if (!el) return;
    closeMenu();
    if (!loggedIn()) { el.innerHTML = '<button class="btn ghost" type="button" id="loginBtn">登录 / 注册</button>'; $('loginBtn').onclick = () => openAuth('login'); return; }
    el.innerHTML = '<button class="who" type="button" id="whoBtn" aria-haspopup="dialog" aria-expanded="false"><span class="av">我</span><span class="nm">我的账号</span><span class="caret" aria-hidden="true">▾</span></button>';
    $('whoBtn').onclick = (e) => { e.stopPropagation(); openDrawer(); };
    markPro();
    const A = ACC();
    if (A) A.me().then((u) => {
      if (!u) { if (!loggedIn()) renderAcct(); return; }
      ME = u;
      const nm = u.name || (u.email || '').split('@')[0] || '我的账号';
      const b = $('whoBtn'); if (!b) return;
      b.querySelector('.av').textContent = nm.charAt(0).toUpperCase(); b.querySelector('.nm').textContent = nm;
    });
  }
  let ME = null;
  /* ================= 账号面板 =================
   * 点头像直接打开（无下拉菜单、无二级弹窗）：桌面从右侧滑入，手机从底部升起，可下滑关闭。
   * 称呼、密码在面板里原地展开编辑；保存状态、我的台历一目了然。 */
  let projectsTotal = null;
  const ICON = {
    vip: '<svg viewBox="0 0 24 24"><path d="M4 8.5l4 3.5 4-6 4 6 4-3.5-1.6 9.5H5.6z"/><path d="M6 20.5h12"/></svg>',
    tpl: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 2.8v3.4M16 2.8v3.4"/></svg>',
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4.2-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/></svg>',
    mail: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    brief: '<svg viewBox="0 0 24 24"><rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V5.8c0-.7.6-1.3 1.3-1.3h3.4c.7 0 1.3.6 1.3 1.3v1.7M3.5 12.5h17"/></svg>',
    out: '<svg viewBox="0 0 24 24"><path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14M10 16l-4-4 4-4M6 12h10"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  };
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function syncBadge() {
    const when = sync.updated ? new Date(sync.updated * 1000).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
    const busy = sync.dirty || pushing, problem = /失败|断开|失效|连不上/.test(syncText || '');
    if (!busy && !problem) return ''; // 一切正常时不说话，出问题才提示
    return `<span class="d-chip ${busy ? 'busy' : 'ok'}"><i></i>${esc(busy ? (syncText || '正在保存…') : `已保存到账号${when ? ' · ' + when : ''}`)}</span>`;
  }
  function openDrawer() {
    const A = ACC(); const u = ME || {};
    const nm = u.name || (u.email || '').split('@')[0] || '我的账号';
    $('dBody').innerHTML = `
      <header class="d-hero">
        <span class="d-av">${esc(nm.charAt(0).toUpperCase())}</span>
        <div class="d-who"><h3 id="dName">${esc(nm)}${isPro() ? '<i class="d-seal">会员</i>' : ''}</h3><p>${esc(u.email || '')}</p></div>
        <div id="dChip">${syncBadge()}</div>
      </header>
      <section class="d-cal" id="dCur"></section>
      <div class="d-works" id="dWorks">
        <p class="d-sec d-sec-row"><span>我的作品<i id="dWorksN"></i></span><button type="button" class="d-trash-t" id="trashT" hidden></button></p>
        <div class="shelf" id="works"></div>
        <div class="w-acts" id="wActs" hidden><button type="button" data-wact="rename">改名</button><button type="button" data-wact="copy">复制</button><button type="button" data-wact="gift">送一份</button><button type="button" data-wact="del">删除</button></div>
        <div class="trash" id="trashList" hidden></div>
      </div>
      <div class="d-list d-pro" id="dPro" hidden><div class="d-row"><button class="d-head" type="button" id="dProBtn"><span class="ic">${ICON.vip}</span><span class="lb" id="dProLb">开通会员</span><span class="val" id="dProVal"></span><span class="cv">${ICON.chev}</span></button></div></div>
      <p class="d-sec">账号</p>
      <div class="d-list">
        <div class="d-row" data-row="name">
          <button class="d-head" type="button" aria-expanded="false"><span class="ic">${ICON.user}</span><span class="lb">称呼</span><span class="val" id="dNameVal">${esc(u.name || '未填写')}</span><span class="cv">${ICON.chev}</span></button>
          <div class="d-fold"><div class="d-inner">
            <div class="d-input"><input type="text" id="dNameIn" maxlength="40" placeholder="例如：小王、王女士" value="${esc(u.name || '')}" autocomplete="nickname"><span class="cnt" id="dNameCnt"></span></div>
            <div class="d-btns"><button class="btn small ghost" type="button" data-cancel>取消</button><button class="btn small primary" type="button" id="dNameSave">保存</button></div>
            <p class="d-err" id="dNameErr"></p>
          </div></div>
        </div>
        <div class="d-row static"><div class="d-head"><span class="ic">${ICON.mail}</span><span class="lb">登录邮箱</span><span class="val">${esc(u.email || '')}</span></div></div>
        <div class="d-row" data-row="pw">
          <button class="d-head" type="button" aria-expanded="false"><span class="ic">${ICON.lock}</span><span class="lb">密码</span><span class="val" id="dPwVal">修改</span><span class="cv">${ICON.chev}</span></button>
          <div class="d-fold"><div class="d-inner">
            ${u.has_pw !== false ? `<div class="d-input pw"><input type="password" id="dOld" placeholder="原密码" autocomplete="current-password"><button type="button" class="eye" aria-label="显示密码">${ICON.eye}</button></div>` : ''}
            <div class="d-input pw"><input type="password" id="dNew" placeholder="新密码" autocomplete="new-password"><button type="button" class="eye" aria-label="显示密码">${ICON.eye}</button></div>
            <div class="d-input pw"><input type="password" id="dNew2" placeholder="再输一次新密码" autocomplete="new-password"><button type="button" class="eye" aria-label="显示密码">${ICON.eye}</button></div>
            <ul class="d-rules"><li id="rLen">至少 8 位</li><li id="rSame">两次输入一致</li></ul>
            <p class="d-note">改好后，其他设备上的登录会退出，这台设备保持登录。</p>
            <div class="d-btns"><button class="btn small ghost" type="button" data-cancel>取消</button><button class="btn small primary" type="button" id="dPwSave" disabled>保存新密码</button></div>
            <p class="d-err" id="dPwErr"></p>
          </div></div>
        </div>
      </div>
      <div class="d-list" id="dProj" hidden>
        <a class="d-row link" href="/account/" target="_blank" rel="noopener"><div class="d-head"><span class="ic">${ICON.brief}</span><span class="lb">我在构建部、飞脚的项目</span><span class="val" id="dProjN"></span><span class="cv">${ICON.chev}</span></div></a>
      </div>
      <button class="d-out" type="button" data-act="out"><span class="ic">${ICON.out}</span>退出登录</button>
      <p class="d-foot">日历工房 · UBAI 构建部 × UBAI 飞脚制作部</p>`;
    renderCur(); renderWorks(!!syncUid); renderPro(); markPro();
    const showProj = (c) => { if (c > 0) { $('dProj').hidden = false; $('dProjN').textContent = `${c} 个`; } };
    if (projectsTotal !== null) showProj(projectsTotal);
    else if (A) A.api('summary').then((j) => { if (j && j._code === 200) { projectsTotal = j.total || 0; showProj(projectsTotal); } });
    bindDrawer();
    const w = $('acctDrawer'); w.hidden = false; document.documentElement.classList.add('d-lock');
    requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('on')));
    const wb = $('whoBtn'); if (wb) wb.setAttribute('aria-expanded', 'true');
    setTimeout(() => w.querySelector('.drawer').focus(), 60);
  }
  function closeDrawer() {
    if (!closingForSwap) cancelOpen();
    const w = $('acctDrawer'); if (!w || w.hidden) return;
    w.classList.remove('on'); document.documentElement.classList.remove('d-lock');
    const wb = $('whoBtn'); if (wb) wb.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!w.classList.contains('on')) { w.hidden = true; w.querySelector('.drawer').style.transform = ''; } }, 420);
  }
  const closeMenu = closeDrawer;
  function toggleRow(row, open) {
    const d = $('dBody');
    d.querySelectorAll('.d-row.open').forEach((r) => { if (r !== row) { r.classList.remove('open'); r.querySelector('.d-head').setAttribute('aria-expanded', 'false'); } });
    const on = open !== undefined ? open : !row.classList.contains('open');
    row.classList.toggle('open', on); row.querySelector('.d-head').setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) setTimeout(() => { const i = row.querySelector('input'); if (i) { i.focus(); if (i.type === 'text') i.select(); } }, 260);
  }
  function bindDrawer() {
    const A = ACC(); const d = $('dBody');
    d.querySelectorAll('.d-row[data-row] > .d-head').forEach((h) => h.addEventListener('click', () => toggleRow(h.parentNode)));
    d.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => toggleRow(b.closest('.d-row'), false)));
    d.querySelectorAll('.eye').forEach((b) => b.addEventListener('click', () => { const i = b.previousElementSibling; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.classList.toggle('on', show); }));
    // 我的作品：继续制作、新建、打开、⋯（改名 / 复制 / 删除）、回收站
    d.onkeydown = (e) => { const nm = e.target.closest && e.target.closest('#dCur .w-name[role="button"]'); if (nm && e.key === 'Enter') { e.preventDefault(); startRename(nm, sync.pid); } };
    d.onclick = (e) => { // 面板每次打开都重画内容，这里用赋值，不会重复绑定
      const nm = e.target.closest('#dCur .w-name[role="button"]'); if (nm) return startRename(nm, sync.pid);
      const b = e.target.closest('button'); if (!b || !d.contains(b)) return;
      const it = b.closest('[data-id]'); const id = it && it.dataset.id;
      if (b.dataset.act === 'close') return closeDrawer();
      if (shelfDragged) return;
      if (b.id === 'worksNew') return newWork();
      if (b.id === 'trashT') { const t = $('trashList'); t.hidden = !t.hidden; return; }
      if (b.classList.contains('w-open')) { hideActs(); return openWork(id, false); }
      if (b.classList.contains('w-more')) return toggleActs(it);
      if (b.dataset.wact) { const wid = b.closest('#wActs') ? $('wActs').dataset.id : id; hideActs(); return workAction(b.dataset.wact, wid); }
    };
    // 书架：鼠标按住左右拖、滚轮横着滚（手机用手指本来就能滑）
    const sh = $('works');
    if (sh) {
      let st = null;
      sh.onpointerdown = (e) => { if (e.pointerType !== 'mouse' || e.button || sh.scrollWidth <= sh.clientWidth) return; st = { x: e.clientX, l: sh.scrollLeft, moved: false }; shelfDragged = false; };
      sh.onpointermove = (e) => { if (!st) return; const dx = e.clientX - st.x; if (Math.abs(dx) > 5) { st.moved = true; sh.classList.add('dragging'); } if (st.moved) sh.scrollLeft = st.l - dx; };
      const end = () => { if (st && st.moved) { shelfDragged = true; setTimeout(() => { shelfDragged = false; }, 0); } st = null; sh.classList.remove('dragging'); };
      sh.onpointerup = end; sh.onpointerleave = end;
      sh.onwheel = (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && sh.scrollWidth > sh.clientWidth) { e.preventDefault(); sh.scrollLeft += e.deltaY; } };
    }
    d.querySelector('[data-act="out"]').onclick = () => { closeDrawer(); logout(); };
    // 称呼
    const ni = $('dNameIn'), cnt = () => { $('dNameCnt').textContent = `${ni.value.length} / 40`; };
    ni.addEventListener('input', cnt); cnt();
    const saveName = async () => {
      const name = ni.value.trim(); const btn = $('dNameSave');
      if (!name) { $('dNameErr').textContent = '请填一个称呼'; return; }
      if (name === (ME.name || '')) { toggleRow(ni.closest('.d-row'), false); return; }
      btn.classList.add('loading'); btn.disabled = true; $('dNameErr').textContent = '';
      const j = await A.api('me', { name, wechat: ME.wechat || '', company: ME.company || '' });
      btn.classList.remove('loading'); btn.disabled = false;
      if (j._code !== 200) { $('dNameErr').textContent = j.error || '没保存成功，请再试一次'; return; }
      ME = j.user; A.reset(ME);
      $('dNameVal').textContent = ME.name; $('dName').textContent = ME.name; d.querySelector('.d-av').textContent = ME.name.charAt(0).toUpperCase();
      doneRow(ni.closest('.d-row'), $('dNameVal'), ME.name); renderAcct(); 
    };
    $('dNameSave').onclick = saveName;
    ni.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') { e.stopPropagation(); toggleRow(ni.closest('.d-row'), false); } });
    // 密码：实时校验
    const nw = $('dNew'), nw2 = $('dNew2'), od = $('dOld');
    const check = () => {
      const okLen = nw.value.length >= 8, okSame = okLen && nw.value === nw2.value;
      $('rLen').classList.toggle('ok', okLen); $('rSame').classList.toggle('ok', okSame);
      $('dPwSave').disabled = !(okLen && okSame && (!od || od.value.length > 0));
    };
    [nw, nw2, od].forEach((i) => i && i.addEventListener('input', () => { $('dPwErr').textContent = ''; check(); }));
    const savePw = async () => {
      const btn = $('dPwSave'); if (btn.disabled) return;
      btn.classList.add('loading'); btn.disabled = true;
      const j = await A.api('password', { old: od ? od.value : '', pw: nw.value });
      btn.classList.remove('loading'); check();
      if (j._code !== 200) { $('dPwErr').textContent = j.error || '没改成功，请再试一次'; if (od && /原密码/.test(j.error || '')) { od.focus(); od.select(); } return; }
      [nw, nw2, od].forEach((i) => { if (i) i.value = ''; }); check();
      doneRow(nw.closest('.d-row'), $('dPwVal'), '修改');
    };
    $('dPwSave').onclick = savePw;
    [nw, nw2, od].forEach((i) => i && i.addEventListener('keydown', (e) => { if (e.key === 'Enter') savePw(); if (e.key === 'Escape') { e.stopPropagation(); toggleRow(i.closest('.d-row'), false); } }));
  }
  /** 保存成功：收起这一行，值旁边亮一下「已更新」 */
  function doneRow(row, valEl, text) {
    toggleRow(row, false);
    valEl.innerHTML = `<span class="d-ok">${ICON.check}已更新</span>`;
    setTimeout(() => { valEl.textContent = text; }, 2200);
  }
  // 关闭：点背景、×、Esc；手机上向下拖动面板
  $('acctDrawer').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeDrawer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('acctDrawer').hidden) closeDrawer(); });
  (() => {
    const dr = $('acctDrawer').querySelector('.drawer'); let y0 = null, dy = 0;
    dr.addEventListener('touchstart', (e) => { if (window.innerWidth > 900 || $('dBody').scrollTop > 0 || e.target.closest('input, button.eye')) { y0 = null; return; } y0 = e.touches[0].clientY; dy = 0; dr.style.transition = 'none'; }, { passive: true });
    dr.addEventListener('touchmove', (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); dr.style.transform = `translateY(${dy}px)`; }, { passive: true });
    dr.addEventListener('touchend', () => { if (y0 === null) return; dr.style.transition = ''; if (dy > 110) closeDrawer(); else dr.style.transform = ''; y0 = null; });
  })();
  /** 退出：先把改动保存到账号，再清掉本机副本（共用电脑上不留下照片），回到作品展示首页 */
  async function logout() {
    const A = ACC();
    if (syncUid && sync.dirty) { toast('正在保存到账号…', 0); await Promise.race([push(), new Promise((r) => setTimeout(r, 15000))]); }
    if (sync.dirty) {
      const go = await new Promise((res) => modal('还有改动没保存到账号', '<p>网络不太顺，最近的改动还没保存到账号。现在退出，这些改动会留在这台设备上，下次用同一个账号登录时会继续保存。</p>',
        [['先不退出', 'ghost', () => { closeModal(); res(false); }], ['仍然退出', 'primary', () => { closeModal(); res(true); }]]));
      if (!go) return;
    }
    try { sessionStorage.setItem(WX_TRY, '1'); sessionStorage.setItem('ubai-no-auto', '1'); } catch (e) { /* ignore */ } // 退出后这次不再自动用微信登录
    try { if (A) { if (A.forget) A.forget(); await A.api('logout', {}); A.reset(null); } else await fetch('/account/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (e) { /* ignore */ }
    if (!sync.dirty) await clearLocal(); else { syncUid = null; setSyncState(''); }
    ME = null; closeModal(); showGuest(); window.scrollTo(0, 0);
    toast('已退出登录');
  }

  /** 在本页盖一层账号页（和 theubai.cn 其他页面一致）；账号脚本没加载到时直接跳转账号页，登好再回来 */
  function openAuth(what) {
    const A = ACC();
    // 在微信里点「用微信登录」会整页跳走再回来：把要做的导出写进地址，回来接着导出（台历本身已存在这台设备上）
    if (pendingExport) history.replaceState(null, '', location.pathname + '?export=' + pendingExport);
    if (A && A.openSheet) A.openSheet(what, SRC);
    else location.href = `/account/?src=${SRC}&next=${encodeURIComponent('/rili/?' + (pendingExport ? 'export=' + pendingExport : 'edit'))}#${what}`; // 台历存在本机，回来接着做
  }
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data) return;
    // 关掉账号页：只有原本登录着、现在退出了，才清掉本机副本；没登录的人在试用，作品留着
    if (e.data.ubai === 'close' || e.data.ubai === 'auth') { if (/[?&]export=/.test(location.search)) history.replaceState(null, '', location.pathname); }
    if (e.data.ubai === 'close') { setTimeout(async () => { if (!loggedIn() && syncUid) { ME = null; if (!sync.dirty) await clearLocal(); else syncUid = null; showGuest(); window.scrollTo(0, 0); } else { renderAcct(); if (!syncUid) setSyncState(''); } loadPlan(); }, 380); return; }
    if (e.data.ubai !== 'auth') return;
    setTimeout(async () => {
      renderAcct(); loadPlan();
      if (!loggedIn()) return;
      if (document.body.classList.contains('guest') || !syncUid) await afterLogin();
      const k = pendingExport; pendingExport = null;
      if (k) runExport(k);
    }, 380);
  });
  const GATE = { press: '导出印刷文件', image: '导出电子版', home: '打印' };
  function gateDialog(kind) {
    modal(`注册后就能${GATE[kind] || '导出'}`, `<p>免费注册 <b>UBAI 前线部署账号</b>，就能导出印刷文件、电子版和打印。</p>`,
      [['登录', 'ghost', () => { pendingExport = kind; closeModal(); openAuth('login'); }], ['免费注册', 'primary', () => { pendingExport = kind; closeModal(); openAuth('register'); }]]);
  }
  const SHARE_URL = 'https://theubai.cn/rili/';
  async function shareSite() {
    const data = { title: '日历工房 · 做一本自己的台历', text: '选尺寸、放照片，免费导出印刷厂能直接用的台历文件。', url: SHARE_URL };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(`${data.title}\n${data.text}\n${data.url}`); toast('链接已复制，发给朋友吧');
    } catch (e) { if (e && e.name !== 'AbortError') toast('复制失败，网址是 ' + SHARE_URL, 5000); }
  }
  function crossCards() {
    return `<div class="cross">
      <a href="/flykick/" target="_blank" rel="noopener"><b>UBAI 飞脚制作部</b><span>想要更专业的设计？企业定制台历、品牌视觉、产品图像，交给飞脚。</span></a>
      <a href="/deploy/" target="_blank" rel="noopener"><b>UBAI 构建部</b><span>想给自己的业务也做一个这样的在线工具？网站、小程序、智能体，交给构建部。</span></a>
    </div>`;
  }

  /* ================= 作品展示：未登录看网站、看台历；要用，先注册 ================= */
  const TPL = window.CAL_TEMPLATES || [];
  const ART = window.CalArt;
  const PENDING_TPL = 'rili.pendingTpl', STARTED = 'rili.started';
  let pendingTpl = null;
  const tplState = (t) => sanitize({ ...DEFAULTS, ...t.s, year: 2027, page: 0, guides: false });
  const pageMonth = (pg) => (pg.kind === 'month' ? pg.month : 0);
  const artCache = new Map();
  const photoCache = new Map();
  /** 照片模板的某一页：取图片原始尺寸，取景中心按模板设定 */
  function photoRec(t, month) {
    const [src, cx, cy] = t.photos[month];
    if (!photoCache.has(src)) photoCache.set(src, new Promise((res, rej) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => rej(new Error('图片加载失败')); im.src = src; }));
    return photoCache.get(src).then((d) => ({ w: d.w, h: d.h, previewUrl: src, exportUrl: src, crop: { zoom: 1, cx, cy } }));
  }
  function artRec(t, month, w) {
    if (t.photos) return photoRec(t, month);
    const k = `${t.id}:${month}:${w}`;
    if (!artCache.has(k)) {
      const h = Math.round(w * 2 / 3);
      artCache.set(k, ART.paintBlob({ seed: t.seed, month, mood: t.mood, w, h }, 0.86).then((b) => {
        const url = URL.createObjectURL(b); return { w, h, previewUrl: url, exportUrl: url, crop: { zoom: 1, cx: 0.5, cy: 0.5 } };
      }));
    }
    return artCache.get(k);
  }
  async function tplPageSvg(t, pg, artW, uid) {
    const rec = await artRec(t, pageMonth(pg), artW);
    return L.renderPage(tplState(t), pg, { preview: false, trimView: true, image: () => rec, uid });
  }
  const fitBox = (r, mw, mh) => { const k = Math.min(mw / r.size.tw, mh / r.size.th); return { w: Math.round(r.size.tw * k), h: Math.round(r.size.th * k) }; };
  function pgEl(r, box, cls) { const d = document.createElement('div'); d.className = 'pg' + (cls ? ' ' + cls : ''); d.style.width = box.w + 'px'; d.style.height = box.h + 'px'; d.innerHTML = r.svg; return d; }

  let galleryBuilt = false;
  async function buildGallery() {
    if (galleryBuilt || !TPL.length || !ART) return; galleryBuilt = true;
    const g = $('gallery'); const SHOW = { landiao: 1, jiasi: 1, yuanshan: 4, zhusha: 3, yehang: 9, shuimo: 11 };
    const cards = TPL.map((t) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'work' + (t.featured ? ' featured' : '');
      b.innerHTML = `<div class="shots"><div class="pg ph" style="width:150px;height:110px"></div></div><div class="meta"><div><b>${t.name}</b><span>${t.note}</span></div><i>翻看 ›</i></div>`;
      b.onclick = () => openViewer(t); g.appendChild(b); return b;
    });
    // 首屏：主图（人物）+ 浮在上面的一页「家私」台历
    const tj = TPL.find((x) => x.id === 'jiasi') || TPL[0]; const psj = L.pagesFor(tplState(tj));
    const rj = await tplPageSvg(tj, psj[1], 1500, 'hj');
    const ha = $('heroArt'); const W = ha.clientWidth || 560;
    const cal = pgEl(rj, fitBox(rj, W * 0.36, 300), 'float'); cal.title = '翻看「家私」台历'; cal.onclick = () => openViewer(tj);
    ha.appendChild(cal);
    const band = $('bandOpen'); if (band) band.onclick = () => openViewer(tj);
    for (let i = 0; i < TPL.length; i++) {
      const t = TPL[i]; const ps = L.pagesFor(tplState(t)); const shots = cards[i].querySelector('.shots');
      const list = ps.length > 1 ? [ps[0], ps[SHOW[t.id] || 1]] : [ps[0]];
      const rs = await Promise.all(list.map((pg, j) => tplPageSvg(t, pg, 900, `g${i}-${j}`)));
      const mw = list.length > 1 ? 150 : 260, mh = t.featured ? 224 : 184;
      shots.replaceChildren(...rs.map((r) => pgEl(r, fitBox(r, mw, mh))));
    }
  }

  // —— 逐页翻看 ——
  let vT = null, vI = 0, vSeq = 0;
  async function renderViewer() {
    const ps = L.pagesFor(tplState(vT)); vI = Math.max(0, Math.min(ps.length - 1, vI));
    $('vLabel').textContent = `${ps[vI].label}　${vI + 1} / ${ps.length}`;
    $('vPrev').disabled = vI === 0; $('vNext').disabled = vI === ps.length - 1;
    const seq = ++vSeq; const r = await tplPageSvg(vT, ps[vI], 1500, 'v' + vI);
    if (seq !== vSeq) return;
    const st = $('vPage').parentNode; const box = fitBox(r, st.clientWidth - 110, st.clientHeight - 36);
    const el = $('vPage'); el.style.width = box.w + 'px'; el.style.height = box.h + 'px'; el.innerHTML = r.svg;
    // 预先画好下一页，翻得顺
    if (vI + 1 < ps.length) artRec(vT, pageMonth(ps[vI + 1]), 1500);
  }
  function openViewer(t) {
    vT = t; vI = 0; $('vName').textContent = t.name; $('vNote').textContent = t.note;
    $('vUse').textContent = '用这个模板';
    $('viewer').hidden = false; requestAnimationFrame(renderViewer);
  }
  const closeViewer = () => { $('viewer').hidden = true; };
  window.addEventListener('resize', () => { if (!$('viewer').hidden) renderViewer(); });
  $('vClose').onclick = closeViewer;
  $('viewer').addEventListener('click', (e) => { if (e.target === $('viewer')) closeViewer(); });
  $('vPrev').onclick = () => { vI--; renderViewer(); };
  $('vNext').onclick = () => { vI++; renderViewer(); };
  $('vUse').onclick = () => useTemplate(vT);
  document.addEventListener('keydown', (e) => {
    if ($('viewer').hidden) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft' && vI > 0) { vI--; renderViewer(); }
    if (e.key === 'ArrowRight') { vI++; renderViewer(); }
  });

  /** 套用模板：不用登录；已经放了照片时先确认 */
  /** 新用户第一次进来看到的样子：「蓝调」的照片，做成最常见的横版 8 寸台历（照片铺满左侧） */
  const STARTER = (() => { const t = TPL.find((x) => x.id === 'landiao') || TPL[0]; return t && { ...t, s: { ...t.s, paper: 'deskL', imgPos: 'left', imgRatio: 0.45, imgFull: true } }; })();
  function useTemplate(t) {
    if (photoKeys().length) {
      modal(`套用「${t.name}」`, `<p>套用后，尺寸、配色、字体会换成「${t.name}」，<b>当前的全部照片会被替换</b>。之后可以再换成你自己的照片。</p>`,
        [['取消', 'ghost', closeModal], ['套用', 'primary', () => { closeModal(); applyTemplate(t); }]]);
    } else applyTemplate(t);
  }
  /** 套用模板：按印刷分辨率重新绘制每一页的配图 */
  let tplSeq = 0;  // 套用模板还在画时又换了别的模板 / 自己换了照片：旧的图晚回来直接丢掉，不盖住新的
  async function applyTemplate(t) {
    const my = ++tplSeq;
    const stale = (key, rec) => { if (my === tplSeq && !images[key]) return false; try { URL.revokeObjectURL(rec.url); if (rec.previewUrl && rec.previewUrl !== rec.url) URL.revokeObjectURL(rec.previewUrl); } catch (e) { /* ignore */ } return true; };
    closeViewer(); enterEditor();
    Object.assign(state, tplState(t), { guides: true, headerText: state.headerText, monthTexts: state.monthTexts, strip: state.strip });
    for (const k of photoKeys()) dropRecord(k); // 企业标志和页眉文字保留
    save(); syncers.forEach((f) => f());
    const ps = pages();
    if (t.photos) {
      renderAll(); let done = 0;
      await Promise.all(ps.map((pg, i) => {
        const [src, cx, cy] = t.photos[pageMonth(pg)];
        return fetch(src).then((r) => r.blob()).then((b) => makeRecord(pg.key, b, src.split('/').pop(), { zoom: 1, cx, cy })).then((rec) => {
          if (stale(pg.key, rec)) return;
          rec.origin = { kind: 'sample', src };
          images[pg.key] = rec; DB.put(rec); done++;
          toast(`正在载入「${t.name}」照片 ${done} / ${ps.length}…`, 0);
          if (i === state.page) renderMain();
          scheduleFilm();
        });
      }));
      if (my !== tplSeq) return;
      try { localStorage.setItem(STARTED, '1'); localStorage.removeItem(PENDING_TPL); } catch (e) { /* ignore */ }
      renderAll();
      toast(`已套用「${t.name}」。示范照片仅供预览，正式印刷请换成你自己的照片`, 5000);
      return;
    }
    // 配图框在 300 DPI 下需要的像素（封面图片区更大，取两者较大者），图片按 3:2 绘制、铺满裁切框
    const need = (ratio) => { const R0 = L.regions({ ...state, imgRatio: ratio }, L.PAPERS[state.paper].w, L.PAPERS[state.paper].h, 3); return R0.img ? Math.max(R0.img.w, R0.img.h * 1.5) : 0; };
    const w = Math.min(4200, Math.max(1200, Math.ceil(Math.max(need(state.imgRatio), need(Math.max(state.imgRatio, 0.62))) / 25.4 * 320)));
    renderAll();
    const order = [state.page, ...ps.map((_, i) => i).filter((i) => i !== state.page)];
    let done = 0;
    toast(`正在绘制「${t.name}」配图…`, 0);
    const h = Math.round(w * 2 / 3);
    await Promise.all(order.map((i) => ART.paintPair({ seed: t.seed, month: pageMonth(ps[i]), mood: t.mood, w, h }, 0.92, 1400)
      .then((r) => makeRecord(ps[i].key, r.blob, `${t.name} · ${ps[i].label}.jpg`, null, { w, h, preview: r.preview }))
      .then((rec) => {
        if (stale(ps[i].key, rec)) return;
        rec.origin = { kind: 'gen', seed: t.seed, month: pageMonth(ps[i]), mood: t.mood };
        images[ps[i].key] = rec; DB.put(rec); done++;
        toast(`正在绘制「${t.name}」配图 ${done} / ${ps.length}…`, 0);
        if (i === state.page) renderMain();
        scheduleFilm();
      })));
    if (my !== tplSeq) return;
    try { localStorage.setItem(STARTED, '1'); localStorage.removeItem(PENDING_TPL); } catch (e) { /* ignore */ }
    renderAll();
    toast(`已套用「${t.name}」。点页面上的照片可以拖动取景，用「选择照片」换成你自己的`, 4500);
  }
  function takePendingTpl() {
    if (pendingTpl) { const t = pendingTpl; pendingTpl = null; return t; }
    try {
      const j = JSON.parse(localStorage.getItem(PENDING_TPL) || 'null');
      if (j && Date.now() - j.at < 86400000) return TPL.find((t) => t.id === j.id) || null;
    } catch (e) { /* ignore */ }
    return null;
  }

  // —— 两种界面 ——
  function enterEditor() {
    document.body.classList.remove('guest', 'show-gallery'); closeViewer();
    renderAcct(); setSyncState(syncUid ? (sync.dirty ? 'pending' : 'saved') : ''); requestAnimationFrame(() => { renderAll(); });
  }
  function showGuest() { document.body.classList.add('guest'); renderAcct(); buildGallery(); }
  /** 不用注册就开始做：直接进入编辑；第一次来先给一本好看的样子 */
  function startEditing() {
    enterEditor();
    if (!photoKeys().length && STARTER) return applyTemplate(STARTER);
    try { localStorage.setItem(STARTED, '1'); } catch (e) { /* ignore */ }
  }
  const startedHere = () => { try { return !!localStorage.getItem(STARTED); } catch (e) { return false; } };
  async function afterLogin(stayHome) {
    if (stayHome) renderAcct(); else enterEditor(); // 刷新前停在首页：同步照做，画面留在首页
    await syncOnLogin();  // 先对齐账号里的台历，再处理模板
    loadWorks().catch(() => {}); // 作品名用在画面标题和导出文件名上
    const pg = pendingGift(); // 打开了别人送的链接
    if (pg) { if (pg.accept) return acceptGift(pg.token); return giftIn(pg.token); }
    if (drawerOn()) renderWorks();
    const t = takePendingTpl();
    if (t) { try { localStorage.removeItem(PENDING_TPL); } catch (e) { /* ignore */ } return useTemplate(t); } // 已有台历时会先确认
    if (!photoKeys().length && STARTER && !stayHome) return applyTemplate(STARTER); // 账号里还没有台历：先给一本好看的样子，再换照片（在首页时等点「回到我的台历」再给）
    try { localStorage.setItem(STARTED, '1'); } catch (e) { /* ignore */ }
  }
  document.querySelectorAll('[data-auth]').forEach((b) => b.addEventListener('click', () => openAuth(b.dataset.auth)));
  document.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', startEditing));
  $('bandUse').onclick = () => useTemplate(TPL.find((x) => x.id === 'jiasi') || TPL[0]);
  $('openGallery').onclick = () => { document.body.classList.add('show-gallery'); buildGallery(); window.scrollTo(0, 0); };
  // 左上角「历 日历工房」：回到首页（编辑中的台历不受影响，首页上点「回到我的台历」继续）
  document.querySelectorAll('.home-link').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); goHome(); }));
  // 首页和编辑页各有自己的网址：首页 /rili/，编辑页 /rili/?edit（刷新、前进后退都停在对的那一页）
  const goEditor = () => {
    if (!photoKeys().length && STARTER) return startEditing(); // 账号里还没有台历：先给一本好看的样子
    document.body.classList.remove('show-gallery'); requestAnimationFrame(() => { renderAll(); });
  };
  const goHome = () => {
    closeViewer(); closeDrawer();
    if (!document.body.classList.contains('guest')) { document.body.classList.add('show-gallery'); buildGallery(); }
    window.scrollTo(0, 0);
  };
  $('backToEditor').onclick = goEditor;
  const onHomeView = () => document.body.classList.contains('guest') || document.body.classList.contains('show-gallery');
  let urlReady = false, popping = false;
  function syncUrl(push) {
    const want = location.pathname + (onHomeView() ? '' : '?edit');
    if (location.pathname + location.search === want) return;
    if (push) history.pushState(null, '', want); else history.replaceState(null, '', want);
  }
  new MutationObserver(() => { if (urlReady) syncUrl(!popping); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('popstate', () => {
    const wantEdit = new URLSearchParams(location.search).has('edit');
    popping = true;
    if (wantEdit && onHomeView()) { if (document.body.classList.contains('guest')) syncUrl(false); else goEditor(); }
    else if (!wantEdit && !onHomeView()) goHome();
    popping = false;
  });

  /* ================= 导出 ================= */
  let toastTimer = 0;
  /** 小提示；action = [按钮文字, 点了做什么]（可选） */
  function toast(msg, ms = 3000, action) {
    const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer);
    if (action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = action[0]; b.onclick = () => { t.hidden = true; action[1](); }; t.append(b); }
    if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  function modal(title, body, actions) {
    $('modalTitle').textContent = title; $('modalBody').innerHTML = body;
    const box = $('modalActions'); box.replaceChildren();
    for (const [label, cls, fn] of actions) { const b = document.createElement('button'); b.className = 'btn ' + (cls || ''); b.textContent = label; b.onclick = fn; box.appendChild(b); }
    $('modal').hidden = false;
  }
  const closeModal = () => { $('modal').hidden = true; };
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal') && !busy) closeModal(); });

  // 导出文件名：用作品名（发给印厂时几个客户的文件不会混）；没有名字时照旧「2027年台历_横版台历」
  const workName = () => { const nm = syncUid ? curName() : null; return nm ? nm.replace(/[\\/:*?"<>|\s·]+/g, '_').replace(/^_+|_+$/g, '') || 'calendar' : `${state.year}年${state.mode === 'set' ? '台历' : '年历'}_${L.PAPERS[state.paper].name.replace(/\s·\s/g, '')}`; };
  async function ensureExportUrls(ps) {
    for (const r of [...ps.map((pg) => resolveImg(pg.key)), logoRec(), qrRec()]) if (r && !r.exportUrl) r.exportUrl = await X.blobToDataUrl(r.blob);
  }
  const exportCtx = (pg, extra) => ({ preview: false, interactive: false, image: resolveImg, logo: logoRec, qr: qrRec, uid: 'x' + pg.key, title: `${workName()} ${pg.label}`, ...creditCtx(), ...extra });
  let busy = false;

  async function runExport(kind) {
    if (busy) return;
    if (!loggedIn()) return gateDialog(kind); // 做、看、截图都不用注册；带走成果（导出）时才注册
    if (kind === 'image') return digitalDialog();
    if (kind === 'home') return homePrintDialog();
    if (kind === 'press') return pressDialog();
  }

  /* ================= 电子版：公众号、朋友圈、壁纸 =================
   * 和印刷页同一套版式（所见即所得、字号规则不变），不带出血、裁切线和参考线；RGB，JPG。
   * 清晰度按长边像素：标准 2560、4K 3840。4K 要照片本身够大，不够就灰掉并说明。 */
  const DG = [{ v: 2560, name: '标准', note: '长边 2560 像素，公众号、朋友圈都清楚' }, { v: 3840, name: '4K', note: '长边 3840 像素，适合电脑大屏、4K 壁纸' }];
  function dgGeom(withStrip) {
    const r0 = L.renderPage(state, pages()[0], { preview: false, trimView: true, ...creditCtx() });
    const defs = withStrip ? L.piecesFor(state) : [];
    const tw = r0.size.tw, th = r0.size.th;
    const above = defs.filter((d) => d.pos === 'above'), below = defs.filter((d) => d.pos === 'below');
    const ph = defs.reduce((a, d) => a + d.h, 0);
    return { tw, th, ph, above, below, longMm: Math.max(tw, th + ph) };
  }
  /** 某个清晰度下，哪些页的照片不够清楚（照片像素 / 印在图上的大小） */
  function dgLowPhotos(longPx, withStrip) {
    const g = dgGeom(withStrip); const ppi = longPx / (g.longMm / 25.4);
    return pages().filter((pg) => { if (!resolveImg(pg.key)) return false; const d = L.renderPage(state, pg, { image: resolveImg }).report.imageDpi; return d && d < ppi * 0.85; }).map((pg) => pg.label);
  }
  function digitalDialog() {
    const ps = pages(); const cur = curPage();
    const o = { size: 2560, scope: ps.length > 1 ? 'all' : 'cur', strip: L.piecesFor(state).length > 0 };
    const pcDefs = L.piecesFor(state); const pcName = pcDefs.map((d) => d.name.replace('广告位', '')).join('、');
    const sizeTip = () => {
      const low = dgLowPhotos(o.size, o.strip); const d = DG.find((x) => x.v === o.size);
      const low4k = dgLowPhotos(3840, o.strip);
      const b4 = $('dgSize').querySelector('[data-v="3840"]'); b4.disabled = low4k.length > 0;
      b4.title = low4k.length ? '照片不够大，导出 4K 会发虚' : '';
      if (o.size === 3840 && low4k.length) { o.size = 2560; syncSeg(); return sizeTip(); }
      let t = d.note;
      if (low.length) t += `。${low.slice(0, 3).join('、')}${low.length > 3 ? '等页' : ''}的照片偏小，图片会略糊`;
      if (low4k.length && o.size === 2560) t += `。4K 需要更大的照片（用手机或相机拍的原图，不要用微信聊天里转发的）`;
      $('dgTip').textContent = t + '。';
    };
    const syncSeg = () => { document.querySelectorAll('#dgSize button, #dgScope button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(b.closest('#dgSize') ? o.size : o.scope))); };
    modal('导出电子版', `<p>用在公众号推文、朋友圈，或者做手机、电脑壁纸。和印刷版同一套版式，不带出血和裁切线。</p>
      <div class="opt"><span>清晰度</span><div class="seg" id="dgSize">${DG.map((d) => `<button type="button" data-v="${d.v}">${d.name}</button>`).join('')}</div></div>
      <p class="tip" id="dgTip"></p>
      ${ps.length > 1 ? `<div class="opt"><span>导出</span><div class="seg" id="dgScope"><button type="button" data-v="all">全部 ${ps.length} 张</button><button type="button" data-v="cur">只要「${cur.label}」</button></div></div>` : ''}
      ${pcDefs.length ? `<label class="switch" style="margin-top:14px"><input type="checkbox" id="dgStrip" checked><i aria-hidden="true"></i>每张带上${pcName}</label>` : ''}
      <div class="progress" id="dgBar" hidden><i></i></div><p class="hint" id="dgMsg"></p>`,
      [['取消', 'ghost', () => { if (!busy) closeModal(); }], ['开始导出', 'primary', (e) => { e.target.disabled = true; digitalExport(o); }]]);
    $('dgSize').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; o.size = +b.dataset.v; syncSeg(); sizeTip(); };
    if ($('dgScope')) $('dgScope').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; o.scope = b.dataset.v; syncSeg(); };
    if ($('dgStrip')) $('dgStrip').onchange = (e) => { o.strip = e.target.checked; sizeTip(); };
    syncSeg(); sizeTip();
  }
  async function digitalExport(o) {
    busy = true;
    const bar = $('dgBar'), msg = $('dgMsg'); bar.hidden = false;
    const setP = (f, t) => { bar.firstElementChild.style.width = Math.round(f * 100) + '%'; msg.textContent = t; };
    try {
      const all = pages(); const ps = o.scope === 'cur' ? [curPage()] : all;
      await ensureExportUrls(ps);
      const g = dgGeom(o.strip); const k = o.size / g.longMm; const dpi = k * 25.4;
      const pxW = Math.round(g.tw * k), pagePxH = Math.round(g.th * k), piecePxH = Math.round(g.ph * k);
      const pieceSvg = (d) => ({ svg: L.renderPiece(state, d.id, { preview: false, trimView: true, logo: logoRec, qr: qrRec, px: dpi }).svg, h: Math.round(d.h * k) });
      const above = g.above.map(pieceSvg), below = g.below.map(pieceSvg);
      const files = [];
      for (let i = 0; i < ps.length; i++) {
        const pg = ps[i];
        setP(i / ps.length, `正在生成 ${pg.label}（${i + 1}/${ps.length}）…`);
        const svg = L.renderPage(state, pg, exportCtx(pg, { px: dpi, trimView: true })).svg;
        const layers = []; let y = 0;
        for (const p of above) { layers.push({ svg: p.svg, y, h: p.h }); y += p.h; }
        layers.push({ svg, y, h: pagePxH }); y += pagePxH;
        for (const p of below) { layers.push({ svg: p.svg, y, h: p.h }); y += p.h; }
        const blob = await X.composeJpeg(layers, pxW, y, 0.92);
        const tag = pg.kind === 'cover' ? '00_封面' : pg.kind === 'year' ? (pg.back ? '99_封底' : '全年') : (pg.pair ? `${String(pg.month).padStart(2, '0')}-${String(pg.month + 1).padStart(2, '0')}月` : String(pg.month).padStart(2, '0') + '月') + (pg.back ? '_背面' : '');
        files.push({ name: `${workName()}_${tag}.jpg`, data: blob });
      }
      setP(0.98, '正在打包…');
      if (files.length === 1) X.download(files[0].data, files[0].name);
      else X.download(await X.makeZip(files), `${workName()}_电子版.zip`);
      const mb = files.reduce((a, f) => a + f.data.size, 0) / 1048576;
      setP(1, `完成：${files.length} 张，每张 ${pxW}×${pagePxH + piecePxH} 像素，共 ${mb.toFixed(1)} MB。`);
      $('modalActions').replaceChildren(Object.assign(document.createElement('button'), { className: 'btn primary', textContent: '好的', onclick: () => { closeModal(); giftTip(); } }));
    } catch (err) {
      console.error(err); setP(0, '导出失败：' + (err.message || err) + '。可尝试选「标准」清晰度，或用电脑上的 Chrome / Edge。');
    } finally { busy = false; }
  }

  function homePrintDialog() {
    const P = L.PAPERS[state.paper];
    modal('家用打印', `<p>将按实际尺寸打印全部 ${pages().length} 页。在打印窗口中请设置：</p>
      <ul><li>纸张：${P.kind === 'wall' && P.w === 210 ? 'A4' : P.kind === 'wall' ? 'A3' : 'A4（台历尺寸会印在 A4 纸上，沿边裁下即可）'}</li><li>缩放：100% 或「实际大小」</li><li>边距：无；勾选「背景图形」</li></ul>
      <p class="hint">家用打印机无法印到纸边，铺满纸边的照片边缘会留白。正式印刷请用「导出印刷文件」。</p>`,
      [['取消', 'ghost', closeModal], ['打开打印窗口', 'primary', () => { closeModal(); homePrint(); }]]);
  }
  async function homePrint() {
    const ps = pages(); await ensureExportUrls(ps);
    const rs = ps.map((pg) => L.renderPage(state, pg, exportCtx(pg, { trimView: true })));
    const { tw, th } = rs[0].size;
    $('printPageStyle').textContent = `@page { size: ${tw}mm ${th}mm; margin: 0; } @media print { #printRoot .print-page { width: ${tw}mm; height: ${th}mm; } #printRoot svg { width: ${tw}mm; height: ${th}mm; } }`;
    $('printRoot').innerHTML = rs.map((r) => `<div class="print-page">${r.svg}</div>`).join('');
    const urls = [...new Set(ps.map((pg) => resolveImg(pg.key)).filter(Boolean).map((r) => r.exportUrl))];
    await Promise.all(urls.map((u) => new Promise((res) => { const i = new Image(); i.onload = i.onerror = res; i.src = u; })));
    await new Promise((r) => setTimeout(r, 150));
    window.print();
  }
  window.addEventListener('afterprint', () => { $('printRoot').innerHTML = ''; });

  /**
   * 尺寸口径照行业习惯：台历说的尺寸是「内页」，底座另标（同宽，连底座约高 3 厘米）；
   * 普通挂历标「成品」（内页就是成品）；福牌挂历内页、成品分开标（成品含上牌、下牌）。
   */
  function standHeight(P) { // 台历连底座的正面高度：内页后仰 12 度 + 底座正面（有企业信息时 = 广告位高）
    const lip = state.strip.on ? L.stripPiece(state).h : 20;
    return Math.round(((P.h + 3) * Math.cos(12 * Math.PI / 180) + lip) / 5) * 5;
  }
  /**
   * 交印厂时要另出文件的部件。福牌挂历只负责内页：福牌（上牌、下牌）用印厂现成款，画面上的福牌只是示意；
   * 开了企业信息时，另给一份下牌广告位的参考稿，印厂照着烫金或丝印。
   */
  const pressPieces = () => { const P = L.PAPERS[state.paper]; return P.fu ? (state.strip.on ? L.piecesFor(state).filter((d) => d.id === 'fuBottom').map((d) => ({ ...d, name: '广告位参考稿' })) : []) : L.piecesFor(state); };
  function sizeLines(P) {
    if (P.kind === 'desk') return [['内页尺寸', `${P.w} × ${P.h} 毫米`], ['连底座', `约 ${P.w} × ${standHeight(P)} 毫米（底座与内页同宽，以印厂台架为准）`]];
    if (P.fu) return [['内页尺寸', `${P.w} × ${P.h} 毫米（以所选福牌款式的内页尺寸为准）`], ['福牌', `用印厂现成的大六开福牌（成品约 ${P.w}×${L.FU.top + P.h + L.FU.band} 毫米），本文件只含 12 张内页`]];
    return [['成品尺寸', `${P.w} × ${P.h} 毫米`]];
  }
  const sizeShort = (P) => P.kind === 'desk' ? `内页 ${P.w}×${P.h} 毫米（连底座约 ${P.w}×${standHeight(P)}）` : P.fu ? `内页 ${P.w}×${P.h} 毫米（成品约 ${P.w}×${L.FU.top + P.h + L.FU.band}）` : `成品 ${P.w}×${P.h} 毫米`;
  function pressSpec() {
    const P = L.PAPERS[state.paper]; const ps = pages();
    const top = Math.max(state.margin, P.bindSafe);
    return [
      ['作品', `${state.year} 年${state.mode === 'set' ? (P.kind === 'desk' ? '台历' : '挂历') : '年历海报'}（${P.name}）`],
      ...(state.mode === 'set' ? sizeLines(P) : [['成品尺寸', `${P.w} × ${P.h} 毫米`]]),
      ['文件尺寸', `${P.w + 6} × ${P.h + 6} 毫米（四边各含 3 毫米出血），页面外侧带裁切线`],
      ['页数', state.mode === 'set' && state.duplex && P.kind === 'desk' ? '26 页：13 张双面印刷（第 1、3、5… 页为正面，第 2、4、6… 页为背面）' : state.mode === 'set' ? (P.fu ? '12 页：1–12 月内页，单面印刷（福牌用印厂现成款，不在本文件里）' : ps.some((p) => p.pair) ? '7 页（7P）：封面 + 6 张，每张两个月（1–2 月 … 11–12 月），单面印刷' : `${ps.length} 页：封面 + 1–12 月，单面印刷`) : '1 页，单面印刷'],
      ['色彩', 'CMYK；10 磅以下的小字只用黑色（K）一色印刷；总墨量不超过 300%，铜版纸、哑粉纸均可'],
      ['分辨率', `${state.dpi} DPI`],
      ...(state.mode === 'set' && state.duplex && P.kind === 'desk' ? [['双面', '背面与正面同一边朝上（天头对天头），装订在顶边：翻到支架背面时，背面的字是正的']] : []),
      ['装订', P.fu ? `12 张内页装在现成福牌的下牌上（YO 圈或钉条），往上翻；距顶边 ${top} 毫米内无文字` : state.mode === 'set' ? `顶部双线圈（W 圈）${P.kind === 'desk' ? '，配三角台历底座' : '，配挂钩'}；距顶边 ${top} 毫米内无文字，可放心打孔` : '无需装订'],
      ['建议纸张', P.fu ? '内页 70–105 克书纸或铜版纸（以所选福牌款式为准）' : P.kind === 'desk' ? '内页 200–250 克铜版纸或哑粉纸；底座 1.5–2 毫米灰板裱糊' : '157–200 克铜版纸或哑粉纸'],
      ...pressPieces().map((d) => [d.name, d.id === 'base'
        ? `另附「底座广告位」印刷文件：${d.W}×${Math.round(d.h)} 毫米（含出血另加 3 毫米），印在三角底座正面下方、内页下沿以下的位置`
        : d.id === 'board' ? `另附「挂板」印刷文件：${d.W}×${Math.round(d.h)} 毫米（含出血另加 3 毫米），裱灰板后装在挂历顶部；顶部中央留挂钩孔，底部 ${P.bindSafe} 毫米内为装订孔区，无文字`
        : d.id === 'fuTop' ? `另附「上牌（福牌）」印刷文件：${d.W}×${Math.round(d.printH)} 毫米（含出血另加 3 毫米），裱灰板（银行规格约 1400 克）；顶部中央留挂钩孔`
        : `福牌下牌广告位 ${d.W}×${Math.round(d.h)} 毫米的排版（另附一份 PDF），请照此在现成福牌上烫金或丝印，颜色、工艺按所选福牌款式`]),
      ['色彩提示', '本文件为通用 CMYK 转换，未嵌入 ICC。对颜色要求高时，请印厂先出数码样确认'],
      ['出品', '日历工房（theubai.cn/rili/）· UBAI 构建部 构建 × UBAI 飞脚制作部 设计']
    ];
  }
  function pressDialog() {
    const ps = pages();
    const missing = state.imgPos !== 'none' ? ps.filter((pg) => !resolveImg(pg.key)).map((pg) => pg.label) : [];
    // 给用户看的只说人话：页数、包含什么；CMYK、分辨率、出血等技术参数写在包里的「印刷说明」给印厂看
    const P = L.PAPERS[state.paper];
    const pagesTxt = state.mode !== 'set' ? '1 页' : P.fu ? '12 页' : `${ps.length} 页`;
    const pieces = pressPieces().map((d) => d.name).join('、');
    const items = [`印刷文件：${P.name}，${pagesTxt}${P.fu ? '（只有内页，福牌用印厂现成款）' : ''}`, ...(pieces ? [P.fu ? '广告位参考稿（印厂照着烫金或丝印）' : `${pieces}的印刷文件`] : []), '印刷说明（尺寸、纸张、装订等，给印厂看）'];
    modal('导出印刷文件', `<p>生成一个文件包，直接发给印刷厂就行：</p><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>
      ${missing.length ? `<p class="hint" style="color:var(--accent)">注意：${missing.slice(0, 5).join('、')}${missing.length > 5 ? ' 等' : ''}还没有照片，这些页的照片位置会是空白。</p>` : ''}
      <div class="progress" id="pressBar" hidden><i></i></div><p class="hint" id="pressMsg"></p>`,
      [['取消', 'ghost', () => { if (!busy) closeModal(); }], ['开始生成', 'primary', (e) => { e.target.disabled = true; pressExport(); }]]);
  }
  async function pressExport() {
    busy = true;
    const bar = $('pressBar'), msg = $('pressMsg'); bar.hidden = false;
    const setP = (f, t) => { bar.firstElementChild.style.width = Math.round(f * 100) + '%'; msg.textContent = t; };
    try {
      const ps = pages(); await ensureExportUrls(ps);
      const P = L.PAPERS[state.paper]; const dpi = state.dpi; const out = [];
      for (let i = 0; i < ps.length; i++) {
        const pg = ps[i];
        setP(i / (ps.length + 0.5), `正在处理 ${pg.label}（${i + 1}/${ps.length}）：转换为 CMYK…`);
        const r = L.renderPage(state, pg, exportCtx(pg, { px: dpi }));
        const pxW = Math.round(r.size.fullW / 25.4 * dpi), pxH = Math.round(r.size.fullH / 25.4 * dpi);
        const data = await PR.rasterize(r.svg, pxW, pxH);
        const jpg = await PR.encodeCmykJpeg(data, 92);
        const slug = await PR.makeSlug(`${workName()} · ${pg.label}（${i + 1}/${ps.length}）　成品 ${P.w}×${P.h} 毫米 · 出血 3 毫米 · CMYK ${dpi} DPI　　日历工房 · UBAI 构建部 × UBAI 飞脚制作部`, P.w - 20);
        out.push({ jpg, pxW, pxH, slug });
      }
      setP(0.96, '正在打包…');
      const pdf = PR.buildPdf(out, { trimW: P.w, trimH: P.h, bleed: 3, title: workName() });
      const spec = pressSpec();
      const note = `日历工房 · 印刷说明\r\n\r\n${spec.map(([k, v]) => `${k}：${v}`).join('\r\n')}\r\n\r\n文件：印刷文件.pdf（每页已设置 TrimBox 成品框与 BleedBox 出血框）\r\n生成日期：${new Date().toLocaleDateString('zh-CN')}\r\n`;
      const files = [{ name: `${workName()}_印刷文件.pdf`, data: pdf }];
      for (const d of pressPieces()) { // 底座 / 挂板 / 福牌广告位：各自单独一份文件（成品尺寸不同）
        setP(0.98, `正在生成${d.name}…`);
        const pr = L.renderPiece(state, d.id, { preview: false, logo: logoRec, qr: qrRec, px: dpi }, d.id !== 'fuBottom');
        const pxW = Math.round(pr.size.fullW / 25.4 * dpi), pxH = Math.round(pr.size.fullH / 25.4 * dpi);
        const jpg = await PR.encodeCmykJpeg(await PR.rasterize(pr.svg, pxW, pxH), 92);
        const slug = await PR.makeSlug(d.id === 'fuBottom' ? `${workName()} · 广告位参考稿　${d.W}×${Math.round(pr.size.h)} 毫米 · 印厂按此在福牌下牌上烫金或丝印` : `${workName()} · ${d.name}　成品 ${d.W}×${Math.round(pr.size.h)} 毫米 · 出血 3 毫米 · CMYK ${dpi} DPI`, d.W - 12);
        files.push({ name: `${workName()}_${d.id === 'fuBottom' ? '广告位参考稿' : d.name.replace(/[（）]/g, '')}.pdf`, data: PR.buildPdf([{ jpg, pxW, pxH, slug }], { trimW: d.W, trimH: pr.size.h, bleed: 3, title: `${workName()} ${d.name}` }) });
      }
      files.push({ name: '印刷说明.txt', data: '﻿' + note });
      const zip = await X.makeZip(files);
      X.download(zip, `${workName()}_交印厂.zip`);
      setP(1, `完成：PDF ${(pdf.size / 1048576).toFixed(1)} MB。把这个 ZIP 直接发给印刷厂即可。`);
      $('pressMsg').insertAdjacentHTML('afterend', crossCards());
      $('modalActions').replaceChildren(
        Object.assign(document.createElement('button'), { className: 'btn ghost', textContent: '推荐给朋友', onclick: shareSite }),
        Object.assign(document.createElement('button'), { className: 'btn primary', textContent: '好的', onclick: () => { closeModal(); giftTip(); } }));
    } catch (err) {
      console.error(err); setP(0, '生成失败：' + (err.message || err) + '。可尝试关闭其他标签页后重试，或使用电脑上的 Chrome / Edge。');
    } finally { busy = false; }
  }

  /* ================= 启动 ================= */
  /** 微信里打开、没登录、以前在这台手机上做过台历：悄悄用微信认一次（这个微信连着账号就直接登录，没连着就原样回来，不打扰） */
  const WX_TRY = 'rili.wxtry';
  function wxQuiet() {
    if (!/MicroMessenger/i.test(navigator.userAgent) || loggedIn() || !startedHere()) return false;
    const q = new URLSearchParams(location.search);
    if (q.has('wx') || q.has('out') || q.has('gift')) return false;
    try { if (sessionStorage.getItem(WX_TRY) || sessionStorage.getItem('ubai-no-auto')) return false; sessionStorage.setItem(WX_TRY, '1'); } catch (e) { return false; }
    location.replace('/account/api/wx/start?quiet=1&next=' + encodeURIComponent(location.pathname + location.search));
    return true;
  }
  async function boot() {
    if (wxQuiet()) return;
    buildControls();
    if (farPay() && $('photoTip')) $('photoTip').textContent = '拖动取景 · 双指缩放'; // 手机、平板没有滚轮
    syncers.forEach((f) => f());
    bindViewZoom(); bindCanvas();
    const guestBack = !loggedIn() && !sync.uid && startedHere(); // 没注册、在这台设备上做过：直接回到编辑
    if (loggedIn() || guestBack) document.body.classList.remove('guest');
    const q0 = new URLSearchParams(location.search); // 打开 /rili/ 是首页；/rili/?edit 才进编辑（导出、收礼物、刚确认邮箱也直接进编辑）
    if ((loggedIn() || guestBack) && !['edit', 'export', 'gift', 'verified'].some((k) => q0.has(k))) { document.body.classList.add('show-gallery'); buildGallery(); }
    if (loggedIn()) renderAll(); else if (!guestBack) showGuest();
    const recs = await DB.all();
    for (const r of recs || []) { if (r && r.blob) { try { images[r.key] = await makeRecord(r.key, r.blob, r.name, r.crop); images[r.key].origin = r.origin || null; } catch (e) { /* 忽略损坏记录 */ } } }
    if (recs && recs.length && (loggedIn() || guestBack)) renderAll();
    syncLogo(); syncQr();
    if (guestBack) { renderAcct(); setSyncState(''); }
    lastSig = sig(); save();
    if (!loggedIn() && sync.uid && !sync.dirty) await clearLocal(); // 在别处退出过：清掉本机副本
    renderAcct();
    const q = new URLSearchParams(location.search);
    const gt = q.get('gift');
    if (gt && /^[A-Za-z0-9_-]{12}$/.test(gt)) { setPendingGift({ token: gt }); history.replaceState(null, '', location.pathname); if (!loggedIn()) giftIn(gt); }
    if (loggedIn()) { afterLogin(document.body.classList.contains('show-gallery')); loadPlan(); }
    if (q.get('verified') === '1') toast('邮箱已确认，开始做你的台历吧');
    if (q.get('out') === '1') toast('已退出登录');
    if (q.get('wx') === 'in' && loggedIn()) toast('已用微信登录');
    const ex = q.get('export');
    if (ex && GATE[ex]) { if (loggedIn()) setTimeout(() => runExport(ex), 600); else gateDialog(ex); }
    if (q.has('verified') || q.has('export') || q.has('out') || q.has('wx')) history.replaceState(null, '', location.pathname);
    syncUrl(false); urlReady = true;
  }
  // 自动化验收用
  window.__rlgf = { get sync() { return sync; }, push, get state() { return state; }, images, renderAll, placeFiles, goPage, pressSpec, pages, exportCtx, ensureExportUrls, resolveImg };
  boot();
})();
