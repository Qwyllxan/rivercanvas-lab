/* 每个节点怎么算、怎么往后传。不碰页面，Node 里也能跑。
   翻牌、转牌查 tree.js（整树求解导出的打法），河牌用 solver.js 现算。他每个位置各有一份树：按钮位是 tree.js，别的是 tree_CO.js 这样，用到才读（load）。
   节点之间传的东西叫 wire = { you, opp, ctx, locks }：
     you / opp  每手牌一个倍数，相对“整树均衡时这手牌走到这里的概率”，没改过就是 1。顺序见 ENGINE.hands（往范围里加了新牌时是 wideOf 那份更长的表，原来的牌仍排在前面）
     youX / oppX  整树的解里走不到这里的牌（加进范围的、锁定硬拉过来的）现在有多少，直接是概率；没有就是 null。这些牌在这条街上没有自己的打法，按同一类牌的平均打法走（avgOf）
     ctx        走到这里的路：{ hero, pos, flopLine, turnCard, turnLine, added:{you:[牌型],opp:[牌型]} 加进来的牌，没有就没有这一项 }，pos 是他的位置（BTN / CO / HJ / UTG），决定查哪一份树
     locks      还没用掉的锁定，由后面紧接着的街节点用掉
   所有节点函数都不改传进来的 wire，也不记“当前状态”，所以一个节点后面可以分几路各算各的。 */
(function (root) {
'use strict';
const NODE = typeof module !== 'undefined' && !!module.exports;
const TREE = NODE ? require('./tree.js') : root.TREE, Solver = NODE ? require('./solver.js') : root.RiverSolver;
const HERE = !NODE && typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';

/* ---------- 牌 ---------- */
const RANKS = 'AKQJT98765432', SUITS = 'shdc', FLOP = TREE.board.slice();
const GRID = []; for (const r of RANKS) for (const s of SUITS) GRID.push(r + s);       // 13×4 牌格的顺序，和页面一致
const no = c => { const r = RANKS.indexOf(c[0]), s = SUITS.indexOf(c[1]); if (c.length !== 2 || r < 0 || s < 0) throw new Error('认不出这张牌：' + c); return r * 4 + s; };
const two = h => [h.slice(0, 2), h.slice(2)];
const canon = h => { const [a, b] = two(h); return no(a) < no(b) ? a + b : b + a; };   // 大牌在前，同点数按黑红方梅
const cellOf = h => (h[0] === h[2] ? h[0] + h[2] : h[0] + h[2] + (h[1] === h[3] ? 's' : 'o'));   // 'AsTd' → 'ATo'
const CELLS = []; for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) CELLS.push(r === c ? RANKS[r] + RANKS[r] : r < c ? RANKS[r] + RANKS[c] + 's' : RANKS[c] + RANKS[r] + 'o');   // 13×13 的 169 格，右上同花、左下不同花，顺序和 graph.js 一样
const CELLNO = new Map(CELLS.map((c, i) => [c, i])), cellNo = h => CELLNO.get(cellOf(h));
const hits = (h, cs) => cs.includes(h.slice(0, 2)) || cs.includes(h.slice(2));
const cards = board => GRID.filter(c => !board.includes(c));                             // 还能发的牌
const DECK = []; for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) DECK.push(GRID[a] + GRID[b]);      // 全部 1326 种
const lives = new Map();
function liveOf(board) {                                   // 每个牌型在这个牌面上还有几种（和牌面撞的不算）
  const k = board.slice().sort().join(''); let a = lives.get(k);
  if (!a) { a = new Uint8Array(169); DECK.forEach(h => { if (!hits(h, board)) a[cellNo(h)]++; }); if (lives.size > 200) lives.clear(); lives.set(k, a); }
  return a;
}

/* ---------- 牌类（9 类） ----------
   翻牌和没有对子的转牌上，和 mid_data.py 的分法完全一样。两处补充：
   1. 牌面自己有对子时，只看你手里的牌带来了什么：K84 转 8，AK 仍算顶对，AQ 仍算 A 高（原来的分法会都算进“两对以上 / 中对”）。
   2. 河牌没有听牌了：没中的听牌按现有的牌算，多数落到“空气和 A 高”。 */
const CLASSES = ['两对以上', '超对', '顶对踢脚好', '顶对踢脚弱', '中对', '小对', '同花听牌', '顺子听牌', '空气和 A 高'];
const topRun = m => { for (let t = 0; t <= 8; t++) if (((m >> t) & 31) === 31) return 13 - t; return (m & 0b1111000000001) === 0b1111000000001 ? 4 : 0; };   // 位 0 是 A；返回最大的顺子有多大，没有是 0
function classIdx(hand, board) {
  const h = two(hand).map(no), b = board.map(no), hr = h.map(c => c >> 2).sort((x, y) => x - y);
  const cnt = new Array(13).fill(0), bc = new Array(13).fill(0), su = [0, 0, 0, 0], bs = [0, 0, 0, 0]; let m = 0, bm = 0;
  b.forEach(c => { cnt[c >> 2]++; bc[c >> 2]++; su[c & 3]++; bs[c & 3]++; m |= 1 << (c >> 2); bm |= 1 << (c >> 2); });
  h.forEach(c => { cnt[c >> 2]++; su[c & 3]++; m |= 1 << (c >> 2); });
  for (let s = 0; s < 4; s++) if (su[s] >= 5 && su[s] > bs[s]) {            // 同花，而且用上了手里的牌
    if (bs[s] < 5 || h.some(c => (c & 3) === s && (c >> 2) < Math.max(...b.filter(x => (x & 3) === s).map(x => x >> 2)))) return 0;
  }
  if (topRun(m) > topRun(bm)) return 0;
  const br = bc.map((n, r) => (n ? r : -1)).filter(r => r >= 0);            // 牌面上的点数，大的在前（0 是 A）
  let made;                                                                // 2..5 或 8；'A 高' 和空气是同一类
  if (hr[0] === hr[1]) { if (bc[hr[0]]) return 0; made = hr[0] < br[0] ? 1 : hr[0] < br[1] ? 4 : 5; }
  else {
    const hit = hr.filter(r => bc[r]);
    if (hit.length === 2 || (hit.length && bc[hit[0]] >= 2)) return 0;
    if (!hit.length) made = 8;
    else if (hit[0] === br[0]) made = (hr[0] === hit[0] ? hr[1] : hr[0]) <= 3 ? 2 : 3;     // 踢脚 J 以上算好
    else made = hit[0] === br[1] ? 4 : 5;
  }
  if (made <= 3 || board.length === 5) return made;
  for (let s = 0; s < 4; s++) if (su[s] === 4 && su[s] > bs[s]) return 6;
  for (let r = 0; r < 13; r++) if (!(m >> r & 1) && topRun(m | 1 << r)) return 7;
  return made;
}
const classOf = (hand, board) => CLASSES[classIdx(hand, board)];
function clsAll(t, p, board) {                             // 玩家 p 每手牌各是哪一类；撞了牌面的是 255
  const k = p + board.slice().sort().join(''); let a = t.cls.get(k);
  if (!a) { a = Uint8Array.from(t.hands[p], h => (hits(h, board) ? 255 : classIdx(h, board))); if (t.cls.size > 400) t.cls.clear(); t.cls.set(k, a); }
  return a;
}

/* 七张牌的大小，越大越强：牌型（0 高牌 … 8 同花顺）× 1e6 + 比点数 */
function rank7(hand, board) {
  const cs = two(hand).concat(board).map(no), cnt = new Array(13).fill(0), su = [0, 0, 0, 0]; let m = 0; cs.forEach(c => { cnt[c >> 2]++; su[c & 3] |= 1 << (c >> 2); m |= 1 << (c >> 2); });
  const by = k => cnt.map((n, r) => (n >= k ? r : -1)).filter(r => r >= 0), num = rs => rs.reduce((t, r) => t * 13 + (12 - r), 0), bits = x => cnt.map((_, r) => (x >> r & 1 ? r : -1)).filter(r => r >= 0), out = (cat, rs) => cat * 1e6 + num(rs), not = (...x) => by(1).filter(r => !x.includes(r));
  const f = su.find(x => bits(x).length >= 5); if (f && topRun(f)) return 8e6 + topRun(f);
  const q = by(4), t = by(3), p = by(2); if (q.length) return out(7, [q[0], not(q[0])[0]]);
  if (t.length && p.length > 1) return out(6, [t[0], p.find(r => r !== t[0])]); if (f) return out(5, bits(f).slice(0, 5)); if (topRun(m)) return 4e6 + topRun(m);
  if (t.length) return out(3, [t[0], ...not(t[0]).slice(0, 2)]); if (p.length > 1) return out(2, [p[0], p[1], not(p[0], p[1])[0]]); if (p.length) return out(1, [p[0], ...not(p[0]).slice(0, 3)]); return out(0, by(1).slice(0, 5));
}
/* hand 跟注 lab 这个下注的 EV：他的打法是 x 套上 locks 以后的样子（没选中的牌不变）。摊牌比大小，去掉撞牌的。返回 { ev, eq, f, share 见 partOf }，他不下时 ev 是 null */
function callAt(x, board, locks, lab, hand) {
  const k = x.x.acts.indexOf(lab), cls = x.c1 || (x.c1 = Uint8Array.from(x.hands1, h => classIdx(h, board))), s = applyLocks(x.x.s, cls, locks, k, { w: x.w1, cell: Uint8Array.from(x.hands1, cellNo), act: a => (a === 'x' ? 0 : x.x.acts.indexOf(betLabel(a, x.pot, x.stack))) }), h = canon(hand), mc = two(h), mine = rank7(h, board), b = x.face[lab].bet; let win = 0, all = 0;
  const by = x.r1 || (x.r1 = x.hands1.map(o => (hits(o, board) ? null : rank7(o, board)))); x.hands1.forEach((o, i) => { const w = x.w1[i] * s[k][i]; if (!(w > 0) || by[i] == null || hits(o, mc)) return; all += w; win += w * (mine > by[i] ? 1 : mine === by[i] ? 0.5 : 0); });
  const eq = all > 0 ? win / all : null; return Object.assign({ eq, ev: eq == null ? null : eq * (x.pot + 2 * b) - b }, partOf({ x: { s, acts: x.x.acts }, w1: x.w1, c1: cls }, board, lab, 8));
}
/* 他在你过牌之后，第 cls 类牌下 lab 这个注的频率 f，占这个下注范围的 share */
function partOf(x, board, lab, cls) {
  const s = x.x.s[x.x.acts.indexOf(lab)], c = x.c1 || (x.c1 = Uint8Array.from(x.hands1, h => classIdx(h, board))); let w = 0, b = 0, all = 0; if (!s) return null;
  for (let i = 0; i < x.w1.length; i++) { if (c[i] > 8 || !(x.w1[i] > 0)) continue; const y = x.w1[i] * s[i]; all += y; if (c[i] === cls) { w += x.w1[i]; b += y; } } return { f: w > 0 ? b / w : 0, share: all > 0 ? b / all : 0 };
}

