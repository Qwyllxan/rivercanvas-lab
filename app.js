/* 单手复盘原型：顶栏下面整个窗口是节点画布。点节点右上角的眼睛，右边出来它的报告节点，结果都画在里面；报告可以最大化。
   graph.js 管节点串的规则，report.js 管报告，这个文件管别的：顶栏、画布上画节点和线、报告节点的大小和位置、菜单和格子、所有鼠标键盘操作。算的事在 calc.js。 */
(() => {
'use strict';
const G = window.GRAPH, SN = window.SEEN, R = window.REPORT, K = window.CALC, TYPES = G.TYPES, PORTS = G.PORTS;
const $ = (q, el = document) => el.querySelector(q);
const app = $('#app'), stage = $('#stage'), world = $('#world'), wires = $('#wires'), nodesEl = $('#nodes'), midsEl = $('#mids'), tb = $('#tb'),
  rpane = $('#rpane'), hint = $('#hint'), palette = $('#palette'), palIn = $('#palIn'), palList = $('#palList'), menu = $('#menu'), pop = $('#pop'), marquee = $('#marquee');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const HH = 26, PT = 4, RH = 20;                       // 标题栏高、接口区上边距、每行接口高（和样式表里一致）
const PADX = 28, LOWT = 44, LOWB = 12, EDGE = 10, TIPH = 32;       // 画面四周留的边：LOWT 上面（有工具栏），LOWB 下面，EDGE 打开时左右，TIPH 手牌节点离窗口底边至少这么多（左下角那行小字的地方）
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || ''), MOD = MAC ? '⌘' : 'Ctrl ', ALT = MAC ? '⌥' : 'Alt ';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');      // 外面贴进来、读进来的字：放进页面前先过这一道，只当字，不当代码
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const S = {
  g: G.create(), ev: {}, mode: 'graph', rep: null,    // mode：graph 是画布，report 是把一个报告最大化。rep：现在这个报告（最近点开、点过的那个），顶栏和快捷键说的都是它
  sel: new Set(), link: null,                         // 选中的节点；选中的线
  cam: { x: 0, y: 0, k: 1 }, fitted: false,
  pop: null, edit: null, brush: 100,                  // 开着的编辑框；正在填数的那一行；范围格子“刷成”百分之几
  py: {}, want: null,                                 // 报告的两个进口多高（离报告顶边），跟着它们那块走；手牌节点上次对着的那个口多高、它自己多高
  h: {}, hm: {}, drag: null,                          // h：每个节点多高；hm：其中点开的“更多”占多高
  clip: null, mouse: null, pal: null, hintT: 0,
  camTouched: false, nudgeT: 0,                       // 画面离开过默认位置（自己缩放、平移，或者为了看得见挪过）；方向键挪节点后还没存的那一步
  more: new Set(), deep: new Set(), lkInfo: {}, moreY: {}, moreUsed: false,       // 哪些节点的“更多”开着；开的时候往下推过谁（收起时放回去）；开过没有
  wheel: (() => { try { return localStorage.getItem('fupan.wheel') === 'pan' ? 'pan' : 'zoom'; } catch (_) { return 'zoom'; } })(),       // 滚轮直接滚：zoom 缩放，pan 平移
  rw: {},                                             // 自己拖过大小的报告各多宽
  legend: false, line: new Set(),                     // 图例开着没有；上次看的那条线上有哪些节点（分了岔时接着走这一条）
};
Object.defineProperty(S, 'manual', { get: () => !!S.g.manual, set: v => { S.g.manual = !!v; } });   // 自己拖过节点之后，不再替他摆位置；记在图上，撤销时一起回去
const hist = new G.History(S.g);
const N = id => G.node(S.g, id);
const E = id => S.ev[id] || {};
const reps = () => S.g.nodes.filter(n => n.type === 'report');
const repId = rid => (rid && N(rid) ? rid : S.rep && N(S.rep) ? S.rep : (reps()[0] || {}).id || null);      // 不写是哪个报告，就是现在这个
const viewId = rid => E(repId(rid)).view || null;        // 报告在看哪条街（接在锁定上时是它管的那条街）
const viewOut = rid => { const e = E(repId(rid)); return e.from && N(e.from) ? { id: e.from, t: e.out } : null; };      // 报告的线接在哪个节点的哪个输出口
const seeing = (id, t) => S.g.links.some(l => l.t === 'res' && l.from === id && (!t || G.outOf(l) === t));      // 有没有报告开在它（的 t 口）上
/* 报告在看哪一行。记在报告节点上（step:'river.opp'）；没记、或者那一行已经没有了，就是那条街默认的那一步。set：是点着某一行看的 */
function viewStep(rid) {
  const v = viewOut(rid), n = v && v.t === 'res' && N(v.id); if (!n || TYPES[n.type].cat !== 'solve' || E(n.id).over || n.p.seen) return null;
  const L = K.line(n), [id, at] = (N(repId(rid)).p.step || '').split('.'), good = id === n.id && L.steps.includes(at); return { id: n.id, L, at: good ? at : L.def, set: good && (n.type !== 'river' || at !== L.def) };
}
const lookAt = (id, row) => S.g.links.some(l => { if (l.t !== 'res' || l.from !== id || !E(l.to).from) return false; const v = viewStep(l.to); return !!v && v.at === row; });
/* ---------- 报告节点多大 ----------
   宽度：自己拖过右下角的照拖成的（S.rw，只在这次打开期间记着，不算撤销）；没拖过的按窗口给一个，让前面几个节点也整个露出来（repW）。
   里面怎么排只看这个宽度（inside）：放得下两张、每格至少 26 宽就并排，不然上下叠。窗口的高只管格子多高，好让 13×13 不用滚就看得全。
   cw、ch 一格的宽高，cols 几张并排，gw 一张多宽，fs 格子里的字（小于 9 就不写牌名），w 整个节点的宽 */
const RPAD = 16, RGAP = 14, ROW = 26, MINW = 220, wide1 = cw => 13 * (cw + 1) + 1, rowW = cw => RPAD + RGAP + 2 * wide1(cw), oneW = cw => RPAD + wide1(cw), MAXW = rowW(56);
const per = (w, two) => Math.floor(((w - RPAD - (two ? RGAP : 0)) / (two ? 2 : 1) - 1) / 13) - 1;
const area = () => S.cs || (S.cs = { W: stage.clientWidth || 1440, H: stage.clientHeight || 860 });      // 画布多大；重画节点时重新量一次
function inside(w, one) {
  const { H } = area(), row = !one && per(w, true) >= ROW, cw = Math.min(56, per(w, row));
  const room = one || row ? Math.floor((H - LOWT - 252) / 13) - 1 : Math.floor((H - 336) / 26) - 1, high = Math.max(Math.min(cw, 26), Math.round(cw * 0.88));      // 小格子画成方的，角上的小数字才不盖牌名。并排的：图下面还要露出“Hero 手牌”那块的标题和结论三行；上下叠的：两张图和“Hero 手牌”那块的标题行都放进窗口，剩下的平分给 26 行
  const ch = clamp(room, Math.min(18, high), high), fs = Math.min(cw >= 40 && ch >= 22 ? 12 : 11, Math.floor((cw - 2) / 2.15), Math.floor((ch - 1) / 1.2));
  return { cols: row ? 2 : 1, cw, ch, fs, gw: one ? w - RPAD : wide1(cw), w };
}
function repW(one) {                                  // 默认多宽：从宽到窄试，先让翻牌、转牌、河牌都露出来，再让转牌、河牌露出来，最少留河牌
  const { W, H } = area(), T = ['river', 'turn', 'flop', 'pre'].map(t => TYPES[t].w), left = k => W - EDGE * 2 - T.slice(0, k).reduce((a, w) => a + w, 0) - (k - 1) * G.GAPX - G.GX;
  if (one) return clamp(left(1), MINW, 456); const high = Math.floor((H - 336) / 26) - 1, tall = oneW(Math.min(46, Math.round(high * 2.2)));
  if (left(4) >= rowW(30)) return Math.min(left(4), rowW(46));
  for (const k of [3, 2]) if (left(k) >= rowW(ROW)) return Math.min(left(k), rowW(46));
  if (left(2) >= oneW(ROW) && high >= 18) return Math.min(left(2), tall);
  return left(1) >= rowW(ROW) ? Math.min(left(1), rowW(46)) : clamp(left(1), MINW, Math.max(oneW(ROW), tall));
}
function cellMax() {                                  // 最大化：铺满窗口
  const W = stage.clientWidth || 1440, H = (stage.clientHeight || 860) - 30, room = W - 16, row = per(room, true) >= 28, cw = row ? Math.min(56, per(room, true)) : clamp(per(room, false), 18, 46), high = Math.max(18, Math.round(cw * 0.88));
  const ch = row ? clamp(Math.floor((H - 268) / 13) - 1, 18, high) : clamp(Math.floor((H - 290) / 26) - 1, 18, high);
  return { row, cw, ch, fs: cw >= 40 && ch >= 22 ? 12 : cw >= 26 && ch >= 17 ? 11 : 10 };
}
function boxOf(n, max) {
  const l = G.inLink(S.g, n.id, 'res'), one = !!l && G.outOf(l) !== 'res', sn = l && N(l.from) && N(l.from).p.seen; if (!max) return inside(S.rw[n.id] || Math.min(repW(one), sn ? 470 : Infinity), one);      // 照截图摆的没有 13×13，报告窄一点，前面的节点多露几个
  const c = cellMax(); return Object.assign({ gw: one ? Math.max(wide1(c.cw), 440) : wide1(c.cw), cols: one || !c.row ? 1 : 2 }, c);
}
const wOf = n => (n.type === 'report' ? boxOf(n).w : TYPES[n.type].w), Ws = () => S.g.nodes.reduce((o, n) => { o[n.id] = wOf(n); return o; }, {});
/* 手牌节点摆多低：出口和报告上“Hero 手牌”那个口一样高，灰线就是短短一根直的；那样会掉出窗口的，放到窗口里最低的地方。
   按结果那块摊开、里面点开的几段都收着、报告没自己拖过宽时算（p.want），点开收起、整块收成一行、拖报告右下角时手牌节点都不跟着跑。
   报告收掉、折叠着的时候照它上次开着时量的算（S.want：那个口多高、手牌节点自己多高；没报告时手牌节点多一行说明），所以收、开、折叠报告手牌节点都不动 */
const handAt = at => { const r = G.repOf(S.g, at.id), p = r && !r.fold && S.py[r.id], h = handN(); if (p && h) S.want = [p.want, S.h[h.id] || 100]; return S.want && h ? Math.min(S.want[0] - (HH + PT + RH / 2), area().H - LOWT - TIPH - S.want[1]) : null; };
const arrange = () => G.tidy(S.g, S.h, Ws(), handAt);
const synced = f => { const at = JSON.stringify(S.g) === hist.stack[hist.i], v = f(); if (at) hist.stack[hist.i] = JSON.stringify(S.g); return v; };      // f 里只是重新摆位置：不多占一步撤销
const isView = n => TYPES[n.type].outs.includes('res');
const ICON = {
  lock: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.5" y="5.5" width="7" height="5" rx="1.2" fill="currentColor"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  lockOff: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.6" y="5.6" width="6.8" height="4.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  eye: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 6s1.8-3.2 5-3.2S11 6 11 6s-1.8 3.2-5 3.2S1 6 1 6Z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>',
  chev: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5v7M1.5 5h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  dots: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6h.01M6 6h.01M9.5 6h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  x: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 2.5 7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  max: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5h9v9h-9zM1.5 3.5h9" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  warn: '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5 11 10.5H1Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6 5v2.6M6 9v.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
};

/* ---------- 手牌节点 ----------
   整张图最多一个，只接报告。拿哪手去看、把哪些类似的牌一起列出来都写在它上面；怎么打、EV 多少只在报告里 */
const handN = () => G.handNode(S.g), preN = () => viewLine().find(n => n.type === 'pre') || S.g.nodes.find(n => n.type === 'pre') || null, heroNow = () => G.heroOf(S.g, [], null);
const usedCards = () => { const s = new Set(G.FLOP); S.g.nodes.filter(n => n.type === 'pre').forEach(p => G.downstream(S.g, p.id).forEach(i => { if (N(i).p.card) s.add(N(i).p.card); })); return s; };      // 公共牌用掉的（分了几路就几路的都算）
const GRPS = { suit: '同格花色', type: '同牌型', own: '自选' };
/* 这一组是哪些手。id：照哪个街节点那条线算（牌面、Hero 范围都取这条线最后一条街的），不给就是现在这个报告那条线。
   返回 { kind, name 哪一类哪一格, say 表头写的, node 节点上写的, all 整组, hands 去掉的不算, end 照哪个节点算的 }；没加组是 null */
function groupAt(id) {
  const n = handN(), p = n && n.p; if (!p || !p.group || p.seen) return null; const line = id ? lineOf(id) : viewLine(), dead = new Set(G.FLOP); line.forEach(x => { if (x.p.card) dead.add(x.p.card); });
  const ends = line.filter(x => TYPES[x.type].cat === 'solve' && E(x.id).st === 'ok').reverse(), live = c => G.combosOf(c).filter(h => !G.handCards(h).some(x => dead.has(x))); let all = [], name = '', short = '', end = ends[0] || null;
  if (p.group === 'suit') { name = G.cellOf(p.hero); all = live(name); }
  else if (p.group === 'own') { const cs = p.cells || []; name = !cs.length ? '未选' : cs.length < 4 ? cs.join('、') : `${cs.length} 格`; if (cs.length === 3) short = '3 格'; all = cs.flatMap(live); }
  else { let t = null; end = ends.find(x => (t = K.sameType(x.id, p.hero))) || null; if (t) { name = t.name; all = t.hands; } else name = '—'; }
  if (!all.includes(p.hero)) all = [p.hero].concat(all); const off = new Set(p.off || []); off.delete(p.hero); const hands = all.filter(h => !off.has(h)), k = `${hands.length} 手`;
  return { kind: p.group, name, all, hands, off, end: end && end.id, say: `${GRPS[p.group]} ${name} · ${k}`, node: p.group === 'suit' ? k : `${short || name} · ${k}` };      // 节点那一行窄，三格就只写几格
}
function handRows(n) {
  if (n.p.seen) return roRow('hero', '', G.handCards(n.p.hero).map(R.cardText).join(''));
  const p = n.p, pre = preN(), at = pre && K.heroIn(pre.id), flag = at === 'out' ? '范围外' : at === 'cut' ? '已移除' : '', q = groupAt(), v = p.group ? GRPS[p.group] : '无';
  return pickRow('hero', '', (flag ? `<i class="flag">${flag}</i>` : '') + G.handCards(p.hero).map(R.cardText).join(''), `手牌 ${plain(G.handCards(p.hero).map(R.cardText).join(''))}${flag ? '，' + flag : ''}`, G.modRows(n).includes('hero'))
    + pickRow('group', '类似的牌', v, `类似的牌 ${v}`, false, '报告里把类似的牌一起列出来') + (q ? pickRow('list', '组合', q.node, `组合 ${q.node}`, false, `${q.say}。点开，一手一手去掉`) : '');
}
const linkAll = () => reps().forEach(r => { if (!G.inLink(S.g, r.id, 'hand')) G.linkHand(S.g, r.id); });      // 手牌节点接上所有报告
function addHand(x, y) { const sn = (S.g.nodes.find(n => n.p.seen) || { p: {} }).p.seen, n = G.addNode(S.g, 'hand', x, y, sn ? G.node(SN.graph(sn.hand, sn), 'hand').p : { hero: G.heroOf(S.g, [...usedCards()], null) }); linkAll(); return n; }

/* ---------- 名字 ---------- */
function titleOf(n) {                                 // 同一种节点有好几个时，后面的带上序号；报告看的是谁写在它自己标题上，不编号
  if (n.type === 'report') return TYPES.report.name;
  const same = S.g.nodes.filter(x => x.type === n.type), i = same.indexOf(n);
  return TYPES[n.type].name + (i > 0 ? ' ' + (i + 1) : '');
}
// 顶栏那排“看哪一步”：只列现在能算的节点（复制出来还没接好的不列），正在看的那个总是留着
const viewables = () => ['pre', 'flop', 'turn', 'river'].flatMap(t => S.g.nodes.filter(n => n.type === t)).filter(n => n.id === viewId() || (['ok', 'seen'].includes(E(n.id).st) && (n.type !== 'pre' || n === S.g.nodes.find(x => x.type === 'pre') || S.g.links.some(l => l.from === n.id)))).map(n => ({ id: n.id, type: n.type, label: titleOf(n).replace('翻前范围', '翻前') }));

/* ---------- 每个节点现在显示成什么状态 ---------- */
const disp = id => (K.running(id) ? 'run' : E(id).st || 'ok');      // run：正在算的河牌
const WHY = { run: '求解中' }, BADGE = { err: ICON.warn, wait: ICON.warn, run: ICON.dots };

/* ---------- 画节点 ---------- */
const ARR = d => `<svg class="ic" viewBox="0 0 8 10" aria-hidden="true"><path d="${d < 0 ? 'M6.5 1 2 5l4.5 4Z' : 'M1.5 1 6 5 1.5 9Z'}" fill="currentColor"/></svg>`;
const CARET = '<svg class="ic car" viewBox="0 0 8 6" aria-hidden="true"><path d="M1 1h6L4 5Z" fill="currentColor"/></svg>';
/* 节点上的每一行都是能改的，三种样子：
   pickRow  整行点开一个编辑框；stepRow 两头再加小三角，换上一个、下一个。
   data-row 是这一行的名字，点击、键盘、焦点都靠它认是哪一行。mod：和实战那手牌不一样的行，名字前面有个蓝色小方块 */
const pickRow = (row, name, val, aria, mod, tip) => `<div class="wd combo one${mod ? ' mod' : ''}"${tip ? ` title="${tip}"` : ''} data-row="${row}"><button type="button" class="val" data-pick="${row}" aria-haspopup="dialog" aria-label="${aria}，点开改">${name ? `<span>${name}</span>` : ''}<b>${val}</b>${CARET}</button></div>`;
const stepRow = (row, name, val, aria, lo, hi, mod) => `<div class="wd combo${mod ? ' mod' : ''}" data-row="${row}"><button type="button" class="arr" data-step="-1" aria-label="${aria}：换成上一个"${lo ? '' : ' disabled'}>${ARR(-1)}</button>`
  + `<button type="button" class="val" data-pick="${row}" aria-haspopup="dialog" aria-label="${aria}，点开换一个"><span>${name}</span><b>${val}</b>${CARET}</button>`
  + `<button type="button" class="arr" data-step="1" aria-label="${aria}：换成下一个"${hi ? '' : ' disabled'}>${ARR(1)}</button></div>`;
const roRow = (row, name, val) => `<div class="wd combo one ro" data-row="${row}"><span class="val">${name ? `<span>${name}</span>` : ''}<b>${val}</b></span></div>`;      // 照截图摆的：只看，点不动
function keep(k, v) {                                 // 记在这个标签页里的小事（节点串多高、报告里哪几段开着）：刷新还在，关掉就没了
  try { if (v === undefined) return JSON.parse(sessionStorage.getItem('fupan.' + k)); sessionStorage.setItem('fupan.' + k, JSON.stringify(v)); } catch (_) {}
  return null;
}
const plain = s => s.replace(/<[^>]+>/g, '').replace(/\uFE0E/g, '');
/* 没接上的一行：样子和别的设置一样，字浅一档，停上去说缺什么，点了什么都不变 */
const naRow = (row, name, val, tip) => `<div class="wd combo one na" data-row="${row}" title="${tip}"><button type="button" class="val" data-na="0" aria-disabled="true" aria-label="${name} ${plain(val)}"><span>${name}</span><b>${val}</b>${CARET}</button></div>`;
const editing = (n, row) => !!S.edit && S.edit.id === n.id && S.edit.row === row;
/* 底池、后手、下注折成多少 bb。数从算好的结果里取（calc.js、engine.js），还没接好的节点没有数，返回 null */
const BB = v => +(Math.round(v * 10 + 1e-6) / 10).toFixed(1) + 'bb', IH = 18, riverStack = new WeakMap();      // IH：标题栏下面“底池、后手”那一行的高
const infoH = n => (isView(n) || n.type === 'lock' ? IH : 0);      // 锁定节点的这一行写锁哪条街、哪一步
function money(n) {
  if (n.p.seen) return SN.money(n.p.seen, n.type);
  if (n.type === 'pre') return { pot: 1.5, stack: 100 };
  const r = K.of(n.id); if (!r || E(n.id).st !== 'ok') return null;
  if (r.rep) return { pot: r.rep.pot, stack: r.rep.stack };
  if (!riverStack.has(r.wire)) riverStack.set(r.wire, ENGINE.riverRanges(r.wire).stack);
  return { pot: r.pot, stack: riverStack.get(r.wire) };
}
const betBB = (m, o) => K.betBB(o, m.pot, m.stack), allIn = (m, o) => o === 'allin' || typeof o === 'number' && betBB(m, o) === m.stack;      // allIn：填的尺度到了后手的 97%，就是全下
const openBB = pos => (ENGINE.treeOf(pos).T.flop.pot - 0.5) / 2;                  // 翻前加注到多少：从翻牌底池倒推
const hisPos = n => { const q = SN.of(S.g, n.id); if (q) return SN.opp(q); const s = G.settingsOf(S.g, n.id), p = S.g.nodes.find(x => x.type === 'pre' && (n.type === 'pre' ? x === n : G.upstream(S.g, n.id).has(x.id))); return s ? s.pos : G.posOf(p && p.p); };
/* 一个决定一行：上面写谁、多少 bb（o.num；动作由下面选中的按钮表示，整句 did 只给读屏和悬停），下面一排是这一步能选的全部动作，选中的填颜色。
   对手那行（data-row="opp"）能点的换设置；没接上的（data-na）照样摆着，字浅一档，停上去说缺什么，点了什么都不变 */
const LACK = s => `需要重新求解，暂不支持：缺${/^[A-Za-z0-9]/.test(s) ? ' ' : ''}${s}。`, NOW = s => `这一项还没接上：${s}。`;
/* 对手在 BB 过牌之后那一步上的锁定：排在这条街前面的那些，先不算的也在内，离得最近的在前 */
function locksOn(n) {
  const o = []; let l = G.inLink(S.g, n.id, 'opp'), k = l && N(l.from);
  while (k && k.type === 'lock' && !o.includes(k)) { o.push(k); l = G.inLink(S.g, k.id, 'opp'); k = l && N(l.from); } return o;
}
const lockMark = n => { const ks = n.p.lead != null ? [] : locksOn(n), on = ks.some(k => !k.off); return ks.length ? `<i class="lkm${on ? '' : ' no'}" title="${on ? '已锁定' : '节点锁定已停用'}">${(on ? ICON.lock : ICON.lockOff).replace('class="ic" ', '')}</i>` : ''; };
const lockBtn = (n, live) => { const ks = live ? locksOn(n) : [], on = ks.length > 0, no = on && ks.every(k => k.off); return `<button type="button" class="lkb${no ? ' no' : on ? ' on' : live ? '' : ' na'}" ${live ? 'data-lk' : 'data-na="lk" aria-disabled="true"'} aria-pressed="${on}" aria-label="锁定这一步" title="${!live ? NOW('现在只能锁对手在 BB 过牌之后那一步') : no ? '节点锁定已停用，点开看' : on ? '已锁定，点开看是哪个节点锁定' : '节点锁定：指定对手这一步的策略'}">${no ? ICON.lockOff : ICON.lock}</button>`; };
const optVal = o => (o === 'x' ? -1 : o === 'allin' ? Infinity : typeof o === 'number' ? o : +o.slice(1));
function stepBox(row, who, did, opts, o) {
  o = o || {};
  const cell = (x, i) => `<button type="button" class="${x.on ? 'on' : x.na ? 'na' : ''}" ${x.bet != null ? `data-bet="${x.bet}"` : x.set != null ? `data-set="${x.set}"` : x.own ? 'data-own' : `data-na="${i}"`} aria-pressed="${!!x.on}"${x.na ? ' aria-disabled="true"' : ''}${x.tip || x.na ? ` title="${[x.tip, x.na].filter(Boolean).join('。')}"` : ''}${x.on ? ` style="background:${x.bg || R.actColor(x.name)}"` : ''}>${x.name}</button>`;
  return `<div class="step${o.mod ? ' mod' : ''}" data-row="${row}" role="group" aria-label="${o.pos ? o.pos + ' · ' : ''}${who} ${plain(did)}"><div class="s1">${o.see ? `<button type="button" class="who${o.cur ? ' cur' : ''}" data-see="${row}" aria-pressed="${!!o.cur}" title="${o.pos ? `${o.pos} · ${who} ${plain(did)}：` : ''}${o.cur ? '报告正在看这一步' : '显示这一步的报告'}">${who}</button>` : `<span class="who"${o.no ? ` title="${o.no}"` : ''}>${who}</span>`}<span class="did">${o.num != null ? o.num : did}</span>${o.lock || ''}</div><div class="s2">${opts.map(cell).join('')}</div></div>`;
}
function stepRows(n) {
  const T = TYPES[n.type], m = money(n), river = n.type === 'river', st = T.name, me = 'Hero', pos = hisPos(n), his = '对手', b = m && betBB(m, n.p.opp);
  const pct = o => (typeof o === 'number' ? G.pctOf(o) : o.slice(1)) + '%', eq = o => (o === 'x' ? '' : o === 'allin' ? (m ? '全下 ' + BB(m.stack) : '') : `下注 ${pct(o)}${m ? ' = ' + (allIn(m, o) ? '全下 ' : '') + BB(betBB(m, o)) : ''}`), nm = o => (o === 'x' || o === 'allin' ? G.betName(o) : pct(o));
  const lead = n.type === 'turn' ? ['b75'] : n.type === 'flop' ? ['b33'] : [0.33, 0.75];
  const L = K.line(n), see = r => ({ see: true, cur: lookAt(n.id, r), pos: r[0] === 'y' ? G.MINE : pos }), led = river && n.p.lead != null, md = G.modRows(n), code = { F: '弃牌', C: '跟注', R: '加注', A: '全下' };
  const first = [{ name: '过牌', on: !led, set: 'lead:' }].concat(lead.concat('allin').map(o => river ? { name: nm(o), tip: eq(o), on: led && G.sameBet(o, n.p.lead), set: 'lead:' + o, bg: R.actColor(G.betName(o)) } : ({ name: nm(o), tip: eq(o), na: LACK(`${st} BB ${o === 'allin' ? '先全下' : '先下注'}之后的求解结果`) })));
  const real = R.realBefore(n.id), own = !T.opts.some(o => G.sameBet(o, n.p.opp)), acts = T.opts.concat(own ? [n.p.opp] : []).sort((x, y) => optVal(x) - optVal(y)).map(o => ({ name: nm(o), bet: o, on: G.sameBet(o, n.p.opp), tip: eq(o) + (o === T.actual && real ? '（实战）' : '') }));
  if (river) { acts.push({ name: '自定义', own: true, tip: '自己填，底池的 10% 到 300%' }); }
  else acts.push({ name: '全下', tip: eq('allin'), na: n.type === 'flop' ? NOW(`${pos} 翻牌几乎从不全下，BB 的应对不可靠`) : LACK(`${st} ${pos} 全下之后 BB 的应对`) });
  const did = editing(n, 'opp') ? '<span class="ed"><input type="text" inputmode="numeric" maxlength="5" data-edit="opp" aria-label="下注尺度，底池的百分之几，填 10 到 300，回车确认"><b>%</b></span>'
    : n.p.opp === 'x' ? '过牌' : !m ? G.show(G.betOf(n)) : `${allIn(m, n.p.opp) ? '全下' : '下注'} ${BB(b)}`;
  const didN = editing(n, 'opp') ? undefined : n.p.opp === 'x' || !m ? '' : BB(b);
  const size = o => (o === 'allin' ? '全下' : '下注 ' + pct(o)), to = r => (m ? ' ' + BB(L.to[r]) : ''), all = m ? ' ' + BB(m.stack) : '';
  const noLock = lockBtn(n, false);
  /* 加注一个底池会超过后手的那几步没有“加注”：照样摆着，写原因 */
  const withR = r => { const o = L.acts[r].slice(); ['R', 'A'].forEach(a => { if (!o.includes(a)) o.splice(a === 'R' ? 2 : o.length, 0, '-' + a); }); return o; }, noR = r => (!L.acts[r].includes('A') ? '面对全下，只能弃牌或跟注' : !m ? '加注后筹码不足，只能全下' : `加注后筹码不足，只能全下：加注到 ${BB(L.to[r])}${L.to[r] >= m.stack ? '，超过' : '，达到'}后手 ${BB(m.stack)}${L.to[r] >= m.stack ? '' : ' 的 97%'}`);
  /* 对手面对领打、加注：和 PioSOLVER 一样只列出能选的动作，都不亮；各动作的频率在报告里 */
  const reply = (r, what) => stepBox(r, his, '面对' + what, withR(r).map((a, i) => a[0] === '-' ? { name: code[a[1]], na: noR(r) } : ({ name: code[a], tip: a === 'C' ? (m ? '跟注到 ' + BB(L.face[r]) : '') : a === 'R' ? '加注到' + to(r) : a === 'A' ? '全下' + all : '', na: NOW(`现在只能看 ${pos} 各动作的频率，点左边的名字看`) })), Object.assign(see(r), { num: '', lock: noLock }));
  let h = stepBox('you1', me, !led ? '过牌' : n.p.lead === 'allin' ? '全下' + all : '下注' + (m ? ' ' + BB(L.face.opp) : ' ' + pct(n.p.lead)), first, river ? Object.assign(see('you1'), { num: led && m ? BB(L.face.opp) : '', mod: md.includes('lead'), lock: noLock }) : Object.assign(L.steps.includes('you1') ? see('you1') : { pos: G.MINE, no: LACK(`${st} BB 先行动的策略`) }, { num: '', lock: noLock }));
  if (led) return h + reply('opp', size(n.p.lead));
  h += stepBox('opp', his, did, acts, Object.assign(see('opp'), { num: didN, mod: md.includes('opp'), lock: lockBtn(n, true) }));
  if (n.p.opp === 'x') return h;                      // 对手过牌：这条街没有 Hero 应对这一步
  const amt = !m ? '' : ' ' + BB(b), rest = [], q = L.resp;
  if (river) return h + stepBox('you2', me, { F: '弃牌', C: '跟注' + amt, R: '加注到' + to('you2'), A: '全下' + all }[q] || '需跟' + amt, withR('you2').map(a => a[0] === '-' ? { name: code[a[1]], na: noR('you2') } : ({ name: code[a], on: a === q, set: 'resp:' + (a === q ? '' : a), tip: a === 'R' ? '加注到' + to('you2') : a === 'A' ? '全下' + all : a === 'C' ? '跟注' + amt : '' })), Object.assign(see('you2'), { num: q === 'R' ? to('you2').trim() : q === 'A' ? all.trim() : '', lock: noLock })) + (L.steps.includes('opp2') ? reply('opp2', q === 'A' ? '全下' : '加注') : '');
  rest.push({ name: '加注', tip: m ? '加注到 ' + BB(Math.min(m.stack, 3 * b)) : '', na: LACK(`${st}加注之后 ${pos} 的应对`) }, { name: '全下', tip: eq('allin'), na: LACK(`${st}全下之后 ${pos} 的应对`) });
  return h + stepBox('you2', me, q ? '弃牌' : '跟注' + amt, [{ name: '弃牌', on: !!q, set: 'resp:F', tip: q ? '' : `弃牌，这手到${st}结束` }, { name: '跟注', on: !q, set: 'resp:', tip: '跟注' + amt }, ...rest], Object.assign(see('you2'), { num: '', mod: !!q, lock: noLock }));
}
function stepCard(n, d) {                             // 上一张、下一张能选的牌（A♠ A♥ A♦ A♣ K♠ … 这个顺序）
  const taken = G.takenCards(S.g, n.id); let i = G.CARDS.indexOf(n.p.card) + d;
  while (i >= 0 && i < 52 && taken.has(G.CARDS[i])) i += d;
  return G.CARDS[i] || null;
}
const cardRow = n => stepRow('card', '公共牌', R.cardText(n.p.card), `公共牌 ${plain(R.cardText(n.p.card))}`, stepCard(n, -1), stepCard(n, 1), G.modRows(n).includes('card'));
const rangeN = (n, who) => R.cnt(G.countRange(K.baseOf(G.posOf(n.p))[who], n.p[who])) + ' 组合';
/* 锁定节点上的两行字：哪些牌、怎么打。river 前面的锁定不写听牌（河牌没有听牌） */
const lockShown = n => { const all = G.lockItems(n.p), o = all.filter(r => !r.cls[0] || clsOf(n).includes(r.cls[0])); return o.length ? o : all; };
const pctPair = (a, b) => (G.pctOf(a) === G.pctOf(b) ? `${G.pctOf(b)}%` : `${G.pctOf(a)}% → ${G.pctOf(b)}%`);
const lockAct = n => G.show(E(n.id).act || (n.p.act == null ? '' : G.betName(n.p.act))), nameOf = r => G.show(G.itemName(r));      // nameOf 只用来显示；查表用 G.itemName
const toSay = r => (r.to != null ? G.pctOf(r.to) + '%' : G.pctOf(r.factor) === 100 ? '原频率' : r.factor === 0 ? '0%' : `原频率 × ${G.pctOf(r.factor)}%`);
function lockWho(n) {
  const o = lockShown(n), cs = o.filter(r => r.cls[0]).map(G.itemName), hs = o.filter(r => r.hands[0]).map(nameOf); if (!o.length) return '未选';
  return !hs.length ? R.clsSay(cs) : cs.length ? `${G.show(cs[0])} 等 ${o.length} 项` : hs.length < 4 ? hs.join('、') : `${hs[0]} 等 ${hs.length} 手`;
}
function lockFreq(n) { const v = [...new Set(lockShown(n).map(toSay))]; return v.length > 1 ? '多个频率' : v.join('、') || '未选'; }
const lockHow = n => [lockAct(n) && `<i class="la">${lockAct(n)}</i>`, swOn(n) ? swSpan(swOn(n)) : lockShown(n).length ? lockFreq(n) : ''].filter(Boolean).join(' ');
/* 换多档：整张图最多一处（S.g.sweep）。swOn：这个节点上开着的那一处 */
const swOn = (n, row) => { const w = S.g.sweep; return w && w.id === n.id && (!row || w.row === row) ? w : null; };
const swSpan = w => `${w.from}–${w.to}% · 步长 ${w.step}%`, swSizes = n => { const o = TYPES.river.opts.filter(x => x !== 'x'); if (n.p.opp !== 'x' && !o.some(x => G.sameBet(x, n.p.opp))) o.push(n.p.opp); return o.sort((a, b) => optVal(a) - optVal(b)); };
const swCards = n => { const t = G.takenCards(S.g, n.id); return G.CARDS.filter(c => !t.has(c)); };
const swVal = n => { const w = swOn(n); return !w ? '关' : w.row === 'how' ? swSpan(w) : w.row === 'card' ? `公共牌 ${swCards(n).length} 张` : `下注尺度 ${swSizes(n).length} 档`; };
const swRow = n => (n.type === 'flop' || n.type === 'turn' ? naRow('sweep', '换多档', '关', LACK('翻牌、转牌每一档的求解结果')) : pickRow('sweep', '换多档', swVal(n), `换多档 ${swVal(n)}`, false, '一个设置换多档，各算一遍，结果在河牌报告里'));
/* 换多档算到哪了：标题上写“7/13”，设置那一行下面一个“停止” */
const swProg = n => { const q = swOn(n) && K.swept(); return q ? (q.stopped ? '已停止 ' : '') + `${q.n}/${q.total}` : ''; };
const swBtn = n => { const q = swOn(n) && K.swept(); return q && !q.done ? `<div class="swb"><button type="button" class="lnk" data-act="${q.stopped ? 'swgo' : 'swstop'}" title="${q.stopped ? '接着算没算完的' : '停止换多档，算好的留着'}">${q.stopped ? '继续' : '停止'}</button></div>` : ''; };
/* 锁定节点的名字：锁的是谁、哪条街、哪些牌、哪个动作 */
const lockName = n => { const t = E(n.id).street; return [t && `${hisPos(n)} ${G.STREET[t]}`, lockWho(n), lockAct(n)].filter(Boolean).join(' '); };
const lockAll = n => lockShown(n).map(r => `${nameOf(r)} ${toSay(r)}`).join('，');
/* 节点上写的数：选中的牌有多少组合、原来几成。只用手上现成的结果；河牌重算的那一会儿先用上一次的（前面的设置没变才用） */
function lockNow(n) {
  const d = G.lockStreet(S.g, n.id), src = d && G.oppSrc(S.g, n.id); if (!src) return null;
  const base = JSON.stringify([G.settingsOf(S.g, src.id), G.locksBefore(S.g, n.id).map(k => k.p), d.p.card, d.p.opp, n.p.act, G.lockItems(n.p).map(G.itemName)]), key = base + JSON.stringify([n.p, G.locksAfter(S.g, n.id).map(k => k.p), !!n.off, K.running(d.id), K.refining(d.id)]), m = S.lkInfo[n.id];
  if (m && m.key === key) return m.rows;
  const i = K.lockInfo(S.g, n.id, null, true), rows = i && i.rows || (m && m.base === base ? m.rows.map(x => ({ n: x.n, was: x.was })) : null); if (i && i.rows) rows.share = i.share; if (rows) S.lkInfo[n.id] = { key: i && i.rows ? key : '', base, rows }; return rows;
}
const lockRowsNow = n => { const all = G.lockItems(n.p), rows = lockNow(n); return lockShown(n).map(r => ({ r, x: rows && rows[all.findIndex(q => G.itemName(q) === G.itemName(r))] })); };
/* 箭头后面写最后真正做到的数：碰到上限写上限，后面还有锁定又改了就写改完的 */
const changedAfter = x => x.last != null && Math.abs(x.last - x.got) >= 0.005;
const freqNow = ({ r, x }) => { const same = r.to == null && G.pctOf(r.factor) === 100; if (!x || x.was == null) return toSay(r); return same && x.last == null ? '原频率' : `${G.pctOf(x.was)}% → ${G.pctOf(x.last != null ? x.last : x.got != null ? x.got : r.to != null ? r.to : Math.min(1, x.was * r.factor))}%${x.short && !changedAfter(x) ? '（上限）' : ''}`; };
function lockVals(n) {
  const l = lockRowsNow(n), sum = l.every(q => q.x) ? l.reduce((t, q) => t + q.x.n, 0) : null, tip = l.map(q => `${nameOf(q.r)}${q.x ? ` ${R.cnt(q.x.n)} 组合` : ''} ${freqNow(q)}`).join('，');
  return { who: lockWho(n) + (l.length && sum != null ? ` ${R.cnt(sum)} 组合` : ''), freq: l.length === 1 ? freqNow(l[0]) : lockFreq(n), tip };
}
/* 翻前两行：谁开池、谁跟注。只有实战这一条翻前行动有数据 */
function preSteps(n) {
  const his = G.posOf(n.p), me = G.MINE, bb = BB(openBB(his)), opts = (who, on, tip) => ['弃牌', '跟注', '加注', '全下'].map(x => (x === on ? { name: x, on: true, tip } : { name: x, na: LACK(`${who} 翻前${x}之后的范围和求解结果`) }));
  return stepBox('pre1', '对手', `加注 ${bb}`, opts(his, '加注', `加注到 ${bb}`), { see: true, cur: seeing(n.id, 'opp'), pos: his, num: bb }) + stepBox('pre2', 'Hero', `跟注 ${bb}`, opts(me, '跟注', `跟注 ${bb}`), { see: true, cur: seeing(n.id, 'you'), pos: me, num: '' });
}
/* ---------- 节点最下面的“更多”：不常用的设置，平时收着 ----------
   每一行写的都是现在这套数据实际用的值；数从 gto_runs 的求解设置（翻牌、转牌）和 engine.js 的 cfgOf（河牌）来 */
const hasMore = n => !n.p.seen && n.type !== 'report' && n.type !== 'hand', solveT0 = new WeakMap();
function solveNow(n) {                                // 河牌现在解到哪了：状态、用时、迭代数
  const j = K.job(n.id), z = j && j.get(n.p.card), x = z && z.now;
  if (K.running(n.id)) { if (j && !solveT0.has(j)) solveT0.set(j, Date.now()); const a = j && j.progress().running[0]; return { st: '求解中', sec: j ? (Date.now() - solveT0.get(j)) / 1000 : 0, it: a ? a.iters : 0, ex: a ? a.expl : null }; }
  return x ? { st: K.refining(n.id) ? '提升精度中' : '已收敛', sec: x.sec, it: x.iters, ex: x.expl } : { st: '未求解' };
}
const exSay = q => (q.ex == null ? '—' : R.expl(q.ex)), secSay = q => (q.sec == null ? '—' : q.sec.toFixed(1) + ' 秒'), itSay = q => (q.it == null ? '—' : q.it.toLocaleString('en-US'));
function moreRows(n) {
  const me = G.MINE, his = hisPos(n), st = TYPES[n.type].name;
  if (n.type === 'pre') {
    return naRow('m-game', '游戏类型', '现金局', LACK('锦标赛的求解结果')) + naRow('m-seats', '人数', '6 人桌', LACK('别的人数的翻前范围')) + naRow('m-kind', '底池类型', '单加注', LACK('3bet、4bet 底池的求解结果'))
      + naRow('m-stack', '有效筹码', '100bb', LACK('100bb 以外的求解结果')) + naRow('m-pot', '起始底池', BB(ENGINE.treeOf(his).T.flop.pot), LACK('别的起始底池的求解结果')) + naRow('m-ante', '前注', '无', LACK('带前注的求解结果'))
      + naRow('m-rake', '抽水比例', '0%', LACK('计抽水的求解结果')) + naRow('m-cap', '抽水封顶', '无', LACK('计抽水的求解结果')) + naRow('m-others', '其他座位', '弃牌', LACK('多人底池的求解结果')) + naRow('m-from', '起始街', '翻牌', NOW('现在只能从翻牌开始解'));
  }
  if (n.type === 'lock') {
    const v = n.p.spill === 'check' ? '只调整过牌' : '按比例分';
    return pickRow('spill', '其余频率', v, `其余频率 ${v}`, false) + naRow('m-back', '前面的街', '不重新求解', LACK('锁定后翻牌、转牌重新求解的结果'))
      + naRow('m-all', '锁整个节点', '否', NOW('现在只能锁选中的牌')) + naRow('m-suit', '分花色锁定', '否', NOW('现在只能按牌类、牌型锁')) + naRow('m-multi', '锁多个动作', '否', NOW('现在一个节点锁一个动作，锁几个动作就加几个节点锁定'));
  }
  const river = n.type === 'river', turn = n.type === 'turn', need = LACK(`${st}换尺度后的求解结果`), tip = s => (river ? NOW(s) : need);
  const grp = t => `<div class="mrg">${t}</div>`;
  let h = grp('Hero');
  h += naRow('m-b0', '下注尺度', river ? '33/75%' : turn ? '75%' : '33%', tip('现在只能用 33%、75% 和全下'));
  if (n.type !== 'flop') h += naRow('m-donk', '领打尺度', river ? '同下注' : '无', river ? NOW('现在和下注尺度一样，33%、75% 和全下') : LACK('转牌领打的求解结果'));
  h += naRow('m-r0', '加注尺度', river ? '100%' : '3 倍', tip('现在只能加注一个底池或全下'))
    + grp('对手') + naRow('m-b1', '下注尺度', river ? '33/75/150' : turn ? '75/150%' : '33/75%', tip('现在用 33%、75%、150% 和全下，别的大小在上面“自定义”里填'))
    + naRow('m-r1', '加注尺度', river ? '100%' : '3 倍', tip('现在只能加注一个底池或全下'))
    + grp('双方') + naRow('m-copy', '复制尺度', '对手 → Hero', tip(`现在 ${me}、${his} 的尺度都是定好的`))
    + naRow('m-ai', '加全下', '有', tip('现在每一步都带全下')) + naRow('m-aith', '全下门槛', river ? '97%' : '67%', tip('现在下注到后手的 97% 就按全下算')) + naRow('m-cap', '加注上限', '2 次', tip('现在下注之后最多再加注 2 次'))
    + naRow('m-tree', '建树', river ? '自动' : '已建好', river ? NOW('现在改完设置自动建树') : LACK(`${st}按新设置建树后的求解结果`));
  if (!river) return h + swRow(n);
  const r = K.of(n.id), q = solveNow(n), t = r && r.pot ? K.targetFor(r.pot) : 0.01, pc = v => +v.toFixed(v < 0.01 ? 4 : 2) + '%', live = (k, name, v) => `<div class="wd combo one ro" data-row="m-${k}" title="这张河牌结果的${name}"><span class="val"><span>${name}</span><b data-live="${k}">${v}</b></span></div>`;
  const deep = S.deep.has(n.id);
  return h + stepBox('m-go', '求解', `<span data-live="st">${q.st}</span>`, [{ name: '自动', on: true, bg: 'var(--on)', tip: '改完设置自动解' }, { name: '开始', na: NOW('现在改完设置自动解，不用点开始') }, { name: '暂停', na: NOW('现在解的中途不能暂停、接着解') }, { name: '停止', na: NOW('现在解的中途不能停') }])
    + `<button type="button" class="mrb" data-act="deep" aria-expanded="${deep}" title="${deep ? '收起求解设置' : '展开求解设置'}"><i>${deep ? '−' : '+'}</i>求解设置</button>` + (!deep ? '' : live('sec', '已用时间', secSay(q)) + live('it', '迭代数', itSay(q)) + live('ex', '可剥削度', exSay(q))
    + naRow('m-target', '目标精度', pc(t), NOW(`现在先解到底池的 ${pc(t)}，再在后台解到 ${pc(t / 10)}`)) + naRow('m-iters', '最大迭代', '30,000', NOW('现在最多迭代 30,000 次'))
    + naRow('m-thr', '线程数', '1', NOW('现在每次求解用 1 个线程')) + naRow('m-mem', '估算内存', '—', NOW('现在解之前不估算内存')) + naRow('m-half', '省内存', '关', NOW('现在只有 64 位一种精度')) + naRow('m-iso', '花色同构', '关', NOW('现在每个花色都单独算')));
}
function moreHTML(n) {
  const on = S.more.has(n.id);
  return `<button type="button" class="mrb" data-act="more" aria-expanded="${on}" title="${on ? '收起不常用的设置' : '展开不常用的设置'}"><i>${on ? '−' : '+'}</i>更多</button>${on ? `<div class="mrs">${moreRows(n)}</div>` : ''}`;
}
/* 河牌正在解、“更多”又开着：用时和迭代数跟着走。只换那几个字，不重画节点（重画会吃掉正按到一半的点击） */
function tick() {
  clearTimeout(S.tickT); if (S.mode !== 'graph') return;
  const ns = [...S.more].map(N).filter(n => n && n.type === 'river' && K.running(n.id) && els[n.id]); if (!ns.length) return;
  ns.forEach(n => { const q = solveNow(n), el = els[n.id], put = (k, v) => { const b = $(`[data-live="${k}"]`, el); if (b) b.textContent = v; }; put('st', q.st); put('sec', secSay(q)); put('it', itSay(q)); put('ex', exSay(q)); el._html = null; });
  S.tickT = setTimeout(tick, 200);
}
function toggleMore(id, deep) {                             // 开、收“更多”：节点往下长，压到的往下让。不算一步撤销
  const h0 = Object.assign({}, S.h), at = JSON.stringify(S.g) === hist.stack[hist.i], set = deep ? S.deep : S.more, key = id + (deep ? '|2' : ''), on = !set.has(id), y0 = new Map(S.g.nodes.map(n => [n.id, n.y])); S.moreUsed = true;
  if (on) set.add(id); else set.delete(id); const shut = deep ? [key] : [id + '|2', id]; if (!on && !deep) S.deep.delete(id);      // 收起“更多”：里面那层一起收
  renderNodes();
  if (!S.manual) arrange();
  else if (on) { pushDown(h0); S.moreY[key] = S.g.nodes.filter(n => n.y !== y0.get(n.id)).map(n => [n.id, y0.get(n.id), n.y]); }
  else shut.forEach(q => { (S.moreY[q] || []).forEach(([k, a, b]) => { const n = N(k); if (n && n.y === b) n.y = a; }); delete S.moreY[q]; });
  if (at) hist.stack[hist.i] = JSON.stringify(S.g);
  renderChain();
  if (on) { const row = $(`[data-act="${deep ? 'deep' : 'more'}"]`, els[id]); show(id, null, { add: [boxIn(id, deep ? row.nextElementSibling || row : $('.mrs', els[id]))] }); }      // 新出来的几行整个在画面外才挪
}
const seenTag = s => `${s.ex ? '示例' : '截图'} · 不可求解`;
function seenRows(n) {                                  // 照截图摆的节点：每一下动作一行，都是死的字
  const s = n.p.seen, pre = n.type === 'pre';
  return (pre ? roRow('seat', 'Hero 位置', s.hand.hero.pos) + roRow('pos', '对手位置', SN.opp(s)) : '') + SN.rows(s, n.type).map(([who, did], i) => `<div class="step seen" data-row="a${i}"><div class="s1"><span class="who" title="${who}">${s.hand.villains.length === 1 ? who.replace(/^\S+ · /, '') : who}</span><span class="did">${did}</span></div></div>`).join('')
    + (pre ? `<div class="nf seen-f">${SN.table(s).split(' · ').map(x => `<span class="nw">${x}</span>`).join(' · ')}</div><div class="nf seen-f seen-n" title="${SN.say(s.why.join('；'))}">${seenTag(s)}</div>` : '');      // 不可求解只在第一个节点上写一次，别的节点停在标题栏上看
}
function settingRows(n) {
  const p = n.p; if (n.type === 'hand') return handRows(n); if (p.seen) return seenRows(n);
  if (n.type === 'pre') {
    const m = G.modRows(n), row = (k, name, val, flag) => pickRow(k, name, (flag ? `<i class="flag">${flag}</i>` : '') + val, `${name} ${plain(val)}${flag ? '，' + flag : ''}`, m.includes(k));
    return row('seat', 'Hero 位置', G.posName(G.MINE)) + row('pos', '对手位置', G.posName(G.posOf(p))) + preSteps(n);      // 双方范围和接口是同一行，见 nodeHTML
  }
  if (n.type === 'flop') return naRow('card', '公共牌', G.FLOP.map(R.cardText).join(''), LACK(`其他翻牌的求解结果，现在只有 ${plain(G.FLOP.map(R.cardText).join(''))}`)) + stepRows(n);
  if (n.type === 'lock') {      // 动作和频率在同一个编辑框里改，所以两行点开的是同一个
    const v = lockVals(n), rows = lockNow(n), sh = rows && rows.share, prev = G.locksBefore(S.g, n.id).length || (E(E(n.id).src).changed), of = `占${lockAct(n).replace(/ .*/, '')}范围`, ro = (k, name, val, t) => `<div class="wd combo one ro" data-row="${k}" title="${t}"><span class="val"><span>${name}</span><b>${val}</b></span></div>`;
    return pickRow('how', '动作', lockAct(n) || '未选', `动作 ${lockAct(n)}`, false).replace('data-row="how"', 'data-row="act"')
      + pickRow('classes', '牌型', v.who, `牌型 ${v.who}`, false, v.tip) + (swOn(n) ? naRow('how', '锁定频率', '多档', '换多档开着，每一档改成多少看下面那一行。关掉换多档才能单改。') : pickRow('how', '锁定频率', v.freq, `锁定频率 ${v.freq}`, false, v.tip) + (lockShown(n).length ? `<div class="lkq"><button type="button" data-part="0.5" title="${partTip(rows, 0.5)}">×50%</button><button type="button" data-part="1.5" title="${partTip(rows, 1.5)}">×150%</button></div>` : '')
        + (E(n.id).street && lockShown(n).length ? ro('share', of, !sh || sh[0] == null || sh[1] == null ? '计算中' : pctPair(sh[0], sh[1]), `锁定的牌${of}的比例，没去掉 Hero 手牌的阻挡`) : ''))
      + naRow('rest', '未选牌', '不变', (prev ? '未选的牌保持锁定前的策略。' : '未选的牌保持原策略。') + NOW('现在未选的牌在这一步保持锁定前的策略，不能一起重新求解') + (E(n.id).street === 'river' ? '。BB 加注或全下以后，他的应对会重新算' : '')) + swRow(n) + swBtn(n);
  }
  return cardRow(n) + stepRows(n) + (n.type === 'river' ? swRow(n) + swBtn(n) : '');      // 转牌还不能换多档：收在“更多”里
}
function stepName(n, v) {                             // 报告在看哪一步。Hero 面对下注是平常那一步，不写；尺度、位置节点上有，也不写
  return { you1: ' · Hero 先行动', you2: '', opp: n.p.lead != null ? ' · 对手应对' : ' · 对手策略', opp2: ' · 对手应对' }[v.at];
}
const stepSay = rid => { const rv = viewOut(rid), nm = rv && titleOf(N(rv.id)).replace('翻前范围', '翻前'); if (rv && rv.t === 'res' && N(rv.id).p.seen) return nm; return rv ? nm + (rv.t !== 'res' ? ` · ${PORTS[rv.t].name}` : viewStep(rid) ? stepName(N(rv.id), viewStep(rid)) : ' · 双方范围') : ''; };      // 报告说的是哪一步：写在“结果”那块的第一行；报告折叠着就写在标题栏上
const flopOf = n => (n && n.p.seen ? n.p.seen.hand.flop.cards : G.FLOP);
function nodeHTML(n) {
  const T = TYPES[n.type], e = E(n.id), st = disp(n.id), rows = G.rowsOf(n.type), okish = st === 'ok' || st === 'run' || st === 'seen';      // 正在算：标题栏上一个小记号就够了，不在节点上写一行
  const cards = !n.fold && !n.p.seen ? '' : n.type === 'flop' ? `<span class="ncs">${flopOf(n).map(R.cardText).join('')}</span>` : TYPES[n.type].card ? `<span class="ncs">${R.cardText(n.p.card)}</span>` : '';
  const lk = n.type === 'lock', rp = n.type === 'report', prog = swProg(n), ic = rp ? ICON.eye : '', rv = rp && viewOut(n.id), sub = rp && n.fold ? stepSay(n.id) : '';
  const why = WHY[st] || e.why || '';
  const whyRow = why && !okish && st !== 'off' ? `<div class="nf why" title="${why}"><span>${tagOf(n)}</span></div>` : '';
  let h = `<header class="nh"${(n.fold || n.p.seen) && why ? ` title="${why}"` : ''}><button type="button" class="chev" data-act="fold" aria-label="${n.fold ? '展开' : '折叠'}" title="${n.fold ? '展开' : '折叠'}">${ICON.chev}</button>`
    + `<span class="nt"${lk ? ` title="${titleOf(n)} · ${lockName(n)}"` : ''}>${ic}${titleOf(n)}${cards}</span>${lk && n.fold ? `<span class="nsub">${lockName(n)}</span>` : ''}${sub ? `<span class="nsub">${sub}</span>` : ''}<span class="swp" title="换多档已算几档">${prog}</span>${n.type === 'lock' && n.off ? '<span class="offt">已停用</span>' : ''}`
    + (BADGE[st] ? `<span class="badge" title="${why}">${BADGE[st]}</span>` : '')
    + (isView(n) ? `<button type="button" class="eye${seeing(n.id, 'res') ? ' on' : ''}" data-act="view" aria-pressed="${seeing(n.id, 'res')}" title="${seeing(n.id, 'res') ? '收起报告' : '显示报告'}" aria-label="显示报告">${ICON.eye}</button>` : '')
    + (rp ? `<button type="button" class="eye" data-act="max" title="最大化" aria-label="最大化">${ICON.max}</button><button type="button" class="eye" data-act="shut" title="收起报告" aria-label="收起报告">${ICON.x}</button>` : '')
    + (n.type === 'lock' ? `<button type="button" class="ck use${n.off ? '' : ' on'}" data-act="off" role="checkbox" aria-checked="${!n.off}" aria-label="启用" title="${n.off ? '启用' : '停用'}（${MOD}B）"><i></i></button>` : '')
    + `</header>`;
  if (rp) { const t = rv ? rv.t : 'res'; return h + `<div class="pr"><i class="port in p-${t}${rv ? '' : ' nc'}" data-side="in" data-t="res" title="${PORTS[t].name}（进）"></i></div><div class="pr"><i class="port in p-hand${G.inLink(S.g, n.id, 'hand') ? '' : ' nc'}" data-side="in" data-t="hand" title="${PORTS.hand.name}（进）"></i></div>`; }      // 两个口多高由 seatPorts 定。报告的内容在旁边那个 .rbody 里，由 report.js 画
  h += '<div class="nb">';
  if (isView(n)) { const m = money(n); h += `<div class="info" title="${n.type === 'pre' ? '翻前' : TYPES[n.type].name + '开始时'}"><span>底池 <b>${m && m.pot != null ? BB(m.pot) : '—'}</b></span><span>后手 <b>${m && m.stack != null ? BB(m.stack) : '—'}</b></span></div>`; }
  if (lk) h += `<div class="info lnm" data-row="step" title="${NOW('现在只能锁对手在 BB 过牌之后那一步')}"><span>${G.STREET[e.street] || '—'}</span><span>对手面对过牌</span></div>`;
  rows.forEach(t => {
    const i = T.ins.includes(t), o = T.outs.includes(t);
    const ci = i && G.inLink(S.g, n.id, t), co = o && G.usedOut(S.g, n.id, t), at = t, on = o && seeing(n.id, t);
    h += `<div class="pr${i ? '' : ' ro'}${on ? ' on' : ''}">${i ? `<i class="port in p-${at}${ci ? '' : ' nc'}" data-side="in" data-t="${t}" title="${PORTS[at].name}（进）"></i>` : ''}${n.type === 'pre' && t !== 'res' && !n.p.seen ? pickRow(t, PORTS[at].name, rangeN(n, t), `${PORTS[at].name} ${rangeN(n, t)}`, G.modRows(n).includes(t)) : `<span>${PORTS[at].name}</span>`}${o ? `<i class="port out p-${t}${co ? '' : ' nc'}${on ? ' on' : ''}" data-side="out" data-t="${t}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${t === 'hand' ? 'Hero 手牌，接报告' : `显示报告：${titleOf(n)} · ${PORTS[t].name}`}" title="${PORTS[t].name}（出）：${t === 'hand' ? '拖到报告上，报告后面多一块' : (on ? '报告开着' : '点一下，显示它的报告') + '；拖出去接线'}"></i>` : ''}</div>`;
  });
  h += settingRows(n) + whyRow + (hasMore(n) ? moreHTML(n) : '');
  return h + '</div>';
}
function nodeClass(n) {
  const st = disp(n.id);
  return `node c-${TYPES[n.type].cat} k-${n.type} st-${st}${S.sel.has(n.id) ? ' sel' : ''}${n.fold ? ' fold' : ''}${seeing(n.id) ? ' viewed' : ''}${E(n.id).over ? ' over' : ''}`;
}
const els = {};
function renderNodes() {
  S.quiet = true;                                     // 重画时把焦点还给原来那个按钮，不算“键盘走到这里”，也不算“焦点离开了这个节点”
  try { paintNodes(); } finally { S.quiet = false; }
}
function paintNodes() {
  S.cs = null; const alive = new Set(S.g.nodes.map(n => n.id));
  Object.keys(els).forEach(id => { if (!alive.has(id)) { if (els[id]._body) { els[id]._body.remove(); R.unmount(id); } els[id].remove(); delete els[id]; delete S.h[id]; S.more.delete(id); S.deep.delete(id); delete S.lkInfo[id]; } });
  S.g.nodes.forEach(n => {
    let el = els[n.id];
    if (!el) {
      el = els[n.id] = document.createElement('article'); el.dataset.id = n.id; el.tabIndex = 0;
      el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; nodesEl.appendChild(el);
      if (n.type === 'report') { el.innerHTML = '<div class="rep-h"></div><div class="rbody"></div><i class="rsz" title="拖动改大小"></i>'; el._body = el.children[1]; R.mount(n.id, el._body); }
    }
    const cls = nodeClass(n), html = nodeHTML(n), box = el._body ? el.firstElementChild : el;
    if (el.className !== cls) el.className = cls;
    if (el._html !== html) {
      const a = document.activeElement, keep = box.contains(a) && a !== box ? { row: (a.closest('[data-row]') || { dataset: {} }).dataset.row, d: Object.assign({}, a.dataset) } : null;
      box.innerHTML = html; el._html = html;
      if (keep) {
        const q = s => $(keep.row ? `[data-row="${keep.row}"] ${s}` : s, el), d = keep.d;
        let b = d.side ? q(`.port[data-side="${d.side}"][data-t="${d.t}"]`) : d.act ? q(`[data-act="${d.act}"]`) : d.step ? q(`[data-step="${d.step}"]`) : d.na != null ? q(`[data-na="${d.na}"]`) : d.bet != null || d.own != null ? q('.on[data-bet]') : d.set != null ? q(`[data-set="${d.set}"]`) || q('.on') : d.lk != null ? q('[data-lk]') : d.see ? q('[data-see]') : keep.row ? q('[data-pick]') : null;
        if (b && b.disabled) b = q('[data-pick]');
        if (b) b.focus({ preventScroll: true });
      }
      const inp = $('[data-edit]', el);              // 正在填数的时候节点被重画了：把填到一半的字放回去
      if (inp && S.edit) { inp.value = S.edit.text; inp.focus({ preventScroll: true }); if (S.edit.fresh) { inp.select(); S.edit.fresh = false; } }
    }
    el.style.width = wOf(n) + 'px';
    el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
    const note = WHY[disp(n.id)] || E(n.id).why;
    el.setAttribute('aria-label', `${titleOf(n)}${n.type === 'lock' ? ' · ' + lockName(n) : ''}，${G.CATS[TYPES[n.type].cat]}节点${note ? '，' + note : ''}`);
    if (el._body) { seat(n, el); seatPorts(n); }
    if (!el._body || el._body.parentNode === el) S.h[n.id] = el.offsetHeight; const mr = !n.fold && $('.mrs', el); S.hm[n.id] = mr ? mr.offsetHeight : 0;
  });
  if (S.drag && S.drag.kind === 'wire') markPorts(S.drag);     // 拉线途中节点内容被换掉了：把“能接”的标记补回去
}

/* 报告画在哪、多大：平时在它自己的节点里；最大化的那个借到整页那一格，还原时放回来（这时节点的高照旧用原来量的） */
function seat(n, el) {
  const big = S.mode === 'report' && n.id === repId(), home = big ? rpane : el, b = el._body, z = boxOf(n, big); if (b.parentNode !== home) home.appendChild(b);
  b.style.cssText = `--gc:${z.cols};--gw:${z.gw}px;--cw:${z.cw}px;--ch:${z.ch}px;--cfs:${z.fs}px`;
  b.classList.toggle('tiny', z.fs < 9); b.classList.toggle('nar', z.cw < 40 && z.ch < 23);      // tiny：格子里只留颜色；nar：角上的数字也放不下，换成虚线框
}
/* 报告的两个进口：“结果”对着上面那块的第一行，“Hero 手牌”对着下面那块的标题行。量到的位置记在 S.py 里，画线也用它。变了返回 true */
function seatPorts(n) {
  const el = els[n.id], b = el && el._body; if (!b || b.parentNode !== el || n.fold) return false; const old = S.py[n.id] || {}, p = {};
  ['res', 'hand'].forEach(t => {
    const q = $(`[data-port="${t}"]`, b), pr = $(`.port.in[data-t="${t}"]`, el); let y = t === 'res' ? HH + 11 : HH + 60; if (q) { y = Math.min(q.offsetHeight, 22) / 2; for (let e = q; e && e !== el; e = e.offsetParent) y += e.offsetTop; }
    p[t] = y; if (pr) pr.parentNode.style.top = y - RH / 2 + 'px';
  });
  if (S.rw[n.id] != null && old.want != null) p.want = old.want; else { p.want = p.hand; const q = $('[data-b="hand"]', b); if (q && $('.shut[data-b="res"],[data-b="res"]>.fold,.stg.pin', b)) { const y = q.offsetTop; b.classList.add('plain'); p.want += q.offsetTop - y; b.classList.remove('plain'); } }      // plain：整块收着的先摊开、点开的几段先收起、读数先只占两行，量完马上还原
  S.py[n.id] = p; return old.res !== p.res || old.hand !== p.hand;
}
/* 报告画完以后：高度变了（算出来了、点开收起一段），它下面的东西跟着让 */
function sized() {
  const h0 = Object.assign({}, S.h); let any = false, port = false;
  reps().forEach(n => { const el = els[n.id]; if (!el || el._body.parentNode !== el) return; const h = el.offsetHeight; if (seatPorts(n)) port = true; if (h !== S.h[n.id]) { S.h[n.id] = h; any = true; } });
  if (S.hold) return; if (!any || S.drag) { if (port) drawWires(); return; }
  synced(() => (S.manual ? pushDown(h0) : arrange())); renderNodes(); drawWires(); drawToolbox();
}

/* ---------- 画线 ---------- */
function portXY(n, side, t) {
  const i = G.rowsOf(n.type).indexOf(t), py = side === 'in' && !n.fold && S.py[n.id]; if (py && py[t] != null) return { x: n.x, y: n.y + py[t] };
  return { x: side === 'in' ? n.x : n.x + wOf(n), y: n.fold ? n.y + HH / 2 : n.y + HH + PT + infoH(n) + i * RH + RH / 2 };
}
function curve(a, b) {
  const dx = b.x >= a.x ? clamp((b.x - a.x) / 2, 28, 110) : clamp((a.x - b.x) / 2 + 60, 60, 200);
  return { d: `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`, c1: { x: a.x + dx, y: a.y }, c2: { x: b.x - dx, y: b.y } };
}
const bez = (a, c1, c2, b, t) => { const u = 1 - t; return { x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y }; };
const lkey = l => `${l.from}|${l.to}|${l.t}`;
const linkOfKey = k => { const [from, to, t] = k.split('|'); return S.g.links.find(l => l.from === from && l.to === to && l.t === t); };
let GEO = {};                                         // 每根线的几何，给“拖节点压到线上”用
function changedOpp(l) {                              // 这根线上的范围是不是被上游的锁定改过
  if (l.t !== 'opp') return false;
  const a = N(l.from), e = E(l.from);
  if (a.type === 'lock') return (e.st === 'ok' && !e.same) || (S.g.links.some(x => x.to === a.id && x.t === 'opp' && changedOpp(x)));
  return !!(e.locks && e.locks.some(k => E(k).st === 'ok'));
}
function ortho(pts) {                                 // 横平竖直的一串拐点 → 带小圆角的线；圆角不超过两边线段的一半，短的地方不会打结
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const r = Math.min(8, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    d += `L${x - Math.sign(x - px) * r} ${y - Math.sign(y - py) * r}Q${x} ${y} ${x + Math.sign(nx - x) * r} ${y + Math.sign(ny - y) * r}`;
  }
  const e = pts[pts.length - 1]; return d + `L${e[0]} ${e[1]}`;
}
function viaBelow(l, a, b) {                          // “结果”那根线：路上隔着别的节点时绕过去（下面、上面，或者从节点和报告之间），不从节点身上穿
  const rep = N(l.to), rw = wOf(rep), hOf = n => S.h[n.id] || 160, rb = rep.y + hOf(rep);
  const back = b.x < a.x + 28;                        // 报告在出口的左边（两头各伸出 14px 都放不下）
  const near = Math.min(28, ...S.g.nodes.filter(n => n.id !== l.to).map(n => b.x - n.x - wOf(n)).filter(d => d > 0)), xa = a.x + 14, xb = b.x - near / 2;      // 报告紧挨着左边的节点：竖线走在两个节点正中间
  const span = (lo, hi) => S.g.nodes.filter(n => n.id !== l.to && n.x < hi + 4 && n.x + wOf(n) > lo - 4);   // 左右方向落在这一段里的节点（报告自己除外）
  const under = (ns, from) => { let bot = from; for (let again = true; again;) { again = false; ns.forEach(n => { const nb = n.y + hOf(n); if (n.y < bot + 22 && nb > bot) { bot = nb; again = true; } }); } return bot + 18; };   // 从 from 往下，挡在路上的节点最低到哪（离得远、碰不到线的不管）
  const via = (x1, y) => ortho([[a.x, a.y], [x1, a.y], [x1, y], [xb, y], [xb, b.y], [b.x, b.y]]);
  if (!back) {
    const mid = span(xa, xb).filter(n => n.id !== l.from);
    const y0 = Math.min(a.y, b.y) - 12, y1 = Math.max(a.y, b.y) + 12;
    if (!mid.some(n => n.y < y1 && n.y + hOf(n) > y0)) return null;             // 往右走、路上没有节点：照常走曲线
    const top = Math.min(...mid.map(n => n.y)) - 18;
    if (rb < top + 10) return via(xa, top);           // 报告整个在这些节点上面：从上面过去，不先钻到底下
    return via(xa, under(mid, Math.max(a.y, b.y)));
  }
  if (b.y > a.y) {                                    // 报告在出口的左下方
    const lb = Math.max(a.y, ...span(xb, xa).filter(n => n.y < rep.y).map(n => n.y + hOf(n)));
    if (rep.y - lb >= 16) return via(xa, (lb + rep.y) / 2);                     // 上面的节点和报告之间有空：从这条空里横着走，从左边进
    const x1 = b.x + rw > a.x ? Math.max(a.x, b.x + rw) + 14 : xa;              // 没有空：从报告右边下去，绕到它底下
    return via(x1, under(span(xb, x1), Math.max(a.y, rb)));
  }
  const mid = span(xb, xa), top = Math.min(...mid.map(n => n.y), a.y) - 18;
  if (b.y < top - 16) return via(xa, rb >= top - 8 && b.x + rw < xa - 8 ? rep.y - 14 : top);   // 报告在整串上面：从上面绕；报告下半截挡着横线时，横线抬到报告头顶
  return via(xa, under(mid, Math.max(a.y, rb)));
}
/* 手牌那根灰线：直着过去没有东西挡就走曲线（返回 null）；有东西挡就在节点之间的空当里横平竖直地走，挑最短、拐弯最少的一条。
   横线只走节点上下各 12 的地方，竖线只走节点左右各 14 的地方，这些线的交点当路口找一条最短的路；报告自己也算挡路的，所以不会从它底下绕 */
function handWay(l, a, b) {
  const hOf = n => S.h[n.id] || 160, box = S.g.nodes.map(n => [n.x, n.y, n.x + wOf(n), n.y + hOf(n)]), lap = (x0, y0, x1, y1, m) => box.some(r => x0 < r[2] + m && x1 > r[0] - m && y0 < r[3] + m && y1 > r[1] - m);
  if (b.x >= a.x + 28 && !S.g.nodes.some(n => n.id !== l.from && n.id !== l.to && n.x < b.x - 4 && n.x + wOf(n) > a.x + 4 && n.y < Math.max(a.y, b.y) + 12 && n.y + hOf(n) > Math.min(a.y, b.y) - 12)) return null;
  const uniq = v => [...new Set(v)].sort((p, q) => p - q), xa = a.x + 14, xb = b.x - 14, X = uniq([xa, xb, ...box.flatMap(r => [r[0] - 14, r[2] + 14])]), Y = uniq([a.y, b.y, ...box.flatMap(r => [r[1] - 12, r[3] + 12])]), nx = X.length;
  const id = (i, j, d) => (j * nx + i) * 2 + d, from = id(X.indexOf(xa), Y.indexOf(a.y), 0), to = id(X.indexOf(xb), Y.indexOf(b.y), 0), far = new Map([[from, 0]]), prev = new Map(), done = new Set(), open = [[0, from]];      // d：0 横着到这里，1 竖着到这里
  while (open.length) {
    let k = 0; for (let q = 1; q < open.length; q++) if (open[q][0] < open[k][0]) k = q; const [c, s] = open.splice(k, 1)[0]; if (done.has(s)) continue; done.add(s); if (s === to) break;
    const d = s & 1, p = s >> 1, i = p % nx, j = (p - i) / nx, go = (u, v, e) => {
      const x0 = Math.min(X[i], X[u]), x1 = Math.max(X[i], X[u]), y0 = Math.min(Y[j], Y[v]), y1 = Math.max(Y[j], Y[v]); if (lap(x0, y0, x1, y1, 5)) return;
      const t = id(u, v, e), w = c + x1 - x0 + y1 - y0 + (e === d ? 0 : 30); if (w < (far.has(t) ? far.get(t) : Infinity)) { far.set(t, w); prev.set(t, s); open.push([w, t]); } };
    if (i) go(i - 1, j, 0); if (i < nx - 1) go(i + 1, j, 0); if (j) go(i, j - 1, 1); if (j < Y.length - 1) go(i, j + 1, 1); if (d) go(i, j, 0);
  }
  if (!far.has(to)) return viaBelow(l, a, b); const pts = [[b.x, b.y]]; for (let s = to; s != null; s = prev.get(s)) { const p = s >> 1, i = p % nx; pts.push([X[i], Y[(p - i) / nx]]); } pts.push([a.x, a.y]); pts.reverse();
  return ortho(pts.filter((p, i) => { const q = pts[i - 1], r = pts[i + 1]; return !q || !r || !(q[0] === p[0] && p[0] === r[0] || q[1] === p[1] && p[1] === r[1]); }).filter((p, i, o) => !i || p[0] !== o[i - 1][0] || p[1] !== o[i - 1][1]));
}
function drawWires() {
  let h = '', mids = ''; GEO = {};
  const d = S.drag;
  S.g.links.forEach(l => {
    if (d && d.kind === 'wire' && d.detached && G.sameLink(d.detached, l)) return;
    const pt = G.outOf(l), a = portXY(N(l.from), 'out', pt), b = portXY(N(l.to), 'in', l.t), c = curve(a, b), k = lkey(l);
    GEO[k] = { a, b, c1: c.c1, c2: c.c2 };
    if (l.t === 'res' || l.t === 'hand') { const v = (l.t === 'res' ? viaBelow : handWay)(l, a, b); if (v) c.d = v; }
    const hot = d && d.kind === 'move' && d.hot === k;
    h += `<g class="lk p-${pt}${S.link === k ? ' sel' : ''}${hot ? ' hot' : ''}" data-l="${k}"><path class="hit" d="${c.d}"/><path class="rim" d="${c.d}"/><path class="vis" d="${c.d}"/>${changedOpp(l) ? `<path class="amb" d="${c.d}"/>` : ''}</g>`;
    if (G.lockable(S.g, l) && !(d && d.kind === 'wire')) { const m = bez(a, c.c1, c.c2, b, 0.5); mids += `<button type="button" class="mid" data-l="${k}" style="left:${m.x}px;top:${m.y}px" data-tip="加节点锁定" aria-label="在${titleOf(N(l.from))}和${titleOf(N(l.to))}之间加一个节点锁定">${ICON.plus}</button>`; }
  });
  if (d && d.kind === 'wire') {
    const fixed = d.from ? portXY(N(d.from), 'out', d.t) : portXY(N(d.to), 'in', d.t), pt = d.snap && isRep(d.to) ? d.snap.t : d.t;
    const free = d.snap ? portXY(N(d.snap.id), d.snap.side, d.snap.t) : { x: d.x, y: d.y };
    const c = d.from ? curve(fixed, free) : curve(free, fixed);
    h += `<g class="lk tmp p-${pt}${d.snap ? ' ok' : ''}"><path class="rim" d="${c.d}"/><path class="vis" d="${c.d}"/></g>`;
  }
  wires.innerHTML = h;
  if (midsEl._html !== mids) { midsEl.innerHTML = mids; midsEl._html = mids; }
}
function drawToolbox() {                              // 只选中一个节点时，它上方浮出一排操作
  const one = S.sel.size === 1 && !S.drag ? N([...S.sel][0]) : null;
  if (!one || S.mode !== 'graph' || one.type === 'report') { tb.hidden = true; return; }
  const b = [];
  if (isView(one)) b.push(`<button type="button" data-tb="view" title="在右边${seeing(one.id, 'res') ? '收起' : '显示'}它的报告">${ICON.eye}${seeing(one.id, 'res') ? '收起报告' : '显示报告'}</button>`);
  if (one.type === 'lock') b.push(`<button type="button" data-tb="off" title="停用后结果里不含它（${MOD}B）">${one.off ? '启用' : '停用'}</button>`);
  if (!TYPES[one.type].one) b.push(`<button type="button" data-tb="dup" title="复制分支：连同后面的节点，自动接好线（${MOD}D）">复制</button>`);
  b.push('<button type="button" data-tb="del" title="删除（Delete）">删除</button>');
  tb.innerHTML = b.join(''); tb.hidden = !b.length;
  const k = S.cam.k, h = S.h[one.id] || 0, tw = (tb.offsetWidth || 170) / k, th = 34 / k;      // 操作条按屏幕像素定大小，换成画布上的尺寸
  const hits = (y0, y1) => S.g.nodes.some(n => n.id !== one.id && n.x < one.x + tw && n.x + wOf(n) > one.x && n.y < y1 && n.y + (S.h[n.id] || 0) > y0);
  const room = one.y * k + S.cam.y >= 66;             // 节点上面放得下（工具栏 32 + 操作条 22 + 间隔）
  const above = room && (!hits(one.y - th, one.y) || hits(one.y + h, one.y + h + th) || (one.y + h) * k + S.cam.y + 34 > stage.clientHeight);   // 上面被别的节点占着就放下面；上下都占着、下面出了画面，还是放上面
  tb.classList.toggle('below', !above);
  tb.style.left = one.x + 'px'; tb.style.top = (above ? one.y - 8 : one.y + (S.h[one.id] || 0) + (hits(one.y + h, one.y + h + 30 / k) ? 1 : 8)) + 'px'; tb.style.setProperty('--ik', 1 / S.cam.k);
}
function renderChain() { renderNodes(); drawWires(); drawToolbox(); syncBar(); tick(); }
function syncBar() {
  $('#btnUndo').disabled = !hist.canUndo(); $('#btnRedo').disabled = !hist.canRedo();
  barHand(); barSteps(); drawChain(); drawCount(); drawSides(); putURL();
}
/* 报告正在看的那条线：从翻前一路到最后一条街，锁定也在里面。前面的路只有一条；后面分了岔时，先走上次看的那一支，没有就走先加的那一支 */
function lineOf(id) {
  const out = []; let n = N(id), i = 0;
  while (n && i++ < 99) { out.unshift(n); const l = G.inLink(S.g, n.id, 'opp') || G.inLink(S.g, n.id, 'you'); n = l && N(l.from); }
  const rank = l => { const ids = [l.to, ...G.downstream(S.g, l.to)]; if (ids.some(k => S.line.has(k))) return -1; const k = S.g.nodes.findIndex(x => TYPES[x.type].cat === 'solve' && ids.includes(x.id)); return k < 0 ? 999 : k; };
  n = N(id); i = 0;
  while (n && i++ < 99) { const o = G.outLinks(S.g, n.id, 'opp'), l = (o.length ? o : G.outLinks(S.g, n.id, 'you')).sort((a, b) => rank(a) - rank(b))[0]; n = l && N(l.to); if (n) out.push(n); }
  return out;
}
function viewLine() {                                 // 报告没接上的时候，照上次那条线；也没有就从第一个街节点看
  const v = viewId() || [...S.line].find(N) || (S.g.nodes.find(n => TYPES[n.type].cat === 'solve') || S.g.nodes.find(n => n.type === 'pre') || {}).id;
  const line = v ? lineOf(v) : []; if (line.length) S.line = new Set(line.map(n => n.id));
  return line;
}
function repaint(el, h, attrs) {                      // 换掉一块里的内容；焦点在里面的按钮上就还给同一个按钮
  if (el._h === h) return;
  const a = document.activeElement, k = el.contains(a) && attrs.find(x => a.dataset[x] != null), q = k && `[data-${k}="${a.dataset[k]}"]`;
  el.innerHTML = h; el._h = h;
  const b = q && $(q, el); if (b) b.focus({ preventScroll: true });
}
function barHand() {                                  // 顶栏的牌局摘要：只看，不在这里改。点哪一项，画布就到管它的那个节点，打开那一行
  const line = viewLine(), of = t => line.find(n => n.type === t), pre = of('pre'), turn = of('turn'), river = of('river'), hn = handN(), sn = pre && pre.p.seen, me = sn ? sn.hand.hero.pos : G.MINE, his = sn ? SN.opp(sn) : pre && G.posOf(pre.p), say = c => plain(R.cardText(c));
  const it = (n, row, html, aria) => (n ? `<button type="button" class="sum" data-bar="${row}|${n.id}" title="${n.p.seen ? '到这个节点' : '到节点上改'}" aria-label="${aria}，${n.p.seen ? '到这个节点' : '到节点上改'}">${html}</button>` : ''), cards = (n, cs, t) => it(n, 'card', cs.map(R.cardText).join(''), `${t} ${cs.map(say).join('')}`);
  repaint($('#barHand'), (pre ? `<span class="lab">Hero</span>${it(pre, 'seat', me, `Hero 位置 ${me}`)}` : '') + (hn ? it(hn, 'hero', G.handCards(hn.p.hero).map(R.cardText).join(''), `Hero 手牌 ${G.handCards(hn.p.hero).map(say).join('')}`) : '')
    + (pre ? `<span class="lab">对</span>${it(pre, 'pos', his, `对手位置 ${his}`)}` : '') + '<span class="lab">·</span>' + cards(of('flop'), flopOf(of('flop')), '翻牌') + cards(turn, turn ? [turn.p.card] : [], '转牌') + cards(river, river ? [river.p.card] : [], '河牌'), ['bar']);
}
function goRow(id, row) {                             // 到那个节点：放进画面，打开那一行的编辑框（折起来的、没有编辑框的只选中）
  if (S.mode !== 'graph') setMode('graph'); const n = N(id); if (!n) return; S.sel = new Set([id]); S.link = null; renderChain(); show(id, null, { full: true });
  const at = !n.fold && rowEl(id, row), b = at && $(`[data-pick="${row}"]`, at); if (b) openRow(n, row); else focusNodeEl(id);
}
/* “看哪一步”：画布挪到那个节点，开它自己的报告；已经开着就只挪过去。最大化时换成那一步的报告 */
function goStep(id) { const r = G.repOf(S.g, id, 'res'); if (!r) return openRep(id); if (S.mode !== 'graph') { S.rep = r.id; solve(); renderChain(); R.render(); return; } setRep(r.id); show(id, [r.id]); }
function barSteps() {
  const vs = viewables(), tight = innerWidth < 640 && vs.length > 4, nm = t => (tight ? t.replace('翻牌', '翻').replace('转牌', '转').replace('河牌', '河') : t);      // 窗口窄又分了几路：街名写一个字
  repaint($('#steps'), vs.map(v => `<button type="button" data-view="${v.id}" class="${v.id === viewId() ? 'on' : ''}" aria-pressed="${v.id === viewId()}"${tight ? ` title="${v.label}"` : ''}>${nm(v.label)}</button>`).join(''), ['view']);
}
/* 最大化时上面那条：这手牌从头到尾谁做了什么，一条街一格，锁定插在它管的那条街前面。和实战不一样的那格有蓝色小方块 */
const cards0 = p => (p.card ? R.cardText(p.card) + ' ' : '');
function lineSay(n) {
  if (n.p.seen) return (n.type === 'flop' ? flopOf(n).map(R.cardText).join('') + ' ' : cards0(n.p)) + SN.lineOf(n.p.seen, n.type).replace(/，/g, ' · ');
  const p = n.p, card = p.card ? R.cardText(p.card) + ' ' : ''; if (n.type === 'lock') return `${lockWho(n)} ${lockHow(n)}`;
  if (n.type === 'pre') return `${G.posOf(p)} 加注 ${BB(openBB(G.posOf(p)))} · ${G.MINE} 跟注`;
  if (E(n.id).over) return cards0(p) + '—';
  const L = K.line(n), end = { F: '弃牌', C: '跟注', R: '加注', A: '全下' }[L.resp] || (n.type === 'river' ? '' : '跟注'), ln = t => `<span class="ln">${t}</span>`;      // 先 Hero 后对手，轮流排，不写是谁
  const m = money(n), cards = n.type === 'flop' ? G.FLOP.map(R.cardText).join('') + ' ' : card;
  if (p.lead != null) return cards + `领打 ${p.lead === 'allin' ? '全下' : G.pctOf(p.lead) + '%'}${m ? ln(' ' + BB(L.face.opp)) : ''}`;
  return cards + (p.opp === 'x' ? `过牌 · 过牌${lockMark(n)}` : `${ln('过牌 · ')}${G.show(G.betOf(n))}${m ? ln(' ' + BB(betBB(m, p.opp))) : ''}${lockMark(n)}${end ? ln(' · ' + end) : ''}`);
}
function drawChain() {
  const el = $('#chain'), v = viewId();
  const cell = n => {
    const st = disp(n.id), why = WHY[st] || E(n.id).why || '', lock = n.type === 'lock', mod = G.modRows(n).length > 0, shot = n.p.lead != null ? n.p.lead : n.p.opp, bet = !lock && n.type !== 'pre' && !n.p.seen && shot !== 'x' && /--bet-(\w+)/.exec(R.actColor(G.betName(shot)));      // 他下注的那格按大小上色：b33、b75、b150、ball
    return `<button type="button" class="cn1${lock ? ' lk1' : bet ? ' b' + bet[1] : ''}${mod ? ' mod' : ''}${n.off ? ' off' : ''}${st === 'moot' ? ' moot' : st === 'run' ? ' run' : ''}${n.type === 'river' ? ' rv' : ''}${n.id === v ? ' cur' : ''}" data-chain="${n.id}"${why || mod ? ` title="${why || '与实战不同'}"` : ''}><span>${n.type === 'pre' ? '翻前' : TYPES[n.type].name}</span><b>${lineSay(n)}</b>${swOn(n) ? '<i class="swm" title="开着换多档">多档</i>' : ''}${BADGE[st] || ''}</button>`;
  };
  repaint(el, viewLine().map(cell).join(''), ['chain']);
  fitChain();
}

/* ---------- 改了哪些：正在看的这条线上，和实战那手牌不一样的设置，一处一条，各自能撤 ---------- */
const REAL = G.create(), realP = t => REAL.nodes.find(n => n.type === t).p;
function changes() {
  const o = [], add = (n, name, was, now, run) => o.push({ at: titleOf(n).replace('翻前范围', '翻前'), name, was, now, run });
  const hand = h => G.handCards(h).map(R.cardText).join(''), busy = (n, cs) => { const t = G.takenCards(S.g, n.id), c = cs.find(x => t.has(x)); return c ? `牌冲突 ${plain(R.cardText(c))}` : ''; };
  viewLine().concat(handN() || []).forEach(n => {
    const p = n.p, m = G.modRows(n), d = n.type === 'lock' ? null : realP(n.type);
    if (n.type === 'lock') { add(n, G.STREET[E(n.id).street] || '', '', `${swOn(n) ? `${lockWho(n)} ${swSpan(swOn(n))}` : lockShown(n).map(r => `${nameOf(r)} ${toSay(r)}`).slice(0, 3).join('、') || '未选牌型'}${!swOn(n) && lockShown(n).length > 3 ? ` 等 ${lockShown(n).length} 项` : ''} · ${lockAct(n)}${n.off ? ' · 已停用' : E(n.id).st === 'moot' ? ' · 无效果' : ''}`, () => { G.removeNode(S.g, n.id); refresh(); }); return; }
    m.forEach(k => {
      if (k === 'pos') add(n, '对手位置', G.HOME, G.posOf(p), () => { dropPos(); const B = K.baseOf(G.HOME); setP(n.id, { pos: undefined, you: G.putShare(B.you, {}, p.you), opp: G.putShare(B.opp, {}, p.opp) }); });      // 只撤位置：自己改过的格子留着
      else if (k === 'hero') add(n, '', hand(d.hero), hand(p.hero), () => { const used = usedCards(), c = G.handCards(d.hero).find(x => used.has(x)); if (c) return `牌冲突 ${plain(R.cardText(c))}`; setP(n.id, { hero: d.hero }); });
      else if (k === 'card') add(n, '公共牌', R.cardText(d.card), R.cardText(p.card), () => busy(n, [d.card]) || void setCard(n.id, d.card));
      else if (k === 'lead') add(n, 'Hero 行动', '过牌', G.show(G.betName(p.lead)), () => { setLine(n.id, { lead: undefined }); });
      else if (k === 'resp') add(n, 'Hero 行动', '跟注', '弃牌', () => { setLine(n.id, { resp: undefined }); });
      else if (n.type === 'pre') { const cs = G.CELLS.filter(c => p[k][c] != null); add(n, k === 'you' ? 'Hero 范围' : '对手范围', '', cs.slice(0, 3).map(c => `${c} ${G.pctOf(p[k][c])}%`).join('、') + (cs.length > 3 ? ` 等 ${cs.length} 格` : ''), () => { setP(n.id, { [k]: {} }); }); }
      else add(n, '对手行动', G.show(G.betName(d.opp)), G.show(G.betOf(n)), () => { setBet(n.id, d.opp); });
    });
  });
  return o;
}
function drawCount() { const b = $('#btnChg'), n = changes().length; b.disabled = !n; b.classList.toggle('mod', !!n); repaint(b, n ? `改动 ${n} 处${CARET}` : '实战原样', []); }
function toReal() {                                   // 整张图换回实战那手牌，算一步撤销；报告还看现在这一步
  dropPos(); flushNudge(); const v = N(viewId() || ''), t = v ? v.type : 'river', at = viewOut(), o = at && N(at.id) === v ? at.t : 'res'; S.edit = null; S.rep = null; S.sel.clear(); S.link = null; S.line = new Set();
  S.g = G.create(); G.connect(S.g, t, 'report', o); refresh();
}
function fitChain() {                                 // 放不下时从左边开始省；正在看的那一步要留着，它已经到最左边了还放不下，才省右边的
  const el = $('#chain'); if (!el.clientWidth) return;
  const bs = [...el.querySelectorAll('[data-chain]')]; el.classList.remove('more', 'more-r'); bs.forEach(b => { b.hidden = false; });
  const over = () => el.scrollWidth > el.clientWidth + 1; let i = 0, j = bs.length - 1;
  while (over() && i < j && !bs[i].classList.contains('cur')) { bs[i++].hidden = true; el.classList.add('more'); }
  while (over() && j > i) { bs[j--].hidden = true; el.classList.add('more-r'); }
}

/* ---------- 镜头 ---------- */
function setCam(x, y, k, anim) {
  S.cam = { x, y, k };
  world.classList.toggle('anim', !!anim && !reduce.matches);
  world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
  stage.style.setProperty('--gx', x + 'px'); stage.style.setProperty('--gy', y + 'px'); stage.style.setProperty('--gk', k);
  tb.style.setProperty('--ik', 1 / k); drawSides();
}
function drawSides() {                                // 窗口窄、整串放不下时：左右各有哪个节点整个在画面外，工具栏上给个按钮，点了就到
  const W = stage.clientWidth, k = S.cam.k, at = n => n.x * k + S.cam.x, w = n => wOf(n) * k, go = (n, t) => (n ? `<button type="button" class="tool" data-side="${n.id}" title="在画面外，点了过去">${t(titleOf(n).replace('翻前范围', '翻前'))}</button>` : '');
  const ns = W && S.mode === 'graph' ? S.g.nodes.filter(n => n.type !== 'report').sort((a, b) => a.x - b.x) : [];
  repaint($('#sides'), go(ns.filter(n => at(n) + w(n) < 12).pop(), t => '‹ ' + t) + go(ns.find(n => at(n) > W - 12), t => t + ' ›'), ['side']);
}
function bounds(ids, base) {                          // base：点开的“更多”不算在高度里
  const ns = (ids ? ids.map(N) : S.g.nodes).filter(Boolean); if (!ns.length) return null;
  const x0 = Math.min(...ns.map(n => n.x)), y0 = Math.min(...ns.map(n => n.y)), x1 = Math.max(...ns.map(n => n.x + wOf(n))), y1 = Math.max(...ns.map(n => n.y + (S.h[n.id] || 160) - (base && S.hm[n.id] || 0)));
  return { x0, y0, x1, y1 };
}
/* 打开时的画面：100%。整串都放得下就居中；放不下时从左边哪一列开始露：现在这个报告和它接着的节点一定在，前面的节点能多露几个就多露几个，露不全的整个留在画面外，不从中间切开。只在打开时用（窗口变了、还没动过画面时再用一次） */
function home(anim) {
  const W = stage.clientWidth, id = repId(); if (!W || !stage.clientHeight) return; S.cam.k = 1;
  const b = bounds(), all = b && b.x1 - b.x0 <= W - EDGE * 2;
  if (b && (all || !id)) setCam(Math.round(all ? (W - b.x1 - b.x0) / 2 : W - EDGE - b.x1), LOWT - b.y0, 1, anim);
  if (id && !(all && within(boxOn(id)))) { const c = aim(id, all); setCam(c.x, c.y, 1, anim); if (!all) nearPlus(id, W, anim); } S.fitted = true; S.camTouched = false; drawToolbox();
}
/* 窗口窄（嵌在网页里、旁边开着面板）：正在看的那条街前面的加号会落在画面外，就点不到了。缩一点（最多到 80%），从前一条街开始露；还放不下就让报告右边出去一点 */
function nearPlus(id, W, anim) {
  const v = viewOut(id), l = v && G.inLink(S.g, v.id, 'opp'); if (!l || W < 700) return; let a = N(l.from), hops = 0; while (a && a.type === 'lock' && hops++ < 9) { const u = G.inLink(S.g, a.id, 'opp'); a = u && N(u.from); } if (!a || a.x * S.cam.k + S.cam.x >= EDGE - 1) return;
  const x1 = N(id).x + wOf(N(id)), k = clamp(Math.floor((W - EDGE * 2) / (x1 - a.x) * 100) / 100, 0.8, 1), y0 = Math.min(a.y, N(v.id).y, N(id).y); setCam(Math.round(EDGE - a.x * k), Math.round(LOWT - y0 * k), k, anim);
}
/* 报告在节点下面、两个一起放不下：节点顶着上边，报告露出多少算多少 */
function aim(id, all) {
  const v = viewOut(id), a = bounds([id]), W = stage.clientWidth, room = stage.clientHeight - LOWT - LOWB, fits = (x0, x1) => x1 - x0 <= W - EDGE * 2;
  const pair = v && bounds([v.id, id]), near = pair && fits(pair.x0, pair.x1) && a.y0 - pair.y0 <= room - 200, b = near ? pair : a, lo = near ? Math.min(N(id).y, N(v.id).y) : N(id).y, y = Math.round(LOWT - lo);
  if (all) return { x: S.cam.x, y }; const cut = x => S.g.nodes.some(n => n.x < x && n.x + wOf(n) > x - EDGE);      // 左边缘落在 x 前面一点：有没有节点被切开
  const at = [...new Set(S.g.nodes.map(n => n.x))].filter(x => x <= b.x0 && fits(x, b.x1) && !cut(x)).sort((p, q) => p - q), x0 = at.length ? at[0] : b.x0;
  const prev = Math.max(-Infinity, ...S.g.nodes.filter(n => n.x < x0).map(n => n.x + wOf(n))), rest = Math.max(0, W - EDGE * 2 - (b.x1 - x0));      // 右边还有富余：往中间挪一点，前一个节点仍在画面外
  return { x: Math.round(EDGE - x0 + Math.min(rest / 2, Math.max(0, x0 - prev - EDGE - 12))), y };
}
function fit(anim, all) {                              // all：全部显示，缩到整张图都在画面里；不然就是打开时的画面
  if (!all) return home(anim); const b = bounds(), W = stage.clientWidth, H = stage.clientHeight; if (!b || !W || !H) return;
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, k = clamp(Math.min((W - PADX * 2) / bw, (H - LOWT - LOWB) / bh), 0.2, 1);
  setCam(Math.round((W - bw * k) / 2 - b.x0 * k), Math.round(LOWT - b.y0 * k), k, anim); S.fitted = S.camTouched = true; drawToolbox();
}
/* ---------- 画面什么时候自己动 ----------
   只有 show() 一处，别处都调它。从不改缩放；只在两种时候平移：刚点过的节点标题栏出了画面，或者新出来的东西标题栏不在画面里。
   挪最少的距离：把要看见的东西按要紧的先后排好，每一样给镜头划一段能待的范围，后面的只能在前面的范围里再缩；最后镜头挪到这段范围里离现在最近的地方。
   id 刚点过的节点；fresh 新出来的节点。o.full：整个露出来才算看得见（跳到一个节点、要在它上面改东西）；o.add：还有哪几块要看得见；o.order：自己排先后 */
const NAMEW = 260;                                     // 报告很宽，标题栏左边这一段看得见就算看得见
const boxOn = id => { const n = N(id); return n && { x0: n.x, y0: n.y, x1: n.x + wOf(n), y1: n.y + (S.h[id] || 160) }; }, headOn = id => { const b = boxOn(id); return b && Object.assign(b, { x1: Math.min(b.x1, b.x0 + NAMEW), y1: b.y0 + HH }); };
const boxIn = (id, el) => { const n = N(id), a = els[id].getBoundingClientRect(), b = el.getBoundingClientRect(), k = S.cam.k, x = n.x + (b.left - a.left) / k, y = n.y + (b.top - a.top) / k; return { x0: x, y0: y, x1: x + b.width / k, y1: y + b.height / k }; };      // 节点里的一块，换成画布上的位置
const onScreen = b => { const { x, y, k } = S.cam; return { x0: b.x0 * k + x, y0: b.y0 * k + y, x1: b.x1 * k + x, y1: b.y1 * k + y }; };
const within = b => { const q = onScreen(b); return q.x0 >= -1 && q.x1 <= stage.clientWidth + 1 && q.y0 >= 31 && q.y1 <= stage.clientHeight + 1; };      // 整个在画面里（上面 32 是工具栏）
const outside = b => { const q = onScreen(b), part = (a, z, lo, hi) => Math.min(z, hi) - Math.max(a, lo) < Math.min((z - a) / 2, 200); return part(q.x0, q.x1, 0, stage.clientWidth) || part(q.y0, q.y1, 32, stage.clientHeight); };
function show(id, fresh, o) {
  if (S.mode !== 'graph' || !S.fitted) return; o = o || {}; const has = i => i && N(i), me = has(id) ? id : null, nu = (fresh || []).filter(has), add = o.add || [];
  const order = (o.order || [me && headOn(me), ...nu.map(headOn), ...nu.map(boxOn), ...add, o.full && me && boxOn(me)]).filter(Boolean);
  if (!(o.full || o.order ? order.some(b => !within(b)) : me && !within(headOn(me)) || nu.some(i => !within(headOn(i))) || add.some(outside))) return;
  const k = S.cam.k, best = (now, a, z, lo, hi) => {
    let p = -Infinity, q = Infinity;
    order.forEach(b => { const u = lo - b[a] * k, v = Math.max(hi - b[z] * k, -Infinity), y = u > v ? u : v, m = Math.max(p, u), n = Math.min(q, y); if (m <= n) { p = m; q = n; } else if (u > q) p = q; else q = p; });      // 比画面还大的：顶着左上角放
    return Math.round(clamp(now, p, q));
  }, x = best(S.cam.x, 'x0', 'x1', EDGE, stage.clientWidth - EDGE), y = best(S.cam.y, 'y0', 'y1', LOWT, stage.clientHeight - LOWB);
  if (x === Math.round(S.cam.x) && y === Math.round(S.cam.y)) return; setCam(x, y, k, true); S.camTouched = true; drawToolbox();
}
function lost() {                                     // 收掉、删除、撤销以后，画面里一个节点都不剩：把现在这个报告接着的节点（没有就是第一个节点）放回来
  if (S.mode !== 'graph' || S.g.nodes.some(n => !outside(boxOn(n.id)))) return; const v = viewOut(), id = v ? v.id : (S.g.nodes[0] || {}).id; if (id) show(id, [repId()]);
}
/* 画面正滑着的时候，屏幕上量到的还是半路的位置：还差多少滑到。弹出的编辑框按滑到以后的位置放 */
function lag() { const a = world.getBoundingClientRect(), b = stage.getBoundingClientRect(); return { x: S.cam.x + b.left - a.left, y: S.cam.y + b.top - a.top }; }
const rectOf = el => { const r = el.getBoundingClientRect(), d = world.contains(el) ? lag() : { x: 0, y: 0 }; return { left: r.left + d.x, right: r.right + d.x, top: r.top + d.y, bottom: r.bottom + d.y, width: r.width, height: r.height }; };
/* ---------- 新节点放哪 ----------
   都落在现在的画面里，画面不用挪，别的节点也不动。实在没有空处就压在别的节点上面（新的选中着，画在最上面）。
   hits：这几个框放在这里会不会碰到别的节点（m 留多宽）；keepIn：挪最少的距离，让标题栏整个在画面里 */
const boxesBut = ids => S.g.nodes.filter(n => !ids.includes(n.id)).map(n => boxOn(n.id)), hits = (b, rest, m) => rest.some(o => b.x0 < o.x1 + m && b.x1 > o.x0 - m && b.y0 < o.y1 + m && b.y1 > o.y0 - m);
function keepIn(ids) {
  const hs = ids.map(headOn), k = S.cam.k, q = onScreen({ x0: Math.min(...hs.map(b => b.x0)), y0: Math.min(...hs.map(b => b.y0)), x1: Math.max(...hs.map(b => b.x1)), y1: Math.max(...hs.map(b => b.y1)) }), W = stage.clientWidth - EDGE, H = stage.clientHeight - LOWB;
  const by = (a, z, lo, hi) => (a < lo || z - a > hi - lo ? lo - a : z > hi ? hi - z : 0), dx = by(q.x0, q.x1, EDGE, W), dy = by(q.y0, q.y1, LOWT, H); if (dx || dy) ids.forEach(id => { N(id).x = Math.round(N(id).x + dx / k); N(id).y = Math.round(N(id).y + dy / k); });
}
function midSpot(id) {                                // “加节点”按钮加的：选中的节点右边；不行就从左上往右下找第一处空位；再没有就放画面中间
  const n = N(id), k = S.cam.k, w = wOf(n), h = S.h[id] || 190, W = stage.clientWidth, H = stage.clientHeight, rest = boxesBut([id]), put = p => { n.x = Math.round(p.x); n.y = Math.round(p.y); }; if (!rest.length) { put(toWorld0(40, 72)); return; }
  const at = p => ({ x0: p.x, y0: p.y, x1: p.x + w, y1: p.y + h }), a = [...S.sel].map(N).filter(o => o && o !== n).sort((p, q) => q.x + wOf(q) - p.x - wOf(p))[0];
  if (a) { const x = a.x + wOf(a), p = { x: Math.max(x + 16, Math.min(x + G.GAPX, toWorld0(W - EDGE, 0).x - Math.min(w, NAMEW))), y: a.y }, b = at(p); if (within({ x0: b.x0, y0: b.y0, x1: Math.min(b.x1, b.x0 + NAMEW), y1: b.y0 + HH }) && !hits(b, rest, 14)) { put(p); return; } }      // 右边只差一点：间距收窄到 16
  for (let y = LOWT; y <= H - LOWB - h * k; y += 6) for (let x = EDGE; x <= W - EDGE - w * k; x += 6) { const p = toWorld0(x, y); if (!hits(at(p), rest, 14)) { put(p); return; } }
  put(toWorld0(W / 2 - w * k / 2, (H + 32) / 2 - h * k / 2)); while (rest.some(o => Math.abs(o.x0 - n.x) < 8 && Math.abs(o.y0 - n.y) < 8)) { n.x += 28; n.y += 28; } keepIn([id]);      // 连着加：不正好叠在上一个上
}
/* 双击空白、粘贴、从口拖出来的：离鼠标最近的空处，只收标题栏整个在画面里、离鼠标不超过 240px 的；没有就放在鼠标那里，压着别的节点也行。几个一起放时相对位置不变 */
const REACH = 240;
function nearSpot(ids) {
  const k = S.cam.k, me = ids.map(boxOn), hs = ids.map(headOn), rest = boxesBut(ids), move = (b, x, y) => ({ x0: b.x0 + x, y0: b.y0 + y, x1: b.x1 + x, y1: b.y1 + y }), far = REACH / k;
  const good = (x, y) => hs.every(b => within(move(b, x, y))) && !me.some(b => hits(move(b, x, y), rest, 14)); if (good(0, 0)) return;
  const X = [], Y = [], add = (o, v) => { if (Math.abs(v) <= far) o.push(v); }; for (let d = 0; d <= far; d += 10) { X.push(d, -d); Y.push(d, -d); } rest.forEach(r => me.forEach(b => { add(X, r.x0 - 14 - b.x1); add(X, r.x1 + 14 - b.x0); add(Y, r.y0 - 14 - b.y1); add(Y, r.y1 + 14 - b.y0); }));      // 除了每 10 一格，还试正好贴着别的节点放
  { const v0 = toWorld0(EDGE, LOWT), v1 = toWorld0(stage.clientWidth - EDGE, stage.clientHeight - LOWB); hs.forEach(b => { add(X, v0.x - b.x0); add(X, v1.x - b.x1); add(Y, v0.y - b.y0); add(Y, v1.y - b.y1); }); }      // 还有正好贴着画面的边
  let best = null, bd = far + 1e-6; X.forEach(x => { if (Math.abs(x) >= bd) return; Y.forEach(y => { const d = Math.hypot(x, y); if (d < bd && good(x, y)) { best = [x, y]; bd = d; } }); });
  if (best) ids.forEach(id => { N(id).x = Math.round(N(id).x + best[0]); N(id).y = Math.round(N(id).y + best[1]); }); else keepIn(ids);
}
/* 自己摆过的图里从清单加“Hero 手牌”：最后一条街下面最近的空处，先在画面里找。图里没有街返回 false */
function handUnder(id) {
  const n = N(id), at = G.handSpot(S.g); if (!at) return false; const w = wOf(n), h = S.h[id] || 110, rest = boxesBut([id]), x = at.x, y = at.y + (S.h[at.id] || 160) + 24, X = [x, ...rest.flatMap(o => [o.x0 - 14 - w, o.x1 + 14])], Y = [y, ...rest.map(o => o.y1 + 24)].filter(v => v >= y);
  const all = X.flatMap(a => Y.map(b => ({ x: a, y: b, d: Math.hypot(a - x, b - y) }))).filter(p => !hits({ x0: p.x, y0: p.y, x1: p.x + w, y1: p.y + h }, rest, 13)).sort((p, q) => p.d - q.d), p = all.find(q => within({ x0: q.x, y0: q.y, x1: q.x + w, y1: q.y + h })) || all.find(q => q.x === x); n.x = Math.round(p.x); n.y = Math.round(p.y); return true;
}
const toWorld0 = (x, y) => ({ x: (x - S.cam.x) / S.cam.k, y: (y - S.cam.y) / S.cam.k });
const toWorld = (cx, cy) => { const r = stage.getBoundingClientRect(); return { x: (cx - r.left - S.cam.x) / S.cam.k, y: (cy - r.top - S.cam.y) / S.cam.k }; };
function zoomAt(cx, cy, k) {
  const r = stage.getBoundingClientRect(), px = cx - r.left, py = cy - r.top; k = clamp(k, 0.2, 1.6);
  setCam(px - (px - S.cam.x) * (k / S.cam.k), py - (py - S.cam.y) * (k / S.cam.k), k, false); S.camTouched = true; drawToolbox();
}
function panBy(dx, dy) { setCam(S.cam.x - dx, S.cam.y - dy, S.cam.k, false); S.camTouched = true; drawToolbox(); }

/* ---------- 改图之后：重新算一遍、存一步 ---------- */
const judge = () => { S.ev = G.evaluate(S.g, K.solve); S.g.nodes.forEach(n => { if (E(n.id).st !== 'ok') K.forget(n.id); }); };      // 每个节点接得对不对、算不算得了；翻牌、转牌在这里就算完了
const rivers = () => reps().map(r => viewId(r.id)).filter(id => id && N(id).type === 'river');      // 开着报告的河牌
const mainRiver = () => { const o = rivers(), v = viewId(); return o.includes(v) ? v : o[0] || null; };      // 换多档同一时间只算一处：跟现在这个报告；它看的不是河牌就跟第一个河牌报告
function solve(wait) {                                // 开着报告的河牌：去算节点上那一张。wait：小三角、左右键这类会连着按的
  if (!S.ready) return; K.follow(rivers(), wait || S.stepping, R.compareFor); K.sweep(sweepSpec()); K.routes(routeSpec());
}
/* 换多档现在要算什么。只在报告看着它管的那张河牌时算。返回 null 是不用算；swView() 是报告要的那一份，多带几个名字 */
function sweepOf() {
  const w = S.g.sweep, n = w && N(w.id), id = mainRiver(), r = id && N(id); if (!n || !r || r.type !== 'river' || E(id).st !== 'ok' || !(n === r || G.upstream(S.g, id).has(n.id))) return null;
  const no = r.p.lead != null ? ['领打 · 无结果', 'BB 领打时没有“面对下注”这一步，换多档没有结果'] : r.p.opp === 'x' && w.row !== 'opp' ? ['过牌 · 无结果', `${hisPos(r)} 过牌时没有要跟的下注，换多档没有结果`] : w.row === 'how' && !lockShown(n).length ? ['未选牌型', '节点锁定没选牌型，换多档没有结果'] : ['', ''];
  return { w, n, r, msg: no[0], tip: no[1] };      // msg 是状态标签，tip 是原因，放在悬停里
}
function sweepSpec() {
  const q = sweepOf(); if (!q || q.msg) return null; const { w, n, r } = q, h = G.clone(S.g); delete h.sweep; const hn = G.node(h, n.id);
  const items = w.row === 'how' ? G.lockItems(n.p) : null, vals = w.row === 'how' ? G.sweepVals(w) : w.row === 'card' ? swCards(n) : swSizes(n);
  const at = v => { if (items) { hn.p.rows = items.map(x => ({ cls: x.cls, hands: x.hands, to: v / 100 })); hn.off = false; } else hn.p[w.row] = v; return G.clone(G.settingsOf(h, r.id)); };
  return { key: JSON.stringify([w, r.id, vals, at(vals[0])]), vals, at, num: !!items };
}
const swCaps = new Map();
function swCap(n, v) {                                // 锁到 v% 时有没有哪一项到不了：到不了就返回实际最多几成
  const p = { act: n.p.act, spill: n.p.spill, rows: G.lockItems(n.p).map(x => ({ cls: x.cls, hands: x.hands, to: v / 100 })) }, d = G.lockStreet(S.g, n.id), k = JSON.stringify([p, d && G.settingsOf(S.g, d.id), G.locksBefore(S.g, n.id).map(q => q.p)]); if (swCaps.has(k)) return swCaps.get(k);
  const i = K.lockInfo(S.g, n.id, p, true); if (!i || !i.rows) return null; const s = i.rows.filter(x => x.short && x.n > 0), c = s.length ? Math.min(...s.map(x => G.pctOf(x.got))) : null; if (swCaps.size > 400) swCaps.clear(); swCaps.set(k, c); return c;
}
function swView(rid) {
  const w = S.g.sweep, id = viewId(rid); if (!w || !N(w.id)) return null; if (id && ['flop', 'turn'].includes(N(id).type)) return { msg: '见河牌', tip: '换多档的结果在河牌报告里' };
  if (id !== mainRiver()) return N(id) && N(id).type === 'river' ? { msg: '见另一路', tip: '换多档的结果在另一个河牌报告里，点一下这个报告就换过来' } : null;
  const q = sweepOf(); if (!q || q.msg) return q && { msg: q.msg, tip: q.tip }; const { n, r } = q, his = hisPos(r), o = { row: w.row, his, vals: w.row === 'card' ? swCards(n) : null };
  if (w.row !== 'how') return Object.assign(o, { now: n.p[w.row] });
  const st = E(n.id).street;
  return Object.assign(o, swWas(n), { from: w.from, to: w.to, step: w.step, name: `${his} ${st && st !== 'river' ? G.STREET[st] + ' ' : ''}${lockWho(n)} ${lockAct(n)}`, cap: v => swCap(n, v) });
}
/* 锁的这些牌没锁时几成（几项一起是平均）。swBy：换多档开在锁定上，而且这个锁定管着这个报告正在看的河牌，才返回 */
function swWas(n) { const L = lockRowsNow(n), t = L.reduce((a, x) => a + (x.x ? x.x.n : 0), 0), ok = L.length && L.every(x => x.x && x.x.was != null) && t > 0; return { now: ok ? L.reduce((a, x) => a + x.x.n * x.x.was, 0) / t * 100 : null, multi: L.length > 1 }; }
function swBy(rid) { const w = S.g.sweep, n = w && w.row === 'how' && N(w.id), id = viewId(rid), r = id && N(id); return n && r && r.type === 'river' && r.p.lead == null && r.p.opp !== 'x' && lockShown(n).length && G.upstream(S.g, id).has(n.id) ? swWas(n) : null; }
/* 跟注盈亏平衡（报告里那一句）：河牌面对下注、没开换多档时，对手空气 / A高 的频率从 0 换到现在的 2.5 倍左右，十几档。还没算稳返回 { q: null } */
function flipView(rid) {
  const id = viewId(rid), v = viewStep(rid), n = id && N(id); if (S.g.sweep || !v || v.at !== 'you2' || n.type !== 'river' || E(id).st !== 'ok') return null;
  const j = K.job(id), a = j && j.at(n.p.card); if (!a || a.err || !a.me || a.me.s === 'x' || a.me.ev == null || !(a.rows[8].w > 0)) return null; if (K.running(id) || K.busy(id)) return { q: null };
  const s = G.settingsOf(S.g, id), st = s.streets[s.streets.length - 1], old = st.locks.filter(l => G.lockItems(l).some(r => r.cls[0] === G.AIR) && (l.act == null || G.sameBet(l.act, st.opp))).pop();
  const to = clamp(Math.ceil(Math.max(a.rows[8].act[a.act], a.rowsPre[8].act[a.act]) * 250), 12, 100), vals = G.sweepVals({ from: 0, to, step: Math.max(1, Math.ceil(to / 12)) });
  return { q: K.flip(id, { key: JSON.stringify([s, vals]), vals, at: x => { const t = G.clone(s); t.streets[t.streets.length - 1].locks.push({ id: '~fl', act: st.opp, rows: [{ cls: [G.AIR], hands: [], to: x / 100 }], spill: old && old.spill === 'check' ? 'check' : 'prop' }); return t; } }) };
}
function setSweep(id, w) {                            // 开、改、关：一步撤销。开了这处，别处的自动没了（整张图只存一处）
  const n = N(id), a = JSON.stringify(S.g.sweep || null); if (JSON.stringify(w || null) === a) return false;
  if (w) { S.g.sweep = w; if (n.type === 'lock') n.off = false; } else delete S.g.sweep; changed(id); return true;
}
const swept = () => { const w = S.g.sweep; if (w && !N(w.id)) delete S.g.sweep; };      // 那个节点删掉了：跟着没了
function paintState() { renderNodes(); drawToolbox(); drawChain(); tick(); }      // 河牌开始算、算完了：节点和最大化时上面那条上的小记号
K.hook.card = c => R.onCard(c);
K.hook.sweep = () => { if (S.swRaf) return; S.swRaf = setTimeout(() => { S.swRaf = 0; paintSweep(); R.drawSweep(); }, 60); };
function paintSweep() {                               // 标题上的“7/13”：只换字。算完、停下时按钮要变，重画
  const w = S.g.sweep, el = w && els[w.id], q = K.swept(); if (!el || !q) return; if (q.done || q.stopped !== !!$('[data-act="swgo"]', el)) { renderNodes(); return; } const p = $('.swp', el), t = swProg(N(w.id)); if (p && p.textContent !== t) { p.textContent = t; el._html = null; }
}
/* 分了几路、报告看着其中一张河牌时，别的几路也在后台各算一遍，报告里列在一起 */
const routeIds = rid => { const v = viewOut(rid), n = v && N(v.id); if (!n || n.type !== 'river' || v.t !== 'res') return []; const o = S.g.nodes.filter(x => x.type === 'river' && E(x.id).st === 'ok').map(x => x.id); return o.length > 1 && o.includes(n.id) ? o : []; };
function routeSpec() { const on = rivers(), r = reps().find(x => routeIds(x.id).length), ids = r ? routeIds(r.id).filter(id => !on.includes(id)) : []; if (!ids.length) return null; const s = ids.map(id => G.clone(G.settingsOf(S.g, id))); return { key: JSON.stringify([ids, s]), vals: ids, at: id => G.clone(s[ids.indexOf(id)]) }; }
function routeBits(id) {                              // 这一路从翻前到河牌的设置，一项一个短标签
  const o = {}, n = N(id), up = [...G.upstream(S.g, id)].map(N), his = hisPos(n); [up.find(x => x.type === 'pre'), ...['flop', 'turn'].map(t => up.find(x => x.type === t)), n].filter(Boolean).forEach(x => {
    const p = x.p, t = x.type, st = t === 'river' ? '' : TYPES[t].name + ' '; if (t === 'pre') { o.pos = `对手 ${his}`; o.r = [['you', 'Hero'], ['opp', '对手']].filter(([k]) => !G.rangeSame(p[k])).map(([k, w]) => `${w} 范围改`).join(' · ') || '原范围'; o.rk = JSON.stringify([p.you, p.opp]); return; }
    if (p.card) o[t + 'c'] = `${TYPES[t].name} ${R.cardText(p.card)}`; o[t + 'b'] = p.lead != null ? `${st}BB ${G.show(G.betName(p.lead))}` : `${st}${his} ${G.show(G.betOf(x))}`;
    const ks = locksOn(x).filter(k => !k.off).reverse(); o[t + 'l'] = ks.length ? '锁定 ' + ks.map(k => `${st}${lockWho(k)} ${G.sameBet(k.p.act == null ? p.opp : k.p.act, p.opp) ? '' : lockAct(k) + ' '}${swOn(k) ? '多档' : lockVals(k).freq}`).join('、') : '未锁定';
  }); return o;
}
function routes(rid) {
  const ids = routeIds(rid); if (!ids.length) return null; const b = ids.map(routeBits), ks = [...new Set(b.flatMap(o => Object.keys(o)))].filter(k => new Set(b.map(o => o[k])).size > 1), show = ks.filter(k => k !== 'rk').concat(ks.includes('rk') && !ks.includes('r') ? ['r'] : []);
  return ids.map((id, i) => ({ id, name: titleOf(N(id)), hero: G.settingsOf(S.g, id).hero, diff: show.map(k => b[i][k]).filter(Boolean).join(' · ') || '无差异', bits: show.map(k => b[i][k]).filter(Boolean) }));
}
K.hook.routes = () => { if (S.rtT) return; S.rtT = setTimeout(() => { S.rtT = 0; R.render(); }, 60); };      // 一档算好了：只重画报告里那一块
K.hook.done = () => { paintState(); R.render(); if (S.pop && lockPop()) drawPop(); };
K.hook.lock = id => { paintState(); fixHalf(id); if (S.pop && S.pop.id === id) drawPop(); if (S.g.sweep) R.drawSweep(); };      // 锁定编辑框等的那张河牌算好了
function refresh(o) {
  o = o || {}; swept(); const one = o.fit !== false && !S.drag && S.sel.size === 1 && [...S.sel][0], had = one && N(one) && within(headOn(one));      // 刚点过的那个节点，标题栏现在看得见
  judge();
  [...S.sel].forEach(id => { if (!N(id)) S.sel.delete(id); });
  if (S.link && !linkOfKey(S.link)) S.link = null;
  solve();
  const h0 = Object.assign({}, S.h);
  S.hold = true; try { renderNodes(); R.render(); sized(); } finally { S.hold = false; }      // 先画一遍，量出每个节点（报告画完才知道）多高
  const auto = !S.manual && o.layout !== false;
  const y0 = one && N(one) && N(one).y; if (auto) arrange(); else if (o.place) { G.placeReps(S.g, S.h, Ws(), o.place); pushDown(h0); }
  else if (o.commit !== false && pushDown(h0)) renderNodes();      // 撤销、重做、方向键挪节点（commit 为 false）：位置照存下来的，不再推
  if (o.commit !== false) hist.commit(S.g); if (S.ready && window.KEEP) KEEP.touch();      // 存一份在浏览器里，刷新不丢
  renderChain(); if (S.pop) drawPop();                // 格子开着时改了设置：格子跟着重画
  if (!S.fitted) { if (auto && o.fit !== false && S.mode === 'graph') fit(false); } else if (had && N(one) && (auto || N(one).y === y0)) show(one);      // 重新摆过以后把它挪出了画面：跟过去。被上面长高的节点推下去的不追
}
function pushDown(h0) {                               // 没有重新摆的时候：谁的底边比原来低了（自己变高，或者刚被推下去），原来在它下面、左右有交叠的节点离它不够 16，就往下推。按原来的位置从上到下走一遍，一层层传下去
  const y0 = {}, b0 = {}; let any = false;
  S.g.nodes.forEach(n => { y0[n.id] = n.y; b0[n.id] = n.y + (h0[n.id] || 0); });
  S.g.nodes.slice().sort((a, b) => y0[a.id] - y0[b.id]).forEach(a => {
    if (!h0[a.id] || !S.h[a.id]) return;              // 刚加进来的、量不到高度的不算
    const bot = a.y + S.h[a.id]; if (bot <= b0[a.id]) return;
    S.g.nodes.forEach(b => {
      if (b === a || y0[b.id] < b0[a.id] - 1) return; // 只管原来就在它底边以下的
      if (!(b.x < a.x + wOf(a) + 8 && b.x + wOf(b) > a.x - 8)) return;
      const need = bot + 16 - b.y; if (need > 0) { b.y += need; any = true; }
    });
  });
  return any;
}
function flushNudge() { if (S.nudgeT) { clearTimeout(S.nudgeT); S.nudgeT = 0; hist.commit(S.g); syncBar(); } }   // 方向键挪节点：连着按的并成一步撤销

/* ---------- 动作 ---------- */
function say(text, bad, stay, why) {                  // 画布左下角的状态标签，过一会儿自己消失。stay：一直留到下一句；why：原因，放在悬停里
  clearTimeout(S.hintT); hint.textContent = text; hint.classList.toggle('msg', !!text); hint.classList.toggle('bad', !!bad); if (text && why) hint.title = why; else hint.removeAttribute('title');
  if (text && !stay) S.hintT = setTimeout(() => say(''), 3600);
}
const BACK = `${MOD}Z 撤销`, noLoad = k => `${k} 数据读取失败`;
/* graph.js 给的原因是一句话：节点上只写状态标签，原话进悬停 */
function tagOf(n) {
  const e = E(n.id), st = e.st, w = WHY[disp(n.id)] || e.why || ''; if (!w || w === WHY.run) return w; if (e.over) return `${e.over}已弃`;
  if (n.type === 'hand') return '未接报告'; if (n.type === 'report') return '未接线';
  if (n.type === 'lock') return st === 'idle' ? '未接线' : st === 'moot' ? (/还没选牌/.test(w) ? '未选牌型' : '无效果') : /这种牌局/.test(w) ? '不可求解' : '下游未解';
  const c = /^(\S+) (在 Hero 手牌里|已在)/.exec(w); if (c) return `牌冲突 ${c[1]}`; const m = /^少了(.+?)，/.exec(w); if (m) return m[1].includes('和') ? '缺范围' : `缺 ${m[1]}`;
  return /要接在|同一个|没接对/.test(w) ? '接线错误' : /还算不了/.test(w) ? '上游未解' : /[，。；]/.test(w) || w.length > 10 ? '无法求解' : w;
}
function select(ids, add) {
  if (!add) S.sel.clear();
  (ids || []).forEach(id => { if (add && S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); });
  S.link = null; renderChain();
}
function setP(id, patch) {                            // 改一个节点的设置，存一步
  const n = N(id); if (!n || Object.keys(patch).every(k => JSON.stringify(n.p[k]) === JSON.stringify(patch[k]))) return false;
  Object.assign(n.p, patch); if (n.type === 'lock') n.off = false;         // 动了“先不算”的锁定：就是要用它
  changed(id); return true;
}
function changed(id) {
  refresh();
}
/* Hero 那几行选了什么。改了领打或应对，报告回到这条街默认的那一步（Hero 要决定的那步），和设置算同一步撤销 */
function setLine(id, patch) {
  const had = reps().filter(x => x.p.step && x.p.step.split('.')[0] === id).map(x => [x.p, x.p.step]); had.forEach(([p]) => { delete p.step; });
  if (setP(id, patch)) return true; had.forEach(([p, s]) => { p.step = s; }); return false;
}
function setStep(id, row) {                           // 点节点里的一行：它的报告看那一步，没有报告就开一个
  const n = N(id); if (n.type === 'pre') return openRep(id, row === 'pre1' ? 'opp' : 'you');
  const L = K.line(n); if (!L.steps.includes(row)) return; openRep(id, 'res', n.type === 'river' && row === L.def ? undefined : id + '.' + row);
}
const setBet = (id, v) => setP(id, { opp: v }), setCard = (id, c) => (G.takenCards(S.g, id).has(c) ? false : setP(id, { card: c }));
function stepRowBy(n, row, d) {                 // 小三角、左右键：这一行换上一个、下一个。会连着按，河牌等停下来再开算
  S.stepping = true; try { stepRow1(n, row, d); } finally { S.stepping = false; }
}
function stepRow1(n, row, d) {
  if (row === 'opp') { const v = G.stepBet(n, d); if (v != null) setBet(n.id, v); }
  else if (row === 'card') { const c = stepCard(n, d); if (c) setCard(n.id, c); }
}
/* 换他的位置：先把那个位置的数据读进来，读好了再换，算一步。读的时候又点了别的、撤销了，就不换了 */
function dropPos() { S.posWant = null; if (S.posRead) { S.posRead = false; say(''); } }      // 正在读的位置不要了：左下角那句“正在读…”一起收掉
function setPos(id, k) {
  dropPos(); S.posErr = ''; const n = N(id), me = S.posWant = {}; if (!n || k === G.posOf(n.p)) return Promise.resolve(false);
  if (K.has(k)) return Promise.resolve(setP(id, G.posPatch(k)));
  say(`读取 ${k} 数据…`, false, true); S.posRead = true;
  return K.load(k).then(() => { if (S.posWant !== me) return false; dropPos(); if (!N(id)) return false; return setP(id, G.posPatch(k)); }, e => { if (S.posWant === me) { dropPos(); S.posErr = noLoad(k); say(S.posErr, true, true, e.message); } return false; });
}
const rowEl = (id, row) => els[id] && $(`[data-row="${row}"]`, els[id]);
const openRow = (n, row) => (row === 'spill' ? spillMenu(n) : openPop(n.id, row));
function spillMenu(n) {                               // 锁定节点“更多”里的“其余频率”：两种分法，和“锁定频率”框里的“其余频率”是同一个设置
  const now = n.p.spill === 'check', x = E(n.id).act === '过牌', put = v => setItems(n, G.lockItems(n.p), { spill: v });
  openMenu([{ id: 'prop', name: '按比例分', on: !now, run: () => put('prop') }, { id: 'check', name: '只调整过牌', on: now, off: x, run: () => put('check') }], { row: rowEl(n.id, 'spill').getBoundingClientRect(), back: { id: n.id, row: 'spill' } }, 'chk');
}

/* ---------- 直接填数（河牌“自己填…”）：回车确认，Esc 取消，点别处时填得对就算数 ---------- */
const EDIT = {
  opp: { lo: 10, hi: 300, get: n => (typeof n.p.opp === 'number' ? G.pctOf(n.p.opp) : 100), set: (id, v) => setBet(id, v / 100), over: id => setBet(id, 'allin') },
};
function startEdit(id, row) {
  closePop(); closeMenu(); const text = String(EDIT[row].get(N(id)));
  S.edit = { id, row, text, fresh: true }; S.sel = new Set([id]); renderChain();
}
function endEdit(save, keepFocus) {
  const e = S.edit; if (!e) return true;
  const r = EDIT[e.row], t = e.text.trim().replace(/[%％]$/, ''), v = /^\d+$/.test(t) ? +t : NaN, good = v >= r.lo && v <= r.hi;
  const over = v > r.hi && save && keepFocus && r.over;                        // 填得太大：回车就按全下算，说一声
  if (save && !good && keepFocus && !over) { const i = $('[data-edit]', els[e.id]); if (i) i.classList.add('bad'); say(`限 ${r.lo}–${r.hi}%`, true); return false; }
  S.edit = null; S.quiet = true;
  try { if (!(save && (over ? r.over(e.id) : good && r.set(e.id, v)))) renderChain(); } finally { S.quiet = false; }
  if (keepFocus) focusPick(e);
  const n = N(e.id), m = save && (good || over) && n && money(n); if (m && (over || allIn(m, n.p[e.row]))) say(`按全下 ${BB(m.stack)}`, false, false, over ? `最大 ${r.hi}%，${v}% 按全下算` : `${v}% 达到后手的 97%，按全下算`);
  return true;
}
const focusPick = b => { const el = b && (b.q ? $(b.q) : rowEl(b.id, b.row)), t = b && b.q ? el : el && ($('[data-pick]', el) || $('.on[data-bet]', el)); if (t) t.focus({ preventScroll: true }); };   // 清单、格子关掉以后，焦点回到打开它的那一行
const focusNodeEl = id => { if (!els[id]) return; S.quiet = true; try { els[id].focus({ preventScroll: true }); } finally { S.quiet = false; } };   // 用鼠标改完设置：焦点放在节点上，不留在按钮上
/* ---------- 开、收、换报告 ----------
   每个节点各有各的报告：眼睛、输出口、点节点里的一行都是开它自己的（toggleRep、openRep）。顶栏那排街名、快捷键 1~4、“前面几条街”里的街名换的是现在这个报告看哪一步（setView） */
function attach(r, id, t, step, o) {                  // 报告 r 接到 id 的 t 口、看 step 那一步。真的变了算一步撤销
  const l = G.inLink(S.g, r.id, 'res'), same = l && l.from === id && G.outOf(l) === t && (r.p.step || undefined) === step, moved = !l || l.from !== id; o = o || {};
  const other = S.rep !== r.id; S.rep = r.id;
  if (same) { if (other) solve(); renderNodes(); renderChain(); R.render(); }
  else { if (step) r.p.step = step; else delete r.p.step; G.connect(S.g, id, r.id, t); refresh({ fit: false, commit: o.commit, place: moved && r.id }); }
  if (o.by === r.id) show(r.id, [id]); else show(id, [r.id]);      // by：点的是报告里面（换它看哪一步），先保报告；不然先保点的那个节点
}
const newRep = (x, y, p) => { const r = G.addNode(S.g, 'report', x, y, p); G.linkHand(S.g, r.id); return r; };      // 新开的报告自动接上手牌节点
function openRep(id, t, step, commit) {
  t = t || 'res'; const n = N(id); if (!n || !TYPES[n.type].outs.includes(t)) return; attach(G.repOf(S.g, id, t) || G.repOf(S.g, id) || newRep(n.x + wOf(n) + G.GX, n.y), id, t, step, { commit });
}
function toggleRep(id) {                              // 眼睛：没有就在右边开一个，有就收掉
  const r = G.repOf(S.g, id, 'res'); if (!r) return openRep(id); shutRep(r.id); show(id);
}
function shutRep(rid) { G.removeNode(S.g, rid); refresh({ fit: false }); lost(); }
function setView(id, t, commit, step, rid) {
  t = t || 'res'; const n = N(id), c = N(repId(rid)); if (!n || !TYPES[n.type].outs.includes(t)) return; const own = viewOut(c && c.id), r = own && own.id === id ? c : G.repOf(S.g, id, t) || c; if (!r) return openRep(id, t, step, commit);
  attach(r, id, t, step, { commit, by: r.id });
}
function setRep(id) { if (repId() === id) { S.rep = id; return; } S.rep = id; solve(); renderNodes(); R.markIds(); syncBar(); }      // 点了另一个报告：它就是现在这个
function freeSpot(ids) {                              // 新放下的节点别压在已有节点上：压住了就整体往下挪
  const mine = new Set(ids), box = n => ({ x0: n.x, y0: n.y, x1: n.x + wOf(n), y1: n.y + (S.h[n.id] || { lock: 110, report: 600 }[n.type] || 190) });
  const hit = () => ids.some(id => { const a = box(N(id)); return S.g.nodes.some(o => { if (mine.has(o.id)) return false; const b = box(o); return a.x0 < b.x1 + 8 && a.x1 > b.x0 - 8 && a.y0 < b.y1 + 40 && a.y1 > b.y0 - 8; }); });   // 在别的节点正下方时留 40：选中后上面要浮出一排操作
  while (hit()) ids.forEach(id => { N(id).y += 20; });   // 自己这批不算，只往下挪，节点有限，一定停得下来
}
function shiftRight(fromX, dx, skip) {                // 把某条竖线右边的节点整体右移，给新插进来的让位
  S.g.nodes.forEach(n => { if (n.id !== skip && n.x >= fromX) n.x += dx; });
}
function settle(id) {                                // 自己摆过位置的图里，刚插到线上的节点：放进两头之间，位置不够就把后面的整体右移
  const n = N(id), t = TYPES[n.type].ins[0], up = G.inLink(S.g, id, t), dn = G.outLinks(S.g, id, t)[0]; if (!up || !dn) return;
  const a = N(up.from), b = N(dn.to), ax = a.x + wOf(a), need = wOf(n) + G.GAPX * 2, gap = b.x - ax;
  if (gap < need) shiftRight(b.x, need - gap, id);
  n.x = ax + G.GAPX; n.y = G.passes(a) ? a.y : (Math.abs(b.y - a.y) > 80 ? b.y : a.y) + 74;   // 线是斜着去另一排的（分出来的支路）：跟着去的那一排放
  freeSpot([id]);                                     // 还压着别的节点就往下挪
}
/* 锁定前频率的几倍，取整到 1%，最多 100% */
const partTip = (rows, f) => `按锁定前的原频率算，不是现在填的数${rows && rows.length === 1 && rows[0].was != null ? `：${G.pctOf(rows[0].was)}% → ${G.pctOf(partOf(rows[0].was, f))}%` : ''}`;
const partOf = (was, f) => Math.min(1, Math.round((was || 0) * f * 100) / 100), isPart = r => r.factor === 0.5 || r.factor === 1.5;
function setPart(n, f) {                              // ×50%、×150%：选中的每一项都改
  const items = G.lockItems(n.p).map(r => ({ cls: r.cls, hands: r.hands })), i = K.lockInfo(S.g, n.id, { act: n.p.act, rows: items.map(r => Object.assign({ factor: 1 }, r)) }, false, true); if (!(i && i.rows)) halves.add(n.id);
  if (!setItems(n, items.map((r, k) => Object.assign(r, i && i.rows ? { to: partOf(i.rows[k].was, f) } : { factor: f })))) renderChain();
}
/* 新加的锁定先填什么。从 lockAt 进来的（给了 cls，两个“锁定”入口都是）：先照原频率，结果不变，等他自己定数。红线上的加号、加节点清单、右键菜单加的也一样，锁的是空气和 A 高；这条街的这个动作已经有别的锁定锁了空气，就空着等他选，免得同一类乘两次。
   halves：×50% 这类要乘的，河牌那张还没算出来时原来几成还不知道，先记成倍数，算好了（K.hook.lock）换成数 */
const halves = new Set();
function freshLock(id, cls) {                         // cls：锁哪类牌，不给就是空气 / A高
  const n = N(id), d = G.lockStreet(S.g, id); if (!d) return; if (cls) { n.p.rows = [{ cls: [cls], hands: [], factor: 1 }]; G.norm(n); lockNow(n); return; }
  const C = G.AIR, act = k => (k.p.act == null ? d.p.opp : k.p.act);
  const had = S.g.nodes.some(k => k !== n && k.type === 'lock' && G.lockStreet(S.g, k.id) === d && G.sameBet(act(k), act(n)) && G.lockItems(k.p).some(r => r.cls[0] === C));
  n.p.rows = had ? [] : [{ cls: [C], hands: [], factor: 1 }]; G.norm(n); lockNow(n);      // 趁河牌还没重算，先记下原来几成
}
function fixHalf(id) {
  const n = N(id); if (!halves.has(id)) return; halves.delete(id); if (!n || !n.p.rows || !n.p.rows.some(isPart)) return;
  const at = JSON.stringify(S.g) === hist.stack[hist.i], i = K.lockInfo(S.g, id, null, false, true); if (!i || !i.rows) return;
  n.p.rows = n.p.rows.map((r, k) => (isPart(r) ? { cls: r.cls, hands: r.hands, to: partOf(i.rows[k].was, r.factor) } : r)); if (at) hist.stack[hist.i] = JSON.stringify(S.g); refresh({ commit: false, layout: false });
}
/* 网址里“少一半”的锁定（lock=r1）：和点小锁一样换成整数的百分比，两种打开方式是同一个数。前面的街先换，后面的“原来几成”跟着它 */
function halfLocks() {
  let any = false; ['flop', 'turn', 'river'].forEach(t => locksOn(N(t)).reverse().forEach(n => { if (n.p.rows || n.p.factor !== 0.5) return; any = true;
    n.p.rows = n.p.classes.map(c => ({ cls: [c], hands: [], factor: 0.5 })); G.norm(n); const i = K.lockInfo(S.g, n.id, null, false, true);
    if (i && i.rows) n.p.rows.forEach((r, k) => { delete r.factor; r.to = Math.round((i.rows[k].was || 0) * 50) / 100; }); else halves.add(n.id); judge(); }));
  if (any) refresh();
}
function addLockOn(link, p, cls) {                         // 在一根“对手的范围”线上插一个锁定。p：现成的设置（网址里带的），不给就照上面填
  if (!G.lockable(S.g, link)) { say('此处不可锁定', true, false, '节点锁定加在街节点前面的红线上'); return null; }
  const a = N(link.from), n = G.addNode(S.g, 'lock', a.x + wOf(a) + G.GAPX, a.y + 56, p);
  G.insertOn(S.g, n.id, link);
  if (S.manual) settle(n.id);
  if (!p) { judge(); freshLock(n.id, cls); }
  S.sel = new Set([n.id]); refresh({ fit: false }); if (!cls) show(null, [n.id]);      // cls：从 lockAt 来的，画面它自己管
  return n;
}
const locksFor = n => locksOn(n).filter(k => k.p.act == null || G.sameBet(k.p.act, n.p.opp));      // 锁的就是正在看的这个下注
const lockedCls = id => [...new Set(locksFor(N(id)).flatMap(k => G.lockItems(k.p)).filter(r => r.cls[0]).map(r => G.CLASSES.indexOf(r.cls[0])))];
/* 锁一步。两个入口（街节点那一行右边的“锁定”、报告里的“节点锁定…”）都走这里：这条街这个下注已经锁了这类牌就回到那个锁定，没有就加一个，先照原频率，什么数都不变；然后打开编辑框，光标停在频率上。
   画面：锁定节点整个、结论那一行、刚点过的节点标题栏、整个报告，按这个先后，都在画面里就不动 */
function lockAt(id, cls, by, any) {                    // any：没指定哪类牌（行上的按钮），这个下注锁的是别的牌也回到那个
  const n = N(id), at = r => r.cls[0] === cls, ks = locksFor(n); let k = ks.find(q => G.lockItems(q.p).some(at)) || (any && (ks.find(q => !q.off) || ks[0]));
  if (k) { S.sel = new Set([k.id]); S.link = null; renderChain(); } else k = addLockOn(G.inLink(S.g, id, 'opp') || {}, null, cls); if (!k) return;
  const cur = repId() && N(repId()), sees = x => viewId(x.id) === id, r = cur && (sees(cur) || (E(k.id).downs || []).includes(viewId())) ? cur : reps().find(sees), big = r && $('.r-big', els[r.id]), line = big && document.createRange(); if (big) line.selectNodeContents(big); const say = big && boxIn(r.id, line);
  show(by, [k.id], { order: [boxOn(k.id), say, headOn(by), r && boxOn(r.id)] });
  openPop(k.id, 'how'); const i = $(`[data-n="i${Math.max(0, G.lockItems(k.p).findIndex(at))}"]`, pop); if (i) { i.focus({ preventScroll: true }); i.select(); }
}
function lockFrom(cls, rid) {                         // 报告里“节点锁定…”：锁它看的那张河牌。最大化着就先还原
  const n = N(viewId(rid) || ''); if (!n || n.type !== 'river') return; if (S.mode !== 'graph') setMode('graph'); lockAt(n.id, G.CLASSES[cls], repId(rid));
}
function removeSel() {
  if (S.link) { const l = linkOfKey(S.link); if (l) { G.disconnect(S.g, l); S.link = null; if (l.t !== 'res' && l.t !== 'hand') S.manual = true; refresh({ layout: false }); } return; }
  const ids = [...S.sel]; if (!ids.length) return; 
  if (ids.some(id => !['report', 'hand'].includes(N(id).type))) S.manual = true;        // 别的节点留在原地；要重新摆就点“摆整齐”。只删报告不算
  ids.forEach(id => G.removeNode(S.g, id));
  S.sel = new Set(); refresh({ layout: false }); lost();
}
function toggleOff(ids) {
  const ls = ids.map(N).filter(n => n && n.type === 'lock'); if (!ls.length) { say('仅节点锁定可停用'); return; }
  const on = ls.some(n => !n.off); ls.forEach(n => { n.off = on; }); refresh({ layout: false });
}
function toggleFold(ids) { const ns = ids.map(N).filter(Boolean); if (!ns.length) return; const f = ns.some(n => !n.fold); ns.forEach(n => { n.fold = f; }); refresh(); }
function grab() {                                     // 选中的节点和它们之间的线（报告不单独复制，粘贴出来的节点自己点眼睛开）
  const ns = [...S.sel].map(N).filter(n => n && !TYPES[n.type].one); if (!ns.length) return null;
  const ids = new Set(ns.map(n => n.id)); return { nodes: G.clone(ns), links: G.clone(S.g.links.filter(l => ids.has(l.from) && ids.has(l.to))) };
}
function copy() { const c = grab(); if (!c) return false; S.clip = c; return true; }
function paste(at, dx, dy, from) {                    // from：不走剪贴板，直接放这一份（“复制一个”和按住 Alt 拖用）
  const clip = from || S.clip;
  if (!clip || !clip.nodes.length) return [];
  const x0 = Math.min(...clip.nodes.map(n => n.x)), y0 = Math.min(...clip.nodes.map(n => n.y)), map = {};
  clip.nodes.forEach(c => { const n = G.addNode(S.g, c.type, at ? at.x + c.x - x0 : c.x + (dx == null ? 28 : dx), at ? at.y + c.y - y0 : c.y + (dy == null ? 28 : dy), c.p); n.off = c.off; n.fold = c.fold; map[c.id] = n.id; });
  clip.links.forEach(l => G.connect(S.g, map[l.from], map[l.to], l.t));
  return Object.values(map);
}
function placed(ids, at) {                            // 粘贴、复制出来的节点。at：粘贴在鼠标那里；不写就是在原节点右下错开一点
  if (!ids.length) return;
  S.sel = new Set(ids); judge(); renderNodes();
  if (at) nearSpot(ids);
  while (ids.some(id => S.g.nodes.some(o => !ids.includes(o.id) && Math.abs(o.x - N(id).x) < 8 && Math.abs(o.y - N(id).y) < 8))) ids.forEach(id => { N(id).x += 28; N(id).y += 28; });      // 连着粘贴：不正好叠在上一份上
  refresh({ layout: false }); show(null, ids);
}
/* 复制成另一路：选中的节点，连同它前面的锁定、后面一直到河牌的节点，一起复制，线接到同一个上游。原来开着报告的，新的那一路也各开一个，只占一步撤销 */
function dupIds() {
  const ids = [...S.sel].filter(id => !TYPES[N(id).type].one); if (ids.length !== 1) return ids; const n = N(ids[0]), d = n.type === 'lock' ? G.lockStreet(S.g, n.id) : n; if (!d) return ids;
  const line = lineOf(d.id), i = line.indexOf(d); return [...locksOn(d).reverse(), ...line.slice(i)].map(x => x.id).concat(n.type === 'lock' && !line.includes(n) && !locksOn(d).includes(n) ? [n.id] : []);
}
function duplicate() {
  const ids = dupIds(); if (!ids.length) return; const one = [...S.sel], from = one.length === 1 && N(one[0]), map = G.branch(S.g, ids), nu = Object.values(map), now = repId(); let mine = null;
  if (S.manual) { const low = Math.max(...S.g.nodes.filter(n => !nu.includes(n.id)).map(n => n.y + (S.h[n.id] || 160))), top = Math.min(...nu.map(id => N(id).y)); nu.forEach(id => { N(id).y += low + 44 - top; }); }
  reps().forEach(x => { const l = G.inLink(S.g, x.id, 'res'); if (!l || !map[l.from]) return; const n = newRep(x.x, x.y, x.p), s = (x.p.step || '').split('.'), src = N(map[l.from]); if (map[s[0]]) n.p.step = map[s[0]] + '.' + s[1]; n.x = src.x + wOf(src) + G.GX; if (S.rw[x.id]) S.rw[n.id] = S.rw[x.id]; n.y = src.y; G.connect(S.g, src.id, n.id, G.outOf(l)); if (x.id === now) mine = n.id; });
  if (mine) S.rep = mine;
  const to = from ? [map[from.id]] : nu; S.sel = new Set(to); S.link = null; refresh({ fit: false });
  if (S.mode !== 'graph') return; const top = mine && Object.assign(headOn(mine), { y1: N(mine).y + 120 }), look = [headOn(to[0]), top].filter(Boolean); if (!look.every(within)) show(null, null, { order: [...look, boxOn(to[0])] }); say('已复制分支');      // 画面跟到新的那一路：新节点的标题栏、新报告的头几行，再是新节点整个。原来那一路留不留都行
}
function afterHist(g) {                               // 撤销、重做之后：选中的节点、回来的节点看不见了才挪
  const one = S.sel.size === 1 && [...S.sel][0], had = one && N(one) && within(headOn(one)) ? one : null, old = S.g, set = n => n && JSON.stringify([n.p, !!n.off]);
  S.edit = null; S.g = g; refresh({ commit: false, layout: S.moreUsed && !S.manual ? undefined : false }); const line = new Set(viewLine().map(n => n.id));
  g.nodes.filter(n => n.type === 'lock' && n.p.rows && n.p.rows.some(isPart)).forEach(n => { halves.add(n.id); const i = K.lockInfo(S.g, n.id, null, false, true); if (i && i.rows) fixHalf(n.id); });      // 当时还没算出原来几成、先记成一半的：现在接着换成数
  { const sn = x => x.nodes.some(n => n.p && n.p.seen); if (sn(old) !== sn(g)) { lost(); fit(false, sn(g)); clearTimeout(S.hintT); say(''); return; } }      // 整张图换了（放入牌局的前后）：镜头也回到那张图该有的样子
  { const back = g.nodes.filter(n => !G.node(old, n.id)).map(n => n.id); show(had, back.length && back.every(i => outside(boxOn(i))) ? back.slice(0, 1) : []); lost(); }
  const hit = g.nodes.filter(n => G.node(old, n.id) && set(n) !== set(G.node(old, n.id)));      // 这一步改的是哪个节点的设置。它不在正在看的这条线上：不能悄悄改掉，得让人看见
  if (!hit.length || hit.some(n => line.has(n.id))) return;
  if (S.mode === 'graph') { show(null, [hit[0].id]); return; }
  const to = isView(hit[0]) ? hit[0].id : (E(hit[0].id).downs || [])[0]; if (to && E(to).st === 'ok') setView(to, 'res', false);      // 跟着撤销走，自己不再占一步
}
/* 一份已经在副本上改好、查过的图，整个换上来，只占一步撤销。nu：新加的节点（位置还没定）；focus：改的是哪个节点 */
function applyDraft(g, nu, focus) {
  dropPos(); flushNudge(); closePop(); closeMenu(); closePal(); if (S.mode !== 'graph') setMode('graph'); S.edit = S.link = null; S.drag = null; S.g = g;
  if (nu) { const n = N(nu), l = G.inLink(g, nu, 'opp'), a = l && N(l.from); if (n && a) { n.x = a.x + wOf(a) + G.GAPX; n.y = a.y + 56; if (S.manual) settle(nu); } }
  S.sel = new Set(focus && N(focus) ? [focus] : []); refresh({ fit: false }); if (focus && N(focus)) show(null, [focus]); return hist.at();      // 返回这一步的编号，不是位置：撤销后再做别的，位置会重复
}
function undo() { dropPos(); flushNudge(); const g = hist.undo(); if (g) afterHist(g); }
function redo() { dropPos(); flushNudge(); const g = hist.redo(); if (g) afterHist(g); }
function tidy() { S.manual = false; refresh({ fit: false }); const v = viewOut(); show(v && v.id, [repId()]); }      // 只重新摆节点，缩放不变
function focusNode(id) {                              // 点最大化时上面那条的某一格：还原，选中那个节点，让它进到画面里
  if (S.mode !== 'graph') setMode('graph');
  S.sel = new Set([id]); S.link = null; renderChain(); show(id, null, { full: true }); focusNodeEl(id);
  const el = els[id]; if (el) { el.classList.remove('ping'); void el.offsetWidth; el.classList.add('ping'); }
}
function setMode(m) {                                 // graph：画布；report：现在这个报告最大化，铺满窗口
  if (m === 'report' && !repId()) { const n = viewLine().filter(x => TYPES[x.type].cat === 'solve').pop() || S.g.nodes.find(isView); if (!n) return; openRep(n.id); }
  const back = S.mode !== m; if (back && m === 'report') S.maxAt = (viewOut() || {}).id; S.mode = m; app.dataset.mode = m; closePal(); closeMenu(); closePop(); endEdit(true, false);
  $(m === 'graph' ? '.cbar' : '#strip').insertBefore($('#hist'), m === 'graph' ? $('#btnMenu') : null);      // 撤销、重做、改了几处：两边都够得着
  if (m === 'report') { S.sel.clear(); S.link = null; rpane.scrollTop = 0; }
  S.hold = true; try { renderNodes(); R.render(); if (m === 'graph') { sized(); if (!S.manual) synced(arrange); } } finally { S.hold = false; }
  renderChain(); if (m === 'graph') { if (!S.fitted) fit(false); else if (back) { const id = repId(), v = viewOut(); show(id, null, v && v.id !== S.maxAt ? { order: [headOn(id), boxOn(id), headOn(v.id)] } : null); } }      // 还原：画面还是最大化之前那样；最大化时换到了别的街，报告跟着挪了地方，才跟过去
}
const maximize = id => { S.rep = id; solve(); setMode('report'); $('#btnOpen').focus({ preventScroll: true }); };
function openGraph() { if (S.mode !== 'graph') { setMode('graph'); if (repId()) focusNodeEl(repId()); else stage.focus({ preventScroll: true }); } }

/* ---------- 加节点的清单 ---------- */
function palItems() {
  const p = S.pal, q = palIn.value.trim();
  if (p.wire && p.wire.t === 'hand' && p.wire.from) return [{ t: 'report', name: '报告', cat: 'view', say: '新开一个报告，接上 Hero 手牌' }];
  const has = !!handN(), handOk = !p.wire || !has && p.wire.to && p.wire.t === 'hand'; if (p.wire && p.wire.t === 'hand' && !handOk) return [];
  let list = ['pre', 'flop', 'turn', 'river', 'lock', 'hand', 'report'].filter(t => (t === 'hand' ? handOk : t === 'report' ? !p.wire : !TYPES[t].one)).map(t => ({ t, name: TYPES[t].name, cat: TYPES[t].cat, say: TYPES[t].say, off: t === 'hand' && has ? '这张图已经有 Hero 手牌节点（一张图一个）' : '' }));      // off：不能再加，点它就跳到已有的那个
  if (p.wire) {
    list = list.filter(it => (p.wire.from ? TYPES[it.t].ins : TYPES[it.t].outs).includes(p.wire.t));
    const { from, to } = p.wire, st = from && G.streetOf(S.g, from), wants = to ? G.wantsOf(S.g, to) : [];
    if (from && N(from).type === 'river') list = [];      // 河牌后面没有街
    list = list.filter(it => it.t === 'lock' || it.t === 'hand' || (from ? !st || TYPES[it.t].after === st : wants.every(w => TYPES[w].after === it.t)));      // 街的先后不对的不列
    if (p.wire.from) list.push({ t: 'report', name: '报告', cat: 'view', say: '在这个口上开一个报告' });
  }
  if (q) list = list.filter(it => (it.name + G.CATS[it.cat] + it.say).includes(q));
  return list;
}
function drawPal() {
  const list = palItems(); S.pal.cur = clamp(S.pal.cur || 0, 0, Math.max(0, list.length - 1));
  palList.innerHTML = list.length ? list.map((it, i) => `<button type="button" class="pal-item${i === S.pal.cur ? ' cur' : ''}${it.off ? ' off' : ''}"${it.off ? ' aria-disabled="true"' : ''} title="${it.off || it.say}" data-type="${it.t}" role="option" aria-selected="${i === S.pal.cur}"><i class="dot c-${it.cat}"></i><b>${it.name}</b><span class="k">${G.CATS[it.cat]}</span></button>`).join('')
    : '<div class="pal-empty">无可接节点</div>';
}
function openPal(at, client, wire) {                  // at：新节点放在画布的哪里，不写就是工具栏加的，自己找地方（midSpot）；wire：从哪个接口拉出来的线
  closeMenu(); closePop();
  S.pal = { at, wire, cur: 0 };
  $('#palTip').textContent = wire ? `可接 ${PORTS[wire.t].name}` : ''; $('#palTip').hidden = !wire;
  palette.hidden = false; palIn.value = ''; drawPal();
  palette.style.left = clamp(client.x - 20, 8, Math.max(8, innerWidth - palette.offsetWidth - 8)) + 'px';
  palette.style.top = clamp(client.y - 16, 8, Math.max(8, innerHeight - palette.offsetHeight - 8)) + 'px';
  palIn.focus({ preventScroll: true });
}
function closePal() { if (!palette.hidden) { palette.hidden = true; S.pal = null; } }
/* 拖一根范围线放出一条街：另一根范围线也接上，两根从同一条街出来。拖的那根从锁定出来时，往前找到它前面那条街；另一头已经有线的不动 */
function pairUp(w, n) {
  const t = w.t === 'you' ? 'opp' : 'you'; let a = w.from && N(w.from), i = 0; if (w.to) { const b = N(w.to); if (G.hasIn(b, t) && !G.inLink(S.g, b.id, t)) G.connect(S.g, n.id, b.id, t); return; }
  while (a && a.type === 'lock' && i++ < 99) { const l = G.inLink(S.g, a.id, 'opp'); a = l && N(l.from); } if (a && G.hasOut(a, t)) G.connect(S.g, a.id, n.id, t);
}
function pickPal(type) {
  const p = S.pal; if (!p || !type) return; closePal();
  if (type === 'hand' && handN()) { const h = handN().id; select([h]); show(h, null, { full: true }); focusNodeEl(h); return; }      // 一张图一个：跳到已有的那个
  if (type === 'report' && p.wire && p.wire.t !== 'hand') { openRep(p.wire.from, p.wire.t); return; }      // 自己加一个空的：照别的节点那样放下，等人把线拖过来
  if (type === 'hand') { const a = p.at || { x: 0, y: 0 }, n = addHand(p.wire ? a.x - TYPES.hand.w : a.x, a.y); S.sel = new Set([n.id]); judge(); renderNodes(); if (S.manual) { if (p.wire) nearSpot([n.id]); else if (!handUnder(n.id)) { if (p.at) nearSpot([n.id]); else midSpot(n.id); } } refresh({ fit: false }); show(null, [n.id]); return; }
  const w = p.wire, T = TYPES[type];
  if (w && w.from && G.passes({ type }) && G.outLinks(S.g, w.from, w.t).length === 1) {       // 从一个已经接着线的出口拉出来、选了锁定：就插在那根线上
    addLockOn(G.outLinks(S.g, w.from, w.t)[0]); return;
  }
  const row = w ? G.rowsOf(type).indexOf(w.t) : 0, at = p.at || { x: 0, y: 0 };
  const n = G.addNode(S.g, type, w && w.to ? at.x - T.w : at.x, at.y - (w ? HH + PT + infoH({ type }) + row * RH + RH / 2 : 0), type === 'lock' ? { rows: [{ cls: [G.AIR], hands: [], factor: 1 }] } : undefined);      // 锁定：和别的入口一样先照原频率，不动数
  if (w) { const r = w.from ? G.connect(S.g, w.from, n.id, w.t) : G.connect(S.g, n.id, w.to, w.t); if (!r.ok) say('不可连接', true, false, r.why); else if (TYPES[type].cat === 'solve' && (w.t === 'you' || w.t === 'opp')) pairUp(w, n); }
  S.manual = true;                                    // 自己指定了位置：以后不替他摆
  if (type === 'report' && !w) G.linkHand(S.g, n.id);      // 和点眼睛开的一样，自动接上手牌节点
  const rh = type === 'report' && w; judge(); renderNodes(); if (type === 'report') { R.render(); S.h[n.id] = els[n.id].offsetHeight; seatPorts(n); }
  if (rh) { n.y = Math.round(at.y - S.py[n.id].hand); keepIn([n.id]); } else if (p.at) nearSpot([n.id]); else midSpot(n.id);      // rh：从手牌出口拖出来的报告，手牌口对着松手的地方
  S.sel = new Set([n.id]); refresh({ layout: false }); show(null, [n.id]);
}

/* ---------- 菜单 ---------- */
function place(el, row, sizes, host) {                // 从一行设置、一个按钮里弹出来的清单和格子放哪：不盖住它自己，不出窗口（可以盖到报告上）。host：是从这个节点里弹出来的，先放节点旁边；不然先下面，再上面，都放不下就放旁边
  const W0 = innerWidth, floor = innerHeight - 8, gap = 3, { top, bottom: bot } = row; let { left, right } = row; const beside = () => right + 14 + W <= W0 - 8 || left - 14 - W >= 8;
  el.style.maxHeight = '';
  let side = null, W = 0, H = 0;
  for (const c of sizes || [0]) {                     // sizes：格子的高度，从大到小试，放得下就用
    if (c) el.style.setProperty('--c', c + 'px');
    W = el.offsetWidth; H = el.offsetHeight;
    if (host) { const l0 = left, r0 = right; left = host.left; right = host.right; if (H <= floor - 8 && beside()) { side = 's'; break; } left = l0; right = r0; }
    if (bot + gap + H <= floor && bot + gap >= 8) { side = 'b'; break; }
    if (top - gap - H >= 8) { side = 't'; break; }
    if (H <= floor - 8 && beside()) { side = 's'; break; }
  }
  if (!side) side = beside() ? 's' : floor - bot >= top - 8 ? 'b' : 't';      // 整个窗口都放不下最小的格子：放在地方最大的那边，里面可以滚
  let x = left, y;
  if (side === 's') { const m = Math.min(H, floor - 8); el.style.maxHeight = m + 'px'; x = right + 14 + W <= W0 - 8 ? right + 14 : left - 14 - W; y = clamp(top, 8, Math.max(8, floor - m)); }
  else if (side === 'b') { el.style.maxHeight = Math.max(60, floor - bot - gap) + 'px'; y = bot + gap; }
  else { const m = Math.max(60, Math.min(H, top - gap - 8)); el.style.maxHeight = m + 'px'; y = top - gap - m; }
  el.style.left = clamp(x, 8, Math.max(8, W0 - W - 8)) + 'px'; el.style.top = y + 'px';
}
/* 菜单里的一项：'-' 是横线；{ text } 是一段只看的字；{ name, key, on, off, run } 点了就做，做完收起（stay：不收，菜单照新的样子重画）；
   { name, sub } 点了菜单内容换成 sub() 给的下一层，顶上多一行“‹ 返回”。
   client：{ x, y } 是鼠标点的地方，{ row } 是从哪个按钮、哪一行弹出来的；client.back 记着关掉以后焦点还给谁。up：上一层的东西，点“返回”时照着重开 */
function openMenu(items, client, cls, up) {
  closePal(); closePop();
  const list = typeof items === 'function' ? items() : items, shown = up ? [{ id: 'up', name: '‹ 返回', run: () => openMenu(up.items, client, up.cls, up.up) }, '-', ...list] : list;
  menu.style.maxHeight = '';
  menu.className = 'menu' + (cls ? ' ' + cls : '');
  menu.innerHTML = shown.map(it => (it === '-' ? '<i class="sep"></i>' : it.text ? `<div class="mtext">${it.text}</div>` : `<button type="button" data-m="${it.id}"${it.off ? ' disabled' : ''}${it.on ? ' class="on" aria-current="true"' : it.na ? ` class="na" aria-disabled="true" title="${it.na}"` : ''}${it.tip ? ` title="${it.tip}"` : ''}><span>${it.name}</span>${it.key || it.sub ? `<kbd>${it.key || ''}${it.sub ? ' ›' : ''}</kbd>` : ''}</button>`)).join('');
  menu._items = shown; menu._back = client.back || null; menu._from = { items, client, cls, up }; menu.hidden = false;
  if (client.row) place(menu, client.row);
  else {
    menu.style.left = clamp(client.x, 8, Math.max(8, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = clamp(client.y, 8, Math.max(8, innerHeight - menu.offsetHeight - 8)) + 'px';
  }
  const b = $('button.on', menu) || $('button:not(:disabled)', menu); if (b) b.focus({ preventScroll: true });   // 有打勾的就先停在打勾的那一项上，连按两下回车不会改掉设置
}
function closeMenu() { if (!menu.hidden) { menu.hidden = true; menu._items = menu._back = menu._from = null; } }
function pickMenu(id, byKey) {
  const it = menu._items && menu._items.find(x => x.id === id), back = menu._back, f = menu._from; if (!it || it.off || it.na) return;      // na：没接上的，点了什么都不变
  if (it.sub) { openMenu(it.sub, f.client, it.cls, f); return; }
  if (it.id === 'up') { it.run(); return; }
  if (it.stay) { it.run(); openMenu(f.items, f.client, f.cls, f.up); const b = $(`[data-m="${id}"]`, menu); if (b && !b.disabled) b.focus({ preventScroll: true }); return; }
  closeMenu(); it.run();
  if (back && !S.edit && !S.pal && !S.pop) { if (byKey || back.q) focusPick(back); else focusNodeEl(back.id); }
}
function dropMenu(q, items, cls) {                    // 从一个按钮下面弹出菜单；菜单开着时再点这个按钮就是收起。q：怎么找到这个按钮
  if (shutPick === q) { shutPick = null; return; }
  openMenu(items, { row: $(q).getBoundingClientRect(), back: { q } }, cls);
}
function compareWith(h) { R.setCompare(h); solve(); paintState(); R.render(); }
const seenNow = () => { const n = viewLine().find(x => x.p.seen); return n ? n.p.seen : null; };
const topMenu = () => [
  { text: seenNow() ? `<b>单手复盘</b><br>${SN.opp(seenNow())} 对 ${seenNow().hand.hero.pos} · ${SN.table(seenNow())}<br>${seenTag(seenNow())}` : `<b>单手复盘</b><br>${G.posOf((viewLine().find(n => n.type === 'pre') || {}).p)} 对 ${G.MINE} · 单加注底池 · 100bb` }, '-',
  { id: 'cmp', name: R.compare() ? '取消对比手牌' : '对比手牌', key: R.compare() ? R.cardsText(R.compare()) : '', off: !R.canCompare() && !R.compare(), run: () => { const p = viewLine().find(n => n.type === 'pre'); if (R.compare()) compareWith(null); else if (p) openPop(p.id, 'cmp', '#btnMore'); } },
  { id: 'about', name: '关于这一版', cls: 'note', sub: () => [{ text: R.about() }] },
];
const HELP = () => ['双击空白处：加节点', '从接口拖出来：接线', '点红线中间的加号：加节点锁定', '点节点右上角的眼睛：右边出来它的报告，再点收掉', '点节点右边的输出口：报告看那一份', '报告右上角的方块，或双击它的标题：最大化；Esc 还原', '拖报告右下角：改大小', '拖空白处：移动画面', S.wheel === 'pan' ? `滚轮：移动画面；按住 ${MOD.trim()} 滚：缩放` : `滚轮：缩放；在报告上是上下移动，按住 ${MOD.trim()} 滚才缩放`, `按住 Shift 或 ${MOD.trim()} 拖空白处：框选`, '点右键：更多操作', '范围格子：点一格或按住拖过去，设为下面的权重', `${MOD}Z：撤销；Esc：收起`].map(x => `<p>${x}</p>`).join('');
/* ---------- 例子 ----------
   在现在这张图上改几处设置，一步撤销。报告没有就开一个，手牌节点删掉了就加回来 */
function example(k) {
  if (S.mode !== 'graph') setMode('graph'); dropPos(); flushNudge(); const r = viewLine().find(n => n.type === 'river') || S.g.nodes.find(n => n.type === 'river'); if (!r) return; if (SN.of(S.g, r.id)) { say('该牌局不可求解'); return; }
  const rep = G.repOf(S.g, r.id, 'res') || newRep(r.x + wOf(r) + G.GX, r.y); if (!G.inLink(S.g, rep.id, 'res')) G.connect(S.g, r.id, rep.id, 'res'); const h = handN() || addHand(r.x, r.y + (S.h[r.id] || 160) + 24); linkAll(); delete rep.p.step; S.rep = rep.id;
  h.p.group = k; delete h.p.off; if (r.p.lead != null) delete r.p.lead; if (r.p.opp === 'x') r.p.opp = TYPES.river.actual; if (k === 'type') r.p.resp = 'C';
  S.sel.clear(); S.link = null; refresh({ fit: false }); show(rep.id, [r.id]);
}
const exMenu = () => { const off = !S.g.nodes.some(n => n.type === 'river'); return [{ id: 'block', name: '阻挡分析', off, run: () => example('suit') }, { id: 'same', name: '同类牌', off, run: () => example('type') }].concat(window.INTAKE && INTAKE.EXAMPLE ? { id: 'shot', name: '示例：MTT SB 对 LJ', tip: '编的一手牌，不是真实记录', run: () => loadHand(INTAKE.EXAMPLE, { stage: true, ex: true }) } : []); };
/* ---------- 照一份牌局记录搭节点 ----------
   spec 的写法见“截图进节点-要求.md”第一节，检查和判断都在 seen.js。整张图换掉，算一步撤销。stage：节点一个个出来；note：接在左下角那句后面的话（当纯文字放） */
function loadHand(spec, opts) {
  opts = opts || {}; const c = SN.clean(spec); if (!c.ok) return { ok: false, why: c.why }; const r = SN.fit(c.hand), able = !r.why.length;
  const put = () => {
    flushNudge(); closePop(); closeMenu(); closePal(); if (S.mode !== 'graph') setMode('graph'); S.edit = S.link = S.rep = null; S.drag = null; S.sel.clear(); S.line = new Set(); S.rw = {}; S.more.clear(); S.deep.clear(); S.moreY = {};
    S.g = SN.graph(c.hand, r, opts.ex); S.g.from = { kind: opts.ex ? 'ex' : 'shot', near: able ? r.near : r.odd, unsure: (opts.unsure || []).slice(0, 5) }; S.fitted = S.camTouched = false; refresh(); if (!able) fit(false, true); if (opts.stage) deal();      // 还不能算的：要看的是整串节点，一次都露出来
    const f = S.g.from; say([opts.ex ? '示例已载入' : '已载入', f.near.length && '有近似项', f.unsure.length && '有存疑项', BACK].filter(Boolean).join(' · '), false, true, f.near.length || f.unsure.length ? '近似和存疑的项都列在报告里' : ''); S.hintT = setTimeout(() => say(''), 9000);
  };
  dropPos(); if (!able || K.has(r.pos)) put();
  else { const me = S.posWant = {}; say(`读取 ${r.pos} 数据…`, false, true); S.posRead = true; K.load(r.pos).then(() => { if (S.posWant === me) { dropPos(); put(); } }, e => { if (S.posWant === me) { dropPos(); say(noLoad(r.pos), true, true, e.message); } }); }
  return { ok: true, covered: able, why: r.why };
}
/* 换成另一张图（打开的文件、从头开始）：图已经在 keep.js 里查过。算一步撤销 */
function openGraph1(g, seats, msg) {
  const put = () => { dropPos(); flushNudge(); closePop(); closeMenu(); closePal(); if (S.mode !== 'graph') setMode('graph'); S.edit = S.link = S.rep = null; S.drag = null; S.sel.clear(); S.line = new Set(); S.rw = {}; S.more.clear(); S.deep.clear(); S.moreY = {}; S.g = g; S.fitted = S.camTouched = false; refresh(); if (g.nodes.some(n => n.p.seen) || g.manual) fit(false, true); say(`${msg || '已打开'} · ${BACK}`, false, true); S.hintT = setTimeout(() => say(''), 9000); };
  const need = (seats || []).filter(k => !K.has(k)); if (!need.length) { put(); return; }
  dropPos(); const me = S.posWant = {}; say(`读取 ${need.join('、')} 数据…`, false, true); S.posRead = true; Promise.all(need.map(k => K.load(k))).then(() => { if (S.posWant === me) put(); }, e => { if (S.posWant === me) { dropPos(); say(noLoad(need.join('、')), true, true, e.message); } });
}
function deal() {                                     // 从左到右一个个出来，线跟着它右头那个节点出来。只是样子，不挡操作
  if (reduce.matches) return; const at = {}; S.g.nodes.slice().sort((a, b) => a.x - b.x || a.y - b.y).forEach((n, i) => { at[n.id] = i * 160; els[n.id].style.setProperty('--d', at[n.id] + 'ms'); });
  wires.querySelectorAll('.lk').forEach(l => { const [a, b] = l.dataset.l.split('|'); l.style.setProperty('--d', Math.max(at[a], at[b]) + 160 + 'ms'); }); world.classList.remove('deal'); void world.offsetWidth; world.classList.add('deal'); clearTimeout(S.dealT); S.dealT = setTimeout(() => world.classList.remove('deal'), 1400);
}
const zoomBy = f => { const r = stage.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f ? S.cam.k * f : 1); };
function setWheel(k) { S.wheel = k; try { localStorage.setItem('fupan.wheel', k); } catch (_) {} }      // 滚轮直接滚是缩放还是平移：这台电脑上一直记着
const zoomPct = () => Math.round(S.cam.k * 100) + '%';
const graphMenu = () => [
  { id: 'tidy', name: '摆整齐', run: tidy },
  { id: 'fit', name: '全部显示', key: 'F', run: () => fit(true, true) },
  { id: 'zoom', name: '缩放', key: zoomPct(), sub: () => [{ id: 'in', name: '放大', stay: true, run: () => zoomBy(1.2) }, { id: 'out', name: '缩小', stay: true, run: () => zoomBy(1 / 1.2) }, { id: 'one', name: '回到 100%', key: zoomPct(), stay: true, run: () => zoomBy(0) }] },
  { id: 'wheel', name: `滚轮：${S.wheel === 'pan' ? '平移' : '缩放'}`, cls: 'chk', sub: () => [['zoom', '缩放'], ['pan', '平移']].map(([k, t]) => ({ id: 'w-' + k, name: t, on: S.wheel === k, run: () => setWheel(k) })) },
  '-',
  { id: 'save', name: '存成文件…', run: () => KEEP.openSave() },
  { id: 'load', name: '打开文件…', run: () => KEEP.openLoad() },
  { id: 'new', name: '从头开始', run: () => openGraph1(G.create(), [G.HOME], '已重置') },
  ...[['tsave', '存建树设置', '现在建树设置是定好的'], ['tload', '载入建树设置', '现在建树设置是定好的'],
    ['rlib', '范围库', '现在只有各位置的预设范围'], ['rin', '导入范围文件', '现在在范围格子的“⋯”里贴文字'], ['rout', '导出范围文件', '现在在范围格子的“⋯”里复制文字']].map(([id, name, s]) => ({ id: 'x' + id, name, na: NOW(s) })),
  '-',
  { id: 'key', name: S.legend ? '隐藏图例' : '显示图例', run: () => { S.legend = !S.legend; $('#key').hidden = !S.legend; } },
  { id: 'help', name: '操作说明', cls: 'note', sub: () => [{ text: HELP() }] },
];

/* ---------- 从节点的一行、顶栏里弹出来的编辑框 ----------
   S.pop.row 是改哪一样：hero 手牌 / cmp 和哪手牌比 / you、opp 范围 / card 发的牌 / classes 锁定哪些牌 / how 锁成怎么打 / seat、pos 位置 / chg 改了哪些。
   内容每次整段重写，再逐个对照着改到页面上（morph），所以焦点、正按着的按钮、拖到一半的滑条都不会丢 */
const POPNAME = { hero: 'Hero 手牌', group: '类似的牌', list: '类似的牌', cmp: '对比手牌', you: 'Hero 范围', opp: '对手范围', card: '选公共牌', classes: '牌型', how: '锁定频率', seat: '双方位置', pos: '双方位置', chg: '改动', sweep: '换多档' };
const lockPop = () => !!S.pop && (S.pop.row === 'classes' || S.pop.row === 'how' || S.pop.row === 'sweep' && N(S.pop.id).type === 'lock');
function heroCombos(cell) {                           // 这个牌型还能拿的花色组合：和公共牌撞的不算
  const used = usedCards();
  return G.combosOf(cell).filter(h => !G.handCards(h).some(c => used.has(c)));
}
const clsOf = n => (E(n.id).street === 'river' ? G.CLASSES.filter(c => !G.DRAWS.includes(c)) : G.CLASSES);      // 接在河牌前面的锁定：没有听牌可选
/* 滑条和旁边的数字框。key：这个数是谁的（brush 刷子，或锁定的第几项）；was：原来在哪，画一条细线 */
const slider = (key, v, was, color, name) => `<div class="tr" data-sl="${key}" tabindex="0" role="slider" aria-label="${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v == null ? 0 : v}" style="--p:${v == null ? 0 : v}%;--c:${color}">${was == null ? '' : `<s style="left:${was}%" title="原频率 ${was}%"></s>`}<u></u></div>`;
const numIn = (key, v, name) => { const d = S.pop.dirty, t = d && d.key === key ? d.text : v == null ? '' : v; return `<input class="ni${S.pop.bad === key ? ' bad' : ''}" type="text" inputmode="numeric" maxlength="3" data-n="${key}" value="${t}" aria-label="${name}，填 0 到 100"><em>%</em>`; };
const HAND = i => `data-cell="${i}" tabindex="-1"`;
function popHTML() {
  const { id, row } = S.pop, n = N(id);
  return `<div class="pop-t" title="${row === 'chg' || titleOf(n) === POPNAME[row] ? '' : titleOf(n) + ' · '}${POPNAME[row]}，按住拖开">${POPNAME[row]}</div><div class="pop-b">${popBody(n, row)}</div>`;
}
function popBody(n, row) {
  return row === 'hero' || row === 'cmp' ? heroHTML(n, row === 'cmp') : row === 'group' || row === 'list' ? groupHTML(n) : row === 'card' ? cardHTML(n) : row === 'classes' ? whoHTML(n) : row === 'how' ? howHTML(n) : row === 'chg' ? chgHTML() : row === 'sweep' ? sweepHTML(n) : row === 'seat' || row === 'pos' ? seatHTML(n) : rangeHTML(n, row);
}
function heroHTML(n, cmp) {                           // 左边选牌型（范围外的也能选），右边选花色：行是第一张的花色，列是第二张的
  const pre = preN(), you = pre ? pre.p.you : {}, hero = heroNow(), pick = S.pop.cell, now = cmp ? R.compare() : hero, base = K.baseOf(G.posOf(pre && pre.p)).you, free = heroCombos(pick).filter(h => !cmp || h !== hero), v = G.weightAt(base, you, G.CELLS.indexOf(pick)), one = pick[2] === 's';
  const at = c => G.SUITS.indexOf(c) + 1;
  return R.mxHTML(i => { const name = G.CELLS[i], w = G.weightAt(base, you, i); return { v: w, num: R.share(w), cls: name === pick ? 'on' : '', attr: ` ${HAND(i)}${heroCombos(name).length ? '' : ' disabled'} aria-pressed="${name === pick}" aria-label="${name}${w > 0 ? '' : '，不在范围内'}"` }; }, { tag: 'button', cls: 'ed' })
    + `<div class="hs"><p><b>${pick}</b>${v > 0 ? (v < 0.995 ? `权重 ${G.pctOf(v)}%` : '在范围内') : '不在范围内'}</p><div class="combos">${G.combosOf(pick).map(h => `<button type="button" tabindex="-1" class="cc${h === now ? ' on' : ''}" style="grid-area:${one ? 1 : at(h[1])}/${at(h[3])}" data-combo="${h}"${free.includes(h) ? '' : ` disabled title="${cmp && h === hero ? '这就是 Hero 手牌' : '有一张已在公共牌'}"`} aria-pressed="${h === now}">${G.handCards(h).map(R.cardText).join('')}</button>`).join('')}</div></div>`;
}
/* 类似的牌：上面选哪种，自己点的话下面是一张 13×13；再下面是这一组的每一手，点一下去掉，再点放回来 */
function groupHTML(n) {
  const p = n.p, q = groupAt(), pre = preN(), base = K.baseOf(G.posOf(pre && pre.p)).you, you = pre ? pre.p.you : {}, cs = p.cells || [];
  return `<div class="tl"><span class="seg seg-s">${[['', '无']].concat(Object.entries(GRPS)).map(([v, t]) => `<button type="button" data-grp="${v}" class="${v === (p.group || '') ? 'on' : ''}" aria-pressed="${v === (p.group || '')}">${t}</button>`).join('')}</span></div>`
    + (p.group === 'own' ? R.mxHTML(i => { const c = G.CELLS[i], w = G.weightAt(base, you, i), on = cs.includes(c); return { v: w, num: R.share(w), cls: on ? 'on' : '', attr: ` ${HAND(i)}${heroCombos(c).length ? '' : ' disabled'} aria-pressed="${on}" aria-label="${c}${w > 0 ? '' : '，不在范围内'}"` }; }, { tag: 'button', cls: 'ed' }) : '')
    + (q ? `<p class="pm">${q.node}${q.off.size && q.hands.length < q.all.length ? ` · 已去掉 ${q.all.length - q.hands.length}` : ''}</p><div class="gh">${q.all.map(h => `<button type="button" tabindex="-1" class="cc${q.off.has(h) ? '' : ' in'}" data-gh="${h}"${h === p.hero ? ' disabled title="现在这手"' : ` title="${q.off.has(h) ? '放回' : '去掉'}"`} aria-pressed="${!q.off.has(h)}">${G.handCards(h).map(R.cardText).join('')}</button>`).join('')}</div>` : '');
}
function rangeHTML(n, row) {
  const p = n.p, P = S.pop, base = K.baseOf(G.posOf(p))[row], mine = row === 'you' && handN() ? G.cellOf(heroNow()) : '', same = G.rangeSame(p[row], base);
  return R.mxHTML(i => { const w = G.weightAt(base, p[row], i), name = G.CELLS[i]; return { v: w, num: R.share(w), me: name === mine, chg: p[row][name] != null, attr: ` ${HAND(i)} aria-pressed="${w > 0}" aria-label="${name} ${G.pctOf(w)}%"` }; }, { tag: 'button', cls: 'ed br' })
    + `<div class="tl"><span>权重</span>${slider('brush', S.brush, null, 'var(--range)', '权重百分之几')}${numIn('brush', S.brush, '权重百分之几')}<span class="fill"></span><b>${rangeN(n, row)}</b><button type="button" class="lnk" data-reset${same ? ' disabled' : ''}>恢复默认</button><button type="button" class="lnk" data-more aria-expanded="${!!P.more}" aria-label="更多填法" title="更多填法">⋯</button></div>`
    + (!P.more ? '' : `<div class="rx"><div class="tl"><button type="button" class="lnk" data-all="1">全部填满</button><button type="button" class="lnk" data-all="0">清空</button><button type="button" class="lnk na" aria-disabled="true" title="${NOW('现在只能给整个牌型一个权重')}">按花色组合</button><span class="fill"></span><span title="按对随机手牌的权益（翻前全下）排序">前</span>${numIn('top', P.top, '按权益取前百分之几')}<button type="button" class="lnk" data-top>填上</button></div><div class="tl"><span>${row === 'you' ? '预设范围：对' : '预设范围：'}</span><span class="seg seg-s">${G.SEATS.slice().reverse().map(k => `<button type="button" data-from="${k}">${k}</button>`).join('')}</span><span class="fill"></span></div>`
      + `<textarea data-txt rows="3" spellcheck="false" autocomplete="off" aria-label="用文字写的范围" placeholder="AJs,KQs:0.7,TT+" title="没写的手牌权重为 0">${esc(P.text != null ? P.text : G.rangeText(base, p[row]))}</textarea>`
      + `<div class="tl"><span class="warn">${P.msg || ''}</span><span class="fill"></span><button type="button" class="lnk" data-copy>复制</button><button type="button" class="lnk" data-put>导入</button></div></div>`);
}
function cardHTML(n) {
  const taken = G.takenCards(S.g, n.id); let h = '<div class="rg cg">';
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) { const c = G.CARDS[r * 4 + s]; h += `<button type="button" tabindex="-1" class="kc${c === n.p.card ? ' on' : ''}" data-card="${c}"${taken.has(c) ? ' disabled' : ''} aria-pressed="${c === n.p.card}">${R.cardText(c)}</button>`; }
  return h + '</div>';
}
/* 锁定的两个框都要的东西：items 一项一行（拖到一半时是草稿），info 是计算层给的“原来几成、能到几成”。河牌改完要重算一会儿，原来几成先用上一次的 */
function lockData(n) {
  const P = S.pop, items = P.draft || G.lockItems(n.p), info = K.lockInfo(S.g, n.id, { act: n.p.act, rows: items, spill: n.p.spill }) || { none: true }, key = info.actId + '|' + info.card;
  if (P.wasOf !== key) { P.wasOf = key; P.was = {}; P.cells = null; }
  if (info.rows) items.forEach((r, i) => { P.was[G.itemName(r)] = info.rows[i]; }); if (info.cells) P.cells = info;
  return { items, info, was: P.was, seen: info.cells ? info : P.cells };
}
const lockSeen = n => (SN.of(S.g, n.id) ? E(n.id).st === 'wait' && '不可求解' : '');
function whoHTML(n) {
  const { items, info, seen } = lockData(n), has = new Set(items.map(G.itemName)), river = info.street === 'river', nm = seen && seen.names, k = seen ? seen.act : 0;
  const list = G.CLASSES.map((c, i) => { if (!clsOf(n).includes(c)) return ''; const r = seen && seen.classes.rows[i]; return `<button type="button" tabindex="-1" class="ck${has.has(c) ? ' on' : ''}" data-cls="${i}" role="checkbox" aria-checked="${has.has(c)}"><i></i><span>${G.show(c)}</span><span class="ck-n">${r ? R.cnt(r.w) : ''}</span><span class="ck-n">${r && r.w > 0 ? G.pctOf(r.act[k]) + '%' : ''}</span></button>`; }).join('');
  return `<div class="cl-list"><div class="ck hd"><span>牌型</span><span class="ck-n">组合</span><span class="ck-n">${G.show(info.name || '')}</span></div>${list}<p class="dim">${info.none ? lockSeen(n) || '未接线' : info.err ? info.err : !seen ? '求解中' : `${info.after ? '前面锁定后策略' : info.moved ? '前面调整后策略' : '原策略'}${river ? ` · ${R.cardText(info.card)}` : ''}`}</p><button type="button" class="lnk" data-none${items.length ? '' : ' disabled'}>全不选</button></div>`
    + R.mxHTML(i => { const c = seen && seen.cells[i], on = has.has(G.CELLS[i]), there = c ? c.of >= 0.001 : false; return { v: there ? 1 : 0, segs: there ? nm.map((a, j) => [R.actColor(a), c.act[j]]).reverse() : null, me: on, lock: there && !!(info.cellsAfter && info.cellsAfter[i].lock), attr: ` ${HAND(i)}${seen && !there && !on ? ' disabled' : ''} aria-pressed="${on}" aria-label="${G.CELLS[i]}"` }; }, { tag: 'button', cls: 'ed' });
}
function howHTML(n) {
  const { items, info, was } = lockData(n), act = info.actId, name = G.show(info.name || ''), color = R.actColor(name), P = S.pop, shown = clsOf(n);
  if (info.none) return `<p class="pm">${lockSeen(n) || '未接线'}</p>`;
  const rows = items.map((r, i) => {
    const nm = nameOf(r); if (r.cls[0] && !shown.includes(r.cls[0])) return '';
    const q = was[G.itemName(r)], w = q && q.was != null ? G.pctOf(q.was) : null, v = r.to != null ? G.pctOf(r.to) : q && q.was != null ? G.pctOf(Math.min(1, q.was * r.factor)) : null, got = info.rows && info.rows[i];
    const note = got && !(got.n > 0) ? '不在对手范围' : [got && got.short ? `上限 ${G.pctOf(got.got)}%` : '', got && got.last != null && Math.abs(got.last - got.got) >= 0.005 ? `最终 ${G.pctOf(got.last)}%` : ''].filter(Boolean).join(' · '), more = got && got.last != null ? ' title="后面的节点锁定又调整了这几手"' : '';
    return `<div class="lr" data-it="${i}"><i class="sw" style="background:${color}"></i><span class="ln">${nm}</span>${slider('i' + i, v, w, color, `${nm} ${name}`)}<span class="lw">${w == null ? '' : `${info.after || info.moved ? '前' : '原'} ${w}%`}</span>${numIn('i' + i, v, `${nm} ${name}`)}</div>${note ? `<div class="lx"${more}>${note}</div>` : ''}`;
  }).join('');
  const seg = (list, attr) => `<span class="seg seg-s">${list.map(([v, t, on]) => `<button type="button" ${attr}="${v}" class="${on ? 'on' : ''}" aria-pressed="${!!on}">${t}</button>`).join('')}</span>`;
  return `<div class="tl"><span>动作</span>${seg(info.acts.map((a, i) => [i, G.show(a.name), G.sameBet(a.act, act)]), 'data-lact')}</div>`
    + (rows ? `<div class="tl" title="${lockWho(n)}"><span>牌型</span><button type="button" class="lnk" data-gowho>更换</button></div>${swOn(n) ? '' : rows}` : '<div class="tl"><span class="dim">未选牌型</span><button type="button" class="lnk" data-gowho>选牌型</button></div>')
    + (act === 'x' ? '' : `<div class="tl"><span>其余频率</span>${seg([['prop', '按比例分', n.p.spill !== 'check'], ['check', '只调整过牌', n.p.spill === 'check']], 'data-spill')}</div>`)
    + `<div class="tl"><span class="${P.msg ? 'warn' : 'dim'}">${P.msg || info.err || (info.wait && !Object.keys(was).length ? '求解中' : `细线 = ${info.after ? '前面锁定后频率' : info.moved ? '前面调整后频率' : '原频率'}${info.street === 'river' ? ` · ${R.cardText(info.card)}` : ''}`)}</span><span class="fill"></span><button type="button" class="lnk" data-asis${swOn(n) || items.every(r => r.factor === 1) ? ' disabled' : ''}>恢复原频率</button></div>`;
}
/* 换多档的编辑框。锁定：开关、从、到、每档；河牌：关 / 公共牌 / 下注尺度 */
function swDraft(n) {                                 // 还没开的时候先给一份：原频率上下各取一段，十来档
  const P = S.pop, on = swOn(n); if (on && !P.swBad) return P.sw = { from: on.from, to: on.to, step: on.step }; if (P.sw && !P.swAuto) return P.sw;
  const L = lockRowsNow(n), t = L.reduce((a, x) => a + (x.x ? x.x.n : 0), 0), w = t > 0 && L.every(x => x.x && x.x.was != null) ? L.reduce((a, x) => a + x.x.n * x.x.was, 0) / t * 100 : null;
  P.swAuto = w == null; return P.sw = G.sweepAround(w == null ? 15 : w);
}
function sweepHTML(n) {
  const P = S.pop, on = swOn(n), w = S.g.sweep, seg = (list, attr) => `<span class="seg seg-s">${list.map(([v, t, x]) => `<button type="button" ${attr}="${v}" class="${x ? 'on' : ''}" aria-pressed="${!!x}">${t}</button>`).join('')}</span>`;
  const one = '一张图只开一处换多档，开这里就关掉别处', other = w && !on ? `<p class="pm dim" title="${one}">已开在${titleOf(N(w.id))}</p>` : '';
  if (n.type === 'river') return `<div class="tl" title="${one}">${seg([['off', '关', !on], ['card', `公共牌 ${swCards(n).length} 张`, on && on.row === 'card'], ['opp', `下注尺度 ${swSizes(n).length} 档`, on && on.row === 'opp']], 'data-sw')}</div>${other}`;
  if (E(n.id).st === 'idle') return '<p class="pm">未接线</p>';
  const d = swDraft(n), bad = G.sweepBad(d).replace('，现在', ' · 现在'), f = (k, t, v) => `<span>${t}</span>${numIn(k, v, t)}`;
  return `<div class="tl" title="${one}">${seg([['off', '关', !on], ['how', '开', on]], 'data-sw')}</div><div class="tl">${f('wfrom', '从', d.from)}${f('wto', '到', d.to)}${f('wstep', '步长', d.step)}<span class="fill"></span><b>${bad ? '' : `${G.sweepVals(d).length} 档`}</b></div>`
    + (P.msg || bad ? `<p class="pm">${P.msg || bad}</p>` : other);
}
function putSweep(n, row) {                           // 按框里现在的数开（row 是换哪一样，off 是关）
  const P = S.pop; if (row === 'off') { if (swOn(n)) setSweep(n.id, null); else drawPop(); return; }
  if (row !== 'how') { setSweep(n.id, { id: n.id, row }) || drawPop(); return; }
  const d = P.sw || swDraft(n); P.swAuto = false; P.swBad = !!G.sweepBad(d); if (P.swBad) { drawPop(); return; } setSweep(n.id, { id: n.id, row, from: d.from, to: d.to, step: d.step }) || drawPop();
}
const SIX = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
function seatHTML(n) {
  const P = S.pop, his = G.posOf(n.p), why = (who, k) => (who === 'seat' ? (k === G.MINE ? '' : k === his ? `对手在 ${k}` : LACK(`Hero 在 ${k} 的求解结果`)) : k === G.MINE ? `Hero 在 ${k}` : G.SEATS.includes(k) ? '' : LACK(`对手在 ${k} 的求解结果`));
  const line = (t, who, now) => `<span>${t}</span><span class="seg seg-s">${SIX.map(k => { const w = why(who, k); return `<button type="button" data-seat="${who}|${k}" class="${k === now ? 'on' : ''}${w ? ' dis' : ''}"${w ? ` aria-disabled="true" title="${w}"` : ''} aria-pressed="${k === now}">${k}</button>`; }).join('')}</span>`;
  return `<div class="pl">${line('Hero', 'seat', G.MINE)}${line('对手', 'pos', his)}</div>`
    + (P.ask ? `<p class="pm">换到 ${P.ask} 会载入预设范围，已调整的范围会丢失。</p><div class="tl"><span class="fill"></span><button type="button" class="lnk" data-ask="0">不换</button><button type="button" class="lnk" data-ask="1">换到 ${P.ask}</button></div>` : P.msg ? `<p class="pm" title="${P.tip || ''}">${P.msg}</p>` : '');
}
function chgHTML() {
  const o = S.pop.list = changes();
  return `<div class="cg-list">${o.map((c, i) => `<span class="cn">${c.at}${c.name ? ' · ' + c.name : ''}</span><span class="cv">${c.was ? `<span class="dim">${c.was} →</span> ` : ''}${c.now}</span><button type="button" class="lnk" data-back="${i}" aria-label="撤销：${plain(c.at + c.name)}">撤销</button>`).join('')}</div>`
    + `<div class="tl"><span class="warn" title="${S.pop.msg ? '这张牌现在用在别处，先撤销那一条' : ''}">${S.pop.msg || ''}</span><span class="fill"></span><button type="button" class="lnk" data-real>全部还原</button></div>`;
}

function morph(a, b) {                                // 把 a 改成 b 的样子，能不换的元素都不换
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
  if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; } if (a.nodeType !== 1) return;
  [...a.attributes].forEach(t => { if (!b.hasAttribute(t.name)) a.removeAttribute(t.name); }); [...b.attributes].forEach(t => { if (a.getAttribute(t.name) !== t.value) a.setAttribute(t.name, t.value); });
  if (a.nodeName === 'INPUT') { if (a.value !== b.value) a.value = b.value; return; } if (a.nodeName === 'TEXTAREA') { if (a.value !== b.value) a.value = b.value; return; }
  const x = [...a.childNodes], y = [...b.childNodes]; y.forEach((c, i) => { if (x[i]) morph(x[i], c); else a.appendChild(c); }); x.slice(y.length).forEach(c => c.remove());
}
const FOC = 'button:not(:disabled),input,textarea,[data-sl]';
const popBtns = () => [...pop.querySelectorAll('button:not(:disabled)')];
function drawPop() {
  const P = S.pop, n = P && N(P.id), from = n && (P.q ? $(P.q) : S.mode === 'graph' && !n.fold && rowEl(P.id, P.row)); if (!from) { closePop(); return; }
  const had = pop.contains(document.activeElement) && document.activeElement, html = popHTML();
  if (pop._html !== html) { const t = document.createElement('div'); t.innerHTML = html; const x = [...pop.childNodes], y = [...t.childNodes]; y.forEach((c, i) => { if (x[i]) morph(x[i], c); else pop.appendChild(c); }); x.slice(y.length).forEach(c => c.remove()); pop._html = html; }
  if (had && (!had.isConnected || had.disabled)) { const b = $('.on:not(:disabled),.me:not(:disabled)', pop) || $(FOC, pop); if (b) b.focus({ preventScroll: true }); }
  if (P.q) { const r = from.getBoundingClientRect(), at = [r.left, r.top, r.right, innerWidth, innerHeight, pop.childElementCount, pop.scrollHeight > pop.clientHeight, pop.innerText.split('\n').length].join(); if (P.at !== at && !P.moved) { P.at = at; place(pop, r, popSizes(P.row)); } return; }
  const r = rectOf(from), host = rectOf(els[P.id]), at = [r.left, r.top, innerWidth, innerHeight].map(Math.round).join(); pop.style.maxHeight = innerHeight - 16 + 'px';
  if (P.moved || P.at === at) { const y = pop.offsetTop, h = pop.offsetHeight; if (y + h > innerHeight - 8 && P.moved) pop.style.top = Math.max(8, innerHeight - 8 - h) + 'px'; if (P.moved || y + h <= innerHeight - 8 && !(y < r.bottom && y + h > r.top && pop.offsetLeft < r.right && pop.offsetLeft + pop.offsetWidth > r.left)) return; }      // 已经摆好了、内容长高一点还放得下：不跳
  P.at = at; settlePop(r, host, popSizes(P.row));
}
const popSizes = row => (row === 'card' ? [24, 20, 18] : ['hero', 'cmp', 'you', 'opp', 'classes', 'group', 'list'].includes(row) ? [24, 22, 20, 18, 16, 14] : [24]);      // 格子的高度，从大到小试
/* 从节点一行点开的编辑框放哪：把节点、报告各块的边都当成能贴的位置试一遍，不出窗口、不盖这一行和这个节点标题的才算；
   剩下的里面挑最合适的：最不该盖报告的结论和顶栏，其次 Hero 那张 13×13，再次别的；都差不多就离这一行近的，节点右边和下面优先 */
