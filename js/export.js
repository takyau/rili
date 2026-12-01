/*
 * 导出工具：SVG → PNG（写入 DPI 元数据）、ZIP 打包（无依赖，存储模式）、下载。
 */
(function (root) {
  'use strict';

  /* ---------- CRC32 ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes, crc = 0xFFFFFFFF) { for (let i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8); return crc; }
  const finalCrc = (c) => (c ^ 0xFFFFFFFF) >>> 0;

  /* ---------- PNG：插入 pHYs 块，让排版/印刷软件识别为 300 DPI 等 ---------- */
  async function setPngDpi(blob, dpi) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
    dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, finalCrc(crc32(chunk.subarray(4, 17))));
    // IHDR 结束位置：8 字节签名 + 4 长度 + 4 类型 + 13 数据 + 4 CRC = 33
    // 若已有 pHYs 则移除
    const parts = [buf.subarray(0, 33)];
    let p = 33;
    while (p < buf.length) {
      const len = new DataView(buf.buffer, buf.byteOffset + p).getUint32(0);
      const type = String.fromCharCode(...buf.subarray(p + 4, p + 8));
      const end = p + 12 + len;
      if (type !== 'pHYs') parts.push(buf.subarray(p, end));
      p = end;
    }
    parts.splice(1, 0, chunk);
    return new Blob(parts, { type: 'image/png' });
  }

  /** 浏览器画布像素上限（保守值）；超出时提示改用较低 DPI 或 PDF/SVG */
  const isSafari = typeof navigator !== 'undefined' && /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
  const MAX_AREA = isSafari ? 16777216 : 268000000;
  const MAX_SIDE = isSafari ? 16384 : 32767;

  function loadImage(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('SVG 栅格化失败')); im.src = url; });
  }
  /** svg 字符串（已含像素宽高）→ PNG Blob */
  async function svgToPng(svg, pxW, pxH, dpi) {
    if (pxW * pxH > MAX_AREA || pxW > MAX_SIDE || pxH > MAX_SIDE)
      throw new Error(`尺寸 ${pxW}×${pxH} 像素超出浏览器画布上限，请降低 DPI，或改用 PDF / SVG 导出`);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const im = await loadImage(url);
      if (im.decode) { try { await im.decode(); } catch (e) { /* 部分浏览器对 SVG decode 报错，可忽略 */ } }
      const cv = document.createElement('canvas'); cv.width = pxW; cv.height = pxH;
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, pxH);
      g.drawImage(im, 0, 0, pxW, pxH);
      const blob = await new Promise((res, rej) => cv.toBlob((b) => b ? res(b) : rej(new Error('PNG 编码失败')), 'image/png'));
      cv.width = cv.height = 0;
      return setPngDpi(blob, dpi);
    } finally { URL.revokeObjectURL(url); }
  }

  /** 电子版：几层 SVG（页面、底座 / 挂板）上下拼成一张 JPG */
  async function composeJpeg(layers, pxW, pxH, quality = 0.92) {
    if (pxW * pxH > MAX_AREA || pxW > MAX_SIDE || pxH > MAX_SIDE)
      throw new Error(`尺寸 ${pxW}×${pxH} 像素超出浏览器画布上限，请选「标准」清晰度`);
    const cv = document.createElement('canvas'); cv.width = pxW; cv.height = pxH;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, pxH);
    for (const L of layers) {
      const url = URL.createObjectURL(new Blob([L.svg], { type: 'image/svg+xml;charset=utf-8' }));
      try {
        const im = await loadImage(url);
        if (im.decode) { try { await im.decode(); } catch (e) { /* ignore */ } }
        g.drawImage(im, 0, L.y, pxW, L.h);
      } finally { URL.revokeObjectURL(url); }
    }
    const blob = await new Promise((res, rej) => cv.toBlob((b) => b ? res(b) : rej(new Error('图片编码失败')), 'image/jpeg', quality));
    cv.width = cv.height = 0;
    return blob;
  }

  /* ---------- ZIP（存储模式，UTF-8 文件名） ---------- */
  async function makeZip(files) {
    const enc = new TextEncoder();
    const local = []; const central = []; let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const data = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const name = enc.encode(f.name);
      const crc = finalCrc(crc32(data));
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      local.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    return new Blob([...local, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const blobToDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

  root.CalExport = { svgToPng, composeJpeg, makeZip, download, blobToDataUrl, setPngDpi, crc32: (b) => finalCrc(crc32(b)), MAX_AREA };
})(window);
