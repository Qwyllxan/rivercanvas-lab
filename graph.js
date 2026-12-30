/* 节点串的底层：有哪些节点、哪些接口能连、一张图怎么存、每个节点现在能不能算、撤销重做。
   纯函数，不碰页面（node 里也能跑，测试用）。
   一张图 = { nodes:[{id,type,x,y,p,off,fold}], links:[{from,to,t}], sweep }。sweep 是“换多档”，整张图最多一处：{ id 哪个节点, row:'how' 锁定频率 | 'card' 河牌 | 'opp' 下注尺度, from, to, step（频率才有，百分数） }
   接口按“传的是什么”分四种：you 你的范围 / opp 对手的范围 / res 结果 / hand 看哪手牌（一个设置，不改变双方怎么打）。一个节点每种接口每边最多一个，
   所以一根线只要记“从哪个节点、到哪个节点、哪一种”。一个入口只接一根线，一个出口可以接很多根。
   报告有两个入口。“Hero 手牌”口只接手牌节点（整张图最多一个），没接就不说这手该怎么打。“结果”口三种口都能接：接到报告的线 t 一律是 res，接的不是“结果”口时另记 out:'you'|'opp'（所以往后找街、找锁定时不会走到报告上去）。 */
(function (root) {
'use strict';
const PORTS = {
  you: { name: 'Hero 范围' },
  opp: { name: '对手范围' },
  res: { name: '结果' },
  hand: { name: 'Hero 手牌' },
};
const CATS = { in: '输入', solve: '求解', edit: '改动', view: '查看' };
const TYPES = {
  pre:    { cat: 'in',    name: '翻前范围', ins: [],             outs: ['you', 'opp', 'res'], w: 180, say: '双方翻前范围，一串的起点。往后接翻牌' },
  flop:   { cat: 'solve', name: '翻牌',     ins: ['you', 'opp'], outs: ['you', 'opp', 'res'], w: 196, after: 'pre',  say: '对手行动。接在翻前范围后面',
            opts: ['x', 'b33', 'b75'], actual: 'b33' },
  turn:   { cat: 'solve', name: '转牌',     ins: ['you', 'opp'], outs: ['you', 'opp', 'res'], w: 196, after: 'flop', say: '公共牌、对手行动。接在翻牌后面',
            opts: ['x', 'b75', 'b150'], actual: 'b75', card: 'Tc' },
  river:  { cat: 'solve', name: '河牌',     ins: ['you', 'opp'], outs: ['you', 'opp', 'res'], w: 196, after: 'turn', say: '公共牌、对手下注尺度。接在转牌后面',
            opts: ['x', 0.33, 0.75, 1.5, 'allin'], actual: 1.5, card: '6s', free: true },
  hand:   { cat: 'in',    name: 'Hero 手牌', ins: [],            outs: ['hand'],              w: 196, one: true, say: '你这手牌。接到报告上，报告后面多一块' },
  lock:   { cat: 'edit',  name: '节点锁定', ins: ['opp'],        outs: ['opp'],               w: 212, say: '锁定对手某类牌的频率。插在街节点前面的红线上' },
  report: { cat: 'view',  name: '报告',     ins: ['res', 'hand'], outs: [],                   w: 440, one: true, say: '接某个节点的结果口；再接 Hero 手牌多一块' },
};
/* 报告可以有好几个，一个接一个输出口。one：不单独复制，报告多半点节点右上角的眼睛出来，复制成另一路时跟着多一个，“加节点”清单里也有。它的宽高由页面按窗口定，w 只是页面没给时的数 */
const ROWS = ['you', 'opp', 'res', 'hand'];                 // 接口从上到下的固定顺序
const LVF = [1, 0.5, 0];                            // 网址参数和旧写法里锁定的三档：0 照常 / 1 少一半 / 2 不做
const STREET = { pre: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' };

/* ---------- 牌和范围 ---------- */
const RANKS = 'AKQJT98765432', SUITS = 'shdc', FLOP = ['Ks', '8s', '4d'];
const MARK = { s: '♠\uFE0E', h: '♥\uFE0E', d: '♦\uFE0E', c: '♣\uFE0E' };
const cardStr = c => c[0] + MARK[c[1]];
const CARDS = []; for (const r of RANKS) for (const s of SUITS) CARDS.push(r + s);      // 13×4 的顺序：A♠ A♥ A♦ A♣ K♠ …
const cellName = i => { const r = Math.floor(i / 13), c = i % 13; return r === c ? RANKS[r] + RANKS[r] : r < c ? RANKS[r] + RANKS[c] + 's' : RANKS[c] + RANKS[r] + 'o'; };   // 右上同花、左下不同花、对角线对子
const CELLS = []; for (let i = 0; i < 169; i++) CELLS.push(cellName(i));
function combosOf(name) {                            // 一个牌型的全部花色组合，写成 'AsTd'（点数大的在前；对子按黑红方梅）
  const out = [];
  for (const a of SUITS) for (const b of SUITS) if (name.length === 2 ? SUITS.indexOf(a) < SUITS.indexOf(b) : (name[2] === 's') === (a === b)) out.push(name[0] + a + name[1] + b);
  return out;
}
const handCards = h => [h.slice(0, 2), h.slice(2)];
const cellOf = h => (h[0] === h[2] ? h[0] + h[2] : h[0] + h[2] + (h[1] === h[3] ? 's' : 'o'));       // 'AsTd' → 'ATo'
/* 翻前节点里 p.you / p.opp 只记改过的牌型：{ 牌型: 0~1 }，就是这个牌型有几成在范围里；没写的照原来的。原来范围外的牌也能写。
   base 是没改过时那 169 个数（0~100，calc.js 从整树的数据里取）。改的时候用 putShare，改回原来的数会自动去掉那一项 */
const weightAt = (base, p, i) => (p && p[CELLS[i]] != null ? Math.min(1, Math.max(0, +p[CELLS[i]] || 0)) : base[i] / 100);
const CELLNO = new Map(CELLS.map((c, i) => [c, i]));
function putShare(base, p, set) {                     // set：{ 牌型: 0~1 }。返回新的一份，不改原来的
  const o = Object.assign({}, p); Object.keys(set).forEach(c => { const v = Math.min(1, Math.max(0, +set[c] || 0)); if (Math.abs(v - base[CELLNO.get(c)] / 100) < 0.0005) delete o[c]; else o[c] = v; });
  return o;
}
const fromMult = (base, m) => putShare(base, {}, Object.keys(m || {}).reduce((o, c) => { if (CELLNO.has(c)) o[c] = base[CELLNO.get(c)] / 100 * Math.min(1, Math.max(0, +m[c] || 0)); return o; }, {}));      // 旧写法（乘在原来的占比上的倍数）→ 现在的写法
/* 范围写成一行字：AJs,KQs:0.7,JJ:0.5。没写的就是不在范围里。读的时候也认 TT+、ATs+、A5s-A2s、TT-77、AK（同花不同花都算）和 50% */
const rangeText = (base, p) => CELLS.map((c, i) => { const v = Math.round(weightAt(base, p, i) * 1000) / 1000; return v <= 0 ? '' : v >= 1 ? c : c + ':' + v; }).filter(Boolean).join(',');
function parseRange(text) {                           // 返回 { set: { 牌型: 0~1 }（169 个都有）, n 认出几个, bad: [看不懂的] }
  const set = {}, bad = []; let n = 0; CELLS.forEach(c => { set[c] = 0; });
  const one = t => { const m = /^([2-9TJQKA])([2-9TJQKA])([so]?)$/.exec(t.toUpperCase().replace(/10/g, 'T').replace(/[SO]$/, x => x.toLowerCase())); if (!m) return null; let a = RANKS.indexOf(m[1]), b = RANKS.indexOf(m[2]); if (a > b) [a, b] = [b, a]; return a === b && m[3] ? null : { a, b, s: m[3] }; };
  const names = (a, b, s) => (a === b ? [RANKS[a] + RANKS[a]] : (s ? [s] : ['s', 'o']).map(x => RANKS[a] + RANKS[b] + x)), span = (lo, hi, f) => { const o = []; for (let i = lo; i <= hi; i++) o.push(...f(i)); return o; };
  String(text).split(/[\s,，;；、]+/).filter(Boolean).forEach(t => {
    const [body, wt] = t.split(/[:：]/), num = wt == null ? 1 : /^\d*\.?\d+[%％]$/.test(wt) ? parseFloat(wt) / 100 : /^\d*\.?\d+$/.test(wt) ? +wt : NaN, up = /\+$/.test(body), ends = body.replace(/\+$/, '').split('-').map(one), [x, y] = ends; let list = null;
    if (x && !(num < 0 || num > 1 || num !== num) && ends.length < 3) {
      if (ends.length === 1) list = !up ? names(x.a, x.b, x.s) : x.a === x.b ? span(0, x.a, i => names(i, i)) : span(x.a + 1, x.b, i => names(x.a, i, x.s));
      else if (y && !up && x.a === x.b && y.a === y.b) list = span(Math.min(x.a, y.a), Math.max(x.a, y.a), i => names(i, i));
      else if (y && !up && x.a !== x.b && x.a === y.a && y.a !== y.b && x.s === y.s) list = span(Math.min(x.b, y.b), Math.max(x.b, y.b), i => names(x.a, i, x.s));
    }
    if (list) { n++; list.forEach(c => { set[c] = num; }); } else bad.push(t);
  });
  return { set, n, bad };
}
/* 169 种牌型从强到弱：两个人打到底、对随机一手牌的胜率（抽样算的，每种 120 万次）。范围框里“按牌力取前百分之几”用，只是一种排法 */
const STRONG = 'AA KK QQ JJ TT 99 88 AKs AQs 77 AJs AKo ATs AQo AJo KQs 66 A9s ATo KJs A8s KTs KQo A7s A9o KJo 55 QJs K9s A5s A6s A8o KTo QTs A4s A7o K8s A3s QJo K9o A5o A6o Q9s JTs K7s A2s QTo 44 A4o K6s K8o Q8s A3o K5s J9s Q9o JTo K7o A2o K4s Q7s K6o J8s K3s T9s 33 Q8o Q6s K2s J9o K5o Q5s T8s J7s K4o Q4s Q7o T9o J8o K3o Q6o Q3s 98s T7s J6s K2o 22 Q2s Q5o J5s J7o T8o Q4o 97s J4s T6s J3s Q3o 98o T7o 87s J6o 96s Q2o J2s T5s J5o T4s 97o 86s J4o T6o 95s T3s 76s J3o 87o T2s 96o 85s J2o T5o 94s 75s T4o 93s 86o 65s 84s 95o T3o 92s 76o 74s T2o 85o 54s 64s 83s 94o 75o 82s 93o 73s 65o 53s 63s 84o 92o 74o 43s 72s 54o 64o 52s 62s 83o 82o 42s 73o 53o 63o 32s 43o 72o 52o 62o 42o 32o'.split(' ');
function topRange(pct) {                              // 最强的百分之几（按 1326 种组合数），取到最接近的整个牌型：{ 牌型: 0 或 1 }
  const o = {}, want = 1326 * pct / 100; let n = 0; STRONG.forEach(c => { const k = combosOf(c).length, on = want > 0 && n + k / 2 <= want; o[c] = on ? 1 : 0; n = on ? n + k : Infinity; }); return o;
}
let baseFor = null; const useBase = f => { baseFor = f; };      // calc.js 登记进来：位置 → { you, opp }，换旧写法时要用
function countRange(base, p, dead) {                  // 还剩几种牌：去掉和翻牌撞的，按权重加起来
  dead = dead || FLOP; let t = 0;
  CELLS.forEach((name, i) => { const w = weightAt(base, p, i); if (w > 0) t += w * combosOf(name).filter(h => !handCards(h).some(c => dead.includes(c))).length; });
  return t;
}
/* 位置。他能换（每个位置各有一份解好的数据和两边的翻前范围）；你这一版只有大盲位。
   翻前节点的 p.pos 是他的位置，不写就是按钮位（实战）。换位置用 posPatch：两边的范围整个换了，手改过的格子一起清掉 */
const POS = { BTN: '按钮位', CO: '关煞位', HJ: '劫持位', UTG: '枪口位', BB: '大盲位' }, HOME = 'BTN', MINE = 'BB', SEATS = ['BTN', 'CO', 'HJ', 'UTG'];
const posOf = p => (p && SEATS.includes(p.pos) ? p.pos : HOME), posName = k => k;
const posPatch = k => ({ pos: k === HOME ? undefined : k, you: {}, opp: {} });      // 换回按钮位就是不写，和一开始一模一样
const rangeSame = (p, base) => !p || Object.keys(p).every(k => base && Math.abs(p[k] - base[CELLNO.get(k)] / 100) < 0.0005);       // 范围没动过。改回原来的数时 putShare 会去掉那一项，所以不给 base 就是看有没有写东西

/* ---------- 每种节点的设置（n.p）----------
   hand  { hero:'AsTd', group:'suit' 同一格的花色 | 'type' 同牌型 | 'own' 自己点（不写是不加）, cells:[自己点的牌型], off:[从这组里去掉的手牌] }
   pre   { you:{牌型:0~1}, opp:{牌型:0~1}, pos:他的位置（按钮位不写） }   旧写法的倍数要带 mult:true，打开时自动换过来（旧页面只会写 0，两种写法意思一样，不用带）
   flop  { opp:'x'|'b33'|'b75' }
   turn  { card:'Tc', opp:'x'|'b75'|'b150' }
   river { card:'6s', opp:'x'|0.33|0.75|1.5|'allin'|自己填的 0.1~3, lead:0.33|0.75|'allin'（Hero 领打，不写是过牌）, resp:'F'|'C'|'R'|'A'（Hero 面对下注选了哪个，不写是没选） }
   flop、turn 另有 resp:'F'：Hero 弃牌，这手到此结束；不写是跟注
   report { step:'river.opp' }   在看那个节点的哪一行（you1 / opp / you2 / opp2），不写就是那条街默认的那一步
   lock  { act, rows:[{ cls:[牌类名…], hands:[牌型…], to:0~1 }], spill:'prop'|'check' }   锁定改的是它后面紧接着的那个街节点上他的打法
           at 是 act 属于哪种街（'flop' / 'turn' / 'river'），程序自己记，不用管
           act 锁的是哪个动作（写法同那条街的 opp，河牌多一个 'x'）；一接上就按那条街正在看的记下来，之后不跟着变
           rows 每行：这些牌做这个动作的平均比例定成几成；同一手牌被两行选中，后面那行算数
           spill 让出来、补上的那部分：'prop' 按原比例摊给别的动作 / 'check' 只和过牌之间挪
         旧写法 { classes:[牌类名…], factor:0~2, act }：每手牌的比例乘上 factor。两种都能算；写了 rows 就去掉旧的两项 */
const CLASSES = ['两对以上', '超对', '顶对踢脚好', '顶对踢脚弱', '中对', '小对', '同花听牌', '顺子听牌', '空气和 A 高'];
const AIR = CLASSES[8], HERO = 'AsTd', DRAWS = CLASSES.slice(6, 8);      // DRAWS：河牌没有听牌，这两类在河牌前面的锁定里不起作用
const clone = g => JSON.parse(JSON.stringify(g));
const DEF = {
  hand: () => ({ hero: HERO }), pre: () => ({ you: {}, opp: {} }), flop: () => ({ opp: 'b33' }), turn: () => ({ card: 'Tc', opp: 'b75' }),
  river: () => ({ card: '6s', opp: 1.5 }), lock: () => ({ classes: [AIR], factor: 0.5 }), report: () => ({}),
};
function norm(n) {                                    // 补齐没写的设置；旧写法（锁定的 lv）换成新的
  const p = n.p = n.p || {}, d = DEF[n.type](); if (p.seen) return n;      // 照截图摆的、还不能算的（seen.js）：没有别的设置，不补
  if (n.type === 'pre' && p.mult) { const k = posOf(p); let b = null; try { b = baseFor && baseFor(k); } catch (e) {} if (b) { p.you = fromMult(b.you, p.you); p.opp = fromMult(b.opp, p.opp); delete p.mult; } }      // 那个位置的数据还没读进来：先留着，读好了再换
  if (n.type === 'lock' && p.rows) {
    delete p.classes; delete p.factor; delete p.lv; if (p.spill !== 'check') p.spill = 'prop';
    p.rows = p.rows.map(r => { const c = (r.cls || []).map(x => x.replace('，', '')), o = { cls: CLASSES.filter(x => c.includes(x)), hands: CELLS.filter(x => (r.hands || []).includes(x)) }; if (r.to != null) o.to = Math.min(1, Math.max(0, +r.to || 0)); else o.factor = r.factor == null ? 1 : Math.max(0, +r.factor || 0); return o; });
    return n;
  }
  if (n.type === 'lock' && p.lv != null) { if (p.factor == null) p.factor = LVF[p.lv]; delete p.lv; }
  Object.keys(d).forEach(k => { if (p[k] == null) p[k] = d[k]; });
  if (n.type === 'lock') { const has = p.classes.map(c => c.replace('，', '')); p.classes = CLASSES.filter(c => has.includes(c)); if (!p.classes.length) p.classes = d.classes; }
  return n;
}
const pctOf = v => Math.round(v * 100);
const betName = o => (o == null ? '' : o === 'x' ? '过牌' : o === 'allin' ? '全下' : `下 ${typeof o === 'number' ? pctOf(o) : o.slice(1)}%`);      // 'b33' → 下 33%；1.5 → 下 150%
const betOf = n => betName(n.p.opp);
/* 牌类名、动作名在代码里当键用（查表、存设置），不能动；显示在页面上时才换成行内的叫法 */
const SHOW = { '顶对踢脚好': '顶对强踢脚', '顶对踢脚弱': '顶对弱踢脚', '空气和 A 高': '空气 / A高' };
const show = s => SHOW[s] || String(s).replace(/^下 (?=\d)/, '下注 ');
const sameBet = (a, b) => (typeof a === 'number' && typeof b === 'number' ? pctOf(a) === pctOf(b) : a === b);
function stepBet(n, d) {                              // 小三角：上一个、下一个。自己填的数不在清单里，就跳到离它最近的那一边
  const o = TYPES[n.type].opts, i = o.findIndex(x => sameBet(x, n.p.opp));
  if (i >= 0) return i + d >= 0 && i + d < o.length ? o[i + d] : null;
  const v = x => (x === 'allin' ? Infinity : x), list = d > 0 ? o.filter(x => v(x) > n.p.opp) : o.filter(x => v(x) < n.p.opp).reverse();
  return list.length ? list[0] : null;
}
const sp = s => (/%$/.test(s) ? s + ' ' : s);         // 百分数后面接汉字时空一格
/* 锁定的动作 */
const actOk = (type, a) => a === 'x' || (type === 'river' ? a === 'allin' || (typeof a === 'number' && a > 0) : TYPES[type].opts.includes(a));
const lockRows = p => (p.rows ? p.rows : [{ cls: p.classes, hands: [], factor: p.factor }]);      // 两种写法都看成一行一行的
/* 锁定里选中的牌，一类（或一个牌型）一项：[{ cls:[牌类名], hands:[], to 或 factor }] 或 [{ cls:[], hands:[牌型], … }]。编辑框一项一行。牌类在前、牌型在后，所以单独选的牌型优先 */
function lockItems(p) {
  const m = new Map(); lockRows(p).forEach(r => { const v = r.to != null ? { to: r.to } : { factor: r.factor == null ? 1 : r.factor }; (r.cls || []).forEach(c => m.set(c, Object.assign({ cls: [c], hands: [] }, v))); (r.hands || []).forEach(h => m.set(h, Object.assign({ cls: [], hands: [h] }, v))); });
  return CLASSES.concat(CELLS).filter(k => m.has(k)).map(k => m.get(k));
}
const itemName = r => r.cls[0] || r.hands[0];
const folded = n => (n.type === 'flop' || n.type === 'turn') && n.p.resp === 'F' && n.p.opp !== 'x';      // Hero 在这条街弃牌了：后面没有街
/* 这个节点上哪几行和实战那手牌不一样（范围和一开始的不一样也算） */
function modRows(n) {
  const p = n.p, T = TYPES[n.type]; if (p.seen) return []; if (n.type === 'hand') return p.hero !== HERO ? ['hero'] : []; if (n.type === 'pre') return [posOf(p) !== HOME && 'pos', !rangeSame(p.you) && 'you', !rangeSame(p.opp) && 'opp'].filter(Boolean);
  return T.cat !== 'solve' ? [] : [T.card && p.card !== T.card && 'card', p.lead != null ? 'lead' : !sameBet(p.opp, T.actual) && 'opp', folded(n) && 'resp'].filter(Boolean);      // 河牌 Hero 选了哪个不算改动：实战停在他要决定的那一步
}
function lockStreet(g, id, seen) {                    // 这个锁定管的是哪个街节点（穿过后面的锁定；分了几路取第一个）
  seen = seen || new Set(); if (seen.has(id)) return null; seen.add(id);
  for (const l of outLinks(g, id, 'opp')) { const n = node(g, l.to), d = n && (n.type === 'lock' ? lockStreet(g, n.id, seen) : n); if (d) return d; }
  return null;
}
function pinActs(g) {                                 // 还没写锁哪个动作的，照后面那条街现在看的记下来；挪到了另一种街上，也重新记
  g.nodes.forEach(n => { if (n.type !== 'lock') return; const d = lockStreet(g, n.id); if (!d) return; if ((n.p.act == null || !actOk(d.type, n.p.act) || (n.p.at && n.p.at !== d.type)) && actOk(d.type, d.p.opp)) n.p.act = d.p.opp; if (n.p.act != null) n.p.at = d.type; });
}
function lockActs(g, id) {                            // 这个锁定能选的动作：过牌、现成的大小，加上那条街和它自己正用着的
  const d = lockStreet(g, id), me = node(g, id); if (!d) return [];
  const o = ['x'].concat(TYPES[d.type].opts.filter(x => x !== 'x')); [d.p.opp, me.p.act].forEach(a => { if (a != null && actOk(d.type, a) && !o.some(x => sameBet(x, a))) o.push(a); });
  const v = a => (a === 'x' ? -1 : a === 'allin' ? Infinity : typeof a === 'number' ? a : +a.slice(1)); return o.sort((a, b) => v(a) - v(b)).map(a => ({ act: a, name: betName(a) }));
}
function locksBefore(g, id) {                         // 同一段线上排在它前面、没有设成先不算的锁定
  const out = [], seen = new Set([id]); let l = inLink(g, id, 'opp'), k = l && node(g, l.from);
  while (k && k.type === 'lock' && !seen.has(k.id)) { seen.add(k.id); if (!k.off) out.unshift(k); l = inLink(g, k.id, 'opp'); k = l && node(g, l.from); }
  return out;
}
function locksAfter(g, id) {                          // 同一段线上排在它后面、没有设成先不算的锁定
  const out = [], seen = new Set([id]); let n = node(g, id);
  while (n) { const l = outLinks(g, n.id, 'opp').find(x => { const k = node(g, x.to); return k && !seen.has(k.id) && (k.type !== 'lock' || lockStreet(g, k.id)); }); n = l && node(g, l.to); if (!n || n.type !== 'lock') break; seen.add(n.id); if (!n.off) out.push(n); }
  return out;
}
function locksInUse(g, id, p) {                       // 锁定 id 的设置换成 p 时，它管的那条街上真正起作用的全部锁定，按先后
  const h = clone(g); Object.assign(node(h, id), { p: clone(p) }); const d = lockStreet(h, id), s = d && settingsOf(h, d.id); return s ? working(s, s.streets.length - 1).use : [];
}
const rowsOf = type => ROWS.filter(t => TYPES[type].ins.includes(t) || TYPES[type].outs.includes(t));

let seq = 1;
const newId = type => type + (seq++);
const GAPX = 34, GX = 30;                            // 自动摆的时候：两列节点之间留多宽（红线中间那个加号放在这里）；报告离它接的节点多远
function create() {                                  // 默认的一串：翻前 → 翻牌 → 转牌 → 河牌，报告接在河牌上；河牌下面是手牌，也接报告
  const g = { nodes: [], links: [] };
  const X = [40, 254, 484, 714];      // 和 tidy 摆出来的一样
  ['pre', 'flop', 'turn', 'river'].forEach((t, i) => g.nodes.push({ id: t, type: t, x: X[i], y: 40, p: DEF[t]() }));
  g.nodes.push({ id: 'report', type: 'report', x: 940, y: 40, p: {} });
  [['pre', 'flop'], ['flop', 'turn'], ['turn', 'river']].forEach(([a, b]) => { g.links.push({ from: a, to: b, t: 'you' }, { from: a, to: b, t: 'opp' }); });
  g.nodes.push({ id: 'hand', type: 'hand', x: X[3], y: 234, p: DEF.hand() });
  g.links.push({ from: 'river', to: 'report', t: 'res' }, { from: 'hand', to: 'report', t: 'hand' });
  return g;
}
const node = (g, id) => g.nodes.find(n => n.id === id);
const inLink = (g, id, t) => g.links.find(l => l.to === id && l.t === t);
const outLinks = (g, id, t) => g.links.filter(l => l.from === id && (!t || l.t === t));
const handNode = g => g.nodes.find(n => n.type === 'hand') || null;      // 整张图最多一个
/* 拿哪手牌去算。没有手牌节点时求解照样要给一手（只决定细算到哪停，不影响双方怎么打），用默认那手；它和公共牌撞了就换同一格里别的花色。旧图的手牌写在翻前节点上，也认 */
function heroOf(g, dead, pre) {
  const h = handNode(g), old = pre || g.nodes.find(n => n.type === 'pre' && n.p.hero); if (h) return h.p.hero; if (old && old.p.hero) return old.p.hero;
  return combosOf(cellOf(HERO)).sort((a, b) => (b === HERO) - (a === HERO)).find(x => !handCards(x).some(c => (dead || []).includes(c)));
}
const linkHand = (g, rep) => { const h = handNode(g); if (h) connect(g, h.id, rep, 'hand'); };      // 新开的报告接上手牌节点
const outOf = l => l.out || l.t, usedOut = (g, id, t) => g.links.some(l => l.from === id && outOf(l) === t);      // outOf：这根线从哪个口出来
const hasIn = (n, t) => TYPES[n.type].ins.includes(t), hasOut = (n, t) => TYPES[n.type].outs.includes(t);
const sameLink = (a, b) => a && b && a.from === b.from && a.to === b.to && a.t === b.t;

function upstream(g, id, seen) {                     // 这个节点上游的所有节点
  seen = seen || new Set();
  g.links.filter(l => l.to === id).forEach(l => { if (!seen.has(l.from)) { seen.add(l.from); upstream(g, l.from, seen); } });
  return seen;
}
function downstream(g, id, seen) {
  seen = seen || new Set();
  g.links.filter(l => l.from === id).forEach(l => { if (!seen.has(l.to)) { seen.add(l.to); downstream(g, l.to, seen); } });
  return seen;
}
function oppSrc(g, id) {                             // 沿“对手的范围”往上走，穿过锁定，找到这段线是从哪个节点出来的
  let n = node(g, id); const seen = new Set();
  while (n && n.type === 'lock' && !seen.has(n.id)) { seen.add(n.id); const l = inLink(g, n.id, 'opp'); n = l ? node(g, l.from) : null; }
  return n && n.type !== 'lock' ? n : null;
}
function lockable(g, link) {                         // 这根线上能不能加锁定：要是“对手的范围”，而且是从一个真的节点出来的
  return !!link && link.t === 'opp' && !!oppSrc(g, link.from);
}
function streetOf(g, id) {                           // 从这个节点接出来的是哪条街（锁定往上找；上面还没接的不知道，返回 null）
  const n = node(g, id), s = n && n.type === 'lock' ? oppSrc(g, id) : n; return s ? s.type : null;
}
function wantsOf(g, id, seen) {                      // 这个节点要接在哪条街后面（锁定往下找，看它后面接着的街）
  const n = node(g, id); seen = seen || new Set(); if (!n || seen.has(id)) return []; seen.add(id);
  if (n.type !== 'lock') return TYPES[n.type].after ? [n.type] : [];
  return outLinks(g, id, 'opp').flatMap(l => wantsOf(g, l.to, seen));
}
function canConnect(g, from, to, t) {                // 能不能连；不能的话说原因
  const a = node(g, from), b = node(g, to);
  if (!a || !b) return { ok: false, why: '' };
  if (from === to) return { ok: false, why: '不能自己接自己' };
  if (b.type === 'hand' && a.type !== 'hand') return { ok: false, why: 'Hero 手牌节点不收线，它只往报告送手牌。' };
  if (!hasOut(a, t)) return { ok: false, why: `${TYPES[a.type].name}没有“${PORTS[t].name}”的出口` };
  if (t === 'hand') return b.type === 'report' ? { ok: true } : { ok: false, why: 'Hero 手牌只接报告：换手牌不改变双方怎么打' };
  if (b.type === 'report') return { ok: true };
  if (a.type === 'river') return { ok: false, why: '河牌后面没有街了，只能接报告' };
  if (!hasIn(b, t)) return { ok: false, why: `${TYPES[b.type].name}不接“${PORTS[t].name}”` };
  if (upstream(g, from).has(to)) return { ok: false, why: '这样会绕成一个圈' };
  const st = streetOf(g, from), skip = st && wantsOf(g, to).find(w => TYPES[w].after !== st);      // 街的先后：翻前 → 翻牌 → 转牌 → 河牌，不能跳
  if (skip) return { ok: false, why: `${TYPES[skip].name}要接在${TYPES[TYPES[skip].after].name}后面` };
  return { ok: true };
}
function connect(g, from, to, t) {                   // 连上；入口上原来有线就换掉
  const c = canConnect(g, from, to, t); if (!c.ok) return c;
  if (t !== 'hand' && node(g, to).type === 'report') { g.links = g.links.filter(l => l.to !== to || l.t === 'hand'); g.links.push(t === 'res' ? { from, to, t } : { from, to, t: 'res', out: t }); return { ok: true }; }
  g.links = g.links.filter(l => !(l.to === to && l.t === t));
  g.links.push({ from, to, t });
  return { ok: true };
}
function disconnect(g, link) { g.links = g.links.filter(l => !sameLink(l, link)); }
function addNode(g, type, x, y, p) {
  const n = { id: newId(type), type, x: Math.round(x), y: Math.round(y), p: clone(p || {}) };
  norm(n);
  while (node(g, n.id)) n.id = newId(type);
  g.nodes.push(n); return n;
}
/* 把这几个节点复制成另一路：里面的线照样连，从外面进来的线接到同一个地方。返回 旧 id → 新 id */
function branch(g, ids) {
  const map = {}, on = new Set(ids), links = g.links.slice();
  ids.map(id => node(g, id)).forEach(c => { const n = addNode(g, c.type, c.x, c.y, c.p); if (c.off) n.off = true; if (c.fold) n.fold = true; map[c.id] = n.id; });
  links.forEach(l => { if (on.has(l.to)) g.links.push(Object.assign({}, l, { from: map[l.from] || l.from, to: map[l.to] })); });
  return map;
}
const repOf = (g, id, t) => { const l = g.links.find(x => x.from === id && x.t === 'res' && (!t || outOf(x) === t)); return l ? node(g, l.to) : null; };      // 接在这个节点（的 t 口）上的报告
const passes = n => TYPES[n.type].ins.length === 1 && TYPES[n.type].outs.length === 1 && TYPES[n.type].ins[0] === TYPES[n.type].outs[0];
function removeNode(g, id) {                         // 删节点。一进一出的节点（锁定）删掉后把两头接回去
  const n = node(g, id); if (!n) return false;
  if (passes(n)) {
    const t = TYPES[n.type].ins[0], up = inLink(g, id, t), downs = outLinks(g, id, t), reps = outLinks(g, id, 'res'), st = reps.length && lockStreet(g, id);
    g.links = g.links.filter(l => l.from !== id && l.to !== id);
    if (up) downs.forEach(d => { if (!inLink(g, d.to, t)) g.links.push({ from: up.from, to: d.to, t }); });
    reps.forEach(l => { if (st && !repOf(g, st.id)) connect(g, st.id, l.to, 'res'); else g.nodes = g.nodes.filter(x => x.id !== l.to); });      // 报告正接着这个锁定：改看它管的那条街；那条街自己已经有报告了就一起收掉
  } else { const own = outLinks(g, id, 'res').map(l => l.to); g.links = g.links.filter(l => l.from !== id && l.to !== id); g.nodes = g.nodes.filter(x => !own.includes(x.id)); }      // 接在它上面的报告跟着收掉
  g.nodes = g.nodes.filter(x => x.id !== id); g.links = g.links.filter(l => node(g, l.to) && node(g, l.from));      // 跟着收掉的报告上还接着手牌的线：一起去掉
  return true;
}
function canInsert(g, id, link) {                    // 这个节点能不能插到这根线中间
  const n = node(g, id);
  if (!n || !passes(n) || TYPES[n.type].ins[0] !== link.t || link.from === id || link.to === id) return false;
  return true;
}
function insertOn(g, id, link) {                     // 插到一根线中间：先把它从原来的位置摘下来（两头接回），再接进新位置
  if (!canInsert(g, id, link)) return false;
  const t = link.t, up = inLink(g, id, t), downs = outLinks(g, id, t);
  g.links = g.links.filter(l => l.t === 'res' || (l.from !== id && l.to !== id));
  if (up) downs.forEach(d => { if (!inLink(g, d.to, t)) g.links.push({ from: up.from, to: d.to, t }); });
  const still = g.links.find(l => sameLink(l, link)); if (!still) return false;
  g.links = g.links.filter(l => l !== still);
  g.links.push({ from: link.from, to: id, t }, { from: id, to: link.to, t });
  return true;
}

const lockSet = k => Object.assign({ id: k.id }, k.p.rows ? { rows: k.p.rows, spill: k.p.spill } : { classes: k.p.classes, factor: k.p.factor }, k.p.act == null ? null : { act: k.p.act }, !k.p.rows && k.p.spill === 'check' ? { spill: 'check' } : null);
/* 换多档换的是这个锁定的频率时：报告别的地方看的是没锁它时的样子，所以这里先按原频率（等于没锁） */
const sweptLock = (g, k) => (g.sweep && g.sweep.id === k.id ? Object.assign(lockSet(k), { classes: undefined, factor: undefined, rows: lockItems(k.p).map(r => ({ cls: r.cls, hands: r.hands, factor: 1 })) }) : lockSet(k));
/* 频率换多档：从 from 到 to，每 step 一档，最后一档总是 to */
function sweepVals(w) { const o = []; for (let v = w.from; v < w.to; v += w.step) o.push(v); o.push(w.to); return o; }
const SWEEPMAX = 21, sweepBad = w => (!(w.from < w.to) ? '“到”要比“从”大' : !(w.step >= 1) ? '每档至少 1%' : sweepVals(w).length > SWEEPMAX ? `最多 ${SWEEPMAX} 档，现在 ${sweepVals(w).length} 档` : '');
function sweepAround(p) {                             // 默认换哪一段：原频率 p（百分数）上下各取一段，十来档
  let a = Math.max(0, Math.floor((p - 15) / 5) * 5), b = Math.min(100, Math.ceil((p + 15) / 5) * 5); if (b - a < 20) { if (a === 0) b = 20; else a = b - 20; } return { from: a, to: b, step: Math.max(1, Math.ceil((b - a) / 10)) };
}
/* 从翻前走到这个节点，一路上的全部设置（线已经接对时才有意义）：
   { hero, pos, you, opp, streets:[{ id, type, card, opp, locks:[{ id, act, classes, factor } 或 { id, act, rows, spill }] }] }，最后一条街就是这个节点自己。
   locks 是接在这条街前面、没有设成“先不算”的锁定，按线上的先后排。真计算要的输入都在这里 */
function settingsOf(g, id) {
  const streets = []; let n = node(g, id), hops = 0;
  while (n && TYPES[n.type].cat === 'solve' && hops++ < 9) {
    const locks = [], seen = new Set(); let l = inLink(g, n.id, 'opp'), k = l && node(g, l.from);      // 一条线上的锁定不限个数，只防绕圈
    while (k && k.type === 'lock' && !seen.has(k.id)) { seen.add(k.id); if (!k.off) locks.unshift(sweptLock(g, k)); l = inLink(g, k.id, 'opp'); k = l && node(g, l.from); }
    streets.unshift({ id: n.id, type: n.type, card: n.p.card || null, opp: n.p.opp, locks }); n = k;
  }
  return n && n.type === 'pre' ? { hero: heroOf(g, streets.map(s => s.card), n), pos: posOf(n.p), you: n.p.you, opp: n.p.opp, streets } : null;
}
/* 一条街上真正起作用的锁定（use，牌类只留在这条街上有的），和接着却没有变化的（moot，连原因）。100% 是照常，两边都不算 */
function trim(l, river) {                             // 去掉不起作用的行；河牌上去掉听牌
  const keep = c => (river ? c.filter(x => !DRAWS.includes(x)) : c);
  return l.rows ? Object.assign({}, l, { rows: l.rows.map(r => Object.assign({}, r, { cls: keep(r.cls) })).filter(r => (r.cls.length || r.hands.length) && !(r.to == null && pctOf(r.factor) === 100)) }) : Object.assign({}, l, { classes: keep(l.classes) });
}
function zeroOf(l) {                                  // 整类都锁成了 0 的牌类（后面的行优先；有单独选的牌型又不是 0，就不算整类）
  const rows = lockRows(l), nil = r => (r.to != null ? r.to : r.factor) === 0; if (rows.some(r => (r.hands || []).length && !nil(r))) return [];
  return CLASSES.filter(c => { const r = rows.filter(x => x.cls.includes(c)).pop(); return r && nil(r); });
}
function working(s, k) {
  const st = s.streets[k], moot = {}, actOf = l => (l.act == null ? st.opp : l.act), only = l => { const r = lockRows(l); return r.some(x => (x.hands || []).length) ? null : [...new Set(r.flatMap(x => x.cls))]; };
  const on = st.locks.filter(l => l.rows || pctOf(l.factor) !== 100).map(l => ({ l, t: trim(l, st.type === 'river') })).filter(({ l, t }) => {
    const left = lockRows(t).some(r => r.cls.length || (r.hands || []).length); if (left) return true;
    if (lockRows(l).some(r => r.cls.length)) { if (st.type === 'river' && lockRows(l).every(r => r.cls.every(c => DRAWS.includes(c)))) moot[l.id] = '河牌没有听牌，锁定无效果'; } else if (l.rows && !lockRows(l).some(r => (r.hands || []).length)) moot[l.id] = '还没选牌，锁定无效果';
    return false; }).map(x => x.t);
  const deadAir = st.type === 'turn' && k > 0 && working(s, k - 1).use.filter(l => l.act == null || sameBet(l.act, s.streets[k - 1].opp)).reduce((dead, l) => zeroOf(l).includes(AIR) || (dead && !lockRows(l).some(r => r.to > 0 && (r.cls.includes(AIR) || r.hands.length))), false);      // 后面的锁定又拉起来了就不算
  on.forEach((l, i) => {
    const mine = only(l), allZero = mine && zeroOf(l).length === mine.length, abs = lockRows(l).some(r => r.to > 0);      // abs：直接定成几成的，能把前面锁成 0 的重新拉起来
    if (deadAir && mine && mine.length === 1 && mine[0] === AIR) moot[l.id] = `翻牌已锁定${show(betName(s.streets[k - 1].opp))} 频率 0%，对手转牌范围没有这类牌，锁定无效果`;
    else if (mine && on.some((m, j) => { if (m === l || !sameBet(actOf(m), actOf(l)) || (abs && j < i)) return false; const z = zeroOf(m); return mine.every(c => z.includes(c)) && !(allZero && z.every(c => mine.includes(c)) && j > i); })) moot[l.id] = `另一个节点锁定已把${sp(show(betName(actOf(l))))}频率锁为 0%，这里无效果`;
  });
  /* 同一批牌、同一个动作，后面的锁定又定了几成：后面的取代前面的，不叠加。整个被取代的就没有变化 */
  const left = on.filter(l => !moot[l.id]), use = left.map((l, i) => {
    const over = new Set(left.slice(i + 1).filter(m => sameBet(actOf(m), actOf(l))).flatMap(m => lockRows(m).filter(r => r.to != null).flatMap(r => r.cls.concat(r.hands || [])))); if (!lockRows(l).some(r => r.cls.concat(r.hands || []).some(c => over.has(c)))) return l;
    const rows = lockRows(l).map(r => Object.assign({}, r, { cls: r.cls.filter(c => !over.has(c)), hands: (r.hands || []).filter(h => !over.has(h)) })).filter(r => r.cls.length || r.hands.length);
    if (!rows.length) { moot[l.id] = '已被后面的节点锁定覆盖，无效果'; return null; } return Object.assign({}, l, l.rows ? { rows } : { classes: rows[0].cls });
  }).filter(Boolean);
  return { use, moot };
}

/* 这个节点选牌时不能选的牌：翻牌三张、前面和后面各街发的牌、手牌节点上你的手牌 */
function takenCards(g, id) {
  const out = new Set(FLOP), h = handNode(g), old = n => !h && n.type === 'pre' && n.p.hero; if (h) handCards(h.p.hero).forEach(c => out.add(c));
  [...upstream(g, id), ...downstream(g, id)].map(i => node(g, i)).forEach(n => { if (n.p.card) out.add(n.p.card); if (old(n)) handCards(n.p.hero).forEach(c => out.add(c)); });
  return out;
}

/* 每个节点现在的状态。st：
   ok 算得了 / err 接法不对，或者牌撞了、算不了 / wait 前面的节点有问题 / idle 没接上、不起作用 / off 先不算 / moot 接上了但没有变化
   街节点另有：hero 你的手牌；own 改这条街打法的锁定；locks 从翻前到这里全部起作用的锁定；changed 前面或这里有没有改动（锁定、范围）。
   solve(id, settings)：真的去算（calc.js），算不了就返回原因，这个节点就是 err；不传就只看接法。
   锁定节点另有：street 改的是哪条街；act 改的是他哪个动作（'下 33%'，写在锁定自己身上，不跟着街节点变）；seen 这个动作是不是那条街正在看的那个；downs 后面接的街节点；same 设成了 100%（照常）。 */
function evaluate(g, solve) {
  g.nodes.forEach(norm); pinActs(g);
  const memo = {}, moot = {}, N = id => node(g, id);
  function traceOpp(id) {                            // 沿“对手的范围”往上走，穿过锁定节点，直到碰到别的节点
    const locks = [], seen = new Set(); let l = inLink(g, id, 'opp');
    while (l) {
      const n = N(l.from);
      if (n.type !== 'lock') return { src: n, locks };
      if (seen.has(n.id)) break;
      seen.add(n.id); locks.unshift(n); l = inLink(g, n.id, 'opp');
    }
    return { src: null, locks };
  }
  function clash(n, s) {                             // 这条街的牌和前面的撞了没有
    const mine = handCards(s.hero), before = FLOP.concat(s.streets.slice(0, -1).map(x => x.card).filter(Boolean));
    if (n.type === 'flop') { const c = mine.find(x => FLOP.includes(x)); return c ? `${cardStr(c)} 已在翻牌，请换一手手牌` : ''; }
    return mine.includes(n.p.card) ? `${cardStr(n.p.card)} 在 Hero 手牌里，换一张` : before.includes(n.p.card) ? `${cardStr(n.p.card)} 已在公共牌，换一张` : '';
  }
  function ev(id) {
    if (memo[id]) return memo[id];
    const n = N(id), T = TYPES[n.type]; let r;
    if (n.p.seen) r = { st: 'seen', why: n.p.seen.why.join('；'), locks: [], own: [] };      // 照截图摆的：不查树、不查撞牌、不求解
    else if (n.type === 'pre') { const hero = heroOf(g, [], n), why = solve ? solve(id, { hero, pos: posOf(n.p), you: n.p.you, opp: n.p.opp, streets: [] }) : ''; r = { st: why ? 'err' : 'ok', why, locks: [], own: [], hero, changed: !rangeSame(n.p.you) || !rangeSame(n.p.opp) }; }
    else if (T.cat === 'solve') {
      const ly = inLink(g, id, 'you'), o = traceOpp(id), miss = [];
      if (!ly) miss.push(' Hero 范围');
      if (!o.src) miss.push('对手范围');
      if (miss.length) r = { st: 'err', why: `少了${miss.join('和')}，接上才能算` };
      else {
        const a = N(ly.from), want = TYPES[T.after].name;
        if (a.type !== T.after || o.src.type !== T.after) r = { st: 'err', why: `${T.name}要接在${want}后面` };
        else if (a.id !== o.src.id) r = { st: 'err', why: `两根线要来自同一个${want}节点` };
        else {
          const up = ev(a.id);
          if (up.st === 'ok' && folded(a) || up.over) { const at = up.over || want; r = { st: 'wait', why: `${MINE} 在${at}弃牌，已结束`, pred: a.id, over: at }; }
          else if (up.st !== 'ok') r = { st: 'wait', why: `前面的${want}还算不了`, pred: a.id };
          else {
            const s = settingsOf(g, id), bad = !s ? '前面的线没接对' : clash(n, s) || (solve ? solve(id, s) : '');
            if (bad) r = { st: 'err', why: bad, pred: a.id };
            else {
              const w = working(s, s.streets.length - 1), gone = solve && solve.dead ? solve.dead(id) : [], own = w.use.map(l => l.id).filter(k => !gone.includes(k)); gone.forEach(k => { w.moot[k] = '对手范围里没有锁定的手牌，无效果'; });
              Object.keys(w.moot).forEach(k => { moot[k] = w.moot[k]; });
              r = { st: 'ok', why: '', pred: a.id, hero: s.hero, own, locks: up.locks.concat(own), changed: up.changed || !!own.length };
            }
          }
        }
      }
    }
    memo[id] = r; return r;
  }
  g.nodes.forEach(n => { if (n.type === 'pre' || TYPES[n.type].cat === 'solve') ev(n.id); });
  g.nodes.filter(n => n.type === 'lock').forEach(n => {
    const o = traceOpp(n.id);
    const downs = []; (function walk(id) { outLinks(g, id, 'opp').forEach(l => { const d = N(l.to); if (d.type === 'lock') walk(d.id); else downs.push(d.id); }); })(n.id);
    const d0 = downs.length ? N(downs[0]) : null, live = downs.filter(d => memo[d] && memo[d].st === 'ok');
    let r;
    if (!o.src || !d0) r = { st: 'idle', why: '没接在线上，不起作用' };
    else if (n.off) r = { st: 'off', why: '先不算它，当它不存在' };
    else if (!live.length) r = { st: 'wait', why: d0.p.seen ? '这种牌局还不能算，锁定不起作用' : `后面的${STREET[d0.type]}还算不了` };
    else if (live.some(d => memo[d].own.includes(n.id))) r = { st: 'ok' };
    else if (moot[n.id]) r = { st: 'moot', why: moot[n.id] };
    else r = { st: 'ok', same: true };
    if (d0) { r.street = d0.type; const d = live.length ? N(live[0]) : d0; r.act = n.p.act == null ? betOf(d) : betName(n.p.act); r.seen = n.p.act == null || sameBet(n.p.act, d.p.opp); }
    r.src = o.src ? o.src.id : null; r.downs = downs; memo[n.id] = r;
  });
  g.nodes.filter(n => n.type === 'report').forEach(n => {
    const l = inLink(g, n.id, 'res');
    const k = l && N(l.from).type === 'lock' ? memo[l.from] : null, view = !l ? null : !k ? l.from : k.downs.find(d => memo[d] && memo[d].st === 'ok') || k.downs[0] || null;      // view：看哪条街（接在锁定上就是它管的那条）；from、out：线接在哪个节点的哪个口
    memo[n.id] = !l ? { st: 'idle', why: '还没接到任何节点' } : { st: view ? 'ok' : 'idle', why: view ? '' : '这个锁定没接在线上', view, from: l.from, out: outOf(l) }; const h = inLink(g, n.id, 'hand'); memo[n.id].hand = h ? h.from : null;      // hand：接着的手牌节点，没接是 null
  });
  g.nodes.filter(n => n.type === 'hand').forEach(n => { memo[n.id] = outLinks(g, n.id, 'hand').length ? { st: 'ok' } : { st: 'idle', why: '接到报告的“Hero 手牌”口，报告后面多一块。' }; });
  return memo;
}

/* 右边还有街节点的节点（翻前、翻牌、转牌）开着报告时，报告放在它右下方，挨着它。后面再有节点也开着报告（多半是河牌），那个节点和它后面的整列往右让，让到两个报告左右不碰：这样每个报告都挨着自己的节点。
   手牌节点挂在那一列下面（handSpot），不能被报告压住，所以有它的那一列让到报告右边。
   按列从左到右问：at(ns, x) 给出这一列放在哪（ns 是这一列的节点），done 记下这一列的报告占到哪。没有报告、只有末尾那个开着报告时，什么都不挪 */
function clearReps(g, W) {
  let edge = -Infinity; const under = handNode(g) && handSpot(g), reps = n => g.links.filter(l => l.from === n.id && l.t === 'res').map(l => node(g, l.to)).filter(Boolean), leaf = n => !g.links.some(l => l.from === n.id && l.t !== 'res');
  return { at: (ns, x) => Math.max(x, ...ns.filter(n => reps(n).length).map(n => edge - W(n)), ns.includes(under) ? edge + GAPX : x), done: (ns, x) => ns.filter(n => !leaf(n)).forEach(n => reps(n).forEach(r => { edge = Math.max(edge, x + W(n) + GX + W(r)); })) };
}

/* 手牌节点挂在哪个节点下面：第一路的最后一条街（一般是河牌）。它不占列，跟着那个节点走 */
function handSpot(g) { for (const t of ['river', 'turn', 'flop', 'pre']) { const ns = g.nodes.filter(n => n.type === t); if (ns.length) return ns.find(n => g.links.some(l => l.to === n.id)) || ns[0]; } return null; }
/* want(at)：想让它离那个节点 at 的顶多远（页面给的，和报告上“Hero 手牌”那个口差不多高）；那里压着别的节点就照旧放在下面第一处空位 */
function placeHand(g, H, W, want) {
  const h = handNode(g), at = h && handSpot(g); if (!h) return; if (!at) { h.x = h.y = 40; return; }
  const ns = g.nodes.filter(n => n !== h && n.type !== 'report' && n.x < at.x + W(h) + 16 && n.x + W(n) > at.x - 16), ys = ns.map(n => n.y + H(n.id) + 24).filter(y => y > at.y).sort((a, b) => a - b);
  const free = y => !ns.some(n => y < n.y + H(n.id) + 24 && y + H(h.id) > n.y - 24), first = ys.find(free); h.x = at.x; const w = want && want(at); h.y = w != null && at.y + w > first && free(at.y + w) ? at.y + w : first;
}

/* 分了几路时怎么摆：一路一排，同一条街对齐在一列；共用的节点在最先那一路上。只有一路时返回 false，照下面的老办法 */
function tidyLanes(g, H, W) {
  const main = g.nodes.filter(n => n.type !== 'report' && n.type !== 'hand'), flow = g.links.filter(l => l.t !== 'res' && l.t !== 'hand'), leaves = main.filter(n => n.type !== 'lock' && !flow.some(l => l.from === n.id) && flow.some(l => l.to === n.id)); if (leaves.length < 2) return false;
  const lane = {}; leaves.forEach((n, i) => { [n.id, ...upstream(g, n.id)].forEach(id => { if (lane[id] == null) lane[id] = i; }); });
  const before = n => { const o = []; let l = inLink(g, n.id, 'opp'), k = l && node(g, l.from); while (k && k.type === 'lock' && !o.includes(k)) { o.push(k); l = inLink(g, k.id, 'opp'); k = l && node(g, l.from); } return o; };
  const col = {}; let c = 0; ['pre', 'flop', 'turn', 'river'].forEach((t, i) => { const ns = main.filter(n => n.type === t); if (i) c += 1 + Math.max(0, ...ns.map(n => before(n).length)); ns.forEach(n => { col[n.id] = c; before(n).forEach((k, j) => { if (col[k.id] == null) col[k.id] = c - 1 - j; }); }); });
  main.forEach(n => { if (lane[n.id] == null) lane[n.id] = leaves.length; if (col[n.id] == null) col[n.id] = 0; });
  const clear = clearReps(g, W), kin = (n, i) => g.links.some(l => l.t === 'res' && l.from === n.id) && flow.some(l => l.from === n.id) && lane[n.id] === i;      // kin：这一路上开着报告、右边还有节点的
  let x = 40; const X = {}; for (let i = 0; i <= Math.max(...Object.values(col)); i++) { const ns = main.filter(n => col[n.id] === i); if (!ns.length) continue; x = clear.at(ns, x); X[i] = x; clear.done(ns, x); x += Math.max(...ns.map(W)) + GAPX; }
  let under = 0, floor = 0; const low = {}; for (let i = 0; i <= leaves.length; i++) { const cur = {}, ns = main.filter(n => lane[n.id] === i), leaf = leaves[i], rep = leaf && repOf(g, leaf.id), top = Math.max(40, floor, rep ? under : 0, ...ns.map(n => (low[col[n.id]] || 4) + 36 - (n.type === 'lock' ? 74 : 0))); ns.forEach(n => { const k = col[n.id], y = Math.max(cur[k] || 0, top + (n.type === 'lock' ? 74 : 0)); n.x = X[k]; n.y = y; cur[k] = y + H(n.id) + 24; low[k] = Math.max(low[k] || 0, y + H(n.id)); }); if (rep) under = leaf.y + H(rep.id) + 36;
    const shelf = main.filter(n => kin(n, i)).flatMap(n => g.links.filter(l => l.t === 'res' && l.from === n.id).map(l => H(l.to))); if (shelf.length) floor = Math.max(...ns.map(n => n.y + H(n.id))) + 36 + Math.max(...shelf) + 36; }      // 这一路有报告放在节点下面：下一路整个放到它下面。 下一路只让开它自己那几列上面的节点；两路末尾都开着报告时，再让开上一路的报告，一路和它的报告排成一行
  return true;
}

/* 自动摆整齐：按“离起点几步”分列，从左到右排成一行。
   报告最后放（placeReps），不占列，所以开、收报告不会让别的节点挪动。heights、widths：{ 节点 id: 高、宽 }，没给宽的用 TYPES 里的 */
function tidy(g, heights, widths, handAt) {
  const H = id => (heights && heights[id]) || 170, W = n => (widths && widths[n.id]) || TYPES[n.type].w;
  tidyMain(g, H, W); placeHand(g, H, W, handAt); placeReps(g, heights, widths);
}
/* 报告放哪：接着的那个节点的右边、顶上对齐；那里有别的节点就往下找第一处放得下的空位（右下方），不压住任何节点。
   先放右边没有别的节点的（河牌的），再放别的。only：只给这一个找位置，别的报告只有被它碰到才让 */
function placeReps(g, heights, widths, only) {
  const H = id => (heights && heights[id]) || 170, W = n => (widths && widths[n.id]) || TYPES[n.type].w, GY = 36;
  if (only) {                                          // 自己摆过的图里新开一个：先让它挨着自己的节点，被它碰到的别的报告往右让。街节点不动
    const me = node(g, only), rs = g.nodes.filter(n => n.type === 'report' && n !== me), rest = Object.assign({}, g, { nodes: g.nodes.filter(n => !rs.includes(n)) }); placeReps(rest, heights, widths);
    const over = (a, x, y, b) => x < b.x + W(b) + 16 && x + W(a) > b.x - 16 && y < b.y + H(b.id) + 24 && y + H(a.id) > b.y - 24, put = rs.filter(r => !over(r, r.x, r.y, me));
    rs.filter(r => !put.includes(r)).forEach(r => { let b; while ((b = rest.nodes.concat(put).find(n => over(r, r.x, r.y, n)))) r.x = b.x + W(b) + GX; put.push(r); }); return;
  }
  const reps = g.nodes.filter(n => n.type === 'report'), srcOf = r => { const l = inLink(g, r.id, 'res'); return l ? node(g, l.from) : null; };
  const done = g.nodes.filter(n => !reps.includes(n)), leaf = n => !g.links.some(l => l.from === n.id && l.t !== 'res'), rank = r => { const s = srcOf(r); return !s ? 2 : leaf(s) ? 0 : 1; };
  reps.map((r, i) => [r, rank(r), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).forEach(([r]) => {
    const s = srcOf(r), w = W(r), h = H(r.id), hit = (x, y) => done.some(n => x < n.x + W(n) + 16 && x + w > n.x - 16 && y < n.y + H(n.id) + 24 && y + h > n.y - 24);
    if (!s) { r.x = Math.max(40, ...done.map(n => n.x + W(n) + GX)); r.y = 40; done.push(r); return; }      // 线断开了的：放在最右边
    const x = s.x + W(s) + GX, y0 = leaf(s) ? s.y : s.y + H(s.id) + GY, ys = [y0, ...done.map(n => n.y + H(n.id) + GY).filter(y => y > y0)]      // 右边还有街的：从自己节点底下找起（后面那列给手牌节点让开以后，右边会空出来，别放到上面去）
     .sort((a, b) => a - b); r.x = x; r.y = ys.find(y => !hit(x, y)); done.push(r);
  });
}
function tidyMain(g, H, W) {
  const GAPY = 24;
  if (tidyLanes(g, H, W)) return;
  const depth = {}, flow = g.links.filter(l => l.t !== 'res' && l.t !== 'hand');
  const d = id => { if (depth[id] != null) return depth[id]; depth[id] = 0; const ins = flow.filter(l => l.to === id); depth[id] = ins.length ? Math.max(...ins.map(l => d(l.from) + 1)) : 0; return depth[id]; };
  const main = g.nodes.filter(n => n.type !== 'report' && n.type !== 'hand'); main.forEach(n => d(n.id));
  const cols = {}; main.forEach(n => { (cols[depth[n.id]] = cols[depth[n.id]] || []).push(n); });
  const clear = clearReps(g, W); let x = 40, bottom = 40; const ks = Object.keys(cols).map(Number).sort((a, b) => a - b), right = {};
  ks.forEach(k => {
    // 一列里有接好的锁定时整列往下放一截：“你的范围”那根线从上面直着过去，只有“对手的范围”绕下来穿过锁定。锁定排在最前面，离那根线最近
    const wired = n => passes(n) && TYPES[n.type].ins.every(t => inLink(g, n.id, t)) && TYPES[n.type].outs.every(t => outLinks(g, n.id, t).length);
    const rank = n => (passes(n) ? (wired(n) ? 0 : 2) : 1);      // 没接全的锁定没起作用，排到这一列最后，别把主线挤歪
    const lk = cols[k].some(wired);
    const list = cols[k].sort((a, b) => rank(a) - rank(b) || a.y - b.y || a.x - b.x); let y = lk ? 114 : 40, w = 0; x = clear.at(list, x); clear.done(list, x);
    list.forEach(n => { n.x = x; n.y = y; y += H(n.id) + GAPY; w = Math.max(w, W(n)); right[n.id] = k; });
    bottom = Math.max(bottom, y - GAPY); x += w + GAPX;
  });
}

/* 两张图是不是一样：线的先后顺序、“自己摆过没有”不算（本来就整齐时点“摆整齐”不占一步撤销）。报告接在哪个口上算：换一个口看也是一步 */
function sameSettings(a, b) {
  const flat = s => { const g = JSON.parse(s); delete g.manual; g.links = g.links.map(l => l.from + '|' + l.to + '|' + l.t + '|' + outOf(l)).sort(); return JSON.stringify(g); };
  return a === b || flat(a) === flat(b);
}

/* 撤销重做：每做完一个动作存一份整张图。ids 和 stack 一一对应，每一步一个不重复的编号：
   撤销后再做新动作，位置 i 会和撤销前一样，编号不会，所以“撤销 AI 那一步”只认编号（at()） */
let histSeq = 0;
function History(g) { this.reset(g); }
History.prototype.reset = function (g) { this.stack = [JSON.stringify(g)]; this.ids = [++histSeq]; this.i = 0; };
History.prototype.at = function () { return this.ids[this.i]; };
History.prototype.commit = function (g) {
  const s = JSON.stringify(g); if (s === this.stack[this.i]) return false;
  if (sameSettings(s, this.stack[this.i])) { this.stack[this.i] = s; return false; }
  this.stack = this.stack.slice(0, this.i + 1); this.ids = this.ids.slice(0, this.i + 1); this.stack.push(s); this.ids.push(++histSeq); this.i++;
  if (this.stack.length > 200) { this.stack.shift(); this.ids.shift(); this.i--; }
  return true;
};
History.prototype.canUndo = function () { return this.i > 0; };
History.prototype.canRedo = function () { return this.i < this.stack.length - 1; };
History.prototype.undo = function () { return this.canUndo() ? JSON.parse(this.stack[--this.i]) : null; };
History.prototype.redo = function () { return this.canRedo() ? JSON.parse(this.stack[++this.i]) : null; };

const API = { HERO, MARK, handNode, heroOf, linkHand, folded, show, PORTS, CATS, TYPES, ROWS, LVF, STREET, RANKS, SUITS, FLOP, CARDS, CELLS, CLASSES, AIR, DRAWS, cardStr, combosOf, handCards, cellOf, weightAt, putShare, fromMult, rangeText, parseRange, lockItems, itemName, modRows, useBase, countRange, rangeSame, POS, HOME, MINE, SEATS, posOf, posName, posPatch, norm, pctOf,
  betName, betOf, sameBet, stepBet, sp, rowsOf, create, clone, node, inLink, outLinks, outOf, usedOut, hasIn, hasOut, sameLink, upstream, downstream, oppSrc, streetOf, wantsOf, lockable,
  canConnect, connect, disconnect, addNode, branch, removeNode, passes, canInsert, insertOn, lockRows, lockSet, lockStreet, lockActs, locksBefore, locksAfter, locksInUse, sweepVals, sweepBad, sweepAround, topRange, settingsOf, working, takenCards, evaluate, tidy, placeReps, handSpot, repOf, History, GAPX, GX };
root.GRAPH = API;
if (typeof module !== 'undefined') module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
