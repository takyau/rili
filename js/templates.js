/*
 * 作品模板：未登录时作为作品展示，登录后一键套用。照片模板用 img/samples/ 里的示范照片；国风模板的配图由 CalArt 按印刷分辨率现画。
 */
/* 照片模板：photos = [封面, 1 月 … 12 月]，每项 [文件, 取景中心 x, 取景中心 y]（0–1，图片内主体位置） */
(function () {
const P = (f, cx = 0.5, cy = 0.5) => ['img/samples/' + f + '.jpg', cx, cy];
window.CAL_TEMPLATES = [
  { id: 'landiao', name: '蓝调', note: '人物 · 黛蓝配色 · A4 挂历', featured: true,
    photos: [P('woman-blue', 0.56, 0.42), P('woman-yellow', 0.42, 0.38), P('cards-blue', 0.62), P('paper-blue'), P('folders-hands'), P('envelope-orange'),
      P('folders-red', 0.6), P('handover-red'), P('woman-blue', 0.56, 0.42), P('woman-yellow', 0.42, 0.38), P('cards-blue', 0.62), P('paper-blue'), P('envelope-orange')],
    s: { paper: 'wallA4', mode: 'set', imgPos: 'top', imgRatio: 0.5, imgFull: true, theme: 'dailan', font: 'hei' } },
  { id: 'jiasi', name: '家私', note: '家具 · 宣纸配色 · 台历竖', featured: true,
    photos: [P('armchair-velvet', 0.5, 0.52), P('chair-crimson', 0.56, 0.5), P('chairs-stage', 0.62, 0.62), P('armchair-velvet', 0.5, 0.52), P('folders-red', 0.6),
      P('chair-crimson', 0.56, 0.5), P('handover-red'), P('chairs-stage', 0.62, 0.62), P('armchair-velvet', 0.5, 0.52), P('chair-crimson', 0.56, 0.5),
      P('folders-red', 0.6), P('chairs-stage', 0.62, 0.62), P('armchair-velvet', 0.5, 0.52)],
    s: { paper: 'deskP', mode: 'set', imgPos: 'top', imgRatio: 0.48, imgFull: true, theme: 'xuan', font: 'song' } },
  { id: 'yuanshan', name: '远山', note: '青瓷配色 · 台历横', mood: 'qing', seed: 11,
    s: { paper: 'deskL', mode: 'set', imgPos: 'left', imgRatio: 0.42, imgFull: false, theme: 'qingci', font: 'song' } },
  { id: 'zhusha', name: '朱砂', note: '宣纸配色 · 台历竖', mood: 'zhu', seed: 23,
    s: { paper: 'deskP', mode: 'set', imgPos: 'top', imgRatio: 0.45, imgFull: true, theme: 'xuan', font: 'song' } },
  { id: 'yehang', name: '夜航', note: '黛蓝配色 · A4 挂历', mood: 'dai', seed: 37,
    s: { paper: 'wallA4', mode: 'set', imgPos: 'top', imgRatio: 0.48, imgFull: true, theme: 'dailan', font: 'hei' } },
  { id: 'shuimo', name: '水墨', note: '素墨配色 · 小台历', mood: 'mo', seed: 5,
    s: { paper: 'deskL', mode: 'set', imgPos: 'left', imgRatio: 0.42, imgFull: false, theme: 'sumo', font: 'kai' } },
  { id: 'suishi', name: '岁时', note: '赭石配色 · A3 年历海报', mood: 'zhe', seed: 41,
    s: { paper: 'wallA3', mode: 'yearOne', imgPos: 'top', imgRatio: 0.42, imgFull: false, theme: 'zheshi', font: 'song' } }
];
})();