/* ---------- 解开 tree.js ---------- */
function bytes(b64) {
  if (NODE) return new Uint8Array(Buffer.from(b64, 'base64'));
  const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a;
}
const words = b64 => { const u = bytes(b64); return new DataView(u.buffer, u.byteOffset, u.byteLength); };
const freqs = b64 => { const v = words(b64), a = new Float64Array(v.byteLength / 2); for (let i = 0; i < a.length; i++) a[i] = v.getUint16(i * 2, true) / 65535; return a; };
function open(t, b64) {                                    // → { btn:[4 个动作][手牌], face:[{s:[弃,跟,加,全下][手牌], ev:同样}, …] }
  const v = words(b64), N0 = t.hands[0].length, N1 = t.hands[1].length; let o = 0;
  const f = n => { const a = new Float64Array(n); for (let i = 0; i < n; i++, o += 2) a[i] = v.getUint16(o, true) / 65535; return a; };
  const e = n => { const a = new Float64Array(n); for (let i = 0; i < n; i++, o += 2) { const x = v.getInt16(o, true); a[i] = x === -32768 ? NaN : x / 100; } return a; };
  const four = (n, r) => { const z = new Float64Array(n); for (let i = 0; i < n; i++) { const t = r[0][i] + r[1][i] + r[2][i]; z[i] = t > 1 - 2e-5 ? 0 : 1 - t; } return [z, ...r]; };
  const btn = four(N1, [f(N1), f(N1), f(N1)]);
  const face = [0, 1].map(() => { const s = four(N0, [f(N0), f(N0), f(N0)]); return { s, ev: [new Float64Array(N0), e(N0), e(N0), e(N0)] }; });
  return { btn, face };
}
const swapHC = h => canon(h.replace(/[hc]/g, x => (x === 'h' ? 'c' : 'h')));
const pick = (a, idx) => { const o = new Float64Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[idx[i]]; return o; };
const mul = (...as) => { const o = Float64Array.from(as[0]); for (let k = 1; k < as.length; k++) for (let i = 0; i < o.length; i++) o[i] *= as[k][i]; return o; };
const sum = a => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; };

const LINES = { x: 'xx', b33: 'b33', b75: 'b75' }, FLOP_ACT = { x: 0, b33: 1, b75: 2 }, TURN_ACT = { x: 0, b75: 1, b150: 2 };

/* ---------- 几份树 ----------
   每份树的手牌表、顺序、算过的东西都放在它自己的 t 里：{ T 数据, pos, hands, at, sw 红桃梅花对调后的序号, cls, flop, turn }，不同位置之间不共用 */
const trees = {}, loading = {};
function addTree(pos, T) {
  if (T.pos && T.pos !== pos) throw new Error(`这份数据是 ${T.pos} 的，不是 ${pos} 的`);
  const hands = [T.hands0, T.hands1].map(s => s.match(/.{4}/g)), at = hands.map(hs => new Map(hs.map((h, i) => [h, i])));
  return (trees[pos] = { T, pos, hands, at, w: [T.w0, T.w1], cell: hands.map(hs => Uint8Array.from(hs, cellNo)), n: hands.map(hs => hs.length), sw: [0, 1].map(p => Int32Array.from(hands[p], h => at[p].get(swapHC(h)))), cls: new Map(), flop: null, turn: {} });
}
const HOME = 'BTN';                                     // tree.js 里没写位置，它就是按钮位
addTree(HOME, TREE);
const fileOf = pos => (pos === HOME ? './tree.js' : `./tree_${pos}.js`), has = pos => !!trees[pos];
function treeOf(pos) {
  pos = pos || HOME; if (!trees[pos] && NODE && /^[A-Z]+$/.test(pos)) { let T = null; try { T = require(fileOf(pos)); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } if (T) addTree(pos, T); }
  if (!trees[pos]) throw new Error(`${pos} 的数据未加载`);
  return trees[pos];
}
const wideHands = wire => treeAt(wire).hands[0];      // 范围里加过新牌时，Hero 那边的手牌表（顺序和 riverRanges 的权重一样）
const treeAt = wire => (wire.ctx.added ? wideOf(treeOf(wire.ctx.pos)) : treeOf(wire.ctx.pos));
/* 往范围里加了新牌时用的那份：手牌表后面接上其余全部牌，它们原来的概率和打法都是 0，跟注加注的 EV 是空的。原来的牌序号不变 */
function wideOf(t) {
  if (t.wide) return t.wide;
  const hands = t.hands.map((hs, p) => hs.concat(DECK.map(canon).filter(h => !hits(h, FLOP) && !t.at[p].has(h)))), at = hands.map(hs => new Map(hs.map((h, i) => [h, i])));
  return (t.wide = { T: t.T, pos: t.pos, hands, at, n: t.n, narrow: t, w: [0, 1].map(p => pad(t.w[p], hands[p].length)), cell: hands.map(hs => Uint8Array.from(hs, cellNo)), cls: new Map(), flop: null, turn: {} });
}
const pad = (a, n, v) => { const o = new Float64Array(n); if (v !== undefined) o.fill(v); o.set(a); return o; };
function widen(t, D) {
  const [N0, N1] = t.hands.map(h => h.length);
  return { btn: D.btn.map(a => pad(a, N1)), face: D.face.map(f => ({ s: f.s.map(a => pad(a, N0)), ev: f.ev.map(a => pad(a, N0, NaN)) })), in0: pad(D.in0, N0), r0: pad(D.r0, N0), r1: pad(D.r1, N1), board: D.board };
}
/* 读一份树。读好了再换位置，所以页面上不会有“换了位置却没有数”的一刻。读不到就是失败，下次再要会重新读 */
function load(pos) {
  if (has(pos)) return Promise.resolve();
  if (NODE) return new Promise(f => { treeOf(pos); f(); });
  return loading[pos] || (loading[pos] = new Promise((yes, no) => {
    const s = document.createElement('script'), bad = why => { delete loading[pos]; s.remove(); no(new Error(why)); };
    s.src = HERE ? new URL(fileOf(pos), HERE).href : fileOf(pos);
    s.onload = () => { const T = (root.TREES || {})[pos]; try { if (!T) throw new Error('文件里没有这个位置'); addTree(pos, T); delete loading[pos]; yes(); } catch (e) { bad(e.message); } };
    s.onerror = () => bad(`读不到 ${fileOf(pos).slice(2)}`);
    document.head.appendChild(s);
  }));
}
function flopData(t) {                                   // 翻牌：双方走到“你过牌之后”的概率，和打法
  const T = t.T; if (t.narrow) return t.flop || (t.flop = widen(t, flopData(t.narrow)));
  if (!t.flop) t.flop = Object.assign(open(t, T.flop.d), { in0: Float64Array.from(T.w0), r0: mul(freqs(T.chk), T.w0), r1: Float64Array.from(T.w1), board: FLOP });
  return t.flop;
}
function lineIn(t, line) {                                 // 走完翻牌这条线，双方各剩多少（转牌还没发）
  const F = flopData(t), k = FLOP_ACT[line];
  return [k ? mul(F.r0, F.face[k - 1].s[1]) : F.r0, mul(F.r1, F.btn[k])];
}
function turnData(t, line, card) {                         // 某条线、某张转牌：到达概率（你已经过牌）和打法
  const key = line + card; if (t.turn[key]) return t.turn[key];
  if (t.narrow) return (t.turn[key] = widen(t, turnData(t.narrow, line, card)));
  const T = t.T.turn[LINES[line]], heart = card[1] === 'h', c = heart ? card[0] + 'c' : card;
  const D = open(t, T.d[c]); let chk = T.chk ? freqs(T.chk[c]) : null;
  if (heart) {                                          // 红桃转牌：借同点数梅花那张，手牌的红桃梅花对调
    D.btn = D.btn.map(a => pick(a, t.sw[1])); D.face.forEach(f => { f.s = f.s.map(a => pick(a, t.sw[0])); f.ev = f.ev.map(a => pick(a, t.sw[0])); });
    if (chk) chk = pick(chk, t.sw[0]);
  }
  const IN = lineIn(t, line), board = FLOP.concat(card);
  [0, 1].forEach(p => t.hands[p].forEach((h, i) => { if (hits(h, [card])) { if (IN[p] === flopData(t).r0) IN[p] = Float64Array.from(IN[p]); IN[p][i] = 0; } }));
  D.in0 = IN[0]; D.r0 = chk ? mul(IN[0], chk) : IN[0]; D.r1 = IN[1]; D.board = board;
  return (t.turn[key] = D);
}

/* ---------- 解里走不到这里的牌怎么打 ----------
   按这条街上同一类牌（9 类）在原来的解里的平均打法。这一类原来几乎没有牌时（比如你的范围里没有超对），借最接近的一类 */
const NEAR = [[1, 2], [2, 0], [3, 1], [2, 4], [3, 5], [4, 8], [7, 8], [6, 8], [5, 7]], ENOUGH = 0.05;
function avgOf(cls, w, s) {                             // → [类][动作]
  const B = byClass(w, s, cls), ok = c => B.rows[c].w > ENOUGH;
  return B.rows.map((r, c) => { const from = ok(c) ? c : NEAR[c].find(ok); return from === undefined ? B.tot.act : B.rows[from].act; });
}
function playOf(t, D, p, what) {                         // 记在 D 上。what：'btn' 他在你过牌之后 / 0、1 你面对小注、大注 / 'chk' 你先过牌的比例
  const m = D.avg || (D.avg = {}), k = p + '/' + what; if (m[k]) return m[k];
  const cls = clsAll(t, p, D.board);
  if (what === 'chk') { const r = D.in0.map((x, i) => (x > 0 ? D.r0[i] / x : 0)); return (m[k] = avgOf(cls, D.in0, [r])); }
  return (m[k] = p ? avgOf(cls, D.r1, D.btn) : avgOf(cls, D.r0, D.face[what].s));
}
function fillPlay(s, X, cls, avg) {                      // 给走不到这里的牌补上平均打法；没有这种牌就原样返回
  if (!X) return s; const o = s.map(a => Float64Array.from(a));
  for (let i = 0; i < X.length; i++) if (X[i] > 0 && cls[i] < 9) for (let a = 0; a < o.length; a++) o[a][i] = avg[cls[i]][a];
  return o;
}
const plus = (w, X, cls) => { if (X) for (let i = 0; i < w.length; i++) if (cls[i] < 9) w[i] += X[i]; return w; };      // 加上走不到这里的牌（撞了牌面的不加）
const some = X => (X && X.some(x => x > 0) ? X : null);

/* ---------- 锁定 ----------
   设置 p 有两种写法：
     { act, rows:[{ cls:[牌类], hands:[牌型], to:0~1 }], spill:'prop'|'check' }   这些牌做 act 这个动作的平均比例定成 to
     { classes, factor, act }   旧写法：每手牌做这个动作的比例乘上 factor
   act 不写就是后面那条街正在看的那个动作。同一手牌被两行选中，后面那行算数 */
