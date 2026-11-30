/*
 * 作品模板：未登录时作为作品展示，登录后一键套用（配图由 CalArt 按印刷分辨率重新绘制，可随时换成自己的照片）。
 */
window.CAL_TEMPLATES = [
  { id: 'yuanshan', name: '远山', note: '青瓷配色 · 台历横', mood: 'qing', seed: 11,
    s: { paper: 'deskL', mode: 'set', imgPos: 'left', imgRatio: 0.42, imgFull: false, theme: 'qingci', font: 'song' } },
  { id: 'zhusha', name: '朱砂', note: '宣纸配色 · 台历竖', mood: 'zhu', seed: 23,
    s: { paper: 'deskP', mode: 'set', imgPos: 'top', imgRatio: 0.45, imgFull: true, theme: 'xuan', font: 'song' } },
  { id: 'yehang', name: '夜航', note: '黛蓝配色 · A4 挂历', mood: 'dai', seed: 37,
    s: { paper: 'wallA4', mode: 'set', imgPos: 'top', imgRatio: 0.48, imgFull: true, theme: 'dailan', font: 'hei' } },
  { id: 'shuimo', name: '水墨', note: '素墨配色 · 小台历', mood: 'mo', seed: 5,
    s: { paper: 'deskS', mode: 'set', imgPos: 'left', imgRatio: 0.42, imgFull: false, theme: 'sumo', font: 'kai' } },
  { id: 'suishi', name: '岁时', note: '赭石配色 · A3 年历海报', mood: 'zhe', seed: 41,
    s: { paper: 'wallA3', mode: 'yearOne', imgPos: 'top', imgRatio: 0.42, imgFull: false, theme: 'zheshi', font: 'song' } }
];
