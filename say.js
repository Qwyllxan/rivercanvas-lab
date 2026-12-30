/* 几句现成的话：每种结论叫什么、你在这个牌面上是什么牌。
   纯函数，不碰页面。句子里 {Ks} 是一张牌，由页面换成带花色的样子。 */
(function (root) {
'use strict';
function make(D) {
  const RANKS = D.ranks;
  const SUIT_NAME = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
  const NAME = { F: '弃牌', C: '跟注', R: '加注', A: '全下', m: '混合', x: '低频尺度' };

  /* 七张牌里最好的牌型叫什么 */
  function made(cards) {
    const rc = new Array(13).fill(0), sc = {};
    cards.forEach(c => { rc[RANKS.indexOf(c[0])]++; sc[c[1]] = (sc[c[1]] || 0) + 1; });
    const flush = Object.keys(sc).some(s => sc[s] >= 5);
    let straight = false;
    for (let t = 0; t <= 9; t++) { let ok = true; for (let k = 0; k < 5; k++) if (!rc[(t + k) % 13]) ok = false; if (ok) straight = true; }
    const of = v => { const a = []; rc.forEach((x, r) => { if (x === v) a.push(RANKS[r]); }); return a; };
    const q = of(4), t3 = of(3), p = of(2);
    if (q.length) return `四条 ${q[0]}`;
    if (t3.length && (p.length || t3.length > 1)) return '葫芦';
    if (flush) return '同花';
    if (straight) return '顺子';
    if (t3.length) return `三条 ${t3[0]}`;
    if (p.length >= 2) return `两对 ${p[0]}${p[1]}`;
    if (p.length === 1) return `一对 ${p[0]}`;
    return `${RANKS[rc.findIndex(v => v > 0)]} 高`;
  }
  /* 在这个牌面上：你是什么牌，桌上有没有同花的可能 */
  function spot(hero, bd) {
    const h = [hero.slice(0, 2), hero.slice(2)], sc = {};
    bd.forEach(c => { sc[c[1]] = (sc[c[1]] || 0) + 1; });
    const fs = Object.keys(sc).find(s => sc[s] >= 3);
    let note = '';
    if (fs) note = `公共牌${['', '', '', '三', '四', '五'][sc[fs]]}张${SUIT_NAME[fs]}` + (h.includes('A' + fs) ? `，持有 {A${fs}}` : '');
    return { name: made(h.concat(bd)), note };
  }
  return { NAME, made, spot };
}
root.SAY = make;
if (typeof module !== 'undefined') module.exports = make;
})(typeof window !== 'undefined' ? window : globalThis);