function readLock(p, all) {                             // 整理锁定的设置；不起作用的返回 null（all：不起作用也照样返回，编辑框要看）
  if (!p || (p.off && !all)) return null;
  const clsNo = c => { const i = CLASSES.indexOf(String(c).replace('，', '')); if (i < 0) throw new Error('没有这一类牌：' + c); return i; };
  const num = (v, hi, what) => { const f = +v; if (!(f >= 0 && f <= hi)) throw new Error(what); return f; };
  const one = (r, cs) => { const o = { cls: (cs || []).map(clsNo), cells: (r.hands || []).map(h => { const i = CELLNO.get(h); if (i === undefined) throw new Error('没有这个牌型：' + h); return i; }) };
    if (r.to != null) o.to = num(r.to, 1, '锁定要填 0 到 1 之间的比例'); else o.factor = num(r.factor == null ? 1 : r.factor, Infinity, '锁定的倍数要是 0 以上的数'); return o; };
  const L = { act: p.act == null ? null : p.act, spill: p.spill === 'check' ? 'check' : 'prop', rows: (p.rows || [{ factor: p.factor }]).map(r => one(r, p.rows ? r.cls : p.classes)) };
  if (!p.rows) { L.cls = L.rows[0].cls; L.factor = L.rows[0].factor; }
  if (!all) L.rows = L.rows.filter(r => (r.cls.length || r.cells.length) && (p.rows || r.factor !== 1));
  return all || L.rows.length ? L : null;
}
function ownRows(L, cls, cell) {                         // 每手牌归哪一行管（后面的行优先），没被选中是 -1
  const o = new Int16Array(cls.length).fill(-1);
  L.rows.forEach((r, j) => { for (let i = 0; i < o.length; i++) if (cls[i] < 9 && (r.cls.includes(cls[i]) || r.cells.includes(cell[i]))) o[i] = j; });
  return o;
}
const SMALL = 0.001, NEARLY0 = 0.005;                   // 一手牌不到 0.1%：往上调时先不动它；这些牌平均不到 0.5%：当原来是 0
function solveUp(f, want, hi) { let lo = 0; for (let n = 0; n < 60; n++) { const m = (lo + hi) / 2; if (f(m) < want) lo = m; else hi = m; } return hi; }
/* 一行“定成几成”：算出每手牌新的比例。list 是归这一行管的手牌，p、cap 是每手牌原来的比例和最多能到多少，w 是权重 */
function retarget(list, p, cap, w, to) {
  const now = new Float64Array(p.length), add = f => { let t = 0; for (const i of list) t += w[i] * f(i); return t; }, W = add(() => 1), was = W > 0 ? add(i => p[i]) / W : 0;
  for (const i of list) now[i] = p[i];
  if (!(W > 0) || Math.abs(to - was) < 1e-9) return now;
  if (to < was) { for (const i of list) now[i] = p[i] * to / was; return now; }                  // 往下调：按原来的比例缩
  const level = (i, x) => Math.max(p[i], Math.min(cap[i], x)), rise = (base, on) => {             // 从同一个高度往上抬
    const f = x => add(i => (on(i) ? level(i, x) : base(i))), x = f(1) <= to * W ? 1 : solveUp(f, to * W, 1); for (const i of list) now[i] = on(i) ? level(i, x) : base(i); };
  if (was < NEARLY0) { rise(null, () => true); return now; }                                    // 原来几乎是 0：每手都设成这个数
  const big = i => p[i] >= SMALL, scaled = (i, x) => (big(i) ? Math.max(p[i], Math.min(cap[i], p[i] * x)) : p[i]), top = 1 / SMALL;
  if (add(i => scaled(i, top)) >= to * W) { const x = solveUp(z => add(i => scaled(i, z)), to * W, top); for (const i of list) now[i] = scaled(i, x); }      // 按比例放大，到 100% 的封顶，差额由没封顶的补
  else rise(i => scaled(i, top), i => !big(i));                                                 // 都封顶了还不够：剩下的由原来不做这个动作的牌平摊
  return now;
}
/* 把锁定按先后套到他这个节点的打法上。s[动作][手牌]，k 是设置里选中的那个动作；q = { w 每手牌的权重, cell 每手牌是哪格, act 动作名 → 第几个 }。返回新的 s（没有锁定就是原来那份） */
function applyLocks(s, cls, locks, k0, q) {
  if (!locks.length) return s;
  const o = s.map(a => Float64Array.from(a)), na = s.length;
  for (const L of locks) {
    const at = L.act == null ? k0 : q.act(L.act), k = at >= 0 && at < na ? at : k0, own = ownRows(L, cls, q.cell), check = L.spill === 'check' && k !== 0;      // 锁的就是过牌时，“只和过牌之间挪”没有意义，照原比例摊
    const rest = i => { let t = 0; for (let a = 0; a < na; a++) if (a !== k) t += o[a][i]; return t; };
    const cap = i => (check ? Math.min(1, o[k][i] + o[0][i]) : 1);
    const move = (i, now) => {
      const r = rest(i);
      if (check) { const left = o[k][i] + o[0][i] - now; o[k][i] = now; o[0][i] = Math.max(0, left); return; }
      const left = 1 - now;
      for (let a = 0; a < na; a++) if (a !== k) o[a][i] = r > 1e-12 ? o[a][i] / r * left : 0;
      if (r <= 1e-12) o[k === 0 ? 1 : 0][i] = left;       // 原来一直做这个动作：少掉的算过牌；锁的就是过牌，算最小的下注
      o[k][i] = now;
    };
    L.rows.forEach((R, j) => {
      const list = []; for (let i = 0; i < cls.length; i++) if (own[i] === j && o[k][i] + rest(i) > 0) list.push(i);      // 没有打法的（撞牌）不管
      if (R.to == null) { for (const i of list) move(i, Math.min(cap(i), R.factor * o[k][i])); return; }
      const caps = new Float64Array(cls.length); for (const i of list) caps[i] = cap(i);
      const now = retarget(list, o[k], caps, q.w, R.to); for (const i of list) if (now[i] !== o[k][i]) move(i, now[i]);
    });
  }
  return o;
}
const hitBy = (locks, cls, cell) => { if (!locks.length) return null; const o = new Uint8Array(cls.length); locks.forEach(L => ownRows(L, cls, cell).forEach((j, i) => { if (j >= 0) o[i] = 1; })); return o; };
/* 编辑框要的数：在前面那几个锁定之后，再套上 p 这一个，每一行原来几成、做到几成。s、w、cls、cell 是他在这个节点上的打法、权重、牌类、牌格 */
function probeLock(s, w, cls, cell, before, p, k0, act, live) {
  const L = readLock(p, true), q = { w, cell, act }, s1 = applyLocks(s, cls, before, k0, q), s2 = applyLocks(s1, cls, [L], k0, q), at = L.act == null ? k0 : act(L.act), k = at >= 0 && at < s.length ? at : k0, own = ownRows(L, cls, cell);
  const rows = L.rows.map((R, j) => {
    let n = 0, sel = 0; const m0 = new Array(s.length).fill(0), m1 = m0.slice();
    for (let i = 0; i < w.length; i++) { if (!(w[i] > 0) || cls[i] > 8) continue; if (R.cls.includes(cls[i]) || R.cells.includes(cell[i])) sel += w[i]; if (own[i] !== j) continue; n += w[i]; for (let a = 0; a < m0.length; a++) { m0[a] += w[i] * s1[a][i]; m1[a] += w[i] * s2[a][i]; } }
    const mix0 = m0.map(x => (n > 0 ? x / n : 0)), mix1 = m1.map(x => (n > 0 ? x / n : 0)), was = n > 0 ? mix0[k] : null, want = R.to != null ? R.to : was == null ? null : was * R.factor, got = n > 0 ? mix1[k] : null;
    return { n, sel, was, want, got, short: got != null && want - got > 0.005, mix0, mix1 };
  });
  return { act: k, rows, classes: byClass(w, s1, cls), classesAfter: byClass(w, s2, cls), cells: byCell(w, s1, cell, cls, live), cellsAfter: byCell(w, s2, cell, cls, live, { hit: hitBy([L], cls, cell) }) };
}

/* ---------- 汇总 ---------- */
function byClass(w, s, cls) {                           // 按牌类：有多少种（加权）、各动作占多少
  const na = s ? s.length : 0, W = new Float64Array(9), A = CLASSES.map(() => new Float64Array(na));
  for (let i = 0; i < w.length; i++) { const c = cls[i], x = w[i]; if (c > 8 || !(x > 0)) continue; W[c] += x; for (let a = 0; a < na; a++) A[c][a] += x * s[a][i]; }
  const n = sum(W);
  return { rows: CLASSES.map((name, c) => ({ n: name, w: W[c], act: Array.from(A[c], v => (W[c] > 0 ? v / W[c] : 0)) })),
    tot: { w: n, act: Array.from({ length: na }, (_, a) => (n > 0 ? A.reduce((t, r) => t + r[a], 0) / n : 0)) } };
}
/* 按手牌（169 格，顺序见 ENGINE.CELLS）：和 byClass 同一套加权。每格 { w 几种, of 占这一格还能有的几成, act 各动作占多少 }；
   by 是这一格里各类牌各多少：[{ c 第几类, w 几种, act }]，加起来就是这一格（报告里指着一类牌时只亮这一类，用它）；
   另外按情况带：lock 被锁定选中过 / avg 有牌是按同类牌平均打法走的 / added 是加进范围的牌 */
function byCell(w, s, cell, cls, live, m) {
  const na = s ? s.length : 0, W = new Float64Array(169), A = new Float64Array(169 * na), lock = new Uint8Array(169), avg = new Uint8Array(169), by = CELLS.map(() => []); m = m || {}; const no = cls || m.no;
  for (let i = 0; i < w.length; i++) { const x = w[i], c = cell[i]; if (cls && cls[i] > 8 || !(x > 0)) continue; W[c] += x; for (let a = 0; a < na; a++) A[c * na + a] += x * s[a][i]; if (m.hit && m.hit[i]) lock[c] = 1; if (m.X && m.X[i] > 0) avg[c] = 1;
    if (no) { let b = by[c].find(q => q.c === no[i]); if (!b) by[c].push(b = { c: no[i], w: 0, act: s ? new Array(na).fill(0) : null }); b.w += x; for (let a = 0; a < na; a++) b.act[a] += x * s[a][i]; } }
  by.forEach(l => l.forEach(b => { if (b.act) b.act = b.act.map(v => v / b.w); }));
  return CELLS.map((name, c) => { const o = { w: W[c], of: live[c] ? W[c] / live[c] : 0, act: s ? Array.from({ length: na }, (_, a) => (W[c] > 0 ? A[c * na + a] / W[c] : 0)) : null, by: by[c] }; if (lock[c]) o.lock = true; if (avg[c]) o.avg = true; if (m.added && m.added.includes(name)) o.added = true; return o; });
}
const TIE = 0.1, PURE = 85, XF = 0.05, RXF = 0.02;     // TIE：EV 差多少以内算差不多（bb）；PURE：频率到百分之几就按这一个动作写；XF、RXF：他用这个大小少于多少算“很少下”（翻牌转牌、河牌）
const LOWX = 0.02;                                      // 这手牌先行动时过牌不到这么多：“过牌后面对下注”这条线它走不到，那里的频率没有意义
/* 结论：x 他很少下 / F 弃牌 / C 跟注 / R 加注 / A 全下 / m 混合。evs、mix 按 弃、跟、（加、）全下 排，全是没归整的数。
   EV 最高的只有一个：就是它。最高的几个差不多：哪个动作的频率到了 PURE 就写哪个，不然是混合。
   结论和频率不会互相打架：写出来的动作几乎不做、另一个动作过半时，一律写混合。mix 不给（那条线走不到）就只看 EV */
const tieOf = pot => Math.max(TIE, Math.round(pot) / 100);      // 翻牌、转牌的解粗一些：差不到底池的 1% 也算差不多
function state(evs, mix, betf, xf, tie) {
  tie = tie || TIE;
  if (betf < xf || evs[1] == null) return 'x';
  const top = best(evs), near = evs.map((v, i) => (v != null && top - v < tie ? i : -1)).filter(i => i >= 0), code = i => (i === 0 ? 'F' : i === 1 ? 'C' : i === evs.length - 1 ? 'A' : 'R');
  if (near.length > 1) { const k = mix ? near.find(i => Math.round(mix[i] * 100) >= PURE) : undefined; return k === undefined ? 'm' : code(k); }
  const b = near[0]; return mix && mix[b] < 0.5 && mix.some((x, i) => i !== b && x >= 0.5) ? 'm' : code(b);
}
const val = x => (x == null || Number.isNaN(x) ? null : x);
const best = xs => xs.reduce((m, x) => (x == null ? m : m == null ? x : Math.max(m, x)), null);
/* 原策略从不跟注的手牌，跟注以后的打法在树里没有算准，跟注 EV 会偏低，有的比“跟了就放弃”还低（不可能）。
   never：几乎从不跟注（不到 2%），EV 只能当偏低的数看；low：比要跟的还亏得多，这个数不能用 */
