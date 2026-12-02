/*
 * 印刷文件：RGB → CMYK、CMYK JPEG 编码（后台线程）、印刷 PDF（出血 + 裁切线 + TrimBox / BleedBox）。
 * 无第三方依赖。
 *
 * 色彩：通用转换，最大灰成分替代（GCR）。
 *   · 纯灰只走 K 单色；排版时 10 磅以下的小字已换成纯灰（layout.js SMALL_PT），印刷不会因套印偏差发虚；
 *   · 最大 GCR 下 C、M、Y 至少一色为 0，总墨量最高约 300%，铜版纸、哑粉纸均可；
 *   · 未嵌入 ICC，印厂可按自身流程处理，重要色彩建议先打样。
 */
(function (root) {
  'use strict';

  /* ================= 后台线程：CMYK JPEG 编码 ================= */
  function workerMain() {
    const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
      35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
    const QBASE = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
      18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
    const DC_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
    const DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const AC_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
    const AC_VALS = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
      0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a,
      0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65,
      0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
      0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
      0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2,
      0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
    function huff(bits, vals) {
      const code = new Int32Array(256), size = new Int32Array(256); let k = 0, c = 0;
      for (let l = 1; l <= 16; l++) { for (let i = 0; i < bits[l - 1]; i++) { code[vals[k]] = c; size[vals[k]] = l; k++; c++; } c <<= 1; }
      return [code, size];
    }
    const [DCC, DCS] = huff(DC_BITS, DC_VALS), [ACC, ACS] = huff(AC_BITS, AC_VALS);
    const COS = new Float64Array(64);
    for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) COS[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos((2 * x + 1) * u * Math.PI / 16) / 2;

    /** RGB → CMYK（最大 GCR）；返回 4 个「反相」平面（Adobe CMYK JPEG 约定：存 255 − 墨量） */
    function toCmykPlanes(rgba, n) {
      const P = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const r = rgba[j] / 255, g = rgba[j + 1] / 255, b = rgba[j + 2] / 255;
        const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const k = 1 - mx;
        let c = 0, m = 0, y = 0;
        if (k < 0.9999) { c = (mx - r) / mx; m = (mx - g) / mx; y = (mx - b) / mx; }
        // 深色近中性（文字）→ 纯 K，避免四色套印发虚
        if (k > 0.5 && c < 0.1 && m < 0.1 && y < 0.1) { c = m = y = 0; }
        P[0][i] = 255 - Math.round(c * 255); P[1][i] = 255 - Math.round(m * 255);
        P[2][i] = 255 - Math.round(y * 255); P[3][i] = 255 - Math.round(k * 255);
      }
      return P;
    }

    function encode(rgba, w, h, quality) {
      const sc = quality < 50 ? 5000 / quality : 200 - quality * 2;
      const qt = new Float64Array(64);
      for (let i = 0; i < 64; i++) qt[i] = Math.min(255, Math.max(1, Math.floor((QBASE[i] * sc + 50) / 100)));
      const planes = toCmykPlanes(rgba, w * h);
      let buf = new Uint8Array(Math.max(1 << 20, w * h)), pos = 0;
      const byte = (b) => { if (pos >= buf.length) { const nb = new Uint8Array(buf.length * 2); nb.set(buf); buf = nb; } buf[pos++] = b; };
      const word = (v) => { byte((v >> 8) & 255); byte(v & 255); };
      let bb = 0, bc = 0;
      const bits = (v, n) => {
        bb = (bb << n) | (v & ((1 << n) - 1)); bc += n;
        while (bc >= 8) { const b = (bb >> (bc - 8)) & 255; byte(b); if (b === 255) byte(0); bc -= 8; }
        bb &= (1 << bc) - 1;
      };
      // —— 文件头 ——
      word(0xFFD8);
      word(0xFFEE); word(14); [0x41, 0x64, 0x6F, 0x62, 0x65].forEach(byte); word(100); word(0); word(0); byte(0); // APP14 Adobe, transform = 0
      word(0xFFDB); word(67); byte(0); for (let i = 0; i < 64; i++) byte(qt[ZZ[i]]);
      word(0xFFC0); word(8 + 3 * 4); byte(8); word(h); word(w); byte(4);
      for (let c = 1; c <= 4; c++) { byte(c); byte(0x11); byte(0); }
      word(0xFFC4); word(2 + 1 + 16 + 12 + 1 + 16 + 162);
      byte(0x00); DC_BITS.forEach(byte); DC_VALS.forEach(byte);
      byte(0x10); AC_BITS.forEach(byte); AC_VALS.forEach(byte);
      word(0xFFDA); word(6 + 2 * 4); byte(4); for (let c = 1; c <= 4; c++) { byte(c); byte(0x00); } byte(0); byte(63); byte(0);
      // —— 扫描数据 ——
      const f = new Float64Array(64), t = new Float64Array(64), q = new Int32Array(64);
      const pred = [0, 0, 0, 0];
      const cat = (v) => { v = v < 0 ? -v : v; let n = 0; while (v) { n++; v >>= 1; } return n; };
      const bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
      for (let by = 0; by < bh; by++) {
        for (let bx = 0; bx < bw; bx++) {
          for (let c = 0; c < 4; c++) {
            const P = planes[c];
            for (let yy = 0; yy < 8; yy++) {
              const sy = Math.min(h - 1, by * 8 + yy) * w;
              for (let xx = 0; xx < 8; xx++) f[yy * 8 + xx] = P[sy + Math.min(w - 1, bx * 8 + xx)] - 128;
            }
            // 二维 DCT：先行后列
            for (let yy = 0; yy < 8; yy++) for (let u = 0; u < 8; u++) {
              let s = 0; for (let xx = 0; xx < 8; xx++) s += COS[u * 8 + xx] * f[yy * 8 + xx]; t[u * 8 + yy] = s;
            }
            for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
              let s = 0; for (let yy = 0; yy < 8; yy++) s += COS[v * 8 + yy] * t[u * 8 + yy];
              q[v * 8 + u] = Math.round(s / qt[v * 8 + u]);
            }
            // 熵编码
            const dc = q[0]; const diff = dc - pred[c]; pred[c] = dc;
            const dcat = cat(diff); bits(DCC[dcat], DCS[dcat]); if (dcat) bits(diff < 0 ? diff + (1 << dcat) - 1 : diff, dcat);
            let run = 0;
            for (let k = 1; k < 64; k++) {
              const v = q[ZZ[k]];
              if (v === 0) { run++; continue; }
              while (run > 15) { bits(ACC[0xF0], ACS[0xF0]); run -= 16; }
              const ac = cat(v), sym = (run << 4) | ac;
              bits(ACC[sym], ACS[sym]); bits(v < 0 ? v + (1 << ac) - 1 : v, ac); run = 0;
            }
            if (run > 0) bits(ACC[0], ACS[0]);
          }
        }
      }
      if (bc > 0) bits((1 << (8 - bc)) - 1, 8 - bc);
      word(0xFFD9);
      return buf.slice(0, pos);
    }
    self.onmessage = (e) => {
      const { id, rgba, width, height, quality } = e.data;
      try { const jpg = encode(new Uint8ClampedArray(rgba), width, height, quality); self.postMessage({ id, jpg }, [jpg.buffer]); }
      catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
    };
  }

  let worker = null, seq = 0; const pending = new Map();
  function getWorker() {
    if (worker) return worker;
    worker = new Worker(URL.createObjectURL(new Blob([`(${workerMain.toString()})()`], { type: 'text/javascript' })));
    worker.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.jpg); };
    return worker;
  }
  /** ImageData → CMYK JPEG（Uint8Array） */
  function encodeCmykJpeg(imageData, quality = 92) {
    return new Promise((resolve, reject) => {
      const id = ++seq; pending.set(id, { resolve, reject });
      getWorker().postMessage({ id, rgba: imageData.data.buffer, width: imageData.width, height: imageData.height, quality }, [imageData.data.buffer]);
    });
  }

  /**
   * SVG（含像素宽高）→ ImageData。按水平条带分段绘制，
   * 避免 Safari 等浏览器的单画布像素上限（A3 @300DPI 约 1800 万像素）。
   */
  async function rasterize(svg, pxW, pxH) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('页面栅格化失败')); i.src = url; });
      const out = new ImageData(pxW, pxH);
      const stripH = Math.max(64, Math.min(pxH, Math.floor(4e6 / pxW)));
      const cv = document.createElement('canvas'); cv.width = pxW; cv.height = stripH;
      const g = cv.getContext('2d', { willReadFrequently: true });
      for (let y0 = 0; y0 < pxH; y0 += stripH) {
        const h = Math.min(stripH, pxH - y0);
        g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, stripH);
        g.drawImage(im, 0, -y0, pxW, pxH);
        out.data.set(g.getImageData(0, 0, pxW, h).data, y0 * pxW * 4);
        await new Promise((r) => setTimeout(r, 0)); // 让出主线程，保持界面流畅
      }
      cv.width = cv.height = 0;
      return out;
    } finally { URL.revokeObjectURL(url); }
  }

  /**
   * 页边信息条（印刷行业惯例的 slug）：作品、页码、尺寸、出品部门。
   * 放在出血线以外的标记区，裁切后不会出现在成品上。黑字转 CMYK 后为单色 K。
   */
  async function makeSlug(text, maxWmm) {
    const dpi = 600, mm = dpi / 25.4;
    let pt = 6.5; const font = (p) => `${Math.round(p / 72 * dpi)}px "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif`;
    const cv = document.createElement('canvas'); const g = cv.getContext('2d', { willReadFrequently: true });
    g.font = font(pt);
    while (g.measureText(text).width > maxWmm * mm && pt > 5) { pt -= 0.25; g.font = font(pt); }
    let str = text; while (g.measureText(str).width > maxWmm * mm && str.length > 4) str = str.slice(0, -2) + '…';
    const h = Math.ceil(pt / 72 * dpi * 1.4), w = Math.ceil(g.measureText(str).width) + 4;
    cv.width = w; cv.height = h;
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.font = font(pt); g.fillStyle = '#000'; g.textBaseline = 'middle'; g.fillText(str, 2, h / 2);
    const jpg = await encodeCmykJpeg(g.getImageData(0, 0, w, h), 95);
    return { jpg, pxW: w, pxH: h, wMm: w / mm, hMm: h / mm };
  }

  /* ================= 印刷 PDF ================= */
  const enc = new TextEncoder();
  const MM = 72 / 25.4;
  const n2 = (v) => (Math.round(v * 1000) / 1000).toString();
  function utf16hex(str) { let h = 'FEFF'; for (const ch of str) { const c = ch.codePointAt(0); if (c > 0xFFFF) { const v = c - 0x10000; h += ((0xD800 + (v >> 10)).toString(16) + (0xDC00 + (v & 0x3FF)).toString(16)).toUpperCase().padStart(8, '0'); } else h += c.toString(16).toUpperCase().padStart(4, '0'); } return `<${h}>`; }

  /**
   * pages: [{ jpg, pxW, pxH, slug? }]，trimW/trimH/bleed 为毫米
   * 页面 = 成品 + 出血 + 10 毫米标记区；裁切线为 K100、0.25pt，距成品边 3 毫米起，长 5 毫米。
   */
  function buildPdf(pages, { trimW, trimH, bleed, title }) {
    const slug = 10;
    const W = (trimW + 2 * (bleed + slug)) * MM, H = (trimH + 2 * (bleed + slug)) * MM;
    const bx0 = slug * MM, by0 = slug * MM, bx1 = W - slug * MM, by1 = H - slug * MM;
    const tx0 = (slug + bleed) * MM, ty0 = (slug + bleed) * MM, tx1 = W - (slug + bleed) * MM, ty1 = H - (slug + bleed) * MM;
    const objs = []; // 每项为 Uint8Array 片段数组
    const add = (parts) => { objs.push(parts); return objs.length; };
    const catalogId = add(null), pagesId = add(null), infoId = add([enc.encode(`<< /Title ${utf16hex(title)} /Producer ${utf16hex('日历工房')} /Creator ${utf16hex('日历工房 · 印刷文件')} >>`)]);
    const kids = [];
    // 裁切线
    const g = bleed * MM + 0.0, L = 5 * MM;
    const marks = [];
    for (const [x, y, sx, sy] of [[tx0, ty0, -1, -1], [tx1, ty0, 1, -1], [tx0, ty1, -1, 1], [tx1, ty1, 1, 1]]) {
      marks.push(`${n2(x + sx * g)} ${n2(y)} m ${n2(x + sx * (g + L))} ${n2(y)} l S`);
      marks.push(`${n2(x)} ${n2(y + sy * g)} m ${n2(x)} ${n2(y + sy * (g + L))} l S`);
    }
    for (const p of pages) {
      const imgId = add([enc.encode(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Decode [1 0 1 0 1 0 1 0] /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`), p.jpg, enc.encode('\nendstream')]);
      let content = `q ${n2(bx1 - bx0)} 0 0 ${n2(by1 - by0)} ${n2(bx0)} ${n2(by0)} cm /Im0 Do Q\nq 0 0 0 1 K 0.25 w\n${marks.join('\n')}\nQ`;
      let xo = `/Im0 ${imgId} 0 R`;
      if (p.slug) { // 底部标记区，左端与成品边对齐后再让开裁切线 10 毫米
        const sl = p.slug; const sid = add([enc.encode(`<< /Type /XObject /Subtype /Image /Width ${sl.pxW} /Height ${sl.pxH} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Decode [1 0 1 0 1 0 1 0] /Filter /DCTDecode /Length ${sl.jpg.length} >>\nstream\n`), sl.jpg, enc.encode('\nendstream')]);
        const sw = sl.wMm * MM, sh = sl.hMm * MM;
        content += `\nq ${n2(sw)} 0 0 ${n2(sh)} ${n2(tx0 + 10 * MM)} ${n2((by0 - sh) / 2)} cm /Im1 Do Q`;
        xo += ` /Im1 ${sid} 0 R`;
      }
      const cId = add([enc.encode(`<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`)]);
      const pId = add([enc.encode(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n2(W)} ${n2(H)}] /BleedBox [${n2(bx0)} ${n2(by0)} ${n2(bx1)} ${n2(by1)}] /TrimBox [${n2(tx0)} ${n2(ty0)} ${n2(tx1)} ${n2(ty1)}] /Resources << /XObject << ${xo} >> >> /Contents ${cId} 0 R >>`)]);
      kids.push(pId);
    }
    objs[catalogId - 1] = [enc.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)];
    objs[pagesId - 1] = [enc.encode(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`)];
    const out = [enc.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    let off = out[0].length; const xref = [];
    objs.forEach((parts, i) => {
      xref.push(off);
      const head = enc.encode(`${i + 1} 0 obj\n`), tail = enc.encode('\nendobj\n');
      out.push(head, ...parts, tail);
      off += head.length + parts.reduce((a, b) => a + b.length, 0) + tail.length;
    });
    let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of xref) x += `${String(o).padStart(10, '0')} 00000 n \n`;
    x += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${off}\n%%EOF\n`;
    out.push(enc.encode(x));
    return new Blob(out, { type: 'application/pdf' });
  }

  root.CalPrint = { encodeCmykJpeg, rasterize, buildPdf, makeSlug };
})(window);
