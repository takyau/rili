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
  const RECOMMEND = { deskL: ['left', 0.42], deskS: ['left', 0.42], deskP: ['top', 0.45], wallA4: ['top', 0.45], wallA3: ['top', 0.45] };
  const DEFAULTS = {
    year: 2027, mode: 'set', page: 0, paper: 'deskL', weekStart: 1, margin: 10, grid: 'rows',
    imgPos: 'left', imgRatio: 0.42, imgFull: false,
    headerText: '', font: 'song', theme: 'xuan', textScale: 1,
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
  const num = (v, a, b, d) => { const n = +v; return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
  function sanitize(raw) {
    const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
    s.year = num(s.year, C.YEAR_MIN, C.YEAR_MAX, 2027) | 0;
    s.mode = pick(s.mode, ['set', 'yearOne'], 'set');
    s.page = num(s.page, 0, 12, 0) | 0;
    s.paper = L.PAPERS[s.paper] ? s.paper : DEFAULTS.paper;
    s.weekStart = +s.weekStart === 0 ? 0 : 1;
    s.margin = num(s.margin, 8, 20, 10);
    s.grid = pick(s.grid, ['rows', 'box', 'none'], 'rows');
    s.imgPos = pick(s.imgPos, ['top', 'bottom', 'left', 'right', 'none'], 'left');
    s.imgRatio = num(s.imgRatio, 0.25, 0.7, 0.42);
    s.font = pick(s.font, ['song', 'hei', 'kai'], 'song');
    s.theme = L.THEMES[s.theme] ? s.theme : 'xuan';
    s.textScale = num(s.textScale, 0.85, 1.3, 1);
    s.dpi = pick(+s.dpi, [300, 350], 300);
    s.headerText = typeof s.headerText === 'string' ? s.headerText.slice(0, 30) : '';
    if (LEGACY.test(s.headerText)) s.headerText = '';
    for (const k of ['imgFull', 'showLunar', 'showFestivals', 'showTerms', 'showRest', 'restTint', 'guides']) s[k] = !!s[k];
    const clean = {}; for (const k in DEFAULTS) clean[k] = s[k];
    return clean;
  }
  purgeLegacyStorage();
  let state;
  try { state = sanitize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); } catch (e) { state = sanitize(null); }
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 存储满 */ } }, 200); };

  /* ================= 照片（IndexedDB，只存在本机） ================= */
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
      put: (r) => tx('readwrite', (st) => st.put({ key: r.key, blob: r.blob, w: r.w, h: r.h, name: r.name, crop: r.crop })).catch(() => {}),
      del: (key) => tx('readwrite', (st) => st.delete(key)).catch(() => {}),
      all: () => tx('readonly', (st) => st.getAll()).catch(() => [])
    };
  })();
  async function makeRecord(key, blob, name, crop) {
    const url = URL.createObjectURL(blob);
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('这张图片无法读取')); i.src = url; });
    const w = im.naturalWidth, h = im.naturalHeight;
    let previewUrl = url;
    const MAXP = 2400;
    if (Math.max(w, h) > MAXP) {
      const k = MAXP / Math.max(w, h);
      const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      const small = await new Promise((res) => cv.toBlob(res, blob.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
      if (small) previewUrl = URL.createObjectURL(small);
    }
    return { key, blob, name, w, h, url, previewUrl, exportUrl: null, crop: crop || { zoom: 1, cx: 0.5, cy: 0.5 } };
  }
  function dropRecord(key) {
    const r = images[key]; if (!r) return;
    if (!Object.values(images).some((o) => o !== r && o.url === r.url)) { URL.revokeObjectURL(r.url); if (r.previewUrl !== r.url) URL.revokeObjectURL(r.previewUrl); }
    delete images[key]; DB.del(key);
  }
  const resolveImg = (key) => images[key] || images.all || null;

  /* ================= 页面 ================= */
  const pages = () => L.pagesFor(state);
  const curPage = () => { const ps = pages(); return ps[Math.min(state.page, ps.length - 1)]; };
  function goPage(i) {
    const n = pages().length; const p = Math.max(0, Math.min(n - 1, i));
    if (p === state.page) return;
    state.page = p; save(); renderMain(); markFilm(); updateInfo();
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
    for (const [k, p] of Object.entries(L.PAPERS)) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'size'; b.dataset.v = k;
      const sc = 46 / Math.max(p.w, p.h);
      b.innerHTML = `<span class="shape" style="width:${Math.round(p.w * sc)}px;height:${Math.round(p.h * sc)}px"></span><b>${p.name}</b><small>${p.w / 10}×${p.h / 10} 厘米</small>`;
      b.title = p.note; sz.appendChild(b);
    }
    sz.addEventListener('click', (e) => {
      const b = e.target.closest('.size'); if (!b || b.dataset.v === state.paper) return;
      state.paper = b.dataset.v; [state.imgPos, state.imgRatio] = RECOMMEND[state.paper]; onChange('paper');
    });
    syncers.push(() => sz.querySelectorAll('.size').forEach((b) => b.classList.toggle('on', b.dataset.v === state.paper)));

    for (let y = C.YEAR_MIN; y <= C.YEAR_MAX; y++) $('year').add(new Option(`${y} 年（${C.ganzhiYear(y)}${C.zodiacOf(y)}年）`, y));
    $('year').addEventListener('change', (e) => { state.year = +e.target.value; onChange('year'); });
    syncers.push(() => { $('year').value = state.year; });

    segment('mode', 'mode'); segment('imgPos', 'imgPos'); segment('font', 'font'); segment('weekStart', 'weekStart', Number); segment('grid', 'grid');

    const range = (id, key, out, fmt) => {
      $(id).addEventListener('input', (e) => { state[key] = +e.target.value; onChange(key); });
      syncers.push(() => { $(id).value = state[key]; if (out) $(out).textContent = fmt(state[key]); });
    };
    range('imgRatio', 'imgRatio', 'ratioOut', (v) => Math.round(v * 100) + '%');
    range('textScale', 'textScale', 'scaleOut', (v) => Math.round(v * 100) + '%');
    const check = (id) => { $(id).addEventListener('change', (e) => { state[id] = e.target.checked; onChange(id); }); syncers.push(() => { $(id).checked = state[id]; }); };
    ['imgFull', 'showLunar', 'showFestivals', 'showTerms', 'showRest', 'restTint', 'guides'].forEach(check);
    $('headerText').addEventListener('input', (e) => { state.headerText = e.target.value.replace(/[\r\n]/g, '').slice(0, 30); onChange('headerText'); });
    syncers.push(() => { if (document.activeElement !== $('headerText')) $('headerText').value = state.headerText; });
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
      const rec = await makeRecord('all', r.blob, r.name, { ...r.crop }); if (images.all) dropRecord('all');
      images.all = rec; DB.put(rec); toast('已用于所有还没有照片的页面'); renderAll();
    });

    $('prev').addEventListener('click', () => goPage(state.page - 1));
    $('next').addEventListener('click', () => goPage(state.page + 1));
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea') || !$('modal').hidden) return;
      if (e.key === 'ArrowLeft') goPage(state.page - 1);
      if (e.key === 'ArrowRight') goPage(state.page + 1);
      if (e.key === 'Escape') hidePop();
    });
    $('film').addEventListener('click', (e) => { const t = e.target.closest('.thumb'); if (t) goPage(+t.dataset.i); });

    $('lookup').addEventListener('change', (e) => { $('lookupResult').innerHTML = e.target.value ? dayDetailHtml(e.target.value) : ''; });
    document.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => runExport(b.dataset.export)));
  }

  /** 选多张照片：从当前页开始依次放入 */
  async function placeFiles(files) {
    const ok = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (!ok.length) { toast('请选择 JPG、PNG 或 WebP 照片'); return; }
    ok.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    const ps = pages(); let i = state.page; let placed = 0;
    for (const f of ok) {
      if (i >= ps.length) break;
      try {
        const key = ps[i].key; const rec = await makeRecord(key, f, f.name);
        if (images[key]) dropRecord(key);
        images[key] = rec; DB.put(rec); placed++; i++;
      } catch (err) { toast(`「${f.name}」${err.message}`); }
    }
    if (state.imgPos === 'none') { state.imgPos = RECOMMEND[state.paper][0]; save(); syncers.forEach((f) => f()); }
    const skipped = ok.length - placed;
    toast(placed > 1 ? `已放入 ${placed} 张照片：${ps[state.page].label} 至 ${ps[Math.min(ps.length - 1, state.page + placed - 1)].label}${skipped ? `，另有 ${skipped} 张超出页数未使用` : ''}` : `已放入${ps[state.page].label}`);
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
  let mainReport = null; const filmReports = [];
  function renderAll() { renderMain(); renderFilm(); updateInfo(); }
  function renderMain() {
    hidePop();
    const pg = curPage();
    const r = L.renderPage(state, pg, { preview: true, interactive: true, trimView: true, image: resolveImg, uid: 'main' });
    mainReport = r;
    const div = document.createElement('div'); div.className = 'page'; div.innerHTML = r.svg;
    $('canvas').replaceChildren(div);
    fitMain();
  }
  function fitMain() {
    const cv = $('canvas'); const page = cv.querySelector('.page'); if (!page || !mainReport) return;
    const { tw, th } = mainReport.size; const cs = getComputedStyle(cv);
    const aw = cv.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const mobile = window.innerWidth <= 900;
    // 手机：画布高度随页面比例收放，不留大片空白
    const ah = mobile ? Math.min(window.innerHeight * 0.66, aw * th / tw) : cv.clientHeight - padV;
    const w = Math.max(120, Math.min(aw, ah * tw / th));
    cv.style.height = mobile ? Math.ceil(w * th / tw + padV) + 'px' : '';
    page.style.width = w + 'px'; page.style.height = (w * th / tw) + 'px';
  }
  window.addEventListener('resize', () => requestAnimationFrame(fitMain));
  let filmTimer = 0;
  const scheduleFilm = () => { clearTimeout(filmTimer); filmTimer = setTimeout(renderFilm, 160); };
  function renderFilm() {
    const film = $('film'); const ps = pages();
    const st = { ...state, guides: false };
    const frag = document.createDocumentFragment(); filmReports.length = 0;
    ps.forEach((pg, i) => {
      const r = L.renderPage(st, pg, { preview: true, trimView: true, image: resolveImg, uid: 'f' + i });
      filmReports.push({ pg, r });
      const b = document.createElement('button'); b.type = 'button'; b.className = 'thumb' + (i === state.page ? ' on' : ''); b.dataset.i = i;
      const h = 64, w = Math.round(h * r.size.tw / r.size.th);
      const missing = state.imgPos !== 'none' && !resolveImg(pg.key);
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
    $('stageTitle').textContent = `${state.year} 年${state.mode === 'set' ? '台历' : '年历'} · ${pg.label}　${P.name} ${P.w}×${P.h} 毫米`;
    $('prev').disabled = state.page <= 0; $('next').disabled = state.page >= ps.length - 1;
    $('imgControls').style.display = state.imgPos === 'none' ? 'none' : '';
    const rec = resolveImg(pg.key);
    $('zoom').value = rec ? rec.crop.zoom : 1;
    ['zoom', 'zoomIn', 'zoomOut', 'zoomReset'].forEach((id) => { $(id).disabled = !rec; });
    $('photoHint').textContent = state.mode === 'set'
      ? `当前是「${pg.label}」。选多张照片时，从这一页开始依次放入（封面、1 月、2 月……）；也可以把照片直接拖到页面上。`
      : '年历海报只有一页，选择一张照片即可；也可以直接拖到页面上。';
  }

  /** 印前检查：汇总全部页面 */
  function updatePreflight() {
    const items = []; const P = L.PAPERS[state.paper];
    items.push(['ok', `成品 ${P.w}×${P.h} 毫米，出血 3 毫米`]);
    items.push(['ok', '文字已避开装订孔与裁切边']);
    const viol = filmReports.some(({ r }) => r.report.violations.length);
    items.push([viol ? 'warn' : 'ok', viol ? '有文字超出版面，请减小照片' : `字号达到「${filmReports[0] ? filmReports[0].r.report.sizes.tier : ''}」印刷标准`]);
    if (state.imgPos !== 'none') {
      const missing = filmReports.filter(({ pg }) => !resolveImg(pg.key)).map(({ pg }) => pg.label);
      if (missing.length) items.push(['warn', missing.length === filmReports.length ? '还没有放照片' : `${missing.slice(0, 4).join('、')}${missing.length > 4 ? ` 等 ${missing.length} 页` : ''}还没有照片`]);
      const low = filmReports.filter(({ pg, r }) => resolveImg(pg.key) && r.report.imageDpi && r.report.imageDpi < 220);
      if (low.length) items.push(['warn', `${low.slice(0, 3).map(({ pg }) => pg.label).join('、')}的照片偏小，印出来可能发虚（约 ${Math.round(Math.min(...low.map(({ r }) => r.report.imageDpi)))} DPI）`]);
      else if (filmReports.some(({ pg }) => resolveImg(pg.key))) items.push(['ok', '照片清晰度足够印刷']);
      const hidden = filmReports.filter(({ r }) => r.report.imageHidden);
      if (hidden.length) items.push(['warn', `这个尺寸放不下照片和日历，已隐藏照片，建议把照片放到左侧或右侧`]);
    }
    const arr = C.arrangement(state.year);
    if (arr.status !== 'published') items.push(['', `${state.year} 年放假安排尚未公布，只标注法定节日`]);
    $('preflight').innerHTML = items.map(([c, t]) => `<span class="${c}">${t}</span>`).join('');
  }

  /* ================= 照片拖动 / 缩放 ================= */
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
      const hit = e.target.closest('.img-hit'); if (!hit) return;
      const rec = resolveImg(hit.dataset.imgkey); if (!rec) return;
      e.preventDefault();
      rec.crop = { ...rec.crop, zoom: Math.min(5, Math.max(1, rec.crop.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))) };
      const p = L.placeImage(frameOf(hit), rec, rec.crop); rec.crop = { zoom: p.zoom, cx: p.cx, cy: p.cy };
      updateImagesFor(rec); $('zoom').value = rec.crop.zoom; scheduleSaveImg(rec); scheduleFilm();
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
    cv.addEventListener('touchend', (e) => { if (!sw) return; const t = e.changedTouches[0]; const dx = t.clientX - sw.x, dy = t.clientY - sw.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) goPage(state.page + (dx < 0 ? 1 : -1)); sw = null; }, { passive: true });
  }

  /* ================= 日期详情 ================= */
  function dayDetailHtml(ymdStr) {
    const [y, m, d] = ymdStr.split('-').map(Number);
    if (y < C.YEAR_MIN || y > C.YEAR_MAX) return '<p class="hint">支持 2027–2032 年。</p>';
    const info = C.dayInfo(y, m, d); const l = info.lunar;
    const fest = info.events.filter((e) => e.type !== 'term' && e.type !== 'solstice');
    const tags = fest.map((e) => `<span class="tag${e.type === 'memorial' || e.type === 'tradMinor' ? ' minor' : ''}">${e.name}</span>`).join('');
    const arr = C.arrangement(y);
    let restTxt;
    if (arr.status !== 'published') restTxt = '本年度放假安排尚未公布';
    else if (info.rest === 'off') restTxt = `<b style="color:var(--accent)">放假</b>（${info.restName}）`;
    else if (info.rest === 'work') restTxt = `<b>调休上班</b>（${info.restName}）`;
    else restTxt = info.isWeekend ? '休息日' : '工作日';
    return `<h3>${y}年${m}月${d}日　${info.weekdayName}</h3><dl>
      <dt>农历</dt><dd>${l.ganzhi}年（${l.zodiac}）${l.monthName}${l.dayName}</dd>
      ${tags ? `<dt>节日</dt><dd>${tags}</dd>` : ''}
      ${info.term ? `<dt>节气</dt><dd><span class="tag term">${info.term}</span></dd>` : ''}
      ${info.legal ? `<dt>法定节日</dt><dd>${info.legal}</dd>` : ''}
      <dt>放假安排</dt><dd>${restTxt}</dd></dl>
      <div class="src">${arr.status === 'published' && info.rest ? `依据 ${arr.doc}` : '北京时间'}</div>`;
  }
  function showPop(ymdStr, x, y) {
    const pop = $('pop'); pop.innerHTML = dayDetailHtml(ymdStr); pop.hidden = false;
    const r = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(window.innerWidth - r.width - 8, x + 12)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - r.height - 8, y + 12)) + 'px';
  }
  function hidePop() { $('pop').hidden = true; }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#pop') && !e.target.closest('.day-hit')) hidePop(); });

  /* ================= UBAI 账号（theubai.cn/account，全站统一） ================= */
  const ACC = () => window.UBAIAccount || null;
  const loggedIn = () => { const A = ACC(); return A ? A.on() : /(?:^|;\s*)ubai_in=1(?:;|$)/.test(document.cookie); };
  const SRC = 'rili';
  let pendingPress = false;
  function renderAcct() {
    const el = $('acct'); if (!el) return;
    if (!loggedIn()) { el.innerHTML = '<button class="btn ghost" type="button" id="loginBtn">登录 / 注册</button>'; $('loginBtn').onclick = () => openAuth('login'); return; }
    el.innerHTML = '<a class="who" href="/account/" title="我的前线部署账号"><span class="av">我</span><span class="nm">我的账号</span></a>';
    const A = ACC();
    if (A) A.me().then((u) => {
      if (!u) { if (!loggedIn()) renderAcct(); return; }
      const nm = u.name || (u.email || '').split('@')[0] || '我的账号';
      el.querySelector('.av').textContent = nm.charAt(0).toUpperCase(); el.querySelector('.nm').textContent = nm;
    });
  }
  /** 在本页盖一层账号页（和 theubai.cn 其他页面一致）；账号脚本没加载到时直接跳转账号页，登好再回来 */
  function openAuth(what) {
    const A = ACC();
    if (A && A.openSheet) A.openSheet(what, SRC);
    else location.href = `/account/?src=${SRC}&next=${encodeURIComponent('/rili/' + (pendingPress ? '?export=press' : ''))}#${what}`;
  }
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data || e.data.ubai !== 'auth') return;
    setTimeout(() => {
      renderAcct();
      if (pendingPress && loggedIn()) { pendingPress = false; pressDialog(); }
    }, 380);
  });
  function gateDialog() {
    modal('登录后导出印刷文件', `<p>印刷文件<b>免费导出</b>。用邮箱注册一个 UBAI 前线部署账号，就能把 CMYK 印刷文件交给印刷厂。</p>
      <p class="hint">你的台历设计和照片都保存在本机，登录、注册都不会丢失。</p>
      <p class="gate-note">日历工房由 UBAI 构建部构建、UBAI 飞脚制作部设计。同一个账号也能查看在构建部、飞脚制作部的项目进度。</p>`,
      [['登录', 'ghost', () => { pendingPress = true; closeModal(); openAuth('login'); }], ['免费注册', 'primary', () => { pendingPress = true; closeModal(); openAuth('register'); }]]);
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

  /* ================= 导出 ================= */
  let toastTimer = 0;
  function toast(msg, ms = 3000) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms); }
  function modal(title, body, actions) {
    $('modalTitle').textContent = title; $('modalBody').innerHTML = body;
    const box = $('modalActions'); box.replaceChildren();
    for (const [label, cls, fn] of actions) { const b = document.createElement('button'); b.className = 'btn ' + (cls || ''); b.textContent = label; b.onclick = fn; box.appendChild(b); }
    $('modal').hidden = false;
  }
  const closeModal = () => { $('modal').hidden = true; };
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal') && !busy) closeModal(); });

  const workName = () => `${state.year}年${state.mode === 'set' ? '台历' : '年历'}_${L.PAPERS[state.paper].name.replace(/\s·\s/g, '')}`;
  async function ensureExportUrls(ps) { for (const pg of ps) { const r = resolveImg(pg.key); if (r && !r.exportUrl) r.exportUrl = await X.blobToDataUrl(r.blob); } }
  const exportCtx = (pg, extra) => ({ preview: false, interactive: false, image: resolveImg, uid: 'x' + pg.key, title: `${workName()} ${pg.label}`, ...extra });
  let busy = false;

  async function runExport(kind) {
    if (busy) return;
    if (kind === 'image') return saveImage();
    if (kind === 'home') return homePrintDialog();
    if (kind === 'press') return loggedIn() ? pressDialog() : gateDialog();
  }

  async function saveImage() {
    busy = true; toast('正在生成图片…', 0);
    try {
      const pg = curPage(); await ensureExportUrls([pg]);
      const r = L.renderPage(state, pg, exportCtx(pg, { px: 300, trimView: true }));
      const pxW = Math.round(r.size.tw / 25.4 * 300), pxH = Math.round(r.size.th / 25.4 * 300);
      X.download(await X.svgToPng(r.svg, pxW, pxH, 300), `${workName()}_${pg.label}.png`);
      toast('图片已保存');
    } catch (err) { console.error(err); toast(err.message || '保存失败', 5000); } finally { busy = false; }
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

  function pressSpec() {
    const P = L.PAPERS[state.paper]; const ps = pages();
    const top = Math.max(state.margin, P.bindSafe);
    return [
      ['作品', `${state.year} 年${state.mode === 'set' ? '台历' : '年历海报'}（${P.name}）`],
      ['成品尺寸', `${P.w} × ${P.h} 毫米`],
      ['文件尺寸', `${P.w + 6} × ${P.h + 6} 毫米（四边各含 3 毫米出血），页面外侧带裁切线`],
      ['页数', state.mode === 'set' ? `${ps.length} 页：封面 + 1–12 月，单面印刷` : '1 页，单面印刷'],
      ['色彩', 'CMYK；黑色、灰色文字为单色黑（K），总墨量不超过 200%'],
      ['分辨率', `${state.dpi} DPI`],
      ['装订', state.mode === 'set' ? `顶部双线圈（W 圈）${P.kind === 'desk' ? '，配三角台历底座' : '，配挂钩'}；距顶边 ${top} 毫米内无文字，可放心打孔` : '无需装订'],
      ['建议纸张', P.kind === 'desk' ? '内页 200–250 克铜版纸或哑粉纸；底座 1.5–2 毫米灰板裱糊' : '157–200 克铜版纸或哑粉纸'],
      ['色彩提示', '本文件为通用 CMYK 转换，未嵌入 ICC。对颜色要求高时，请印厂先出数码样确认'],
      ['出品', '日历工房（theubai.cn/rili/）· UBAI 构建部 构建 × UBAI 飞脚制作部 设计']
    ];
  }
  function pressDialog() {
    const ps = pages();
    const missing = state.imgPos !== 'none' ? ps.filter((pg) => !resolveImg(pg.key)).map((pg) => pg.label) : [];
    const spec = pressSpec().map(([k, v]) => `<li><b>${k}</b>：${v}</li>`).join('');
    modal('导出印刷文件', `<p>生成一份可以直接发给印刷厂的文件包（ZIP），内含印刷 PDF 与印刷说明：</p><ul>${spec}</ul>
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
      const zip = await X.makeZip([{ name: `${workName()}_印刷文件.pdf`, data: pdf }, { name: '印刷说明.txt', data: '﻿' + note }]);
      X.download(zip, `${workName()}_交印厂.zip`);
      setP(1, `完成：PDF ${(pdf.size / 1048576).toFixed(1)} MB。把这个 ZIP 直接发给印刷厂即可。`);
      $('pressMsg').insertAdjacentHTML('afterend', crossCards());
      $('modalActions').replaceChildren(
        Object.assign(document.createElement('button'), { className: 'btn ghost', textContent: '推荐给朋友', onclick: shareSite }),
        Object.assign(document.createElement('button'), { className: 'btn primary', textContent: '好的', onclick: closeModal }));
    } catch (err) {
      console.error(err); setP(0, '生成失败：' + (err.message || err) + '。可尝试关闭其他标签页后重试，或使用电脑上的 Chrome / Edge。');
    } finally { busy = false; }
  }

  /* ================= 启动 ================= */
  async function boot() {
    buildControls();
    syncers.forEach((f) => f());
    bindCanvas();
    renderAll();
    $('lookup').value = `${state.year}-01-01`; $('lookupResult').innerHTML = dayDetailHtml(`${state.year}-01-01`);
    const recs = await DB.all();
    for (const r of recs || []) { if (r && r.blob) { try { images[r.key] = await makeRecord(r.key, r.blob, r.name, r.crop); } catch (e) { /* 忽略损坏记录 */ } } }
    if (recs && recs.length) renderAll();
    save();
    renderAcct();
    const q = new URLSearchParams(location.search);
    if (q.get('verified') === '1') toast('邮箱已确认，可以导出印刷文件了');
    if (q.get('export') === 'press') { if (loggedIn()) pressDialog(); else { pendingPress = true; gateDialog(); } }
    if (q.has('verified') || q.has('export')) history.replaceState(null, '', location.pathname);
  }
  // 自动化验收用
  window.__rlgf = { get state() { return state; }, images, renderAll, placeFiles, goPage, pressSpec, pages, exportCtx, ensureExportUrls, resolveImg };
  boot();
})();