const NEVERS = 0.02, tooLow = (v, bet) => v < -bet - 0.02;
/* 一手牌面对他第 k 个动作（1 小注、2 大注）时怎么办；查不到返回 null */
function facing(t, D, meta, k, hand, betf) {
  const i = t.at[0].get(canon(hand)); if (!k || i === undefined || hits(hand, D.board)) return null;
  const f = D.face[k - 1], evs = f.ev.map(a => val(a[i])); if (evs[1] == null) return null;
  const evr = best(evs.slice(2)), b = meta.bets[k], left = t.T.total - meta.put, mix = f.s.map(a => a[i]);
  return { hand: canon(hand), cls: classOf(hand, D.board), ev: evs[1], evr, evs, mix, acts: ['弃牌', '跟注', '加注', '全下'],
    amts: [0, b, Math.min(left, 3 * b), left], reach: D.r0[i], never: mix[1] < NEVERS, low: tooLow(evs[1], b), s: state(evs, mix, betf, XF, tieOf(meta.pot)) };      // 这棵树里加注一律是加到他下注的 3 倍
}
const touched = a => { for (let i = 0; i < a.length; i++) if (a[i] !== 1) return true; return false; };
const changed = w => touched(w.you) || touched(w.opp);      // 加了新牌时，没加的那些倍数是 0，这里自然也算改过
const mkCtx = (c, more) => Object.assign({}, c, more);

/* ---------- 节点：翻前、锁定 ---------- */
/* 翻前。p.you / p.opp：{ 牌型: 0~1 }，这个牌型有几成在范围里；没写的照原来的。原来范围外的牌也能写。
   p.mult：旧的写法，里面的数是乘在原来的占比上的 */
function pre(p) {
  p = p || {}; const n = treeOf(p.pos), sets = [p.you || {}, p.opp || {}], num = v => Math.min(1, Math.max(0, +v || 0));
  const inBase = [0, 1].map(q => new Set(n.cell[q])), add = p.mult ? [[], []] : sets.map((set, q) => Object.keys(set).filter(c => CELLNO.has(c) && num(set[c]) > 0 && !inBase[q].has(CELLNO.get(c)))), wide = add[0].length || add[1].length, t = wide ? wideOf(n) : n;
  const m = q => Float64Array.from(t.hands[q], (h, i) => { if (i >= t.n[q]) return 0; const v = sets[q][cellOf(h)]; if (v == null) return 1; if (p.mult) return num(v); const r = num(v) / t.w[q][i]; return Math.abs(r - 1) < 1e-9 ? 1 : r; });
  const X = q => (add[q].length ? Float64Array.from(t.hands[q], (h, i) => (i >= t.n[q] && add[q].includes(cellOf(h)) ? num(sets[q][cellOf(h)]) : 0)) : null);
  return { you: m(0), opp: m(1), youX: X(0), oppX: X(1), ctx: Object.assign({ hero: canon(p.hero || 'AsTd'), pos: t.pos }, wide ? { added: { you: add[0], opp: add[1] } } : null), locks: [] };
}
/* 你的手牌翻牌前在不在你的范围里：in 在 / out 不在（翻牌、转牌没有它的数，河牌是“假如跟到这里”）/ added 是加进来的（同样没有数）/ cut 原来在，被去掉了（数还是有的） */
function heroIn(wire, hand) {
  const h = canon(hand || wire.ctx.hero), i = treeOf(wire.ctx.pos).at[0].get(h);
  return i !== undefined ? (wire.you[i] > 0 ? 'in' : 'cut') : wire.ctx.added && wire.ctx.added.you.includes(cellOf(h)) ? 'added' : 'out';
}
/* 按原来的打法，你这手牌前面的街就不走这条线了（弃牌、加注、先下注）：返回 { street, act }；走得到是 null。用在河牌（和转牌）报告的说明里 */
function heroGone(wire, hand) {
  const { ctx } = wire, h = canon(hand || ctx.hero), t = treeOf(ctx.pos), i = t.at[0].get(h), o = []; if (i === undefined) return null;
  const walk = (street, D, k) => { if (D.in0[i] > 0) o.push([D.r0[i] / D.in0[i], street, '下注']); if (k) { const s = D.face[k - 1].s; o.push([s[1][i], street, YOURS[[0, 2, 3].reduce((a, b) => (s[b][i] > s[a][i] ? b : a))]]); } };
  if (ctx.flopLine) walk('翻牌', flopData(t), FLOP_ACT[ctx.flopLine]); if (ctx.turnLine && !hits(h, [ctx.turnCard])) walk('转牌', turnData(t, ctx.flopLine, ctx.turnCard), TURN_ACT[ctx.turnLine]);
  if (o.reduce((p, q) => p * q[0], 1) >= 0.005) return null; const w = o.reduce((a, b) => (b[0] < a[0] ? b : a)); return { street: w[1], act: w[2] };
}
const NOHERO = { out: '这手牌不在 Hero 翻前跟注范围，翻牌、转牌无数据', added: '这手牌是手动加入范围的，原策略里没有，翻牌、转牌无数据' };
function preRep(wire) {                                 // 翻前这一步的报告：两边各多少种、按牌类各多少（翻牌已经发出来）
  const t = treeAt(wire), side = (p, m, X) => { const w0 = Float64Array.from(t.w[p]), cls = clsAll(t, p, FLOP), w = plus(mul(w0, m), X, cls), a = byClass(w, null, cls), b = byClass(w0, null, cls); return { n: a.tot.w, n0: b.tot.w, rows: a.rows, rows0: b.rows }; };
  return { you: side(0, wire.you, wire.youX), opp: side(1, wire.opp, wire.oppX), changed: changed(wire) };
}
function preHands(wire) {                               // 翻前，按手牌：两边各有几成、几种（撞了翻牌的不算）
  const t = treeAt(wire), live = liveOf(FLOP), added = wire.ctx.added || {}, side = (p, m, X, ad) => { const cls = clsAll(t, p, FLOP); return { now: byCell(plus(mul(t.w[p], m), X, cls), null, t.cell[p], cls, live, { added: ad }), was: byCell(t.w[p], null, t.cell[p], cls, live), acts: null }; };
  return { kind: 'pre', board: FLOP, you: side(0, wire.you, wire.youX, added.you), opp: side(1, wire.opp, wire.oppX, added.opp) };
}
function lock(wire, p) {
  const L = readLock(p);
  return Object.assign({}, wire, { locks: L ? wire.locks.concat(L) : wire.locks.slice() });
}