function settlePop(r, host, sizes) {
  const G8 = 8, W0 = innerWidth, H0 = innerHeight, rep = repId() && els[repId()], q = s => { const e = rep && $(s, rep); return e && rectOf(e); }, mxs = rep ? [...rep.querySelectorAll('.stg .mx')].map(rectOf) : [], k = S.cam.k;
  const hard0 = [r, { left: host.left, right: host.right, top: host.top, bottom: host.top + HH * k }], soft = [[q('.r-head'), 8], [mxs[0], 5], [mxs[1], 0.8], [host, lockPop() ? 0.3 : 1], [rectOf($('.bar')), 8]].concat(S.g.nodes.filter(n => n.type !== 'report' && n.id !== S.pop.id).map(n => [rectOf(els[n.id]), 0.6])).filter(x => x[0]);
  const own = lockPop() ? [handN() && rectOf(els[handN().id]), q('.r-head'), q('.r-flip')].filter(Boolean) : [], meet = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)), edge = [host, ...soft.map(x => x[0])]; let best = null;
  for (const hard of own.length ? [hard0.concat(own), hard0] : [hard0]) { if (best) break; sizes.forEach((c, i) => {      // 锁定的框：先试不盖手牌节点、不盖结论三行的地方，一处都没有才放宽
    pop.style.setProperty('--c', c + 'px'); const W = pop.offsetWidth, H = pop.offsetHeight, seen = new Set();
    const xs = [r.left, W0 - G8 - W, G8].concat(edge.flatMap(b => [b.right + G8, b.left - G8 - W, b.left])), ys = [r.top, r.bottom + 3, r.top - 3 - H, G8, H0 - G8 - H].concat(edge.flatMap(b => [b.bottom + G8, b.top - G8 - H, b.top]));
    xs.forEach(x0 => ys.forEach(y0 => {
      const x = Math.round(clamp(x0, G8, Math.max(G8, W0 - G8 - W))), y = Math.round(clamp(y0, G8, Math.max(G8, H0 - G8 - H))), key = x + ',' + y; if (seen.has(key)) return; seen.add(key);
      const b = { left: x, top: y, right: x + W, bottom: y + H }; if (hard.some(h => meet(b, h) > 0)) return;
      const far = Math.hypot(Math.max(0, b.left - r.right, r.left - b.right), Math.max(0, b.top - r.bottom, r.top - b.bottom)), v = soft.reduce((s, [o, w]) => { const m = meet(b, o); return s + (m > 0 ? w * (0.5 + 0.5 * m / Math.min(W * H, o.width * o.height)) : 0); }, 0) + far / 500 + (x >= host.right || y >= host.bottom ? 0 : 0.1) + i * 0.3 + (c < 18 ? 3 : 0);
      if (!best || v < best.v) best = { v, x, y, c };
    }));
  }); }
  if (!best) { place(pop, r, sizes); return; } pop.style.setProperty('--c', best.c + 'px'); pop.style.left = best.x + 'px'; pop.style.top = best.y + 'px';      // 窗口太小，怎么放都盖住：放在地方大的那边，里面能滚
}
function openPop(id, row, q) {                        // q：从顶栏点开的，记着是哪个按钮；没有就是从节点那一行点开的
  closePal(); closeMenu(); closePop();
  S.pop = { id, row, q, cell: row === 'hero' || row === 'cmp' ? G.cellOf(row === 'cmp' && R.compare() || heroNow()) : null, stroke: null, at: '', msg: '' };
  pop.className = 'pop k-' + row; pop.setAttribute('aria-label', POPNAME[row]); pop.hidden = false; pop._html = null; pop.innerHTML = ''; if (!q && rowEl(id, row)) show(id, null, { order: [boxIn(id, rowEl(id, row)), headOn(id)] }); drawPop();
  const b = $(row === 'how' ? '.ni' : '.on:not(:disabled),.me:not(:disabled)', pop) || $(FOC, pop); if (b) { b.focus({ preventScroll: true }); if (b.select) b.select(); if (pop.scrollHeight > pop.clientHeight) b.scrollIntoView({ block: 'nearest' }); }
}
function closePop(back) {                             // back：焦点还给打开它的那一行
  const P = S.pop; if (!P || P.closing) return; P.closing = true; if (P.stroke) endStroke(); if (P.slide) endSlide(); commitNum();      // 填到一半点别处：填得对就算数
  if (S.pop !== P) return; S.pop = null; pop.hidden = true; pop.innerHTML = ''; pop._html = null;
  if (back) focusPick(P);
}
const setItems = (n, items, more) => { S.pop && (S.pop.msg = ''); return setP(n.id, Object.assign({ rows: G.lockItems({ rows: items }), spill: n.p.spill || 'prop' }, more)); };
function toggleItem(n, name) {                        // 选中、去掉一类牌或一个牌型。新选中的先照原来，等他自己定数，不悄悄改结果
  const items = G.lockItems(n.p), had = items.some(r => G.itemName(r) === name); if (had) { setItems(n, items.filter(r => G.itemName(r) !== name)); return; }
  setItems(n, items.concat(Object.assign({ factor: 1 }, G.CLASSES.includes(name) ? { cls: [name], hands: [] } : { cls: [], hands: [name] })));
}
function setRange(n, row, set) { S.pop.text = null; setP(n.id, { [row]: G.putShare(K.baseOf(G.posOf(n.p))[row], {}, set) }) || drawPop(); }
function goSeat(n, k) {                               // 数据读好才换；读的时候框留着，换好了收起
  const P = S.pop; P.ask = null; P.msg = K.has(k) ? '' : `读取 ${k} 数据…`; drawPop();
  setPos(n.id, k).then(ok => { if (S.pop !== P) return; if (ok) closePop(!!P.q); else { P.msg = S.posErr || ''; drawPop(); } });
}
function pickPop(b, byKey) {                          // 框里的按钮点了一下（或者按了回车）
  if (b.classList.contains('na')) return;             // 没接上的
  const P = S.pop, n = N(P.id), d = b.dataset, end = () => { closePop(byKey || !!P.q); if (!byKey && !P.q) focusNodeEl(n.id); };
  if (d.combo) { end(); if (P.row === 'cmp') compareWith(d.combo); else setP(n.id, { hero: d.combo }); }
  else if (d.card) { end(); setCard(n.id, d.card); }
  else if (d.cls != null) toggleItem(n, G.CLASSES[+d.cls]);
  else if (d.none != null) setItems(n, []);
  else if (d.grp != null) { const v = d.grp || undefined; setP(n.id, { group: v, off: undefined, cells: v === 'own' && !(n.p.cells || []).length ? [G.cellOf(n.p.hero)] : n.p.cells }) || drawPop(); }
  else if (d.gh) { const o = n.p.off || [], q = o.includes(d.gh) ? o.filter(h => h !== d.gh) : o.concat(d.gh); setP(n.id, { off: q.length ? q : undefined }); }
  else if (d.cell != null && P.row in { group: 1, list: 1 }) { const c = G.CELLS[+d.cell], o = n.p.cells || []; setP(n.id, { cells: G.CELLS.filter(x => (x === c) !== o.includes(x)) }); }
  else if (d.cell != null && P.row === 'classes') toggleItem(n, G.CELLS[+d.cell]);
  else if (d.lact != null) { const a = K.lockInfo(S.g, n.id).acts[+d.lact].act; if (!G.sameBet(a, n.p.act)) setItems(n, G.lockItems(n.p).map(r => ({ cls: r.cls, hands: r.hands, factor: 1 })), { act: a }); }      // 换了锁哪个动作：几成是跟着动作走的，先都放回原来的位置
  else if (d.spill) setItems(n, G.lockItems(n.p), { spill: d.spill });
  else if (d.asis != null) setItems(n, G.lockItems(n.p).map(r => ({ cls: r.cls, hands: r.hands, factor: 1 })));
  else if (d.sw) { if (d.sw === 'off') P.dirty = null; else if (!commitNum(true)) return; putSweep(n, d.sw); }
  else if (d.gowho != null) openPop(n.id, 'classes');
  else if (d.reset != null) { P.text = null; setP(n.id, { [P.row]: {} }); }
  else if (d.more != null) { P.more = !P.more; P.text = null; P.msg = ''; drawPop(); }
  else if (d.all) setRange(n, P.row, G.CELLS.reduce((o, c) => { o[c] = +d.all; return o; }, {}));
  else if (d.top != null) { if (!commitNum(true)) return; if (P.top == null) { P.bad = 'top'; P.msg = '限 0–100'; drawPop(); } else setRange(n, P.row, G.topRange(P.top)); }
  else if (d.from) { const k = d.from, row = P.row, go = () => { if (S.pop !== P) return; P.msg = ''; const B = K.baseOf(k)[row]; setRange(n, row, G.CELLS.reduce((o, c, i) => { o[c] = B[i] / 100; return o; }, {})); }; if (K.has(k)) go(); else { P.msg = `读取 ${k} 数据…`; drawPop(); K.load(k).then(go, e => { if (S.pop === P) { P.msg = noLoad(k); drawPop(); } }); } }
  else if (d.copy != null) { const t = $('textarea', pop), done = ok => { if (S.pop !== P) return; P.msg = ''; b.textContent = ok ? '已复制' : '按 ' + MOD + 'C'; setTimeout(() => { if (b.isConnected) b.textContent = '复制'; }, 1600); }; t.focus(); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) {} if (ok || !navigator.clipboard) done(ok); else navigator.clipboard.writeText(t.value).then(() => done(true), () => done(false)); }
  else if (d.put != null) { const r = G.parseRange($('textarea', pop).value); if (r.bad.length || !r.n) { P.text = $('textarea', pop).value; P.msg = r.bad.length ? `无法识别：${r.bad.slice(0, 3).join('、').replace(/[<>&"]/g, '')}` : '未填手牌'; drawPop(); } else { P.msg = ''; setRange(n, P.row, r.set); } }
  else if (d.seat) { const [who, k] = d.seat.split('|'); if (b.getAttribute('aria-disabled')) { const t = b.title; P.tip = t; P.msg = /[，。]/.test(t) ? '无数据' : t; P.ask = null; drawPop(); } else if (who === 'seat' || k === G.posOf(n.p)) { dropPos(); closePop(byKey || !!P.q); } else if (!G.rangeSame(n.p.you) || !G.rangeSame(n.p.opp)) { P.ask = k; drawPop(); } else goSeat(n, k); }
  else if (d.ask) { if (d.ask === '1') goSeat(n, P.ask); else { P.ask = null; drawPop(); } }
  else if (d.back != null) { P.msg = P.list[+d.back].run() || ''; if (S.pop !== P) return; if (!changes().length) closePop(); else drawPop(); }
  else if (d.real != null) { closePop(); toReal(); }
  else if (d.cell != null && (P.row === 'hero' || P.row === 'cmp')) { P.cell = G.CELLS[+d.cell]; drawPop(); const cb = $('.combos', pop), c1 = byKey && ($('.cc.on:not(:disabled)', cb) || $('.cc:not(:disabled)', cb)); if (c1) c1.focus({ preventScroll: true }); if (pop.scrollHeight > pop.clientHeight) cb.scrollIntoView({ block: 'nearest' }); }      // 窗口太矮、格子要滚的时候：选了牌型，花色自己滚出来
  else if (d.cell != null && byKey) { startStroke(+d.cell); endStroke(); }      // 范围格子用鼠标点、拖走的是下面的“刷”
}
/* 改范围：按下去就刷成“刷成”那个数，拖过的格子都一样；按下去那格本来就是这个数，就一路刷成 0。松手存一步 */
function startStroke(i) { const P = S.pop, p = N(P.id).p, v = G.weightAt(K.baseOf(G.posOf(p))[P.row], p[P.row], i); P.stroke = { to: Math.abs(v * 100 - S.brush) < 0.5 ? 0 : S.brush / 100, was: JSON.stringify(p[P.row]) }; brush(i); }
function brush(i) {
  const P = S.pop, n = N(P.id), base = K.baseOf(G.posOf(n.p))[P.row], p = n.p[P.row], o = G.putShare(base, p, { [G.CELLS[i]]: P.stroke.to }); if (JSON.stringify(o) === JSON.stringify(p)) return;
  n.p[P.row] = o; P.text = null; renderNodes(); drawPop();
}
function endStroke() { const P = S.pop, st = P && P.stroke; if (!st) return; P.stroke = null; if (JSON.stringify(N(P.id).p[P.row]) !== st.was) changed(P.id); }
/* 滑条、数字框：key 是 brush 就改刷子，是 i几 就改锁定的那一项（拖的时候只改草稿，松手才存、才重算） */
const numOf = key => (key === 'brush' ? S.brush : key === 'top' ? S.pop.top || 0 : key[0] === 'w' ? S.pop.sw[key.slice(1)] : +($(`[data-sl="${key}"]`, pop) || { getAttribute: () => 0 }).getAttribute('aria-valuenow'));
const withItem = (n, key, v) => G.lockItems(n.p).map((r, i) => ('i' + i === key ? { cls: r.cls, hands: r.hands, to: v / 100 } : r));
function setNum(key, v) { const P = S.pop; P.draft = null; P.dirty = null; P.bad = null; P.msg = ''; if (key === 'brush') { S.brush = v; drawPop(); } else if (key === 'top') { P.top = v; drawPop(); } else if (key[0] === 'w') { P.swAuto = false; P.swBad = true; P.sw = Object.assign({}, P.sw, { [key.slice(1)]: v }); if (swOn(N(P.id)) && !P.closing || swOn(N(P.id)) && !G.sweepBad(P.sw)) putSweep(N(P.id), 'how'); else if (!P.closing) drawPop(); } else if (!setItems(N(P.id), withItem(N(P.id), key, v))) drawPop(); }
function slideTo(x) { const P = S.pop, s = P.slide, r = s.el.getBoundingClientRect(), v = clamp(Math.round((x - r.left) / r.width * 100), 0, 100); if (v === s.v) return; s.v = v; P.dirty = null; if (s.key === 'brush') S.brush = v; else P.draft = withItem(N(P.id), s.key, v); drawPop(); }
function endSlide() { const P = S.pop, s = P && P.slide; if (!s) return; P.slide = null; P.draft = null; if (s.v !== s.v0) setNum(s.key, s.v); }
function commitNum(stay) {                            // 数字框里填的收下。stay：按了回车，填得不对就留着说明
  const P = S.pop, d = P && P.dirty; if (!d) return true; const t = d.text.trim().replace(/[%％]$/, ''), v = /^\d+$/.test(t) ? +t : NaN, good = v >= 0 && v <= 100;
  /* 锁定频率（i0、i1…）：框里原来的数是四舍五入的（12.9% 写成 13），手动填 13 就是要锁 13%，不能当没改 */
  if (good) { if (v !== d.was || /^i\d/.test(d.key)) setNum(d.key, v); else { P.dirty = null; drawPop(); } } else if (stay) { P.bad = d.key; P.msg = '限 0–100'; drawPop(); } else { P.dirty = null; P.bad = null; P.msg = ''; if (!P.closing) drawPop(); }
  return good;
}
function popMove(k) {                                 // 方向键：往那个方向找最近的一格，点不了的跳过
  const bs = popBtns(), a = pop.contains(document.activeElement) ? document.activeElement : null; if (!bs.length) return; if (!a) { bs[0].focus({ preventScroll: true }); return; }
  const c = b => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, o = c(a), hz = k === 'ArrowLeft' || k === 'ArrowRight', sg = k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1;
  let best = null, bd = 1e9;
  bs.forEach(b => { if (b === a) return; const q = c(b), along = (hz ? q.x - o.x : q.y - o.y) * sg, off = Math.abs(hz ? q.y - o.y : q.x - o.x); if (along < 3 || (hz && off > 4)) return; const s = along + off * 2; if (s < bd) { bd = s; best = b; } });
  if (best) { best.focus({ preventScroll: true }); if (pop.scrollHeight > pop.clientHeight) best.scrollIntoView({ block: 'nearest' }); }
}
function popTab(back) {                                // Tab 不关框，在里面循环。一整张格子、一组花色只停一次（里面用方向键走），别的一个一个走
  const a = document.activeElement, box = e => e.closest('.mx,.combos'), stops = []; [...pop.querySelectorAll(FOC)].forEach(e => { const b = box(e); if (!b) stops.push(e); else if (!stops.some(s => box(s) === b)) stops.push(b.contains(a) ? a : $('.on:not(:disabled),.me:not(:disabled)', b) || e); });
  const i = stops.indexOf(a), to = stops[(i + (back ? -1 : 1) + stops.length) % stops.length]; if (to) { to.focus({ preventScroll: true }); if (to.select && to.matches('input')) to.select(); }
}
function popKeydown(e) {
  const a = document.activeElement, inp = a && pop.contains(a) && a.matches('input,textarea'), sl = a && pop.contains(a) && a.dataset.sl, num = inp && a.dataset.n, d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
  if (e.isComposing || e.keyCode === 229) return false;
  if (num && !S.pop.dirty && (e.metaKey || e.ctrlKey) && /^[zy]$/i.test(e.key)) { e.preventDefault(); (e.shiftKey || /y/i.test(e.key) ? redo : undo)(); return true; }      // 数字框里没在打字：撤销的是设置
  if (e.key === 'Escape') { e.preventDefault(); const P = S.pop; P.dirty = null; if (P.slide) { if (P.slide.key === 'brush') S.brush = P.slide.v0; P.slide = P.draft = null; drawPop(); } else closePop(true); }
  else if (e.key === 'Tab') { e.preventDefault(); popTab(e.shiftKey); }
  else if (num && e.key === 'Enter') { e.preventDefault(); if (commitNum(true) && a.isConnected) a.select(); if (num === 'top' && S.pop.top != null && !S.pop.bad) setRange(N(S.pop.id), S.pop.row, G.topRange(S.pop.top)); }
  else if ((sl && (d || e.key === 'Home' || e.key === 'End')) || (num && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))) { e.preventDefault(); const k = sl || num; commitNum(); S.stepping = true; try { setNum(k, e.key === 'Home' ? 0 : e.key === 'End' ? 100 : clamp(numOf(k) + d * (e.shiftKey ? 10 : 1), 0, 100)); } finally { S.stepping = false; } }
  else if (inp) return true;                          // 正在打字：别的键都是给输入框的
  else if (e.key.startsWith('Arrow')) { e.preventDefault(); popMove(e.key); }
  else if ((e.key === 'Enter' || e.key === ' ') && !pop.contains(a)) { e.preventDefault(); const b = popBtns()[0]; if (b) b.focus({ preventScroll: true }); }
  else return false;
  return true;
}
pop.addEventListener('keydown', e => { if (popKeydown(e)) e.stopPropagation(); });
pop.addEventListener('input', e => {
  const P = S.pop, t = e.target; if (!P) return; if (t.matches('textarea')) { P.text = t.value; return; }
  if (t.dataset.n) { const k = t.dataset.n; P.dirty = { key: k, text: t.value, was: P.dirty && P.dirty.key === k ? P.dirty.was : k === 'top' ? P.top : k[0] === 'w' ? P.sw[k.slice(1)] : $(`[data-sl="${k}"]`, pop).getAttribute('aria-valuenow') * 1 }; P.bad = null; t.classList.remove('bad'); if (k === 'brush' && /^\d+$/.test(t.value) && +t.value <= 100) { S.brush = +t.value; drawPop(); } }      // 刷子不用回车，填了就能刷
});
pop.addEventListener('focusout', e => { if (S.pop && !S.pop.closing && e.target.dataset && e.target.dataset.n) commitNum(); });
pop.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !S.pop) return; const sl = e.target.closest('[data-sl]'), b = e.target.closest('[data-cell]');
  if (sl) { const k = sl.dataset.sl; commitNum(); S.pop.slide = { key: k, el: sl, v0: numOf(k), v: numOf(k) }; slideTo(e.clientX); }
  else if (b && !b.disabled && (S.pop.row === 'you' || S.pop.row === 'opp')) { commitNum(); S.pop.last = { x: e.clientX, y: e.clientY }; startStroke(+b.dataset.cell); } else return;
  try { pop.setPointerCapture(e.pointerId); } catch (_) {}
});
pop.addEventListener('pointermove', e => {            // 拖得快的时候两次之间隔着好几格：中间的也补上
  const P = S.pop; if (P && P.slide) { slideTo(e.clientX); return; } if (!P || !P.stroke) return;
  const a = P.last, n = Math.max(1, Math.ceil(Math.hypot(e.clientX - a.x, e.clientY - a.y) / 6));
  for (let i = 1; i <= n; i++) { const t = document.elementFromPoint(a.x + (e.clientX - a.x) * i / n, a.y + (e.clientY - a.y) * i / n), b = t && t.closest && t.closest('#pop [data-cell]'); if (b) brush(+b.dataset.cell); }
  P.last = { x: e.clientX, y: e.clientY };
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { endStroke(); endSlide(); }));      // 在哪里松手都算
{ let d = null;                                       // 按住编辑框的标题拖开。拖过以后就待在那儿，不再自己摆
  pop.addEventListener('pointerdown', e => { const t = e.button === 0 && e.target.closest('.pop-t'); if (!t || !S.pop) return; d = { x: e.clientX - pop.offsetLeft, y: e.clientY - pop.offsetTop, P: S.pop }; try { pop.setPointerCapture(e.pointerId); } catch (_) {} });
  pop.addEventListener('pointermove', e => { if (!d || d.P !== S.pop) return; d.P.moved = true; pop.style.left = clamp(e.clientX - d.x, 8, Math.max(8, innerWidth - pop.offsetWidth - 8)) + 'px'; pop.style.top = clamp(e.clientY - d.y, 8, Math.max(8, innerHeight - pop.offsetHeight - 8)) + 'px'; });
  ['pointerup', 'pointercancel'].forEach(t => pop.addEventListener(t, () => { d = null; })); }
