/* 节点上的设置 → engine.js 算出来的结果。不碰页面，node 里也能跑。
   翻前、翻牌、转牌：solve() 当场算完。河牌：solve() 只检查算不算得了，真正的求解由 follow() 去算，只算节点上那一张，开着报告的河牌节点各算各的。
   按设置记着算过的：设置没变就不重算。两个节点设置一样，用的是同一份。 */
(function (root) {
'use strict';
const NODE = typeof module !== 'undefined' && !!module.exports;
const E = NODE ? require('./engine.js') : root.ENGINE, G = NODE ? require('./graph.js') : root.GRAPH;

/* 翻前两边的范围：169 个牌型各留下来多少（0~100），没改过的样子。他每个位置各一份：baseOf('CO') → { you, opp } */
const bases = {};
const baseOf = pos => bases[pos] || (bases[pos] = makeBase(E.treeOf(pos)));
function makeBase(tree) { const BASE = {}; [['you', 0, tree.T.w0], ['opp', 1, tree.T.w1]].forEach(([who, p, w]) => {
  const t = {}; tree.hands[p].forEach((h, i) => { const c = E.cellOf(h), a = t[c] = t[c] || [0, 0]; a[0] += w[i]; a[1]++; });
  BASE[who] = G.CELLS.map(c => (t[c] ? t[c][0] / t[c][1] * 100 : 0));
}); return BASE; }
G.useBase(baseOf);

const memo = new Map(), R = {};                       // memo：设置 → 结果；R：节点 id → 它现在用的那一份
function once(key, make) {
  let v = memo.get(key); if (v) memo.delete(key); else v = make();
  memo.set(key, v); if (memo.size > 300) memo.delete(memo.keys().next().value);
  return v;
}
const NONE = '对手范围为空', NOYOU = 'Hero 范围为空', FEW = 0.005, dead = {};      // dead：街节点 id → 接在它前面、选的牌他走到这里一手都没有的锁定
const range = p => JSON.stringify(Object.keys(p || {}).sort().map(k => [k, p[k]]));
const sum = a => a.reduce((t, x) => t + x, 0);
/* ---------- 一组手牌 ----------
   meOf：这一步换成另一手牌，和单独换成它时报告里用的是同一份解、同一个算法（河牌一次求解里 Hero 范围内每手牌都有）。查不到（不在范围里、撞牌）是 null。at：'you2' 面对下注，'you1' 先行动（只有河牌） */
function meOf(id, hand, at) {
  const r = R[id]; if (!r) return null; if (r.rep) return at === 'you1' ? null : r.rep.meOf(hand);
  const j = job(id), z = j && j.get(r.card), h = E.canon(hand); if (!z || !z.ok || z.err || !z.now || G.handCards(h).some(c => r.board.concat(r.card).includes(c))) return null;
  if (at === 'you1') { const n = z.now.more[''], i = z.now.i0.get(h); return !n || n.p || i === undefined ? null : { codes: n.acts, evs: n.ev.map(a => (a[i] === a[i] ? a[i] : null)), mix: n.s.map(a => a[i]) }; }
  return E.answer(z.now, h, j.label);
}
/* 这手牌挡掉对手下注范围里多少组合：big 比它大的（价值），small 比它小的（诈唬）。算法就是 job.versus，每份解每手牌只算一次 */
const blk = new WeakMap();
function blocks(id, hand) {
  const r = R[id], j = job(id), z = j && j.get(r.card), x = z && z.ok && !z.err && z.now; if (!x) return null; let m = blk.get(x); if (!m) blk.set(x, m = {}); const k = j.label + hand; if (m[k]) return m[k];
  const V = j.versus(r.card, 'X', hand), a = x.x.acts.indexOf(j.label); if (!V) return null; const o = m[k] = { big: 0, small: 0 }; V.list.forEach(q => { if (q.hit && q.rel) o[q.rel < 0 ? 'big' : 'small'] += q.w[a]; }); return o;
}
/* 同牌型：在这个牌面上和 hand 同一类，而且 Hero 走到这里还有的手牌。类就是报告“牌型”里那九类；两对以上那一类再按两对、三条、顺子、同花……分开。
   少于千分之一当没有，和 13×13 上一样。返回 { name, hands } */
const CATS = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'], INMIN = 0.001;
const typeKey = (h, bd) => { const c = E.classIdx(h, bd); return c ? 'c' + c : 't' + Math.floor(E.rank7(h, bd) / 1e6); }, typeSay = k => (k[0] === 'c' ? G.show(E.CLASSES[+k.slice(1)]) : CATS[+k.slice(1)]), bdOf = r => (r.rep ? r.rep.board : r.board.concat(r.card));
const typeAt = (id, hand) => { const r = R[id], bd = r && r.kind !== 'pre' && bdOf(r); return !bd || G.handCards(hand).some(c => bd.includes(c)) ? null : typeSay(typeKey(hand, bd)); };      // 这手在这条街的牌面上叫什么
/* Hero 走到这里还有的手牌（河牌）：格子 → 这格还有哪几手。少于千分之一当没有 */
function cellHands(id) {
  const r = R[id]; if (!r || r.rep || !r.wire) return {}; const bd = bdOf(r);
  return once('n' + r.wire.ctx.hero + (r.own || r.preKey) + bd.join('') + JSON.stringify(r.wire.locks), () => { const w = E.riverRanges(r.wire).now[0], all = r.wire.ctx.added ? E.wideHands(r.wire) : E.treeOf(r.wire.ctx.pos).hands[0], o = {}; all.forEach((h, i) => { if (w[i] >= INMIN && !G.handCards(h).some(c => bd.includes(c))) (o[G.cellOf(h)] = o[G.cellOf(h)] || []).push(h); }); return o; });
}
function sameType(id, hand) {
  const r = R[id]; if (!r || r.kind === 'pre') return null; const river = !r.rep, bd = bdOf(r), key = h => typeKey(h, bd), off = h => G.handCards(h).some(c => bd.includes(c)); if (off(hand)) return null;
  return once('t' + r.wire.ctx.hero + (r.own || r.preKey) + bd.join('') + river + JSON.stringify(r.wire.locks) + hand, () => {
    const k = key(hand), m = river ? { hands: E.treeOf(r.wire.ctx.pos).hands[0], w: E.riverRanges(r.wire).now[0] } : r.rep.mine(), all = river && r.wire.ctx.added ? E.wideHands(r.wire) : m.hands;
    return { name: typeSay(k), hands: all.filter((h, i) => m.w[i] >= INMIN && !off(h) && key(h) === k) };
  });
}
/* 沿着线从翻前往后算到这个节点。s 是 graph.js 的 settingsOf()。算不了就返回原因，算好了返回空字符串 */
function solve(id, s) {
  dead[id] = [];
  try {
    const pos = s.pos || E.HOME; let lkd = false, up = false, own = pos + range(s.you) + range(s.opp);      // own：他的位置和后面的全部设置，不带你的手牌（河牌换手牌不用重新求解）
    let r = once('p' + s.hero + own, () => ({ kind: 'pre', wire: E.pre({ hero: s.hero, pos, you: s.you, opp: s.opp }) }));
    s.streets.forEach((st, k) => {
      const all = G.working(s, k).use, gone = once('g' + own + st.type + (st.card || '') + JSON.stringify(all), () => all.filter(l => !E.lockReach(r.wire, st, l)).map(l => l.id)); if (k === s.streets.length - 1) dead[id] = gone;
      const use = all.filter(l => !gone.includes(l.id)), wire = use.reduce((w, l) => E.lock(w, l), r.wire), lk = JSON.stringify(use.map(l => [l.act, l.rows || [l.classes, l.factor], l.spill]));      // 接在这条街前面的锁定，按先后套上
      up = lkd; if (use.length) lkd = true;             // 这条线上有起作用的锁定；up：不算接在这条街前面的
      if (st.type === 'river') {
        const custom = !G.TYPES.river.opts.some(o => G.sameBet(o, st.opp)), skey = own + lk + st.card + (custom || use.some(l => l.act == null) ? st.opp : '');      // 换标准大小不用重新求解（锁定写着锁哪个动作时也不用）
        r = once('r' + s.hero + own + lk + st.card + st.opp, () => {
          const q = E.riverRanges(wire); if (sum(q.now[1]) < FEW) throw new Error(NONE); if (sum(q.now[0]) < FEW) throw new Error(NOYOU);
          return { kind: 'river', wire, skey, card: st.card, opp: st.opp, board: q.board, pot: q.pot, stack: q.stack, label: E.betLabel(st.opp, q.pot, q.stack) };
        });
        r = Object.assign({ lkd, up, preKey: own + st.opp, key: s.hero + skey + '|' + st.card + '|' + st.opp }, r);
      } else {
        own += st.type + lk + (st.card || '') + st.opp; const at = own;
        r = once('s' + s.hero + own, () => {
          const o = E[st.type](wire, { card: st.card, opp: st.opp }); if (o.rep.into.opp < FEW) throw new Error(NONE); if (o.rep.into.you < FEW) throw new Error(NOYOU);
          return { kind: st.type, own: at, before: wire, wire: o.wire, rep: o.rep, opp: st.opp };
        });
      }
    });
    R[id] = r; return '';
  } catch (e) { delete R[id]; return e.message; }
}
solve.dead = id => dead[id] || [];                     // graph.js 的 evaluate 会来问：这些锁定标成“没有变化”
/* 另一手牌在翻牌、转牌上怎么办 */
const repFor = (id, hand) => { const r = R[id]; return once('f' + hand + r.own, () => E[r.kind](Object.assign({}, r.before, { ctx: Object.assign({}, r.before.ctx, { hero: hand }) }), { card: r.rep.card, opp: r.opp }).rep); };

/* 报告要的 EV 和权益（engine.js 汇总好的）。at：'opp' / 'you2' / 'you1'，河牌别的步写求解器里的名字。翻牌、转牌前面改过东西就没有：那些数是原来那份解的 */
const stNo = r => r.rep.act, first = id => { const r = R[id]; return r && r.rep ? once('b' + r.own + r.before.ctx.hero, () => ({ v: E.first(r.before, r.kind, r.rep.card) })).v : null; };
const hasFirst = r => !!r && !!r.rep && (r.kind === 'flop' || r.before.ctx.flopLine === 'x');
function vals(id, at) {
  const r = R[id]; if (!r) return null; if (r.rep) return r.rep.stale ? null : once('v' + r.own + at, () => ({ v: E.streetVals(r.before, r.kind, r.rep.card, stNo(r), at) })).v;
  const j = job(id); return j ? j.vals(r.card, at) : null;
}
const heroEq = (id, hand) => { const r = R[id]; return r && r.rep ? once('e' + r.own, () => ({ f: E.heroEqs(r.before, r.kind, r.rep.card, stNo(r)) })).f(hand || r.before.ctx.hero) : null; };
const treeExpl = id => { const r = R[id]; return r ? E.treeOf(r.wire.ctx.pos).T.solve.expl : null; };      // 整棵树的可剥削度，占底池 %

/* ---------- 河牌的任务 ----------
   F：河牌节点 id → { id, k 设置, job }，每个开着报告的河牌各一份。job 为空是在等（连着改的时候，停下 200 毫秒再开算）。设置一变，旧任务取消；旧任务的通知进来时 F 里已经换了，不理它 */
const hook = { card() {}, done() {}, lock() {}, sweep() {}, routes() {} }, ready = new Set(), WAIT = 200;
const F = new Map(); let last = 0;
function drop(me) { clearTimeout(me.timer); if (me.job) me.job.cancel(); me.fine.forEach(j => j.cancel()); if (F.get(me.id) === me) F.delete(me.id); }
function stop() { [...F.values()].forEach(drop); }
/* ids：报告正在看的节点，一个或几个。wait：这次是小三角、左右键这类会连着按的。extra：id → 要比的另一手牌 */
function follow(ids, wait, extra) {
  const now = Date.now(), quick = now - last < WAIT, on = [...new Set([].concat(ids || []))].filter(id => R[id] && R[id].kind === 'river');
  [...F.values()].forEach(me => { if (on.length ? !on.includes(me.id) : !R[me.id] || R[me.id].key !== me.key) { drop(me); last = now; } });      // 没在看河牌：不开新的；正在算的那个设置没变就让它算完
  const first = !F.size; let any = false;
  on.forEach(id => {
    const r = R[id], x = (extra && extra(id)) || '', k = r.key + '|' + x, had = F.get(id); if (had && had.k === k) return;
    if (had) drop(had); any = true;
    const me = { id, k, key: r.key, r, extra: x || null, job: null, fine: [], raw: {}, timer: 0 }; F.set(id, me);
    if ((wait || (quick && !first)) && !ready.has(r.skey)) me.timer = setTimeout(() => begin(me), WAIT); else begin(me);
  });
  if (any) last = now;
}
/* 算到多细：可剥削度占底池多少（%）。用不用得了 Worker 都一样细，两种打开方式结论才一样。
   “跟盖都行”是按 bb 划的线，所以底池小的时候百分比放宽，折成 bb 还是那么细（不然小底池要多算好几倍时间） */
const FINE = 0.01, POT = 22.825, targetFor = pot => FINE * Math.max(1, POT / pot);
function begin(me) {
  const o = { cards: [me.r.card], target: targetFor(me.r.pot), extra: me.extra ? [me.extra] : [] };
  o.onCard = c => { if (F.get(me.id) === me && me.job) { swap(me, c); hook.card(c); } };
  o.onDone = j => { if (F.get(me.id) !== me || me.job !== j) return; ready.add(me.r.skey); refine(me); hook.done(); };      // 先开细算再通知：页面这一下就能写上“还在细算”
  me.job = E.riverJob(me.r.wire, { card: me.r.card, opp: me.r.opp }, o);
  if (me.job.state !== 'run') ready.add(me.r.skey);
  me.job.cards.forEach(c => swap(me, c));             // 缓存里现成的那些：细算过的直接用细的
}
/* 算完以后在后台再细算，算完换上并通知页面。粗的那一遍结论多半不变，但他很少走到的地方赚亏能差出好几 bb（翻牌把空气锁成 0：粗算亏 7bb，细算接近 0）。
   一共最多三份，每份都只看设置，不看先后点过什么，同样的设置永远是同样的数：
     free   没有河牌锁定的那份（now 没锁定时就用它）
     locked 河牌锁定直接套在 free 上：没锁的手牌、“原来”的数，和没锁定时页面上显示的一个数不差
     base   什么都没改的那份，也走 free 那条路，所以“原来”就是默认页上写的数
   细到哪一档：默认是第一遍的 1/10。线上有锁定的，再一档一档往下，到算稳为止，最多 1/300；他很少下这个大小的，也这样，而且至少到 1/30。
   算稳：再细一档，这手牌的跟注 EV、最好那个动作的 EV 变化都小于 0.05bb */
const RARE = 0.08, NIL = 0.02;                       // 不到 2% 页面只写“低频尺度”，不给数，不用再细
const STEADY = 0.05, LEVELS = [10, 30, 100, 300];
const recs = new WeakMap(), recOf = (raw, k) => { let m = recs.get(raw); if (!m) recs.set(raw, m = {}); return m[k] || (m[k] = { v: null, lv: 0, end: false, ok: false }); };      // 粗算的那份 → { 怎么算的: { v 现在用的, lv 第几档, end 到头了, ok 稳了, ev2 再细一档的跟注 EV } }
const isRare = (lab, ...xs) => xs.some(x => { const b = x && x.betf[lab]; return b != null && b >= NIL && b < RARE; });
const sayOf = (r, x) => E.answer(x, E.canon(r.wire.ctx.hero), r.label), top = a => Math.max(...a.evs.filter(v => v != null));
const near = (a, b) => (!a || !b ? a === b : a.s === 'x' && b.s === 'x' ? true : a.ev != null && b.ev != null && Math.abs(a.ev - b.ev) < STEADY && Math.abs(top(a) - top(b)) < STEADY);
/* 这手牌先行动时过牌几成（0~1）：“过牌后面对下注”这条线它走到多少。很少过牌的，后面各动作的频率没有意义（EV 有） */
const checkOf = (r, x) => { const n = x.more[''], i = x.i0.get(E.canon(r.wire.ctx.hero)), k = n && n.p === 0 ? n.acts.indexOf('X') : -1; return k < 0 || i === undefined ? null : n.s[k][i]; };
const unlock = r => (r.wire.locks.length ? Object.assign({}, r, { wire: Object.assign({}, r.wire, { locks: [] }) }) : r);
/* 一份解的几条路。q = { raw 粗算的那份, mate 另一边（判是不是很少下时一起看）, full 要不要一直算到稳, only, from }。
   o = { prio, extra, live() 还要不要, add(job), on() 有进展, fail() } */
const planOf = (r, raw, q) => { const rare = isRare(r.label, raw, q.mate), full = !!q.full || rare; return { rare, full, k: [q.only || 'now', r.label, r.wire.ctx.hero, full ? 'F' : '', rare ? 'R' : '', q.from ? q.from.key : ''].join('|') }; };
function ladder(r, raw, q, o) {
  const p = planOf(r, raw, q), w = recOf(raw, p.k); if (w.end) return o.on();
  const step = i => {
    try { o.add(E.riverJob(r.wire, { card: r.card, opp: r.opp }, { cards: [r.card], target: targetFor(r.pot) / LEVELS[i], only: q.only || 'now', from: q.from, extra: o.extra || [], prio: o.prio, onDone: j => {
      if (!o.live()) return; const z = j.get(r.card), y = z && z.ok && !z.err && z.now; if (w.end) return o.on();
      if (!y) w.end = true;
      else if (!w.v || w.lv < (p.rare ? LEVELS[1] : 0)) { const a = w.v && sayOf(r, w.v), b = sayOf(r, y); w.v = y; w.lv = LEVELS[i]; if (!p.full || a && b && a.s === 'x' && b.s === 'x') { w.end = true; w.ok = true; } }
      else { const b = sayOf(r, y); if (near(sayOf(r, w.v), b)) { w.end = true; w.ok = true; } else { w.v = y; w.lv = LEVELS[i]; w.end = i + 1 >= LEVELS.length; } }
      if (!w.end) step(i + 1); o.on();
    } })); } catch (e) { w.end = true; o.on(); }
  };
  step(w.v ? LEVELS.indexOf(w.lv) + 1 : 0);
}
/* 这个设置要的几份：raw = { now, pre, base } 都是粗算的。lockd：河牌锁定真的起作用 */
const lockd = raw => raw.now !== raw.pre, freeQ = (r, raw) => ({ mate: raw.base, full: r.up }), baseQ = { only: 'base' };
const recFree = (r, raw) => { const u = unlock(r); return recOf(raw.pre, planOf(u, raw.pre, freeQ(r, raw)).k); };
const lockQ = (r, raw, from) => ({ mate: raw.pre, full: true, from }), recLock = (r, raw, from) => recOf(raw.now, planOf(r, raw.now, lockQ(r, raw, from)).k);
const recBase = (r, raw) => (raw.pre === raw.base ? recFree(r, raw) : recOf(raw.base, planOf(unlock(r), raw.base, baseQ).k));
/* 现在能用的最细的：{ now, pre, base, rec 决定算没算稳的那条 } */
function bestSet(r, raw) {
  const f = recFree(r, raw), b = recBase(r, raw), pre = f.v || raw.pre, L = lockd(raw), l = L && f.end && f.v ? recLock(r, raw, f.v) : null;
  return { now: L ? (l && l.v) || raw.now : pre, pre, base: raw.pre === raw.base ? pre : b.v || raw.base, rec: L ? l : f, fine: L ? !!(l && l.v) : !!f.v };
}
/* 把这几份都往下算。o 同 ladder */
function climb(r, raw, o) {
  const u = unlock(r), L = lockd(raw);
  const go = () => { const f = recFree(r, raw); if (L && f.end && f.v && !go.on) { go.on = true; ladder(r, raw.now, lockQ(r, raw, f.v), o); } else o.on(); };
  ladder(u, raw.pre, freeQ(r, raw), Object.assign({}, o, { on: go }));
  if (raw.pre !== raw.base) ladder(u, raw.base, baseQ, Object.assign({}, o, { prio: o.prio + 1 }));
}
const rawOf = z => ({ now: z.now, pre: z.pre, base: z.base });
function swap(me, c) {                                // 有细算过的就换上
  const z = me.job.get(c); if (!z || z.err || !z.ok || !z.now) return; if (!me.raw[c]) me.raw[c] = rawOf(z);
  const b = bestSet(me.r, me.raw[c]); z.now = b.now; z.pre = b.pre; z.base = b.base;
}
function refine(me) {
  const main = me.job, card = me.r.card, live = () => F.get(me.id) === me && me.job === main; swap(me, card);
  const raw = me.raw[card]; if (!raw || raw.now.betf[main.label] == null) return;
  climb(me.r, raw, { prio: 1, extra: me.extra ? [me.extra] : [], live, add: j => me.fine.push(j), on: () => { swap(me, card); hook.done(); } });
}
const job = id => { const me = F.get(id); return me ? me.job : null; };
const busy = id => refining(id) || steady(id) === 'run';      // 数还可能变：后台在细算，或者带锁定的还没算稳
const refining = id => { const me = F.get(id); return !!me && me.fine.some(j => j.state === 'run'); };
/* 只有第一遍粗算，而且这种局面粗算常常不准（线上有锁定，或他很少下这个大小）：结论先不写，等第一遍细算 */
function rough(id) {
  const me = F.get(id), q = me && me.raw[me.r.card]; if (!q || !busy(id)) return false;
  return (me.r.lkd || isRare(me.job.label, q.now, q.pre, q.base)) && !bestSet(me.r, q).fine;
}
/* 带锁定的河牌：'run' 还没算稳 / 'ok' 算稳了 / 'no' 算到头也没稳。没有锁定是空的，不标 */
function steady(id) {
  const me = F.get(id); if (!me || !me.r.lkd) return ''; const q = me.raw[me.r.card], w = q && bestSet(me.r, q).rec; return w && w.end ? (w.ok ? 'ok' : 'no') : 'run';
}
/* ---------- 换多档 ----------
   spec = { key 全部设置, vals 每档的值, at(v) 值 → settingsOf 那样的设置, num 是不是频率（要找门槛） }。
   每一档走的是和单独设这个值时同一条路：同一个 solve()、同一个缓存钥匙、同一份细算（climb），所以数一定一样。报告正在看的那张先算（prio 小的先）。
   每档 { v, st:'run' 还没算稳 | 'ok' | 'no' 算到头也没稳 | 'err', me 这手牌现在的数, chk 这手牌先过牌几成, why, ev2 再细一档, more 找门槛时补的 } */
const PRIO = 5, bestOf = m => { const t = top(m); return m.evs.findIndex(v => v != null && v > t - STEADY); };      // 差不到 0.05bb 的当一样，取前面那个（弃牌、跟注、加注）
const pays = m => m.ev > -0.005, flips = (a, b) => !!a.me && !!b.me && a.me.ev != null && b.me.ev != null && a.me.s !== 'x' && b.me.s !== 'x' && (pays(a.me) !== pays(b.me) || bestOf(a.me) !== bestOf(b.me));
/* 一批设置各算一遍。换多档用一个，分了几路时别的那几路用另一个，互不打断。on：有进展时叫它 */
function runner(on) {
  let sw = null, held = null;                           // held：点过“停止”的那一批，看别的街再回来还在
  function stop() { if (sw) { const me = sw; sw = null; held = me.stopped ? me : null; me.jobs.forEach(j => j.cancel()); } }
  function start(spec) {
    if (!spec) return stop(); if (sw && sw.key === spec.key) return; stop(); if (held && held.key === spec.key) { sw = held; return; }
    const me = sw = { key: spec.key, spec, pts: [], jobs: new Set(), done: false, stopped: false }; spec.vals.forEach(v => { me.pts.push({ v, st: 'run', me: null, why: '' }); }); me.pts.slice().forEach(p => startPt(me, p)); step(me);
  }
  /* 停下：算好的留着，没算完的标 stop。再开：没算完的接着算（算过的在缓存里） */
  function halt() { const me = sw; if (!me || me.done || me.stopped) return; me.stopped = true; me.pts.forEach(p => { if (p.st === 'run') p.st = 'stop'; }); [...me.jobs].forEach(j => j.cancel()); on(); }
  function resume() { const me = sw; if (!me || !me.stopped) return; me.stopped = false; me.pts.filter(p => p.st === 'stop').forEach(p => { p.st = 'run'; }); me.pts.filter(p => p.st === 'run').forEach(p => startPt(me, p)); step(me); on(); }
  function startPt(me, p) {
    const why = solve('~sw', me.spec.at(p.v)), r = p.r = R['~sw']; delete R['~sw']; delete dead['~sw']; if (why || !r || r.kind !== 'river') { p.st = 'err'; p.why = why || '无法求解'; return; }
    const live = () => sw === me && p.st === 'run', end = (st, w) => { if (p.st !== 'run') return; p.st = st; p.why = w || ''; if (sw === me) { step(me); on(); } }, add = j => { me.jobs.add(j); j.wait().then(() => me.jobs.delete(j)); };
    const show = x => { const n = x.more[''], i = x.i0.get(E.canon(r.wire.ctx.hero)); p.me = sayOf(r, x); p.chk = checkOf(r, x); p.it = x.iters; p.first = n && n.p === 0 && i !== undefined ? { codes: n.acts, evs: n.ev.map(a => (a[i] === a[i] ? a[i] : null)) } : null; }, base = targetFor(r.pot);      // first：Hero 先行动时各动作的 EV
    const job = (target, only, f) => { try { add(E.riverJob(r.wire, { card: r.card, opp: r.opp }, { cards: [r.card], target, only, prio: PRIO, onDone: j => { if (!live()) return; const z = j.get(r.card); if (!z || !z.ok || z.err || !z.now) end('err', z && z.err); else f(z); } })); } catch (e) { end('err', e.message); } };
    job(base, undefined, z => {                             // 和单独设时走同一条路（climb），所以数一样
      const raw = rawOf(z), fine = () => { const b = bestSet(r, raw); show(b.now); return b; }; fine(); if (!p.me) return end('err', '无结论'); on();
      let sent = false; const fin = () => { const b = fine(), w = b.rec; if (!w || !w.end) return on(); if (!w.v) return end('err', '无法求解');
        if (w.lv > 10 || r.lkd || isRare(r.label, raw.now, raw.base)) return end(w.ok ? 'ok' : 'no');
        if (w.chk) { p.ev2 = w.chk.ev; return end(w.chk.ok ? 'ok' : 'no'); } if (sent) return; sent = true; on();      // 默认只算到 1/10 的：页面上的数不换，另外再细一档，看稳不稳
        job(base / 30, 'now', y => { const a = sayOf(r, y.now); w.chk = { ok: near(sayOf(r, w.v), a), ev: a && a.ev }; p.ev2 = w.chk.ev; end(w.chk.ok ? 'ok' : 'no'); }); };
      try { climb(r, raw, { prio: PRIO, live, add, on: fin }); } catch (e) { end('err', e.message); }
    });
  }
  function step(me) {                                   // 都算完了：决定不同的相邻两档之间取中间再算，直到差 1%
    if (me.stopped || me.pts.some(p => p.st === 'run')) return;
    if (me.spec.num) { const ok = me.pts.filter(p => p.st === 'ok').sort((a, b) => a.v - b.v), add = [];
      ok.forEach((b, i) => { const a = ok[i - 1]; if (!a || b.v - a.v < 2 || !flips(a, b)) return; const v = Math.round((a.v + b.v) / 2); if (!me.pts.some(p => p.v === v)) add.push({ v, st: 'run', me: null, why: '', more: true }); });
      if (add.length) { me.pts.push(...add); add.forEach(p => startPt(me, p)); if (add.every(p => p.st !== 'run')) step(me); return; } }
    me.done = true;
  }
  return { start, stop, halt, resume, now: () => sw };
}
const SW = runner(() => hook.sweep()), RT = runner(() => hook.routes()), sweep = SW.start;
/* 跟注的盈亏平衡：河牌面对下注，对手某类牌（空气 / A高）这个下注的频率换多档，跟注从亏变不亏（或反过来）在哪一档。
   锁成每一档的办法和换多档一样（同一个 solve() 套锁定）。没锁的手牌保持不变，跟注到摊牌为止，所以跟注 EV 直接由他的下注范围算得出来，不用重新求解。
   只在主结果算稳以后才叫。spec = { key, vals, at(v) }；返回 { pts:[{ v, ev, f 频率, share 占下注范围 }], cross:[前, 后] 或 null }，cross 两档差 0.1% */
const flips1 = new WeakMap();
function flip(id, spec) {
  const r = R[id], j = job(id), z = r && j && j.get(r.card), pre = z && z.ok && !z.err && z.pre; if (!pre) return null; const had = flips1.get(pre) || {}; if (had[spec.key]) return had[spec.key];
  const pt = v => { const why = solve('~fl', spec.at(v)), q = R['~fl']; delete R['~fl']; delete dead['~fl']; const x = !why && q && E.callAt(pre, r.board.concat(r.card), q.wire.locks, r.label, r.wire.ctx.hero); return x && x.ev != null ? Object.assign({ v }, x) : null; };
  const pts = spec.vals.map(pt).filter(Boolean), k = pts.findIndex((p, i) => i && pays(p) !== pays(pts[i - 1])); let cross = null;
  if (k > 0) { let [a, b] = [pts[k - 1], pts[k]]; while (b.v - a.v > 0.15) { const m = pt(Math.round((a.v + b.v) * 5) / 10); if (!m) break; if (pays(m) === pays(a)) a = m; else b = m; } cross = [a, b]; }
  had[spec.key] = { pts, cross }; flips1.set(pre, had); return had[spec.key];
}
/* 画报告用：pts 按值排好；flips 决定变了的相邻两档 [前, 后] */
function swept() {
  const sw = SW.now(); if (!sw) return null; const pts = sw.spec.num ? sw.pts.slice().sort((a, b) => a.v - b.v) : sw.pts, ok = pts.filter(p => p.st === 'ok');
  return { pts, done: sw.done, stopped: sw.stopped, n: pts.filter(p => p.st !== 'run' && p.st !== 'stop').length, total: pts.length, flips: sw.spec.num ? ok.map((b, i) => [ok[i - 1], b]).filter(([a, b]) => a && flips(a, b)) : [] };
}
const running = id => { const me = F.get(id); return !!me && (!me.job || me.job.state === 'run'); };

/* 一条街上现在有哪几步（节点上一行一步）：you1 Hero 先行动 / opp 对手 / you2 Hero 面对下注 / opp2 对手面对加注。
   steps 能看的那几步；def 不点哪一行时看哪一步；path 每一步在河牌求解器里叫什么；face 面对的下注加到多少 bb；acts 能选的动作（河牌，和 solver.js 建树的规则一样） */
function line(n) {
  const p = n.p, river = n.type === 'river';
  if (!river) return { steps: (hasFirst(R[n.id]) ? ['you1'] : []).concat(p.opp === 'x' ? ['opp'] : ['opp', 'you2']), def: p.opp === 'x' ? 'opp' : 'you2', path: {}, face: {}, acts: {}, to: {}, resp: G.folded(n) ? 'F' : null };
  const r = R[n.id], ok = r && r.kind === 'river', pot = ok ? r.pot : 1, stack = ok ? r.stack : 1e9, amt = o => (E.betLabel(o, pot, stack) === 'A' ? stack : Math.min(stack, o * pot)), big = x => x >= stack * 0.97;
  const after = (his, mine) => { const o = ['F', 'C'], to = his + pot + 2 * his; if (his < stack - 1e-9) { if (!big(to)) o.push('R'); o.push('A'); } return { o, to }; };      // 加注一个底池
  if (p.lead != null) { const b = amt(p.lead); return { steps: ['you1', 'opp'], def: 'you1', path: { you1: '', opp: E.betLabel(p.lead, pot, stack) }, face: { opp: b }, acts: { opp: after(b).o }, to: { opp: after(b).to }, resp: null }; }
  if (p.opp === 'x') return { steps: ['you1', 'opp'], def: 'opp', path: { you1: '', opp: 'X' }, face: {}, acts: {}, to: {}, resp: null };
  const b = amt(p.opp), lab = E.betLabel(p.opp, pot, stack), a = after(b), resp = a.o.includes(p.resp) ? p.resp : null, L = { steps: ['you1', 'opp', 'you2'], def: 'you2', path: { you1: '', opp: 'X', you2: 'X-' + lab }, face: { you2: b }, acts: { you2: a.o }, to: { you2: a.to }, resp };
  if (resp === 'R' || resp === 'A') { const up = resp === 'A' ? stack : a.to, to = up + pot + 2 * up; L.steps.push('opp2'); L.path.opp2 = L.path.you2 + '-' + (resp === 'A' ? 'A' : 'R100'); L.face.opp2 = up; L.acts.opp2 = ['F', 'C'].concat(up < stack - 1e-9 ? (big(to) ? ['A'] : ['R', 'A']) : []); L.to.opp2 = to; }
  return L;
}
/* 一个下注是多少 bb：和真正拿去算的同一条规则，后手 97% 以上按全下 */
const betBB = (o, pot, stack) => (o === 'x' ? 0 : o === 'allin' ? stack : typeof o === 'number' ? (E.betLabel(o, pot, stack) === 'A' ? stack : o * pot) : Math.min(stack, pot * +o.slice(1) / 100));
/* 这个节点现在算不了：它那份旧结果不能再用，正在算的也停掉（下一次 follow） */
const forget = id => { delete R[id]; };
/* ---------- 给图和编辑框用的 ---------- */
/* 按手牌（169 格，顺序见 G.CELLS）。翻前、翻牌、转牌马上有；河牌是节点上那张（或 q.card），要正在看这个节点、而且那张算完了才有，没有就是 null。q.opp：河牌换看另一个下注大小 */
function hands(id, q) {
  const r = R[id], j = job(id); if (!r) return null;
  if (r.kind === 'pre') return r.hands || (r.hands = E.preHands(r.wire));
  return r.rep ? r.rep.hands() : j ? j.hands((q && q.card) || r.card, q) : null;
}
const heroIn = (id, hand) => (R[id] ? E.heroIn(R[id].wire, hand) : null);      // 你的手牌翻牌前在不在你的范围里：'in' / 'out' / 'added' / 'cut'，每种节点都能问
/* 锁定编辑框：图 g 上的锁定 id，设置写成 p 时（不给就是现在的）每一行原来几成、做到几成。不改图，可以边拖边问。
   after：排在它前面还有没有别的锁定（“原来”就是它们之后的打法）；rows 每行另有 last：这条线上全部锁定都套完，最后是几成（后面还有锁定时才有）。
   河牌要先有那张牌锁定之前的结果：手上没有就去算一张，这时返回 { wait:true }，算好了叫 hook.lock(id) */
const peeks = {};
function lockInfo(g, id, p, look, exact) {          // look：只看手上现成的（节点上写数用），没有也不去算。exact：河牌一律用细算那一档的（新锁定取“一半”用），不看页面现在算到哪了，这样什么时候加、从哪加都是同一个数
  const n = G.node(g, id), d = G.lockStreet(g, id), src = G.oppSrc(g, id), r = src && R[src.id]; if (!n || !d || !r || src.type !== G.TYPES[d.type].after) return null;
  const clean = x => G.norm({ type: 'lock', p: G.clone(Object.assign({ act: n.p.act }, x)) }).p, set = clean(p || n.p), before = G.locksBefore(g, id).map(k => k.p);
  const every = !n.off && G.locksAfter(g, id).length ? G.locksInUse(g, id, set) : null, ask = every && { act: set.act, rows: G.lockRows(set).map(x => ({ cls: x.cls, hands: x.hands, factor: 1 })) };
  const both = f => { const x = f(before, set); const y = x && every && f(every, ask); if (y) y.rows.forEach((q, i) => { x.rows[i].last = q.was; });
    if (x) { const part = (c, k) => { const t = c.tot.w * c.tot.act[x.act]; return t > 1e-9 ? x.rows.reduce((s, q) => s + (q.n > 0 ? q.n * q[k] : 0), 0) / t : null; }; x.share = [part(x.classes, 'was'), y ? part(y.classes, 'last') : part(x.classesAfter, 'got')]; } return x; };      // share：锁的这些牌占这个动作的范围几成，锁定前、现在
  const head = { after: before.length > 0, moved: E.changed(d.type === 'river' ? r.wire : { you: [], opp: r.wire.opp }), street: d.type, actId: set.act, name: G.betName(set.act == null ? d.p.opp : set.act), acts: G.lockActs(g, id), card: d.p.card || null };
  try {
    if (d.type !== 'river') return Object.assign(head, both((b, q) => E.lockInfo(r.wire, { type: d.type, card: d.p.card, opp: d.p.opp }, b, q)));
    const now = R[d.id], main = job(d.id), sizes = before.concat(set, every || []).map(x => x.act).filter(a => typeof a === 'number'), wire = Object.assign({}, r.wire, { locks: [] }), pot = E.riverRanges(wire).pot;
    const has = a => typeof a !== 'number' || !main || main.sizes.some(s => G.sameBet(s, a));
    if (!exact && main && now && sizes.every(has)) { const x = both((b, q) => main.lockInfo(d.p.card, b, q)); if (x) return Object.assign(head, x); }
    const k = [r.own || '', d.p.card, d.p.opp, sizes].join('|'); let q = peeks[id];
    if (look && (!q || q.k !== k)) return Object.assign(head, { wait: true });
    if (!q || q.k !== k) { if (q) q.job.cancel(); q = peeks[id] = { k, job: null }; q.job = E.riverJob(wire, { card: d.p.card, opp: d.p.opp }, { cards: [d.p.card], target: targetFor(pot) / 10, sizes, prio: -1, onDone: () => { if (peeks[id] === q) hook.lock(id); } }); }
    const x = both((b, y) => q.job.lockInfo(d.p.card, b, y)), bad = q.job.get(d.p.card);
    return x ? Object.assign(head, x) : Object.assign(head, bad && bad.err ? { err: bad.err } : { wait: true });
  } catch (e) { return Object.assign(head, { err: e.message }); }
}

const API = { BASE: baseOf(E.HOME), baseOf, has: E.has, load: E.load, targetFor, line, forget, hands, heroIn, lockInfo, solve, of: id => R[id] || null, repFor, first, vals, heroEq, meOf, blocks, sameType, typeAt, cellHands, treeExpl, follow, stop, job, running, refining, busy, rough, steady, betBB, sweep, swept, halt: SW.halt, resume: SW.resume, routes: RT.start, routed: () => (RT.now() ? RT.now().pts : []), flip, bestOf, pays, STEADY, hook };
if (NODE) module.exports = API; else root.CALC = API;
})(typeof window !== 'undefined' ? window : globalThis);