/* ---------- 节点：翻牌、转牌 ---------- */
const YOURS = ['弃牌', '跟注', '加注', '全下'];
/* 进到这条街，算上改动：你过牌之后双方每手牌各有多少（y / w），走不到这里的那些（YX / X）和它们的平均打法已经补好 */
function arrive(wire, D) {
  const t = treeAt(wire), cls = clsAll(t, 1, D.board), cls0 = clsAll(t, 0, D.board), X = some(wire.oppX), Y = some(wire.youX);
  const chk = Y && playOf(t, D, 0, 'chk'), YX = Y && Y.map((x, i) => (cls0[i] < 9 ? x * chk[cls0[i]][0] : 0));
  return { t, cls, cls0, X, Y, YX, w: plus(mul(D.r1, wire.opp), X, cls), y: plus(mul(D.r0, wire.you), YX, cls0), s: fillPlay(D.btn, X, cls, X && playOf(t, D, 1, 'btn')) };
}
function street(wire, D, meta, k, names, acts) {
  const A = arrive(wire, D), { t, cls, cls0, X, YX } = A, w1 = A.w, y1 = A.y, s0 = D.btn, sX = A.s, q = { w: w1, cell: t.cell[1], act: a => acts[a] }, hits1 = hitBy(wire.locks, cls, t.cell[1]), s1 = hits1 && w1.some((x, i) => x > 0 && hits1[i]) ? applyLocks(sX, cls, wire.locks, k, q) : sX;      // 锁定选的牌他一手都没有：就是没锁
  const w0 = D.r1, opp = Float64Array.from(wire.opp); let oppX = null;
  const far = (i, v) => { if (v > 0) { oppX = oppX || new Float64Array(opp.length); oppX[i] = v; } };      // 原来的解里走不到下一步的牌，现在带过去多少
  if (s1 !== s0) for (let i = 0; i < opp.length; i++) { if (w0[i] > 0 && s0[k][i] > 0) opp[i] *= s1[k][i] / s0[k][i]; else far(i, w1[i] * s1[k][i]); }
  const base = byClass(w0, s0, cls), mid = byClass(w1, sX, cls), now = byClass(w1, s1, cls);
  const y0 = D.r0, call0 = k ? D.face[k - 1].s : null, mine = k ? fillPlay(call0, YX, cls0, YX && playOf(t, D, 0, k - 1)) : null, thru = (a, c) => sum(c ? mul(a, c[1]) : a);
  const youX = YX && (mine ? mul(YX, mine[1]) : YX);
  const me = facing(t, D, meta, k, wire.ctx.hero, now.tot.act[k]), hin = heroIn(wire);                  // 他还下不下这个大小按改动后的比例；EV 还是整树均衡的
  const rep = {
    board: D.board, hero: wire.ctx.hero, act: k, acts: names, pot: meta.pot, stack: t.T.total - meta.put, bets: meta.bets,
    rows: now.rows, tot: now.tot,                       // 他每类牌怎么打：全部改动都算上
    rowsPre: mid.rows, totPre: mid.tot,                 // 只算前面节点的改动，这条街自己的锁定还没套上
    rows0: base.rows, tot0: base.tot,                   // 什么都没改
    you: byClass(y1, null, cls0).rows,                  // 你每类牌有多少
    into: { you: sum(y1), you0: sum(y0), opp: now.tot.w, opp0: base.tot.w },
    out: { you: thru(y1, mine), you0: thru(y0, call0), opp: now.tot.w * now.tot.act[k], opp0: base.tot.w * base.tot.act[k] },
    me, why: me || !k ? '' : hits(wire.ctx.hero, D.board) ? 'Hero 手牌与公共牌冲突' : NOHERO[hin] || '这手牌到不了这个节点',
    locked: s1 !== sX, stale: s1 !== sX || changed(wire), band: tieOf(meta.pot), pure: PURE, xf: XF,
    heroIn: hin, added: wire.ctx.added || null,         // 你的手牌在不在范围里（见 heroIn）；加进范围的牌型
    avg: X || YX ? { you: YX ? sum(YX) : 0, opp: X ? byClass(X, null, cls).tot.w : 0 } : null,      // 这条街上有几种牌是按同类牌的平均打法走的；没有就是空
  };
  rep.meOf = hand => facing(t, D, meta, k, hand, now.tot.act[k]);      // 另一手牌在这一步，和 me 同一个算法。要列一组牌时用，不用整条街重算
  rep.mine = () => ({ hands: t.hands[0], w: y1 });      // Hero 走到这一步的每手牌各有多少
  let H = null;
  rep.hands = () => H || (H = (() => {                  // 按手牌（169 格）。要的时候才算
    const live = liveOf(D.board), ad = wire.ctx.added || {}, hit = hitBy(wire.locks, cls, t.cell[1]), o = m => Object.assign({ X, added: ad.opp }, m), y = { X: YX, added: ad.you }, in1 = plus(mul(D.in0, wire.you), A.Y, cls0);
    return { board: D.board, act: k,
      opp: { acts: names, now: byCell(w1, s1, t.cell[1], cls, live, o({ hit })), pre: byCell(w1, sX, t.cell[1], cls, live, o()), was: byCell(w0, s0, t.cell[1], cls, live) },
      you: { acts: k ? YOURS : null, why: k ? '' : '对手过牌，Hero 无需决策', resolved: false, now: byCell(y1, mine, t.cell[0], cls0, live, y), was: byCell(y0, call0, t.cell[0], cls0, live), enter: byCell(in1, null, t.cell[0], cls0, live, y), enter0: byCell(D.in0, null, t.cell[0], cls0, live) } };
  })());
  return { rep, go: { opp, oppX, youX } };
}
/* 编辑框：接在 st = { type:'flop'|'turn', card, opp } 前面的锁定，设置写成 p 时每一行原来几成、做到几成。wire 是上一个街节点出来的线，before 是排在它前面的锁定（设置的样子） */
function lockInfo(wire, st, before, p) {
  const fl = st.type === 'flop', t = treeAt(wire), D = fl ? flopData(t) : turnData(t, needLine(wire.ctx) && wire.ctx.flopLine, st.card), A = arrive(wire, D), acts = fl ? FLOP_ACT : TURN_ACT;
  return Object.assign({ names: fl ? FLOPNAMES : TURNNAMES }, probeLock(A.s, A.w, A.cls, t.cell[1], before.map(b => readLock(b)).filter(Boolean), p, acts[st.opp], a => acts[a], liveOf(D.board)));
}
/* 锁定 p 选的牌，他走到 st 这条街时有没有。河牌按牌类选的要看发哪张，这里一律算有（逐张的看 job.noHit） */
function lockReach(wire, st, p) {
  const L = readLock(p); if (!L) return false; const t = treeAt(wire), cell = t.cell[1];
  if (st.type === 'river') return L.rows.some(r => r.cls.length) || riverRanges(wire).now[1].some((x, i) => x > 0 && L.rows.some(r => r.cells.includes(cell[i])));
  const A = arrive(wire, st.type === 'flop' ? flopData(t) : turnData(t, needLine(wire.ctx) && wire.ctx.flopLine, st.card)), hit = hitBy([L], A.cls, cell); return A.w.some((x, i) => x > MINW && hit[i]);
}
const BET = b => `下 ${b}%`, FLOPNAMES = ['过牌', BET(33), BET(75), '全下'], TURNNAMES = ['过牌', BET(75), BET(150), '全下'];
function flop(wire, p) {
  const line = p && p.opp != null ? p.opp : 'b33', k = FLOP_ACT[line]; if (k === undefined) throw new Error('翻牌没有这种下法：' + line);
  const t = treeAt(wire), { rep, go } = street(wire, flopData(t), t.T.flop, k, FLOPNAMES, FLOP_ACT);
  return { wire: Object.assign({ you: wire.you }, go, { ctx: mkCtx(wire.ctx, { flopLine: line }), locks: [] }), rep };
}
function needLine(ctx) {                                // 返回这条翻牌线的转牌数据
  if (!ctx.flopLine) throw new Error('转牌前面要先接翻牌');
  const M = treeOf(ctx.pos).T.turn[LINES[ctx.flopLine]]; if (!M) throw new Error('数据里没有翻牌这条线：' + ctx.flopLine);
  return M;
}
function turn(wire, p) {
  const { ctx } = wire, card = (p && p.card) || 'Tc', line = p && p.opp != null ? p.opp : 'b75', k = TURN_ACT[line];
  const meta = needLine(ctx); if (k === undefined) throw new Error('转牌没有这种下法：' + line);
  if (FLOP.includes(card) || no(card) < 0) throw new Error(card + ' 已在公共牌');
  const D = turnData(treeAt(wire), ctx.flopLine, card), { rep, go } = street(wire, D, meta, k, TURNNAMES, TURN_ACT);
  rep.card = card; let g = null; Object.defineProperty(rep, 'grid', { enumerable: false, get: () => g || (g = turnGrid(wire, { opp: line })) });      // 每张转牌的那一份页面不用，要的时候才算
  return { wire: Object.assign({ you: wire.you }, go, { ctx: mkCtx(ctx, { turnCard: card, turnLine: line }), locks: [] }), rep };
}
/* 转牌牌格：这条翻牌线之后发每张牌，这手牌面对他“设置的那个动作”怎么办。wire 是进转牌之前那根线。52 格，顺序见 ENGINE.GRID。
   s 每格一个字：F C R m x（同 state）、b 牌面、n 在手里、- 没有结论（他过牌，或这手牌不在范围里）；ev / evr 跟注和最好的加注；bf / bf0 他做这个动作的比例（算上改动 / 没改动） */
function turnGrid(wire, p, hand) {
  const h = canon(hand || wire.ctx.hero), line = wire.ctx.flopLine, k = TURN_ACT[p.opp];
  const t = treeAt(wire), meta = needLine(wire.ctx), g = { hand: h, s: '', ev: [], evr: [], bf: [], bf0: [] }, dirty = changed(wire) || wire.locks.length || some(wire.oppX);
  for (const c of GRID) {
    if (FLOP.includes(c)) { g.s += 'b'; g.ev.push(null); g.evr.push(null); g.bf.push(null); g.bf0.push(null); continue; }
    const D = turnData(t, line, c), share = (w, s) => { let n = 0, b = 0; for (let i = 0; i < w.length; i++) { n += w[i]; b += w[i] * s[k][i]; } return n > 0 ? b / n : 0; };
    if (D.bf0 === undefined) D.bf0 = {};
    const b0 = D.bf0[k] === undefined ? (D.bf0[k] = share(D.r1, D.btn)) : D.bf0[k];
    const A = dirty ? arrive(wire, D) : null;
    g.bf0.push(b0); g.bf.push(A ? share(A.w, applyLocks(A.s, A.cls, wire.locks, k, { w: A.w, cell: t.cell[1], act: a => TURN_ACT[a] })) : b0);
    const r = hits(h, [c]) ? null : facing(t, D, meta, k, h, g.bf[g.bf.length - 1]);
    g.s += hits(h, [c]) ? 'n' : r ? r.s : '-'; g.ev.push(r ? r.ev : null); g.evr.push(r ? r.evr : null);
  }
  return g;
}