pop.addEventListener('mousedown', e => { if (e.button !== 0 || e.target.closest('input,textarea')) return; e.preventDefault(); const b = e.target.closest('button:not(:disabled),[data-sl]'); if (b) b.focus({ preventScroll: true }); });
function nodeMenu(n, client, port) {                 // port：右键点的是报告的哪个进口，“断开”只断这一根
  const it = [], mine = l => (port ? l.to === n.id && l.t === port : l.from === n.id || l.to === n.id);
  if (isView(n)) it.push({ id: 'view', name: seeing(n.id, 'res') ? '收起报告' : '显示报告', run: () => toggleRep(n.id) });
  if (n.type === 'report') it.push({ id: 'max', name: '最大化', run: () => maximize(n.id) });
  if (n.type === 'lock') it.push({ id: 'off', name: n.off ? '启用' : '停用', key: MOD + 'B', run: () => toggleOff([n.id]) });
  it.push({ id: 'fold', name: n.fold ? '展开' : '折叠', key: ALT + 'C', run: () => toggleFold([n.id]) });
  if (!TYPES[n.type].one) it.push({ id: 'dup', name: '复制分支', key: MOD + 'D', run: duplicate });
  it.push({ id: 'cut', name: '断开连线', off: !S.g.links.some(mine), run: () => { S.g.links = S.g.links.filter(l => !mine(l)); if (n.type !== 'report' && n.type !== 'hand') S.manual = true; refresh({ layout: false }); } });
  it.push('-', { id: 'del', name: '删除', key: 'Delete', run: removeSel });
  openMenu(it, client);
}
function blankMenu(client) {
  const at = toWorld(client.x, client.y);
  openMenu([
    { id: 'add', name: '加节点……', key: '双击', run: () => openPal(at, client, null) },
    { id: 'paste', name: '粘贴', key: MOD + 'V', off: !S.clip, run: () => { S.manual = true; placed(paste(at), at); } },
    { id: 'all', name: '全选', key: MOD + 'A', run: () => select(S.g.nodes.map(n => n.id)) },
    '-',
    { id: 'fit', name: '全部显示', key: 'F', run: () => fit(true, true) },
    { id: 'tidy', name: '摆整齐', run: tidy },
  ], client);
}
function linkMenu(l, client) {
  const it = [];
  if (G.lockable(S.g, l)) it.push({ id: 'ins', name: '加节点锁定', run: () => addLockOn(l) });
  it.push({ id: 'cut', name: '断开', key: 'Delete', run: () => { G.disconnect(S.g, l); S.link = null; if (l.t !== 'res' && l.t !== 'hand') S.manual = true; refresh({ layout: false }); } });
  openMenu(it, client);
}