/* ---------- 河牌：准备输入 ---------- */
const MINW = 1e-5, TINY = 1e-6;
function riverRanges(wire) {                            // 进河牌时双方每手牌的权重（河牌还没发）；now 算上改动，base 什么都没改
  const { ctx } = wire, t = treeAt(wire), meta = needLine(ctx);
  if (!ctx.turnCard || !ctx.turnLine) throw new Error('河牌前面要先接转牌');
  const D = turnData(t, ctx.flopLine, ctx.turnCard), k = TURN_ACT[ctx.turnLine];
  const b0 = k ? mul(D.r0, D.face[k - 1].s[1]) : D.r0, b1 = mul(D.r1, D.btn[k]), bet = meta.bets[k];
  const cut = a => { for (let i = 0; i < a.length; i++) if (!(a[i] > MINW)) a[i] = 0; return a; };
  return { board: D.board, pot: +(meta.pot + 2 * bet).toFixed(3), stack: Math.round((t.T.total - meta.put - bet) * 100 + 1e-6) / 100,
    base: [cut(Float64Array.from(b0.subarray(0, t.n[0]))), cut(Float64Array.from(b1.subarray(0, t.n[1])))], now: [cut(plus(mul(b0, wire.you), wire.youX, clsAll(t, 0, D.board))), cut(plus(mul(b1, wire.opp), wire.oppX, clsAll(t, 1, D.board)))] };      // base 只有原来那些牌，加没加新牌都是同一份
}
function hash(str) {                                    // 53 位哈希，当缓存的钥匙用
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const hashRange = w => hash(w.map(a => Array.from(a, x => Math.round(x * 1e7)).join(',')).join('|'));
const pctName = f => 'B' + Math.round(f * 100);
function betLabel(opp, pot, stack) {                    // 设置里的下注 → 求解器里的动作名；大到接近全下的算全下
  if (opp === 'x') return 'X'; if (opp === 'allin') return 'A';
  const f = Math.round(+opp * 100) / 100; if (!(f > 0)) throw new Error('河牌的下注尺度要是正数或 allin');
  return Math.min(f * pot, stack) >= stack * 0.97 ? 'A' : pctName(f);
}
const toObj = (hs, w, board, extra) => {                // 权重 → 求解器要的 { 组合: 权重 }；extra 里的手牌权重太小时补一点点，这样也能查到它该怎么办，又不影响别人
  const o = {}; for (let i = 0; i < w.length; i++) if (w[i] > 0 && !hits(hs[i], board)) o[hs[i]] = w[i];
  (extra || []).forEach(h => { if (!o[h] && !hits(h, board)) o[h] = TINY; });
  return o;
};

/* 求解器的结果很大，只留页面用得到的：他在“你过牌之后”怎么打、你面对每种下注的打法和 EV；
   more：你先行动（''）、他面对你领打（'B75' 这样）、他面对你加注（'X-B75-R100' 这样），照求解器的原样留下 */
function extract(R) {
  const by = {}; R.nodes.forEach(n => { by[n.path] = n; });
  const X = by.X, F = a => Float32Array.from(a, x => (x == null ? NaN : x)), t = sum(X.reach1), face = {}, betf = {};
  X.actions.forEach((a, k) => {
    betf[a] = t > 0 ? sum(by['X-' + a] ? by['X-' + a].reach1 : X.reach1.map((r, i) => r * X.strategy[k][i])) / t : 0;
    const n = by['X-' + a]; if (n) face[a] = { acts: n.actions, bet: n.bets[1], s: n.strategy.map(F), ev: n.ev.map(F), r: F(n.reach0) };      // r：你先过了牌、走到这里的每手牌还有多少
  });
  const more = {}; R.nodes.forEach(n => { if (n.path === '' || /^(B\d+|A)$/.test(n.path) || /^X-(B\d+|A)-(R\d+|A)$/.test(n.path)) more[n.path] = { p: n.player, acts: n.actions, s: n.strategy.map(F), ev: n.ev.map(F), r: [F(n.reach0), F(n.reach1)] }; });
  return { more, pot: R.pot, stack: R.stack, board: R.board, iters: R.iters, sec: R.seconds, expl: R.exploitability_pct, oopEv: R.oop_ev,
    hands0: R.hands0.map(canon), hands1: R.hands1.map(canon), w0: F(R.weights0), w1: F(R.weights1), x: { acts: X.actions, s: X.strategy.map(F), ev: X.ev.map(F), r0: F(X.reach0) }, face, betf, nodes: R.nodes.map(n => n.path), i0: new Map(R.hands0.map((h, i) => [canon(h), i])) };
}

/* ---------- 跑求解器：缓存、排队、三种跑法 ----------
   sync   不自己跑，job.run() 时一口气跑完（Node 测试用）
   worker 开几个 Worker 同时算（浏览器优先用这个）
   main   在主线程一小段一小段地算（Worker 建不起来时） */
const conf = { mode: NODE ? 'sync' : 'auto', workers: 0, target: 0.1, iters: 30000, solverUrl: '', slice: 12, cacheMax: 700 };
const cache = new Map(), flight = new Map(), stats = { solves: 0, hits: 0, sec: 0, mode: '' };
let queue = [], seqNo = 0, pool = null, mainOn = false;
const config = o => Object.assign(conf, o || {});
function remember(key, ext) { ext.key = key; cache.set(key, ext); if (cache.size > conf.cacheMax) cache.delete(cache.keys().next().value); }
function recall(key) { const v = cache.get(key); if (v) { cache.delete(key); cache.set(key, v); } return v; }
/* 要一个结果。prio 小的先算。cb(err, ext) 可能马上就被调（缓存里有） */
function ask(key, cfg, prio, cb) {
  const hit = recall(key); if (hit) { stats.hits++; cb(null, hit); return null; }
  let t = flight.get(key);
  if (!t) { t = { key, cfg, prio, seq: seqNo++, subs: [], st: 'wait', prog: null }; flight.set(key, t); queue.push(t); }
  else if (prio < t.prio) t.prio = prio;
  const sub = { cb, t }; t.subs.push(sub); pump(); return sub;
}
function drop(sub) {                                    // 不要了：没有别人等它就真的停掉
  const t = sub && sub.t; if (!t) return; t.subs = t.subs.filter(s => s !== sub);
  if (t.subs.length || t.st === 'done') return;
  queue = queue.filter(q => q !== t); flight.delete(t.key);
  if (t.st === 'run' && t.worker) { const w = t.worker; w.postMessage({ id: t.seq, cancel: true }); w.task = null; clearTimeout(w.timer); t.st = 'done'; pump(); }   // 取消时把“8 秒没动静”的表也停掉：取消后 Worker 不回话是正常的，不能当它坏了
  t.st = 'done';
}
function finish(t, err, result) {
  if (t.st === 'done') return; t.st = 'done'; flight.delete(t.key);
  let ext = null; if (!err) { try { ext = extract(result); } catch (e) { err = e.message; } }
  if (ext) { stats.solves++; stats.sec += ext.sec; remember(t.key, ext); }
  t.subs.slice().forEach(s => { if (t.subs.includes(s)) s.cb(err || null, ext); });
}
const next = () => { let b = -1; queue.forEach((t, i) => { if (b < 0 || t.prio < queue[b].prio || (t.prio === queue[b].prio && t.seq < queue[b].seq)) b = i; }); return b < 0 ? null : queue.splice(b, 1)[0]; };
function runOne() { const t = next(); if (!t) return false; let r, e = null; t.st = 'run'; try { r = Solver.solve(t.cfg); } catch (x) { e = x.message; } finish(t, e, r); return true; }
function toMain(tasks) {                                // Worker 用不了：手上的活退回队列，改在主线程算
  stats.mode = 'main'; if (pool) pool.list.forEach(w => { if (w.task) { w.task.st = 'wait'; w.task.worker = null; queue.push(w.task); w.task = null; } clearTimeout(w.timer); w.terminate(); });
  pool = null; pump();
}
function mainLoop() {
  if (mainOn) return; const t = next(); if (!t) return; mainOn = true; t.st = 'run'; let j;
  const end = (e, r) => { mainOn = false; finish(t, e, r); pump(); };
  try { j = Solver.start(t.cfg); } catch (e) { return end(e.message); }
  const loop = () => { if (t.st === 'done') { mainOn = false; pump(); return; } try { const s = j.step(conf.slice); t.prog = s; if (s.done) end(null, j.result()); else setTimeout(loop, 0); } catch (e) { end(e.message); } };
  setTimeout(loop, 0);
}
function openPool() {
  const n = Math.max(1, conf.workers || Math.min(12, ((root.navigator && root.navigator.hardwareConcurrency) || 2) - 1)), url = conf.solverUrl || (HERE ? new URL('solver.js', HERE).href : 'solver.js');
  let src = url; try { src = URL.createObjectURL(new Blob([Solver.source()], { type: 'text/javascript' })); } catch (e) { src = url; }      // 源码就在手上，不用再去读文件：双击打开（file://）也能开 Worker
  const mine = pool, list = [];
  const make = u => { const w = new Worker(u); w.task = null; w.ok = false;
    w.onmessage = e => { const m = e.data; w.ok = true; clearTimeout(w.timer); const t = w.task; if (!t || m.id !== t.seq) return;
      if (m.progress) { t.prog = m.progress; return; } w.task = null; finish(t, m.error || null, m.result); pump(); };
    w.onerror = e => { if (e.preventDefault) e.preventDefault(); if (pool === mine) toMain(); };
    return w; };
  try { for (let i = 0; i < n; i++) { try { list.push(make(src)); } catch (e) { if (src === url) throw e; src = url; list.push(make(src)); } } } catch (e) { list.forEach(w => w.terminate()); mine.list = []; toMain(); return; }
  mine.list = list; mine.ready = true; stats.mode = 'worker'; pump();
}
function pump() {
  if (conf.mode === 'sync') { stats.mode = 'sync'; return; }
  if (!queue.length) return;
  if (conf.mode === 'main' || stats.mode === 'main' || typeof Worker === 'undefined') { stats.mode = 'main'; mainLoop(); return; }
  if (!pool) { pool = { list: [], ready: false }; openPool(); return; }
  if (!pool.ready) return;
  for (const w of pool.list) {
    if (w.task) continue; const t = next(); if (!t) break;
    w.task = t; t.worker = w; t.st = 'run'; w.postMessage({ id: t.seq, cfg: t.cfg });
    if (!w.ok) w.timer = setTimeout(() => { if (!w.ok && pool) toMain(); }, 8000);      // 8 秒一点动静都没有：当它没建起来
  }
}

/* ---------- 节点：河牌 ----------
   settings { card, opp }。opts：
     cards   'all'（默认，46 张都算，实战那张先算）或 ['6s', …]
     target  精度，可剥削度占底池百分比，默认 0.1
     extra   除了 hero 之外还想查的手牌（要和另一手牌比时写上：不在你范围里的也能查；hero 手里那两张牌也会一起算，共 48 张）
     sizes   除了设置里的，另外还要算进去的下注大小（锁定的动作会自动算进去）
     rest    河牌有锁定时，没被选中的牌类怎么办：'hold'（默认，照锁定前那样打）/ 'free'（重新找最好的打法，会自动补上诈唬）
     only    只算一边：'now' 改动后的（base 先拿它顶着）/ 'base' 什么都没改的。后台细算时用，不多算另一边
     from    河牌锁定直接套在这一份解上（extract() 的样子，没有河牌锁定的那份），不另算锁定之前的打法。这样没锁的手牌和页面没锁定时显示的一个数不差
     prio    几个任务一起排队时，小的先算，默认 0
     onCard(card, job) 算完一张通知一次；onDone(job) 全部算完 */
function riverJob(wire, settings, opts) {
  const p = settings || {}, o = opts || {}, t = treeAt(wire), R = riverRanges(wire), card0 = p.card || '6s', opp = p.opp == null ? 1.5 : p.opp, hero = wire.ctx.hero;
  const target = o.target || conf.target, rest = o.rest || 'hold', prio = (o.prio || 0) * 10;
  if (R.board.includes(card0)) throw new Error(card0 + ' 已在公共牌');
  const label = betLabel(opp, R.pot, R.stack), sizes = [0.33, 0.75, 1.5];
  [opp].concat(wire.locks.map(L => L.act), o.sizes || []).forEach(v => { const f = Math.round(+v * 100) / 100; if (v != null && f > 0 && !sizes.includes(f)) { sizes.push(f); sizes.sort((a, b) => a - b); } });      // 锁定锁的是另一个大小时，那个大小也要在树里
  const extra = [...new Set([hero].concat(o.extra || []).map(canon))], ex = extra.filter(h => { const i = t.at[0].get(h); return i === undefined || !(R.now[0][i] > 0) || !(R.base[0][i] > 0); });
  if (o.only === 'base') R.now = R.base;                 // 放在 ex 后面：钥匙和平时那份 base 一样
  const all = cards(R.board), list = [card0].concat((o.cards && o.cards !== 'all' ? o.cards : all).filter(c => c !== card0 && all.includes(c) && !extra.every(h => hits(h, [c]))));      // 要查的手牌都拿着的牌不用算：只看 hero 时正好 46 张
  const tail = [t.pos, R.pot, R.stack, sizes.join(','), target, conf.iters, ex.join('')].join(';'), kNow = hashRange(R.now), kBase = hashRange(R.base);
  const keyOf = (k, c) => [k, R.board.slice().sort().join(''), c, tail].join('/');
  const cfgOf = (w, c) => { const bd = R.board.concat(c); return { board: bd, pot: R.pot, stack: R.stack, oopBet: [0.33, 0.75], ipBet: sizes, raise: [1.0], allin: true, maxRaises: 3, iters: conf.iters, target, oop: toObj(t.hands[0], w[0], bd, ex), ip: toObj(t.hands[1], w[1], bd) }; };
  const locks = o.only === 'base' ? [] : wire.locks, cells = {}, subs = new Set(), waits = [], actNo = (x, a) => (a === 'x' ? 0 : x.x.acts.indexOf(betLabel(a, R.pot, R.stack))), lockKey = '/' + hash(JSON.stringify([locks.map(L => [L.act == null ? label : L.act === 'x' ? 'X' : betLabel(L.act, R.pot, R.stack), L.spill, L.rows]), rest]));
  const isBase = kNow === kBase && !locks.length;
  const job = {
    settings: { card: card0, opp }, hero, board: R.board, pot: R.pot, stack: R.stack, label, sizes, target, cards: list, total: list.length, done: 0, state: 'run', errors: 0,
    changed: !isBase, locked: !!locks.length, isBase,
    into: { you: sum(R.now[0]), you0: sum(R.base[0]), opp: sum(R.now[1]), opp0: sum(R.base[1]) },      // 河牌发出来之前，双方各带着多少种牌
    band: TIE, pure: PURE, xf: RXF, moved: kNow !== kBase, heroIn: heroIn(wire), added: wire.ctx.added || null,
    rest: locks.length ? rest : null,                    // 有河牌锁定时：'hold' = 他没被选中的牌照锁定前那样打（你会重新找最好的打法）
  };
  const want = (key, cfg, pr, cb) => { let sub = null, sync = true; const got = (e, x) => { if (sub) subs.delete(sub); else if (sync) sub = 0; if (job.state !== 'cancel') cb(e, x); }; const s = ask(key, cfg, pr, got); sync = false; if (s && sub !== 0) { sub = s; subs.add(s); } };
  let quiet = true;                                      // 建任务的过程中，缓存里现成的不逐张通知
  function settle(c) {
    const z = cells[c]; if (z.ok || !z.err && (!z.now || !z.base)) return; z.ok = true; job.done++; if (z.err) job.errors++;
    if (!quiet && o.onCard) o.onCard(c, job);
    if (job.done === job.total) { job.state = 'done'; const tell = () => { if (job.state === 'done') { if (o.onDone) o.onDone(job); waits.splice(0).forEach(f => f(job)); } }; if (quiet) Promise.resolve().then(tell); else tell(); }
  }
  const say = e => (/范围是空的|互相撞牌/.test(e) ? '一方范围为空，无法求解' : e);
  function start(c, i) {
    const z = cells[c] = { now: null, pre: null, base: null, err: '', ok: false }, pr = prio + (i ? 1 : 0);
    const bad = e => { z.err = say(String(e)); settle(c); };
    let cfg; try { cfg = cfgOf(R.now, c); if (!Object.keys(cfg.ip).length || !Object.values(cfg.oop).some(v => v > TINY)) throw new Error('范围是空的'); } catch (e) { bad(e.message); return; }
    const pre = (e, x) => {
      if (e) return bad(e); z.pre = x;
      if (isBase || kNow === kBase || o.only === 'now' || o.from) z.base = x;
      const fx = locks.length ? riverFix(x, R.board.concat(c), locks, label, rest, actNo) : null;
      z.noHit = !!locks.length && !fx; if (!fx) { z.now = x; settle(c); return; }
      want(keyOf(kNow, c) + lockKey + (o.from ? '<' + o.from.key : ''), Object.assign({}, cfg, { fix: fx }), pr, (e2, y) => { if (e2) return bad(e2); z.now = y; settle(c); });
    };
    if (o.from) pre(null, o.from); else want(keyOf(kNow, c), cfg, pr, pre);
    if (kNow !== kBase && o.only !== 'now' && !o.from) want(keyOf(kBase, c), cfgOf(R.base, c), pr + 0.5, (e, x) => { if (e) return bad(e); z.base = x; settle(c); });
  }
  /* 查 */
  job.get = c => cells[c] || null;                       // { now 改动后, pre 河牌锁定还没套上, base 什么都没改, err, ok }，前三个是 extract() 的样子
  job.noHit = c => !!(cells[c] && cells[c].noHit);       // 这张牌上，锁定选的牌他一手都没有：等于没锁
  job.progress = () => ({ done: job.done, total: job.total, state: job.state, mode: stats.mode, running: [...subs].filter(s => s.t.st === 'run').map(s => ({ card: s.t.cfg.board[4], iters: s.t.prog ? s.t.prog.iters : 0, expl: s.t.prog ? s.t.prog.expl : null })) });
  job.grid = q => {                                      // 牌格：q = { hero, opp }，不写就用设置里的
    const h = canon((q && q.hero) || hero), lab = q && q.opp != null ? betLabel(q.opp, R.pot, R.stack) : label, g = { hand: h, label: lab, s: '', was: '', ev: [], evr: [], bf: [], bf0: [] };
    for (const c of GRID) {
      const z = cells[c], dead = R.board.includes(c) ? 'b' : hits(h, [c]) ? 'n' : '';
      const a = !dead && z && z.ok && !z.err ? answer(z.now, h, lab) : null, b = !dead && z && z.base ? answer(z.base, h, lab) : null;
      g.s += dead || (z && z.err ? '!' : a ? a.s : z && z.ok ? '-' : '.'); g.was += dead || (b ? b.s : z && z.ok ? '-' : '.');   // 这张已经算完却查不到（问的大小没算、手牌不在范围里也没写进 extra）：给 '-'，不是“还在算”
      g.ev.push(a ? a.ev : null); g.evr.push(a ? a.evr : null);
      g.bf.push(z && z.ok && !z.err && z.now ? z.now.betf[lab] : null); g.bf0.push(z && z.base ? z.base.betf[lab] : null);
    }
    return g;
  };
  job.at = (c, q) => {                                   // 一张河牌的详细：你这手怎么办、他每类牌怎么打
    const z = cells[c]; if (!z || !z.ok || z.err) return z && z.err ? { card: c, err: z.err } : null;
    const h = canon((q && q.hero) || hero), lab = q && q.opp != null ? betLabel(q.opp, R.pot, R.stack) : label, bd = R.board.concat(c);
    const sideRows = x => byClass(x.w1, x.x.s, x.c1 || (x.c1 = Uint8Array.from(x.hands1, k => classIdx(k, bd))));
    const A = sideRows(z.now), P = sideRows(z.pre), B = sideRows(z.base), k = z.now.x.acts.indexOf(lab);
    const n = x => ({ you: sum(x.w0), opp: sum(x.w1) }), a = n(z.now), b = n(z.base);
    return { card: c, board: bd, hand: h, cls: hits(h, bd) ? '' : classOf(h, bd), label: lab, act: k, acts: z.now.x.acts, actNames: z.now.x.acts.map(actName),
      me: hits(h, bd) ? null : answer(z.now, h, lab), mePre: hits(h, bd) ? null : answer(z.pre, h, lab), me0: hits(h, bd) ? null : answer(z.base, h, lab),
      betf: z.now.betf[lab], betf0: z.base.betf[lab], rows: A.rows, tot: A.tot, rowsPre: P.rows, totPre: P.tot, rows0: B.rows, tot0: B.tot,
      count: { you: a.you, you0: b.you, opp: a.opp, opp0: b.opp }, expl: z.now.expl, iters: z.now.iters, sec: z.now.sec };
  };
  job.hands = (c, q) => {                                // 一张河牌，按手牌（169 格）。还没算完、算不了是 null
    const z = cells[c]; if (!z || !z.ok || z.err) return null;
    const lab = q && q.opp != null ? betLabel(q.opp, R.pot, R.stack) : label, bd = R.board.concat(c), live = liveOf(bd), ad = wire.ctx.added || {}, k = z.now.x.acts.indexOf(lab);
    const mk = x => x.c1 || (x.c1 = Uint8Array.from(x.hands1, h => classIdx(h, bd))), no = x => x.c0 || (x.c0 = Uint8Array.from(x.hands0, h => classIdx(h, bd))), cell = (x, p) => { const n = 'g' + p; return x[n] || (x[n] = Uint8Array.from(x['hands' + p], cellNo)); };
    const his = (x, m) => byCell(x.w1, x.x.s, cell(x, 1), mk(x), live, m), my = (x, m) => { const f = x.face[lab]; return byCell(f ? f.r : x.w0, f ? f.s : null, cell(x, 0), null, live, Object.assign({ no: no(x) }, m)); }, F = z.now.face[lab];
    return { board: bd, act: k, label: lab, rest: job.rest,
      opp: { acts: z.now.x.acts.map(actName), now: his(z.now, { hit: hitBy(locks, mk(z.now), cell(z.now, 1)), added: ad.opp }), pre: his(z.pre, { added: ad.opp }), was: his(z.base) },
      you: { acts: F ? F.acts.map(a => ({ F: '弃牌', C: '跟注', A: '全下' })[a] || '加注') : null, why: F ? '' : lab === 'X' ? '对手过牌，Hero 无需决策' : '这个下注尺度没有计算', resolved: true, now: my(z.now, { added: ad.you }), was: my(z.base), enter: byCell(z.now.w0, null, cell(z.now, 0), null, live, { added: ad.you, no: no(z.now) }), enter0: byCell(z.base.w0, null, cell(z.base, 0), null, live, { no: no(z.base) }) } };
  };
  /* 河牌上别的几步：path 是求解器里那一步的名字（见 extract 的 more）。行动的那方有打法，另一方只有范围；me 是你这手牌在这一步各动作的 EV 和频率（轮到你才有） */
  job.node = (c, path, q) => {
    const z = cells[c], N1 = z && z.ok && !z.err && z.now.more[path], N0 = N1 && z.base.more[path]; if (!N1 || !N0) return null;
    const bd = R.board.concat(c), live = liveOf(bd), ad = wire.ctx.added || {}, h = canon((q && q.hero) || hero), i = z.now.i0.get(h);
    const side = (x, n, p, m) => byCell(n.r[p], p === n.p ? n.s : null, Uint8Array.from(x['hands' + p], cellNo), null, live, Object.assign({ no: Uint8Array.from(x['hands' + p], k => classIdx(k, bd)) }, m));
    const both = p => ({ acts: p === N1.p ? N1.acts.map(a => ({ F: '弃牌', C: '跟注' })[a] || (a[0] === 'R' ? '加注' : actName(a))) : null, why: '', resolved: true, now: side(z.now, N1, p, { added: p ? ad.opp : ad.you }), was: side(z.base, N0, p) });
    return { board: bd, act: -1, who: N1.p ? 'opp' : 'you', codes: N1.acts, you: both(0), opp: both(1), me: N1.p || i === undefined || hits(h, bd) ? null : { evs: N1.ev.map(a => val(a[i])), mix: N1.s.map(a => a[i]) } };
  };
  /* 这一步行动的那方每手牌各动作的 EV，汇总成一格、一类、整个范围（见 tally）。at：'opp' 他在你过牌后 / 'you2' 你面对下注 / 别的就是求解器里那一步的名字 */
  job.vals = (c, at) => {
    const z = cells[c], x = z && z.ok && !z.err && z.now; if (!x) return null; const lab = x.x.acts.indexOf(label), f = x.face[label], n = at === 'opp' || at === 'you2' ? null : x.more[at];
    const q = at === 'opp' ? { p: 1, w: x.w1, v: x.x.r0, s: x.x.s, ev: x.x.ev } : at === 'you2' ? f && x.betf[label] >= RXF && { p: 0, w: f.r, v: x.w1.map((w, i) => w * x.x.s[lab][i]), s: f.s, ev: f.ev } : n && { p: n.p, w: n.r[n.p], v: n.r[1 - n.p], s: n.s, ev: n.ev }; if (!q) return null;
    const hs = [x.hands0, x.hands1], me = hs[q.p], bd = R.board.concat(c); return tally(me, hs[1 - q.p], q.w, q.v, q.s, q.ev, null, Uint8Array.from(me, cellNo), Uint8Array.from(me, h => classIdx(h, bd)));
  };
  /* 对手在 path 这一步（'X' 他在你过牌后 / 'B75' 他面对你领打 / 'X-B75-A' 他面对你加注）的每一手牌，和 hand 比大小：
     { acts 求解器里的动作名, list:[{ h, cls 第几类, cat 牌型大小, w:[做每个动作的组合数], hit 和 hand 撞牌, rel 1 hand 赢 / 0 平 / -1 hand 输 }] } */
  job.versus = (c, path, hand, old) => {              // old：什么都没改时的那份
    const z = cells[c], x = z && z.ok && !z.err && (old ? z.base : z.now), bd = R.board.concat(c), h = canon(hand || hero); if (!x || hits(h, bd)) return null;
    const n = path === 'X' ? { acts: x.x.acts, s: x.x.s, w: x.w1 } : x.more[path] && x.more[path].p === 1 ? { acts: x.more[path].acts, s: x.more[path].s, w: x.more[path].r[1] } : null; if (!n) return null;
    const mine = rank7(h, bd), mc = two(h), list = []; x.hands1.forEach((o, i) => { if (!(n.w[i] > 0) || hits(o, bd)) return; const r = rank7(o, bd); list.push({ h: o, cls: classIdx(o, bd), cat: Math.floor(r / 1e6), r, w: n.s.map(a => a[i] * n.w[i]), hit: hits(o, mc), rel: Math.sign(mine - r) }); });
    return { acts: n.acts, list };
  };
  job.lockInfo = (c, before, p) => {                     // 编辑框：这张河牌上，锁定写成 p 时每一行原来几成、做到几成。用的是河牌锁定还没套上的那份；还没算好是 null
    const z = cells[c], x = z && z.pre; if (!x || z.err) return null; const bd = R.board.concat(c), cls = x.c1 || (x.c1 = Uint8Array.from(x.hands1, h => classIdx(h, bd)));
    return Object.assign({ names: x.x.acts.map(actName) }, probeLock(x.x.s, x.w1, cls, Uint8Array.from(x.hands1, cellNo), before.map(b => readLock(b)).filter(Boolean), p, x.x.acts.indexOf(label), a => actNo(x, a), liveOf(bd)));
  };
  job.cancel = () => { if (job.state !== 'run') return; job.state = 'cancel'; [...subs].forEach(drop); subs.clear(); waits.splice(0).forEach(f => f(job)); };
  job.run = n => { let k = 0; while (job.state === 'run' && (n == null || job.done < n) && runOne()) k++; return job; };       // 只给 sync 用：n 是至少算完几张就停
  job.wait = () => (job.state !== 'run' ? Promise.resolve(job) : new Promise(f => waits.push(f)));
  list.forEach(start); quiet = false;
  return job;
}
const actName = a => (a === 'X' ? '过牌' : a === 'A' ? '全下' : BET(a.slice(1)));
function answer(x, hand, lab) {                         // 一手牌在一张河牌上面对 lab 这个下注：盖 / 跟 / 加注各值多少、该怎么办
  const f = x.face[lab], i = x.i0.get(hand); if (!f || i === undefined) return null;
  const ev = f.ev.map(a => val(a[i])), evr = best(ev.filter((_, k) => k > 1)), betf = x.betf[lab], mix = f.s.map(a => a[i]), n = x.more[''], c = n && n.p === 0 ? n.acts.indexOf('X') : -1;
  // EV 都是没归整的原数，只在页面上写出来时归整一次；他一次都不下的时候 EV 是空的，算“很少下”
  return { hand, acts: f.acts, evs: ev, mix, ev: ev[1], evr, bet: f.bet, s: state(ev, c >= 0 && n.s[c][i] < LOWX ? null : mix, Math.round(betf * 1000) / 1000, RXF) };
}
function riverFix(x, board, locks, label, rest, actNo) {       // 他在“你过牌之后”按锁定改过的打法，写成求解器的 fix；选中的牌类一手都没有就返回 null
  const k = x.x.acts.indexOf(label), cls = Uint8Array.from(x.hands1, h => classIdx(h, board)), cell = Uint8Array.from(x.hands1, cellNo), hit = hitBy(locks, cls, cell), s = applyLocks(x.x.s, cls, locks, k, { w: x.w1, cell, act: a => actNo(x, a) }), out = {}; let n = 0;
  x.hands1.forEach((h, i) => { const on = !!hit[i]; if (on) n++; if (on || rest === 'hold') out[h] = s.map(a => a[i]); });
  return n ? [{ path: 'X', hands: out }] : null;
}

/* 数据里 2026-12-24 新加的 more（权益、BTN 的 EV、BB 先行动……，见 export_tree.py 开头）。只读，报告经过下面的 streetVals、first 用它。
   more('BTN', 'flop') / more('BTN', 'turn', 'b33', 'Tc') → { 决定点: { who, pot, stack, acts, 0: { s:{动作:[手牌]}, ev:{…}, eq:[手牌] }, 1: 同样 } }，没有的数是 NaN，手牌顺序同 treeOf(pos).hands */
function more(pos, street, line, card) {
  const t = treeOf(pos), M = t.T.more; if (!M) return null;
  const flop = street === 'flop', X = flop ? M.flop : M.turn[LINES[line] || line], heart = !flop && card[1] === 'h', d = X && (flop ? X.d : X.d[heart ? card[0] + 'c' : card]); if (!d) return null;
  const v = words(d), out = {}; let o = 0; Object.keys(X.nodes).forEach(k => { out[k] = Object.assign({}, X.nodes[k], { 0: { s: {}, ev: {}, eq: null }, 1: { s: {}, ev: {}, eq: null } }); });
  X.cols.forEach(([k, p, q, act]) => { let a = new Float64Array(t.hands[p].length);
    for (let i = 0; i < a.length; i++, o += 2) { const x = q === 'ev' ? v.getInt16(o, true) : v.getUint16(o, true); a[i] = q === 'ev' ? (x === -32768 ? NaN : x / 100) : q === 'eq' ? (x === 65535 ? NaN : x / 10000) : x / 65535; }
    if (heart) a = pick(a, t.sw[p]); if (q === 'eq') out[k][p].eq = a; else out[k][p][q][act || 'all'] = a; });
  return out;
}

/* 每手牌的 EV、权益加成一格（169）、一类（9）、整个范围：{ cells, rows, tot }，每份 { evs 各动作, ev 照现在的打法, eq }，没有数的是 null。
   每手牌的分量 = 自己的权重 × 对手范围里和它不撞牌的有多少，和求解器算范围总 EV 一样，所以双方加起来正好是底池。hs、w 自己的手牌和权重，hv、v 对手的 */
function tally(hs, hv, w, v, s, ev, eq, cell, cls) {
  const by = {}, same = new Map(); let all = 0; hv.forEach((h, i) => { if (!(v[i] > 0)) return; all += v[i]; two(h).forEach(c => { by[c] = (by[c] || 0) + v[i]; }); same.set(h, v[i]); });
  const na = s.length, mk = () => ({ e: new Float64Array(na), n: new Float64Array(na), ev: 0, m: 0, eq: 0, q: 0 }), C = CELLS.map(mk), K = CLASSES.map(mk), T = mk();
  for (let i = 0; i < w.length; i++) {
    if (!(w[i] > 0) || cls[i] > 8) continue; const [a, b] = two(hs[i]), m = w[i] * (all - (by[a] || 0) - (by[b] || 0) + (same.get(hs[i]) || 0)); if (!(m > 1e-12)) continue;
    let t = 0, ok = true; for (let k = 0; k < na; k++) { const e = ev[k] ? ev[k][i] : NaN; if (e === e) t += s[k][i] * e; else if (s[k][i] > 1e-4) ok = false; }
    for (const g of [C[cell[i]], K[cls[i]], T]) { for (let k = 0; k < na; k++) { const e = ev[k] ? ev[k][i] : NaN; if (e === e) { g.e[k] += m * e; g.n[k] += m; } } if (ok) { g.ev += m * t; g.m += m; } if (eq && eq[i] === eq[i]) { g.eq += m * eq[i]; g.q += m; } }
  }
  const out = g => ({ evs: Array.from(g.e, (x, k) => (g.n[k] > 0 ? x / g.n[k] : null)), ev: g.m > 0 ? g.ev / g.m : null, eq: g.q > 0 ? g.eq / g.q : null });
  return { cells: C.map(out), rows: K.map(out), tot: out(T) };
}
/* 翻牌、转牌 BB 先行动那一步：各动作的频率和 EV。转牌只有翻牌过牌过牌那条线有别的动作（别的线树里只有过牌），没有就是 null */
function firstOf(wire, type, card) {
  const t = treeOf(wire.ctx.pos), M = more(t.pos, type, wire.ctx.flopLine, card), b = M && M.bb, ks = b && Object.keys(b[0].ev); if (!ks || ks.length < 2) return null;
  const o = ks.slice(1).map(k => b[0].s[k]), s0 = o[0].map((_, i) => Math.max(0, 1 - o.reduce((x, a) => x + a[i], 0)));
  return { t, D: type === 'flop' ? flopData(t) : turnData(t, wire.ctx.flopLine, card), names: ks.map(k => (k === 'x' ? '过牌' : k === 'allin' ? '全下' : BET(k.slice(1)))), s: [s0, ...o], ev: ks.map(k => b[0].ev[k]), eq: b[0].eq };
}
function first(wire, type, card) {                      // 摆成和 rep.hands() 一样；me 是你这手牌各动作的 EV 和频率
  const F = firstOf(wire, type, card); if (!F) return null; const t = treeAt(wire), wide = t.narrow, D = type === 'flop' ? flopData(t) : turnData(t, wire.ctx.flopLine, card), A = arrive(wire, D), live = liveOf(D.board), ad = wire.ctx.added || {}, Y = A.Y;
  const s0 = wide ? F.s.map(a => pad(a, t.hands[0].length)) : F.s, s = fillPlay(s0, Y, A.cls0, Y && avgOf(A.cls0, D.in0, s0)), w = plus(mul(D.in0, wire.you), Y, A.cls0), h = canon(wire.ctx.hero), i = F.t.at[0].get(h);
  return { board: D.board, act: -1, who: 'you', codes: [],
    you: { acts: F.names, why: '', resolved: false, now: byCell(w, s, t.cell[0], A.cls0, live, { X: Y, added: ad.you }), was: byCell(D.in0, s0, t.cell[0], A.cls0, live) },
    opp: { acts: null, now: byCell(A.w, null, t.cell[1], A.cls, live, { added: ad.opp }), was: byCell(D.r1, null, t.cell[1], A.cls, live) },
    me: i === undefined || hits(h, D.board) || val(F.ev[0][i]) == null ? null : { evs: F.ev.map(a => val(a[i])), mix: F.s.map(a => a[i]) } };
}
/* 翻牌、转牌每一步行动的那方的 EV 和权益，汇总好的。都是原来那份解里的数；改了范围、锁定以后不能用（报告那边不写） */
function streetVals(wire, type, card, k, at) {
  const t = treeOf(wire.ctx.pos), fl = type === 'flop', M = more(t.pos, type, wire.ctx.flopLine, card); if (!M) return null; const D = fl ? flopData(t) : turnData(t, wire.ctx.flopLine, card); let q;
  if (at === 'you1') { const F = firstOf(wire, type, card); q = F && { p: 0, w: D.in0, v: D.r1, s: F.s, ev: F.ev, eq: F.eq }; }
  else if (at === 'opp') { const e = M.btn[1]; q = { p: 1, w: D.r1, v: D.r0, s: D.btn, ev: (fl ? ['x', 'b33', 'b75', 'allin'] : ['x', 'b75', 'b150', 'allin']).map(a => e.ev[a]), eq: e.eq }; }
  else if (k) { const v = mul(D.r1, D.btn[k]), f = D.face[k - 1], bet = (fl ? t.T.flop : needLine(wire.ctx)).bets[k]; q = sum(v) >= XF * sum(D.r1) && { p: 0, w: D.r0, v, s: f.s, ev: [f.ev[0], f.ev[1].map(x => (tooLow(x, bet) ? NaN : x)), f.ev[2], f.ev[3]], eq: eqAt(M, fl, k) }; }      // 他很少下的大小：只对着几手牌算出来的，不写
  return q ? tally(t.hands[q.p], t.hands[1 - q.p], q.w, q.v, q.s, q.ev, q.eq, t.cell[q.p], clsAll(t, q.p, D.board)) : null;
}
const eqAt = (M, fl, k) => M['f' + (fl ? [33, 75] : [75, 150])[k - 1]][0].eq;
function heroEqs(wire, type, card, k) {                 // 每手牌面对他第 k 个动作时的权益：返回 手牌 → 权益（没有是 null）
  const t = treeOf(wire.ctx.pos), M = more(t.pos, type, wire.ctx.flopLine, card), a = M && k ? eqAt(M, type === 'flop', k) : null; return hand => { const i = t.at[0].get(canon(hand)); return a && i !== undefined ? val(a[i]) : null; };
}

const API = { wideHands, TREE, CLASSES, CELLS, RANKS, SUITS, GRID, FLOP, HOME, hands: trees[HOME].hands, treeOf, has, load, canon, cellOf, cards, classOf, classIdx, pre, preRep, preHands, heroIn, heroGone, LOWX, TIE, tieOf, PURE, lock, lockInfo, lockReach, flop, turn, turnGrid, more, first, streetVals, heroEqs, riverRanges, riverJob, rank7, partOf, callAt, answer, changed, state, betLabel, config, stats,
  solved: () => cache.size, clear: () => cache.clear() };
if (NODE) module.exports = API; else root.ENGINE = API;
})(typeof window !== 'undefined' ? window : globalThis);