/* ---------- 鼠标 ---------- */
const isRep = id => !!id && N(id).type === 'report';
function markPorts(d) {                               // 拉线时：能接的接口亮，不能接的变淡
  stage.classList.add('wiring');
  nodesEl.querySelectorAll('.port').forEach(p => {
    const id = p.closest('.node').dataset.id, side = p.dataset.side, t = p.dataset.t;
    const ok = (t === 'hand') === (d.t === 'hand') && (t === d.t || isRep(id) || isRep(d.to)) && (d.from ? side === 'in' && G.canConnect(S.g, d.from, id, d.t).ok : side === 'out' && G.canConnect(S.g, id, d.to, t).ok);
    p.classList.toggle('can', ok); p.classList.toggle('src', d.from ? id === d.from && side === 'out' && t === d.t : id === d.to && side === 'in' && t === d.t);
  });
}
function clearPorts() { stage.classList.remove('wiring'); nodesEl.querySelectorAll('.port.can,.port.snap,.port.src').forEach(p => p.classList.remove('can', 'snap', 'src')); }
function snapTarget(d, cx, cy) {                      // 鼠标附近有没有能接的接口。先看离得最近的那个口：它接不了就是接不了，不偷偷换到旁边的口
  const want = d.from ? 'in' : 'out'; let near = null, bd = 30;
  nodesEl.querySelectorAll('.port').forEach(p => { if (p.dataset.side !== want) return; const r = p.getBoundingClientRect(), dd = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy); if (dd < bd) { bd = dd; near = p; } });
  d.bad = null;
  if (near) {
    if (near.classList.contains('can')) return { id: near.closest('.node').dataset.id, side: near.dataset.side, t: near.dataset.t, el: near };
    const c = isRep(near.closest('.node').dataset.id) && near.closest('.node').querySelector('.port.can'); if (c) return { id: c.closest('.node').dataset.id, side: c.dataset.side, t: c.dataset.t, el: c };      // 报告的两个口各接各的：松在报告哪儿都接它该接的那个
    d.bad = { id: near.closest('.node').dataset.id, t: near.dataset.t }; return null;
  }
  const host = document.elementFromPoint(cx, cy), nd = host && host.closest && host.closest('.node'), best = nd && nd.querySelector('.port.can');   // 压在节点身上、没对着哪个口：接它能接的那个
  return best ? { id: best.closest('.node').dataset.id, side: best.dataset.side, t: best.dataset.t, el: best } : null;
}
function hotLink(n, at) {                             // 拖着一个锁定：它压在哪根线上。看两个点：鼠标、它那一行接口的中点
  let best = null, bd = 30;
  const pts = [{ x: n.x + wOf(n) / 2, y: n.fold ? n.y + HH / 2 : n.y + HH + PT + infoH(n) + RH / 2 }]; if (at) pts.push(at);
  Object.keys(GEO).forEach(k => {
    const l = linkOfKey(k); if (!l || !G.canInsert(S.g, n.id, l)) return;
    const g = GEO[k];
    for (let t = 0.08; t <= 0.92; t += 0.04) { const p = bez(g.a, g.c1, g.c2, g.b, t); pts.forEach(c => { const dd = Math.hypot(p.x - c.x, p.y - c.y); if (dd < bd) { bd = dd; best = k; } }); }
  });
  return best;
}
menu.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) pickMenu(b.dataset.m, e.detail === 0); });
pop.addEventListener('click', e => { const b = e.target.closest('button'); if (b && S.pop && !b.disabled) pickPop(b, e.detail === 0); });
palette.addEventListener('click', e => { const b = e.target.closest('.pal-item'); if (b && e.detail < 2) pickPal(b.dataset.type); });      // 双击的第二下不算
let downUI = [false, false];                          // 最近两次按下是不是按在按钮、菜单、操作条上（双击它们不算双击画布）
let shutRow = false;                                  // 这一下按下去时顺手关掉了从节点行里弹出来的东西：同一下不再拖节点
let shutPick = null;                                  // 这一下按下去时顺手关掉的，是哪一行的清单或格子：紧跟着的那次点击不再把它打开（再点一下＝收起）
document.addEventListener('keydown', () => { shutPick = null; }, true);
document.addEventListener('pointerdown', e => {       // 菜单、清单开着时，点别的任何地方都关掉
  downUI = [downUI[1], !!e.target.closest('button,.menu,.pop,.toolbox,.ov,.palette')];
  shutPick = null; shutRow = false;
  const open = S.pop || (!menu.hidden && menu._back);
  if (open && open.q && e.target.closest(open.q)) shutPick = open.q;
  { const bk = S.pop && !S.pop.q && e.target.closest('[data-bar]'); if (bk && bk.dataset.bar === S.pop.row + '|' + S.pop.id) shutPick = 'bar'; }      // 顶栏那一项正开着的编辑框：再点一下是收起
  if (open && !e.target.closest('.menu,.pop')) { const pk = e.target.closest('[data-pick]'), nd = pk && pk.closest('.node'); shutRow = !!e.target.closest('#stage'); if (nd && !open.q && open.id === nd.dataset.id && open.row === pk.dataset.pick) shutPick = open.id + '|' + open.row; closePop(); }
  if (!menu.hidden && !e.target.closest('.menu')) closeMenu();
  if (S.edit) { const nd = e.target.closest('.node'); if (!nd || nd.dataset.id !== S.edit.id) endEdit(true, false); }      // 点的是同一个节点上别的地方：等焦点离开或者点击时再收，免得按下去的按钮被重画掉
  if (!palette.hidden && !e.target.closest('.palette')) { shutPick = e.target.closest('#btnAdd') ? '#btnAdd' : shutPick; closePal(); }
}, true);
stage.addEventListener('pointerdown', e => {
  flushNudge();
  if (e.target.closest('.ov')) return;
  if (e.button === 1 || (e.button === 0 && e.target === stage) || (e.button === 0 && e.target.closest('#world') && !e.target.closest('.node,.mid,.lk,.toolbox'))) {
    if (e.button === 0 && (e.shiftKey || e.metaKey || e.ctrlKey)) S.drag = { kind: 'box', x0: e.clientX, y0: e.clientY, base: new Set(S.sel) };
    else S.drag = { kind: 'pan', x0: e.clientX, y0: e.clientY, cx: S.cam.x, cy: S.cam.y, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    return;
  }
  if (e.button !== 0) return;
  const port = e.target.closest('.port'), nodeEl = e.target.closest('.node');
  if (nodeEl && e.target.closest('.rsz')) {
    const id = nodeEl.dataset.id; setRep(id); if (!S.sel.has(id) || S.sel.size > 1) select([id]); S.drag = { kind: 'size', id, x0: e.clientX, y0: e.clientY, w0: wOf(N(id)), was: S.rw[id], moved: false }; try { stage.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); return;
  }
  if (port && nodeEl) {
    const id = nodeEl.dataset.id, side = port.dataset.side, t = port.dataset.t, w = toWorld(e.clientX, e.clientY);
    const ex = side === 'in' ? G.inLink(S.g, id, t) : null;
    S.drag = ex ? { kind: 'wire', t: G.outOf(ex), from: ex.from, to: null, detached: ex, origin: id, x: w.x, y: w.y, moved: false }
      : side === 'out' ? { kind: 'wire', t, from: id, to: null, x: w.x, y: w.y, moved: false } : { kind: 'wire', t, from: null, to: id, x: w.x, y: w.y, moved: false };
    S.drag.x0 = e.clientX; S.drag.y0 = e.clientY;
    markPorts(S.drag); drawWires(); drawToolbox();
    say('');
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault(); return;
  }
  const lk = e.target.closest('.lk');
  if (lk && lk.dataset.l) { S.sel.clear(); S.link = lk.dataset.l; renderChain(); return; }
  if (nodeEl && e.target.closest('.rbody')) { const id = nodeEl.dataset.id; setRep(id); if (!S.sel.has(id) || S.sel.size > 1) select([id]); return; }      // 报告里面：点的是报告自己的东西，拖动只认标题栏
  if (nodeEl && isRep(nodeEl.dataset.id)) setRep(nodeEl.dataset.id);
  if (nodeEl && shutRow && !e.target.closest('button,input')) { select([nodeEl.dataset.id]); return; }
  if (nodeEl && !e.target.closest('button,input')) {
    const id = nodeEl.dataset.id, add = e.shiftKey || e.metaKey || e.ctrlKey;
    const solo = !add && !e.altKey && S.sel.has(id) && S.sel.size > 1 ? id : null;      // 多选着的时候单点其中一个：松手时只留它
    if (add) select([id], true); else if (!S.sel.has(id)) select([id]); else { S.link = null; }
    if (!S.sel.has(id)) return;
    const ids = [...S.sel];
    S.drag = { kind: 'move', ids, x0: e.clientX, y0: e.clientY, at: ids.map(i => ({ id: i, x: N(i).x, y: N(i).y })), moved: false, hot: null, alt: e.altKey, dup: false, solo, wasManual: S.manual };
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
  } else if (nodeEl) { const id = nodeEl.dataset.id; if (!S.sel.has(id) || S.sel.size > 1) select([id]); }
});
stage.addEventListener('pointermove', e => {
  S.mouse = { x: e.clientX, y: e.clientY };
  const d = S.drag; if (!d) return;
  if (d.kind === 'pan') {
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 3) return;
    d.moved = true; stage.classList.add('panning'); setCam(d.cx + e.clientX - d.x0, d.cy + e.clientY - d.y0, S.cam.k, false);
  } else if (d.kind === 'size') { if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return; d.moved = true; setW(d.id, d.w0 + (e.clientX - d.x0) / S.cam.k); }
  else if (d.kind === 'box') {
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return; d.moved = true;
    const r = stage.getBoundingClientRect(), x0 = Math.min(d.x0, e.clientX), y0 = Math.min(d.y0, e.clientY), x1 = Math.max(d.x0, e.clientX), y1 = Math.max(d.y0, e.clientY);
    marquee.hidden = false; marquee.style.cssText = `left:${x0 - r.left}px;top:${y0 - r.top}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    const a = toWorld(x0, y0), b = toWorld(x1, y1), hit = S.g.nodes.filter(n => n.x < b.x && n.x + wOf(n) > a.x && n.y < b.y && n.y + (S.h[n.id] || 100) > a.y).map(n => n.id);
    S.sel = new Set([...d.base, ...hit]); S.link = null; renderNodes();
  } else if (d.kind === 'wire') {
    const w = toWorld(e.clientX, e.clientY); d.x = w.x; d.y = w.y;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
    d.moved = true;
    nodesEl.querySelectorAll('.port.snap').forEach(p => p.classList.remove('snap'));
    const s = snapTarget(d, e.clientX, e.clientY); d.snap = s ? { id: s.id, side: s.side, t: s.t } : null; if (s) s.el.classList.add('snap');
    drawWires();
  } else if (d.kind === 'move') {
    const dx = (e.clientX - d.x0) / S.cam.k, dy = (e.clientY - d.y0) / S.cam.k;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
    if (!d.moved) {
      d.moved = true; stage.classList.add('moving');
      const c = d.alt ? grab() : null;
      if (c) {                                          // 按住 Alt 拖：这时才复制一份，拖走的是副本（只点不拖不会多出东西）
        d.ids = paste(null, 0, 0, c); d.at = d.ids.map(i => ({ id: i, x: N(i).x, y: N(i).y })); d.dup = true;
        S.sel = new Set(d.ids); S.manual = true; judge(); renderChain();
      }
      drawToolbox();
    }
    d.at.forEach(a => { const n = N(a.id); n.x = Math.round(a.x + dx); n.y = Math.round(a.y + dy); const el = els[a.id]; el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; });
    d.hot = d.ids.length === 1 ? hotLink(N(d.ids[0]), toWorld(e.clientX, e.clientY)) : null;
    drawWires();
  }
});
/* 拖报告的右下角：只改宽，高由里面的内容定。拖的时候画面、别的节点都不动；松手以后才量新的高，下面的东西让开。画面始终不动，也不占一步撤销 */
function setW(id, w) { S.rw[id] = Math.round(clamp(w, MINW, MAXW)); const n = N(id); els[id].style.width = wOf(n) + 'px'; seat(n, els[id]); seatPorts(n); S.h[id] = els[id].offsetHeight; drawWires(); }
function resized() { const h0 = Object.assign({}, S.h); S.hold = true; try { renderNodes(); R.render(); sized(); } finally { S.hold = false; } synced(() => (S.manual ? pushDown(h0) : arrange())); renderChain(); }
function endDrag(e) {
  const d = S.drag; if (!d) return; S.drag = null;
  stage.classList.remove('panning', 'moving');
  if (d.kind === 'pan') { if (!d.moved && e.type === 'pointerup') { if (S.sel.size || S.link) select([]); } else { if (d.moved) S.camTouched = true; drawToolbox(); } }
  else if (d.kind === 'size') { if (d.moved) resized(); }
  else if (d.kind === 'box') { marquee.hidden = true; renderChain(); if (d.ctx && !d.moved && e.type === 'pointerup') blankMenu(d.ctx); }
  else if (d.kind === 'wire') {
    clearPorts(); say('');
    const client = { x: e.clientX, y: e.clientY }, under = document.elementFromPoint(e.clientX, e.clientY), overNode = under && under.closest && under.closest('.node');
    if (e.type === 'pointerup' && !d.moved && d.from && !d.detached) { renderChain(); if (d.t === 'hand') return; openRep(d.from, d.t); return; }      // 只点了一下输出口：显示它的报告
    if (e.type !== 'pointerup' || !d.moved) { renderChain(); return; }
    const toRep = isRep(d.origin) && (!d.snap || isRep(d.snap.id)) || isRep(d.to) || !!(d.snap && isRep(d.snap.id) && !d.detached), manual = () => { if (!toRep) S.manual = true; };                     // 自己动过线：以后不替他重新摆（改报告看哪一步不算）
    if (d.snap) {
      if (d.detached && d.snap.id === d.origin) { renderChain(); return; }            // 拔下来又插回原处
      if (d.detached) G.disconnect(S.g, d.detached);
      const r = d.from ? G.connect(S.g, d.from, d.snap.id, d.t) : G.connect(S.g, d.snap.id, d.to, isRep(d.to) ? d.snap.t : d.t);
      if (!r.ok) say('不可连接', true, false, r.why); else manual();
      const rid = r.ok && d.t !== 'hand' && (d.from ? d.snap.id : d.to); if (rid && isRep(rid)) { S.rep = rid; if (!G.inLink(S.g, rid, 'hand')) G.linkHand(S.g, rid); }      // 接到报告上：它就是现在这个，手牌线一起接好，和点眼睛出来的一样
      if (r.ok && d.detached && isRep(d.origin) && isRep(d.snap.id)) say(`已改接 · ${BACK}`);
      refresh({ layout: false, fit: false });         // 自己拉的线：节点留在原地，不替他挪
      if (r.ok && isRep(d.from ? d.snap.id : d.to)) { const look = [d.from ? d.snap.id : d.to, !d.detached && (d.from || d.snap.id)].filter(Boolean).map(headOn); show(null, null, { order: look }); }      // 只保证刚接上的报告、它接的那个节点标题栏看得见；报告变高推下去的不追
    } else if (d.bad) {                               // 松在一个接不了的口上
      const kind = d.bad.t !== d.t && !isRep(d.bad.id); say(kind ? '接口类型不符' : '不可连接', true, false, kind ? `这个接口是“${PORTS[d.bad.t].name}”，这根线是“${PORTS[d.t].name}”` : (d.from ? G.canConnect(S.g, d.from, d.bad.id, d.t) : G.canConnect(S.g, d.bad.id, d.to, d.t)).why || ''); renderChain();
    } else if (overNode) {                            // 松在一个接不上的节点上：说原因
      const id = overNode.dataset.id, c = d.from ? G.canConnect(S.g, d.from, id, d.t) : G.canConnect(S.g, id, d.to, d.t);
      if (!c.ok) say('不可连接', true, false, c.why); renderChain();
    } else if (d.detached) { G.disconnect(S.g, d.detached); manual(); say(`已断开 · ${BACK}`); refresh({ layout: false }); }
    else { const w = toWorld(e.clientX, e.clientY); renderChain(); openPal(w, client, { from: d.from, to: d.to, t: d.t }); }
  } else if (d.kind === 'move') {
    if (!d.moved) { if (d.solo) select([d.solo]); else drawToolbox(); return; }
    const l = d.hot && linkOfKey(d.hot), ins = !!(l && G.insertOn(S.g, d.ids[0], l));
    if (ins) { const n = N(d.ids[0]), q = n.type === 'lock' && n.p.rows; if (q && q.length === 1 && q[0].factor === 1 && q[0].cls.join() === G.AIR && !q[0].hands.length) { judge(); freshLock(n.id); } }
    if (ins && !d.wasManual) { S.manual = false; refresh(); show(d.ids[0]); return; }   // 之前一直是自动摆的：插进去之后照样自动摆（按住 Alt 拖副本进来也一样）
    S.manual = true;
    if (ins) settle(d.ids[0]);
    refresh({ layout: false }); if (ins) show(d.ids[0]);
  }
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
/* 滚轮、触控板。按住 ⌘ / Ctrl（双指捏合浏览器也报成 ctrlKey）：在哪儿都是缩放。
   直接滚：鼠标在报告上是上下挪画布，到报告的顶边、底边为止；在别处是缩放。横着滚是左右挪。触控板双指滑在别处照旧是平移。“⋯”里换成“平移”以后，直接滚在哪儿都是平移 */
stage.addEventListener('wheel', e => {
  e.preventDefault();
  closeMenu(); closePop();                                        // 画面一动，清单就和它的节点对不上了
  const u = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? stage.clientHeight : 1, dx = e.deltaX * u, dy = e.deltaY * u, side = Math.abs(dx) > Math.abs(dy), mouseWheel = e.deltaMode !== 0 || (e.deltaX === 0 && e.wheelDeltaY && Math.abs(e.wheelDeltaY) % 120 === 0);
  const zoom = f => zoomAt(e.clientX, e.clientY, S.cam.k * Math.exp(-dy * f)), nd = e.target.closest('.node'), rep = nd && isRep(nd.dataset.id) && S.wheel !== 'pan' && boxOn(nd.dataset.id);
  if (e.ctrlKey || e.metaKey) zoom(e.ctrlKey && !mouseWheel ? 0.012 : 0.0016);
  else if (rep) { const q = onScreen(rep); if (side) panBy(dx, 0); else panBy(0, dy > 0 ? clamp(q.y1 - (stage.clientHeight - LOWB), 0, dy) : -clamp(LOWT - q.y0, 0, -dy)); }
  else if (S.wheel === 'pan' || !mouseWheel) panBy(dx, dy);
  else if (side) panBy(dx, 0); else zoom(0.0016);
}, { passive: false });
stage.addEventListener('dblclick', e => {
  const t = document.elementFromPoint(e.clientX, e.clientY) || e.target;
  if (downUI[0]) return;                              // 第一下按的是按钮或菜单（按完它就消失了），第二下落在画布上不算
  if (!stage.contains(t) || t.closest('.palette,.menu,.pop,.ov,button,input,.wd,.step,.mid,.toolbox,.port,.rbody')) return;
  const nodeEl = t.closest('.node');
  if (nodeEl) { const n = N(nodeEl.dataset.id); if (isView(n)) openRep(n.id); else if (n.type === 'report' && t.closest('.nh')) maximize(n.id); return; }        // 双击节点：显示它的报告
  if (t.closest('.lk')) return;
  openPal(toWorld(e.clientX, e.clientY), { x: e.clientX, y: e.clientY }, null);
});
[$('#strip'), rpane].forEach(el => el.addEventListener('dblclick', e => { if (S.mode === 'graph' || downUI[0] || e.target.closest('button,input') || el === rpane && e.target.closest('.mc,table,.cls')) return; getSelection().removeAllRanges(); openGraph(); }));      // 最大化时没有标题栏：双击上面那条的空处、或者报告里除了格子和表的地方，还原
stage.addEventListener('contextmenu', e => {
  if (e.target.closest('input')) return;
  e.preventDefault(); if (S.drag && S.drag.kind === 'box') { S.drag.ctx = { x: e.clientX, y: e.clientY }; return; }      // 苹果电脑上按住 Ctrl 点等于右键：拖了就是框选，没拖才出菜单
  closePop();
  const client = { x: e.clientX, y: e.clientY }, nodeEl = e.target.closest('.node'), lk = e.target.closest('.lk,.mid');
  if (nodeEl) { const id = nodeEl.dataset.id; const pt = isRep(id) && e.target.closest('.port.in'), t = pt && pt.dataset.t; if (!S.sel.has(id)) select([id]); nodeMenu(N(id), client, t); }
  else if (lk && lk.dataset.l) { S.sel.clear(); S.link = lk.dataset.l; renderChain(); linkMenu(linkOfKey(lk.dataset.l), client); }
  else blankMenu(client);
});
stage.addEventListener('click', e => {
  const mid = e.target.closest('.mid'); if (mid) { const l = linkOfKey(mid.dataset.l); if (l) addLockOn(l); return; }
  const t = e.target.closest('[data-tb]');
  if (t) { const id = [...S.sel][0]; ({ view: () => toggleRep(id), off: () => toggleOff([id]), dup: duplicate, del: removeSel })[t.dataset.tb](); return; }
  const b = e.target.closest('button'), nodeEl = e.target.closest('.node'); if (!b || !nodeEl || b.closest('.rbody')) return;      // 报告里的按钮归 report.js
  if (S.edit) endEdit(true, false);
  const n = N(nodeEl.dataset.id);
  if (b.dataset.act === 'view') toggleRep(n.id);
  else if (b.dataset.act === 'max') maximize(n.id);
  else if (b.dataset.act === 'shut') shutRep(n.id);
  else if (b.dataset.act === 'fold') toggleFold([n.id]);
  else if (b.dataset.act === 'off') { S.sel = new Set([n.id]); S.link = null; toggleOff([n.id]); }
  else if (b.dataset.act === 'deep') { S.sel = new Set([n.id]); S.link = null; toggleMore(n.id, true); }
  else if (b.dataset.lk != null) lockAt(n.id, G.AIR, n.id, true);
  else if (b.dataset.part) { S.sel = new Set([n.id]); setPart(n, +b.dataset.part); }
  else if (b.dataset.act === 'swstop') K.halt();
  else if (b.dataset.act === 'swgo') K.resume();
  else if (b.dataset.act === 'more') { S.sel = new Set([n.id]); S.link = null; toggleMore(n.id); }
  else if (b.dataset.step) { S.sel = new Set([n.id]); stepRowBy(n, b.closest('[data-row]').dataset.row, +b.dataset.step); renderChain(); }
  else if (b.dataset.bet != null) { S.sel = new Set([n.id]); const v = b.dataset.bet; if (!setBet(n.id, v === 'x' || v === 'allin' || v[0] === 'b' ? v : +v)) renderChain(); }
  else if (b.dataset.see) { S.sel = new Set([n.id]); S.link = null; setStep(n.id, b.dataset.see); renderChain(); }
  else if (b.dataset.set != null) { S.sel = new Set([n.id]); const [k, v] = b.dataset.set.split(':'); if (!setLine(n.id, { [k]: v === '' ? undefined : k === 'lead' && v !== 'allin' ? +v : v })) renderChain(); }
  else if (b.dataset.own != null) startEdit(n.id, 'opp');
  else if (b.getAttribute('aria-disabled') === 'true') select([n.id]);      // 没接上的：只选中这个节点，设置不变
  else if (b.dataset.pick) { const row = b.dataset.pick; S.sel = new Set([n.id]); renderChain(); if (shutPick === n.id + '|' + row) { shutPick = null; return; } openRow(n, row); }
});
nodesEl.addEventListener('mousedown', e => {          // 用鼠标点节点里那几行设置的按钮：焦点放在节点上，不留在按钮上。这样接着按方向键还是挪节点，不会悄悄改掉设置
  const b = e.target.closest('.wd button,.step button,.lkq button,.swb button,.mrb,.port.out'), el = b && b.closest('.node'); if (!el || e.button !== 0) return;
  e.preventDefault(); focusNodeEl(el.dataset.id);
});
[nodesEl].forEach(box => {                            // 正在填数：回车确认，Esc 取消，别的键都是打字
  box.addEventListener('input', e => { if (S.edit && e.target.matches('[data-edit]')) { S.edit.text = e.target.value; e.target.classList.remove('bad'); } });
  box.addEventListener('keydown', e => {
    if (!e.target.matches('[data-edit]') || e.isComposing || e.keyCode === 229) return;
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); endEdit(e.key === 'Enter', true); }
  });
  box.addEventListener('focusout', e => { if (!S.quiet && S.edit && e.target.matches('[data-edit]')) endEdit(true, false); });
});
nodesEl.addEventListener('focusin', e => {            // 键盘走到一个节点上：选中它，并让它进到画面里
  if (S.quiet) return;                                // 重画后把焦点还回去、鼠标点设置后把焦点放到节点上：都不算
  const el = e.target.closest('.node'); if (!el || !e.target.matches(':focus-visible')) return;
  const id = el.dataset.id;
  if (e.target === el) { select([id]); show(id, null, { full: true }); }
  else if (!(S.sel.size === 1 && S.sel.has(id))) select([id]);    // 键盘走到节点里的按钮上：选中的也跟着换成这个节点，免得按 Delete 删掉的是另一个
});

/* ---------- 键盘 ---------- */
palIn.addEventListener('input', () => { S.pal.cur = 0; drawPal(); });
palIn.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;     // 正在用输入法打字：回车、Esc 是给输入法的
  const list = palItems();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); S.pal.cur = (S.pal.cur + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % Math.max(1, list.length); drawPal(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (list[S.pal.cur]) pickPal(list[S.pal.cur].t); }
  else if (e.key === 'Escape') { e.preventDefault(); closePal(); stage.focus({ preventScroll: true }); }
  e.stopPropagation();
});
menu.addEventListener('keydown', e => {
  const bs = [...menu.querySelectorAll('button:not(:disabled)')], i = bs.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
  else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); const back = menu._back; closeMenu(); if (back) focusPick(back); else stage.focus({ preventScroll: true }); }   // Tab 也收起清单，焦点还给打开它的按钮
  e.stopPropagation();
});
document.addEventListener('keydown', e => {
  const a = document.activeElement, typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
  if (typing) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), ids = [...S.sel];
  if (mod && !S.drag && (k === 'z' || k === 'y')) { e.preventDefault(); (k === 'y' || e.shiftKey ? redo : undo)(); return; }      // 撤销、重做到处都能用：焦点在报告里、顶栏里，节点串收着，都一样
  if (S.pop) { popKeydown(e); return; }      // 格子开着：键盘归它
  if (e.key === 'Escape' && !S.drag && (!menu.hidden || !palette.hidden)) { closeMenu(); closePal(); return; }
  if (S.mode !== 'graph') { if (e.key === 'Escape' && !S.edit) openGraph(); return; }
  const hit = fn => { e.preventDefault(); fn(); };
  if (e.key === 'Escape') {
    const d = S.drag;
    if (d && d.kind === 'size') { S.drag = null; if (d.was) S.rw[d.id] = d.was; else delete S.rw[d.id]; resized(); }
    else if (d && d.kind === 'wire') { S.drag = null; clearPorts(); say(''); renderChain(); }
    else if (d && d.kind === 'move') {                // 拖到一半按 Esc：放回原处；按住 Alt 拖出来的副本一并去掉
      S.drag = null; stage.classList.remove('moving');
      if (d.dup) { d.ids.forEach(id => G.removeNode(S.g, id)); S.manual = d.wasManual; S.sel.clear(); }
      else d.at.forEach(p => { const n = N(p.id); if (n) { n.x = p.x; n.y = p.y; if (els[p.id]) { els[p.id].style.left = p.x + 'px'; els[p.id].style.top = p.y + 'px'; } } });
      refresh({ commit: false, layout: false });
    }
    else if (!d && (S.sel.size || S.link)) select([]);
    return;
  }
  if (S.drag || (a && a.closest && a.closest('.bar,.rbody'))) return;      // 正拖着东西，或者焦点在报告、顶栏里：别的键不是给画布的
  if (!e.key.startsWith('Arrow')) flushNudge();
  if (mod && (k === 'c' || k === 'd') && ids.some(id => N(id).type === 'hand') && ids.every(id => TYPES[N(id).type].one)) return hit(() => say('手牌节点限 1 个'));
  if (mod && k === 'c') { if (copy()) { e.preventDefault(); say(`已复制 ${S.clip.nodes.length} 个节点`); } return; }
  if (mod && k === 'v') return hit(() => { if (!S.clip) return; S.manual = true; const o = S.mouse && document.elementFromPoint(S.mouse.x, S.mouse.y), r = o && stage.contains(o) && !o.closest('.node,.ov') ? toWorld(S.mouse.x, S.mouse.y) : null; placed(paste(r), r); });
  if (mod && k === 'd') return hit(duplicate);
  if (mod && k === 'b') return hit(() => toggleOff(ids));
  if (mod && k === 'a') return hit(() => select(S.g.nodes.map(n => n.id)));
  if (mod) return;
  if (e.altKey && e.code === 'KeyC') return hit(() => toggleFold(ids));      // 苹果电脑上 Option+C 打出来的是“ç”，所以认键位不认字符
  if (e.key === 'Delete' || e.key === 'Backspace') return hit(removeSel);
  if (k === 'f' || e.key === '.') return hit(() => fit(true, true));
  if ((e.key === 'Enter' || e.key === ' ') && a && a.matches('.port.out') && a.dataset.t !== 'hand') return hit(() => openRep(a.closest('.node').dataset.id, a.dataset.t));      // 焦点在输出口上：等于点它
  if (e.key === 'Enter' && ids.length === 1 && (a === els[ids[0]] || a === stage || a === document.body)) { const n = N(ids[0]); if (n && isView(n)) hit(() => openRep(n.id)); return; }
  if ('1234'.includes(e.key)) { const v = viewables().find(x => x.type === ['pre', 'flop', 'turn', 'river'][+e.key - 1]); if (v) hit(() => goStep(v.id)); return; }   // 和顶栏那排用同一个规则
  const row = a && a.closest && a.closest('.wd,.step'), rowNode = row && row.closest('.node');
  if (rowNode && e.key.startsWith('Arrow')) {      // 焦点在节点的一行设置上：左右键改这一行的值，不挪节点
    const n = N(rowNode.dataset.id), name = row.dataset.row, d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (!n) return;
    if (d) return hit(() => stepRowBy(n, name, d));
    if (e.key === 'ArrowDown' && a.dataset.pick) return hit(() => openRow(n, name));       // 下键：点开清单或格子
    return;
  }
  if (e.key.startsWith('Arrow') && ids.length) {
    const s = e.shiftKey ? 32 : 8, dx = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, dy = e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0;
    return hit(() => {                                // 连着按的方向键只存成一步：停下 0.4 秒后再存
      ids.forEach(id => { const n = N(id); n.x += dx; n.y += dy; }); S.manual = true; refresh({ layout: false, commit: false });
      clearTimeout(S.nudgeT); S.nudgeT = setTimeout(() => { S.nudgeT = 0; hist.commit(S.g); syncBar(); }, 400);
    });
  }
});

/* ---------- 顶栏、画布上那行工具、最大化时上面那条 ---------- */
$('#btnChg').addEventListener('click', () => { if (shutPick === '#btnChg') { shutPick = null; return; } const n = viewLine().find(x => x.type === 'pre') || S.g.nodes[0]; if (n) openPop(n.id, 'chg', '#btnChg'); });
$('#barHand').addEventListener('click', e => { const b = e.target.closest('[data-bar]'); if (!b) return; if (shutPick === 'bar') { shutPick = null; return; } const [row, id] = b.dataset.bar.split('|'); goRow(id, row); });
$('#steps').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) goStep(b.dataset.view); });
$('#btnMore').addEventListener('click', () => dropMenu('#btnMore', topMenu));
$('#btnMenu').addEventListener('click', () => dropMenu('#btnMenu', graphMenu));
$('#strip').addEventListener('click', e => { if (e.target.closest('#hist')) return; const b = e.target.closest('[data-chain]'); if (b) { const n = N(b.dataset.chain); if (isView(n) && E(n.id).st === 'ok') setView(n.id); focusNode(n.id); } });      // 街名：还原，报告也换到那条街，和顶栏一样；那个节点放进画面
$('#btnOpen').addEventListener('click', openGraph);
$('#btnAll').addEventListener('click', () => fit(true, true));
$('#btnEx').addEventListener('click', () => dropMenu('#btnEx', exMenu)); $('#btnIn').addEventListener('click', () => { if (window.INTAKE) INTAKE.open(); });
$('#sides').addEventListener('click', e => { const b = e.target.closest('[data-side]'); if (b) { select([b.dataset.side]); show(b.dataset.side, null, { full: true }); } });
$('#btnUndo').addEventListener('click', undo); $('#btnRedo').addEventListener('click', redo);
$('#btnUndo').title = `撤销（${MOD}Z）`; $('#btnRedo').title = `重做（${MAC ? '⌘⇧Z' : 'Ctrl Shift Z'}）`;
$('#btnAdd').addEventListener('click', () => { if (shutPick === '#btnAdd') { shutPick = null; return; } const r = stage.getBoundingClientRect(), c = { x: r.left + 26, y: r.top + 44 }; openPal(null, c, null); });
rpane.addEventListener('scroll', () => { if (!menu.hidden && menu._back && menu._back.q && rpane.contains($(menu._back.q))) closeMenu(); });      // 从报告里点开的说明：报告一滚就收起
addEventListener('resize', () => {
  closeMenu(); closePop(); barSteps(); S.hold = true; try { renderNodes(); R.render(); sized(); if (!S.manual) synced(arrange); } finally { S.hold = false; } renderChain(); if (!S.camTouched) { if (S.mode === 'graph') fit(false); else S.fitted = false; }
});

/* ---------- 开始 ---------- */
R.init({
  pane: rpane, reps: () => reps().map(n => n.id), cur: () => repId(), sized, graph: () => S.g, evals: () => S.ev, viewId, viewOut,
  /* 锁的就是节点上那个尺度时，动作不再写一遍 */
  lockSay: id => { const n = N(id), l = lockRowsNow(n), d = G.lockStreet(S.g, id), same = !d || G.sameBet(n.p.act == null ? d.p.opp : n.p.act, d.p.opp); return [lockWho(n), !same && `<i class="la">${lockAct(n)}</i>`, swOn(n) ? swSpan(swOn(n)) : l.length === 1 ? freqNow(l[0]) : lockFreq(n)].filter(Boolean).join(' '); },
  title: id => (N(id) ? titleOf(N(id)) : ''),
  stepSay, keep, dropMenu, routes, lockFrom, lockedCls, sweep: swView, sweptBy: swBy, step: viewStep, go: (id, rid) => setView(id, 'res', undefined, undefined, rid), flip: flipView, hero: () => { return heroNow(); }, group: id => groupAt(id),
});
judge();
app.classList.add('boot');
const Q = new URLSearchParams(location.search);
/* 换多档写在网址里：sw=card 换河牌；sw=size 换河牌下注尺度；sw=r0-30-3 河牌前面那个锁定的频率从 0% 到 30%、每 3%（t 转牌、f 翻牌）。
   锁定的内容跟在后面，用 ~ 隔开：a 锁哪个动作（x、allin、1.5、b33），i 哪些牌（0~8 是第几类，或 AKo 这样的牌型），v 关掉换多档以后的频率（几个数按 i 的顺序），c 差额只调整过牌。不写就是空气 / A高、那条街现在的下注尺度 */
function sweepText() {
  const w = S.g.sweep, n = w && N(w.id); if (!n) return ''; if (w.row !== 'how') return w.row === 'card' ? 'card' : 'size'; const d = G.lockStreet(S.g, n.id); if (!d) return '';
  const it = G.lockItems(n.p); return [`${d.type[0]}${w.from}-${w.to}-${w.step}`, n.p.act == null ? '' : 'a' + n.p.act, 'i' + it.map(r => (r.cls[0] ? G.CLASSES.indexOf(r.cls[0]) : r.hands[0])).join('.'), 'v' + it.map(r => (r.to != null ? G.pctOf(r.to) : 'x' + G.pctOf(r.factor))).join('.'), n.p.spill === 'check' ? 'c' : ''].filter(Boolean).join('~');
}
function readSweep(t) {
  if (t === 'card' || t === 'size') { S.g.sweep = { id: 'river', row: t === 'card' ? 'card' : 'opp' }; refresh(); return; }
  const [head, ...rest] = t.split('~'), m = /^([ftr])(\d+)-(\d+)-(\d+)$/.exec(head); if (!m) return; const w = { from: +m[2], to: Math.min(100, +m[3]), step: +m[4] }; if (G.sweepBad(w)) return;
  const to = { f: 'flop', t: 'turn', r: 'river' }[m[1]], get = k => { const x = rest.find(y => y[0] === k); return x == null ? null : x.slice(1); }, a = get('a'), i = get('i'), v = (get('v') || '').split('.');
  let n = locksOn(N(to))[0]; if (!n) n = addLockOn(G.inLink(S.g, to, 'opp'), { classes: [G.AIR], factor: 0.5 });
  if (a != null) { const x = a === 'x' || a === 'allin' || a[0] === 'b' ? a : +a, ok = x === 'x' || (to === 'river' ? x === 'allin' || (x >= 0.1 && x <= 3) : TYPES[to].opts.includes(x)); if (ok) n.p.act = x; }
  if (i != null) { const rows = i.split('.').map((x, k) => { const c = /^[0-8]$/.test(x) ? G.CLASSES[+x] : null, f = /^x?\d+$/.test(v[k] || '') ? (v[k][0] === 'x' ? { factor: +v[k].slice(1) / 100 } : { to: Math.min(100, +v[k]) / 100 }) : { factor: 1 }; return c ? Object.assign({ cls: [c], hands: [] }, f) : G.CELLS.includes(x) ? Object.assign({ cls: [], hands: [x] }, f) : null; }).filter(Boolean); if (rows.length) { n.p.rows = G.lockItems({ rows }); n.p.spill = rest.includes('c') ? 'check' : 'prop'; } }
  G.norm(n); S.sel.clear(); S.g.sweep = Object.assign({ id: n.id, row: 'how' }, w); refresh();
}
/* 手牌节点写在网址里：h=AhTd 是哪手牌（默认那手不写）；g= 加了哪一组：suit 同一格的花色，type 同牌型，own 自己点，后面用 ~ 隔开：c 点了哪些格子（cATo.KQs），x 去掉了哪几手（xAcTd.AhTs） */
function handText() { const p = handN() && handN().p; return p ? { h: p.hero === G.HERO ? '' : p.hero, g: !p.group ? '' : [p.group, p.group === 'own' && (p.cells || []).length ? 'c' + p.cells.join('.') : '', (p.off || []).length ? 'x' + p.off.join('.') : ''].filter(Boolean).join('~') } : { h: '', g: '' }; }
function readHand(h, g) {
  const n = handN(); if (!n) return; const ok = x => { try { return /^([2-9TJQKA][shdc]){2}$/.test(x) && G.combosOf(G.cellOf(x) || '').includes(x); } catch (e) { return false; } };
  if (h) { const hi = c => G.RANKS.indexOf(c[0]) * 4 + G.SUITS.indexOf(c[1]), a = h.slice(0, 2), b = h.slice(2, 4), x = h.length !== 4 ? null : [hi(a) <= hi(b) ? a + b : b + a].find(ok); if (x && !G.handCards(x).some(c => usedCards().has(c))) n.p.hero = x; else S.badHand = x ? '网址里的手牌有一张已在公共牌' : '网址里的手牌认不出'; }      // 两张写反了也认；认不出、撞了牌：打开以后说一声
  const [k, ...r] = (g || '').split('~'); if (!GRPS[k]) return; n.p.group = k; const get = c => { const x = r.find(y => y[0] === c); return x ? x.slice(1).split('.') : []; }, cs = get('c'), off = get('x').filter(x => /^([2-9TJQKA][shdc]){2}$/.test(x)); if (k === 'own') n.p.cells = G.CELLS.filter(c => cs.includes(c)); if (off.length) n.p.off = off;
}
function putURL() {                                    // 换多档、手牌、加的那一组变了：网址跟着变，刷新能还原。没动过就不碰网址
  if (!S.ready || S.g.nodes.some(n => n.p.seen)) return; const q = new URLSearchParams(location.search), w = Object.assign({ sw: sweepText() }, handText()), ks = Object.keys(w).filter(k => (q.get(k) || '') !== w[k]); if (!ks.length) return; ks.forEach(k => { if (w[k]) q.set(k, w[k]); else q.delete(k); });
  try { const s = q.toString().replace(/%7E/g, '~'); history.replaceState(null, '', (s ? '?' + s : location.pathname) + location.hash); } catch (e) {}
}
function start(pos, kept) {                                  // 网址可以直接带上状态：pos=CO 表示他在哪个位置（BTN / CO / HJ / UTG）；不写 m 或 m=graph 打开就是画布，m=report 是报告最大化（窗口窄于 620 时不写也最大化）；lock=f1t2r1 表示翻牌、转牌、河牌上他的打法锁成哪一档（1 少一半，2 不做），锁定插在那条街前面；bet=fxt1r0 表示各街他怎么下注；v=flop 表示开着翻牌的报告（几个用逗号隔开），v=flop.you、v=flop.opp 看翻牌的 Hero 范围、对手范围，v=flop.lock 看翻牌前面那个锁定
  const lk = Q.get('lock') || '', bt = Q.get('bet') || '';
  if (kept) { S.g = kept; refresh(); } else {
  if (pos !== G.HOME) Object.assign(N('pre').p, G.posPatch(pos));
  [['f', 'pre', 'flop'], ['t', 'flop', 'turn'], ['r', 'turn', 'river']].forEach(([c, from, to]) => {
    const m = lk.match(new RegExp(c + '([12])')), l = m && S.g.links.find(x => x.from === from && x.to === to && x.t === 'opp');
    let k = null; if (l) k = addLockOn(l, { classes: [G.AIR], factor: G.LVF[+m[1]] });
    const b = bt.match(new RegExp(c + '([x\\d])')), o = TYPES[to].opts.filter(x => x !== 'x');      // 数字是第几个下注大小，从 0 数起；x 是过牌
    if (b) { const v = b[1] === 'x' ? 'x' : o[+b[1]]; if (v != null && TYPES[to].opts.includes(v)) { N(to).p.opp = v; if (k) k.p.act = v; } }      // 一起写了 bet：锁的就是 bet 里那个动作
  });
  S.sel.clear();
  /* bb=：Hero 选了什么。fF、tF 翻牌、转牌弃牌；l0 l1 lA 河牌领打 33%、75%、全下；rF rC rR rA 河牌面对下注弃牌、跟注、加注、全下 */
  const hb = Q.get('bb') || ''; if (/fF/.test(hb)) N('flop').p.resp = 'F'; if (/tF/.test(hb)) N('turn').p.resp = 'F';
  { const l = hb.match(/l([01A])/), r = hb.match(/r([FCRA])/); if (l) N('river').p.lead = { 0: 0.33, 1: 0.75, A: 'allin' }[l[1]]; if (r) N('river').p.resp = r[1]; }
  readHand(Q.get('h'), Q.get('g')); if (lk || bt || hb || Q.get('h') || Q.get('g') || pos !== G.HOME) refresh();
  readSweep(Q.get('sw') || ''); halfLocks(); }
  (Q.get('v') || '').split(',').forEach((w, i) => { const go = i ? openRep : setView, [id, t] = w.split('.'), l = t === 'lock' && N(id) && G.inLink(S.g, id, 'opp'); if (l && N(l.from).type === 'lock') go(l.from, 'opp'); else if (N(id)) go(id, ['you', 'opp'].includes(t) ? t : 'res'); const s = /^s([1-4])$/.exec(t || ''); if (s && N(id) && TYPES[N(id).type].cat === 'solve') setStep(id, ['you1', 'opp', 'you2', 'opp2'][s[1] - 1]); });      // v=river.s2：看河牌节点的第二行
  hist.reset(S.g);
  S.ready = true; solve();                            // 网址里的设置都放好了才开算，正在看的那张河牌最先出来
  S.rep = null; S.camTouched = S.fitted = false; setMode(Q.get('m') === 'report' || (innerWidth < 620 && Q.get('m') !== 'graph' && location.hash !== '#graph') ? 'report' : 'graph');
  if (kept) { say('已恢复上次', false, true, '重来：“⋯”里的“从头开始”'); S.hintT = setTimeout(() => say(''), 9000); }
  if (S.badHand) say('手牌参数无效', true, true, `${S.badHand}，用的是图上现在这手`);
  requestAnimationFrame(() => requestAnimationFrame(() => app.classList.remove('boot')));
}
{
  const p = (Q.get('pos') || '').toUpperCase(), pos = G.SEATS.includes(p) ? p : G.HOME;
  const last = window.KEEP && KEEP.peek(!!Q.get('path')), miss = last ? last.seats.filter(k => !K.has(k)) : [];      // 刷新之前、上次关掉之前的那张
  if (last) Promise.all(miss.map(k => K.load(k))).then(() => start(G.HOME, last.g), () => start(G.HOME));
  else if (K.has(pos)) start(pos);
  else K.load(pos).then(() => start(pos), e => { start(G.HOME); setMode('graph'); say(`${noLoad(pos)} · 已用 ${G.HOME}`, true, true, e.message); });      // 读不到那个位置：照按钮位打开，在画布上说一声（那句话写在画布左下角）
}
window.__app = { applyDraft, undo, look: (rid, el) => { if (rid && N(rid) && el && els[rid] && els[rid].contains(el)) show(null, null, { order: [boxIn(rid, el)] }); }, loadHand, openGraph: openGraph1, setSweep, setHero: h => !!handN() && setP(handN().id, { hero: h }), setGroup: (k, cells) => setP(handN().id, Object.assign({ group: k || undefined, off: undefined }, cells ? { cells } : {})), groupAt, goStep, goRow, example, handN, S, G, refresh, setMode, fit, setView, setP, setPos, setBet, setLine, setStep, viewStep, setCard, toReal, changes,
  setFactor: (id, v) => setP(id, { factor: clamp(Math.round(v), 0, 200) / 100 }), addLockOn: l => addLockOn(l, { classes: [G.AIR], factor: 0.5 }),      // 这两个只给自测用：网址里 lock=f1 那种写法（空气乘几倍）
  select, hist, tidy, els, focusNode, wOf, reps, repId, viewId, viewOut, openRep, toggleRep, setRep, maximize, show };
})();
