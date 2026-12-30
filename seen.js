/* 一份牌局记录 → 节点。不碰页面，node 里也能跑。
   记录怎么写见“截图进节点-要求.md”第一节。clean 检查、把金额都换成 bb；fit 看现在能不能算，能算就给出各节点的设置，不能算给原因；graph 搭成一串节点。
   不能算的那种，每个节点带 p.seen = { hand 整手记录, why 原因 }，节点和报告上的字都从这里出。底池、后手、百分比、要的胜率全是拿抄来的数加减乘除 */
(function (root) {
'use strict';
const G = typeof module !== 'undefined' && module.exports ? require('./graph.js') : root.GRAPH;
const SPOTS = ['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], STREETS = ['flop', 'turn', 'river'];
const PRE = ['fold', 'call', 'raise', 'check', 'allin'], POST = ['check', 'bet', 'call', 'raise', 'fold', 'allin'];
const BB = v => +(Math.round(v * 10 + 1e-6) / 10).toFixed(1) + 'bb', cards = cs => cs.map(c => c[0] + G.MARK[c[1]]).join(''), plain = s => s.replace(/\uFE0E/g, '');
const num = v => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null), card = c => (typeof c === 'string' && /^[2-9TJQKA][shdc]$/.test(c) ? c : null);
const order = cs => cs.slice().sort((a, b) => G.RANKS.indexOf(a[0]) - G.RANKS.indexOf(b[0]) || G.SUITS.indexOf(a[1]) - G.SUITS.indexOf(b[1]));      // 点数大的在前，和页面里手牌的写法一样

/* 只留认识的字段；不合格返回 { ok:false, why } */
function clean(s) {
  const bad = [], pair = (cs, who) => { if (!Array.isArray(cs) || cs.length !== 2 || !cs.every(card)) { bad.push(`${who}没读到`); return null; } return cs.slice(); };
  if (!s || typeof s !== 'object') return { ok: false, why: ['没有牌局记录'] };
  const k = s.unit === 'bb' || !s.unit ? 1 : num(s.bb), $ = v => (num(v) == null ? null : v / k); if (!k) return { ok: false, why: ['没读到大盲，金额换不成 bb'] };
  const h = s.hero || {}, o = { game: s.game === 'mtt' || s.game === 'cash' ? s.game : 'unknown', players: Number.isInteger(s.players) && s.players > 1 && s.players < 12 ? s.players : null, ante: $(s.ante) || 0, sb: $(s.sb) == null ? 0.5 : $(s.sb), bb: $(s.bb) || 1 };
  if (!SPOTS.includes(h.pos)) bad.push('Hero 位置没读到'); o.hero = { pos: h.pos, cards: pair(h.cards, 'Hero 手牌'), stack: $(h.stack) };
  o.villains = (Array.isArray(s.villains) ? s.villains : []).filter(v => v && SPOTS.includes(v.pos)).map(v => ({ pos: v.pos, stack: $(v.stack), cards: v.cards ? pair(v.cards, '对手亮的牌') : null }));
  if (!o.villains.length) bad.push('对手位置没读到'); const ps = o.villains.map(v => v.pos).concat(h.pos); if (new Set(ps).size !== ps.length) bad.push('有两个人在同一个位置');
  const acts = (list, may, at) => (Array.isArray(list) ? list : []).map(a => { if (!a || !SPOTS.includes(a.pos) || !may.includes(a.act)) { bad.push(`${at}有一下动作没读懂`); return null; } const q = { pos: a.pos, act: a.act, amt: $(a.amt) }; if (a.to === true) q.to = true; return q; }).filter(Boolean);
  o.preflop = acts(s.preflop, PRE, '翻前');
  STREETS.forEach((t, i) => {
    const x = s[t]; o[t] = null; if (x == null) return; if (i && !o[STREETS[i - 1]]) { bad.push(`有${G.STREET[t]}，没有${G.STREET[STREETS[i - 1]]}`); return; }
    const cs = t === 'flop' ? x.cards : [x.card]; if (!Array.isArray(cs) || cs.length !== (t === 'flop' ? 3 : 1) || !cs.every(card)) { bad.push(`${G.STREET[t]}的牌没读到`); return; }
    o[t] = { cards: cs.slice(), pot: $(x.pot) || null, acts: acts(x.acts, POST, G.STREET[t]) };
  });
  const all = [o.hero.cards, ...o.villains.map(v => v.cards), ...STREETS.map(t => o[t] && o[t].cards)].filter(Boolean).flat(), twice = all.find((c, i) => all.indexOf(c) !== i); if (twice) bad.push(`${plain(cards([twice]))} 出现了两次`);
  const r = s.result || {}; o.result = { winner: SPOTS.includes(r.winner_pos) ? r.winner_pos : null, pot: $(r.pot) };
  return bad.length ? { ok: false, why: [...new Set(bad)] } : { ok: true, hand: o };
}

/* 从头走一遍：每条街开始时的底池和后手，每一下放进去多少、放之前底池多少。没读到的数是 null，后面跟着也是 null */
function walk(h) {
  const stack = { [h.hero.pos]: h.hero.stack }, spent = {}, out = {}; h.villains.forEach(v => { stack[v.pos] = v.stack; }); const share = h.players ? h.ante / h.players : 0;
  const rest = p => (stack[p] == null ? null : Math.max(0, stack[p] - share - (spent[p] || 0))), add = (a, b) => (a == null || b == null ? null : a + b); let pot = h.ante;
  const eff = () => { const me = rest(h.hero.pos), vs = h.villains.map(v => rest(v.pos)); return me == null || vs.some(v => v == null) ? null : Math.min(me, Math.max(...vs)); };
  const run = (acts, put) => {
    let bets = 0; return acts.map(a => {
      const mine = put[a.pos] || 0, top = Math.max(0, ...Object.values(put)), left = rest(a.pos), was = pot, need = top - mine; let more = 0;
      if (a.act === 'call') more = Math.min(need, a.amt == null ? Infinity : a.amt, left == null ? Infinity : left);
      else if (a.act === 'bet' || a.act === 'raise' || a.act === 'allin') { more = a.amt == null ? (a.act === 'allin' ? left : null) : a.to ? Math.max(0, a.amt - mine) : a.amt; }
      const q = { pos: a.pos, act: a.act, more, to: add(mine, more), was, need, opens: !bets && more !== 0 && ['bet', 'raise', 'allin'].includes(a.act), left }; if (['bet', 'raise', 'allin'].includes(a.act)) bets++;
      if (more == null) pot = null; else { pot = add(pot, more); put[a.pos] = mine + more; spent[a.pos] = (spent[a.pos] || 0) + more; } return q;
    });
  };
  const blinds = { SB: h.sb, BB: h.bb }; Object.keys(blinds).forEach(p => { spent[p] = blinds[p]; pot += blinds[p]; });
  out.pre = { pot, left: h.villains.some(v => v.stack == null) || h.hero.stack == null ? null : Math.min(h.hero.stack, Math.max(...h.villains.map(v => v.stack))) }; out.pre.acts = run(h.preflop, blinds);
  STREETS.forEach(t => { const x = h[t]; if (!x) return; const was = pot; if (x.pot != null) pot = x.pot; out[t] = { cards: x.cards, pot, was, left: eff() }; out[t].acts = run(x.acts, {}); });
  return out;
}
const last = h => STREETS.filter(t => h[t]).pop() || 'pre', one = h => h.villains.length === 1;
const pctOf = a => (a.more == null || !(a.was > 0) ? null : a.more / a.was);

/* ---------- 现在能不能算 ----------
   返回 { why:[原因，一条一句，节点的悬停用], tab:[[项, 本手, 支持]，报告里那张表用], pos, set:{ flop, turn, river 各节点的 p }, near:[归了档的，一条一句] } */
const NEAR = 0.08;
function fit(h) {
  const w = walk(h), tab = [], no = (t, k, a, b) => { why.push(t); tab.push([k, a, b || '—']); }, why = [], near = [], odd = [], set = {}, me = h.hero.pos, v = h.villains[0], name = t => G.STREET[t], pc = x => Math.round(x * 100) + '%';
  if (h.game === 'mtt' || h.ante > 0) no(`${[h.game === 'mtt' && '锦标赛', h.ante > 0 && '有前注'].filter(Boolean).join('，')}：现在只有${h.game === 'mtt' ? '现金桌' : '不带前注的'}`, '类型', [h.game === 'mtt' ? '锦标赛' : '现金桌', h.ante > 0 && '有前注'].filter(Boolean).join(' '), '现金桌 无前注');
  if (me !== G.MINE) no(`Hero 在 ${me}：现在只有 Hero 在 ${G.MINE}`, 'Hero 位置', me, G.MINE);
  if (!one(h)) no(`${h.villains.length + 1} 人底池：现在只有两个人的底池`, '底池人数', `${h.villains.length + 1} 人`, '2 人');
  else if (!G.SEATS.includes(v.pos)) no(`对手在 ${v.pos}：现在只有 ${G.SEATS.join('、')}`, '对手位置', v.pos, G.SEATS.join(' / '));
  const eff = w.pre.left; if (eff == null) no('有效筹码没读到：现在只有 100bb', '有效筹码', '未读到', '100bb'); else if (eff < 95 || eff > 105) no(`有效筹码 ${BB(eff)}：现在只有 100bb`, '有效筹码', BB(eff), '100bb'); else if (BB(eff) !== '100bb') near.push(`有效筹码 ${BB(eff)} 按 100bb 算`);
  const ups = w.pre.acts.filter(a => a.act === 'raise' || a.act === 'allin'), limp = w.pre.acts.findIndex(a => a.act === 'call'), up = w.pre.acts.findIndex(a => a === ups[0]), srp = '现在只有单加注底池';
  if (ups.length > 1) no(`翻前是 ${ups.length < 5 ? ups.length + 1 + 'bet ' : '多次加注'}底池：${srp}`, '翻前', ups.length < 5 ? ups.length + 1 + 'bet' : '多次加注', '单加注底池'); else if (!ups.length) no(`翻前没人加注：${srp}`, '翻前', '无人加注', '单加注底池');
  else if (limp >= 0 && limp < up) no(`翻前有人平跟：${srp}`, '翻前', '有人平跟', '单加注底池');
  else if (one(h)) {
    const r = ups[0], c = w.pre.acts.slice(up + 1).filter(a => a.act === 'call'); if (r.pos !== v.pos) no('翻前是 Hero 加注：现在只有对手加注、Hero 跟注', '翻前', 'Hero 加注', '对手加注 → Hero 跟注');
    else if (c.length !== 1 || c[0].pos !== me) no('翻前行动不是对手加注、Hero 跟注：现在只有这一种', '翻前', '其他行动', '对手加注 → Hero 跟注');
    else if (r.to == null) no('翻前加注多少没读到：现在只有 2–3bb', '翻前加注', '未读到', '2–3bb'); else if (r.to < 2 - 1e-6 || r.to > 3 + 1e-6) no(`翻前加注 ${BB(r.to)}：现在只有 2–3bb`, '翻前加注', BB(r.to), '2–3bb'); else if (BB(r.to) !== '2.5bb') near.push(`翻前加注 ${BB(r.to)} 按 2.5bb 算`);
  }
  if (!h.flop) no('没到翻牌：现在从翻牌开始算', '到哪条街', '翻前', '翻牌起'); else if (order(h.flop.cards).join() !== order(G.FLOP).join()) no(`翻牌 ${plain(cards(h.flop.cards))}：现在只解了 ${plain(cards(G.FLOP))}`, '翻牌', cards(h.flop.cards), cards(G.FLOP));
  const snap = (t, who, a, opts) => {                   // 归到现成的尺度：差 8 个百分点以内
    const x = pctOf(a), all = opts.map(pc).join('、'); if (a.act === 'allin') { no(`${name(t)}${who}全下：现在只有 ${all}`, `${name(t)}下注`, `${who.trim()} 全下`.trim(), opts.map(pc).join(' / ')); return null; } if (x == null) { no(`${name(t)}${who}下注多少没读到`, `${name(t)}下注`, '未读到', opts.map(pc).join(' / ')); return null; }
    const y = opts.slice().sort((p, q) => Math.abs(p - x) - Math.abs(q - x))[0]; if (Math.abs(y - x) > NEAR + 1e-9) { no(`${name(t)}${who}下注 ${BB(a.more)}（${pc(x)}）：现在只有 ${all}`, `${name(t)}下注`, `${BB(a.more)} ${pc(x)}`, opts.map(pc).join(' / ')); return null; }
    if (pc(x) !== pc(y)) near.push(`${name(t)}${who}下注 ${BB(a.more)}（${pc(x)}）按 ${pc(y)} 算`); return y;
  };
  STREETS.forEach(t => { const x = h[t]; if (!x || x.pot == null || w[t].was == null) return; if (Math.abs(x.pot - w[t].was) > Math.max(0.5, 0.05 * w[t].was)) odd.push(`${name(t)}底池读到 ${BB(x.pot)}，照前面的下注加起来是 ${BB(w[t].was)}，对不上，请核对`); });
  if (one(h)) STREETS.filter(t => h[t]).forEach(t => {
    const [a, b, c] = w[t].acts, end = t === last(h), p = set[t] = {}; if (t !== 'flop') p.card = h[t].cards[0];
    if (!a || a.pos !== me || a.act !== 'check' && !a.opens) { no(`${name(t)}行动没读全`, `${name(t)}行动`, '未读全'); return; }
    if (a.act !== 'check') { if (t !== 'river') { no(`${name(t)} Hero 领打：现在只有 Hero 过牌`, `${name(t)}行动`, 'Hero 领打', 'Hero 过牌'); return; } p.lead = a.act === 'allin' || a.left != null && a.more >= a.left * 0.97 ? 'allin' : snap(t, ' Hero ', a, [0.33, 0.75]); if (w[t].acts.length > 1) near.push('河牌 Hero 领打之后的动作没算进去'); return; }
    if (!b || b.pos !== v.pos || b.act !== 'check' && !b.opens) { no(`${name(t)}行动没读全`, `${name(t)}行动`, '未读全'); return; }
    if (b.act === 'check') { p.opp = 'x'; return; }
    if (t === 'river') {
      const x = pctOf(b); if (b.act === 'allin') p.opp = 'allin'; else if (x == null) no('河牌下注多少没读到', '河牌下注', '未读到'); else if (x < 0.095 || x >= 3.005) no(`河牌下注 ${BB(b.more)}（${pc(x)}）：现在只有 10%–300% 和全下`, '河牌下注', `${BB(b.more)} ${pc(x)}`, '10%–300% / 全下'); else p.opp = Math.round(x * 100) / 100;
      if (c && c.pos === me) p.resp = { fold: 'F', call: 'C', raise: 'R', allin: 'A' }[c.act];
      if (c && c.pos === me && c.act === 'raise') near.push(`河牌 Hero 加注${c.to == null ? '' : `到 ${BB(c.to)}`}，页面只有加一个底池和全下，按加一个底池算`);
      if (w[t].acts.length > 3) near.push('河牌 Hero 行动之后的动作没算进去'); return;
    }
    const x = snap(t, '', b, t === 'flop' ? [0.33, 0.75] : [0.75, 1.5]); if (x != null) p.opp = 'b' + Math.round(x * 100);
    if (c ? c.pos !== me || c.act !== 'call' : !end) no(!c ? `${name(t)}行动没读全` : `${name(t)} Hero ${{ fold: '弃牌', raise: '加注', allin: '全下' }[c.act] || '没有跟注'}：现在只有 Hero 跟注`, `${name(t)}行动`, !c ? '未读全' : `Hero ${{ fold: '弃牌', raise: '加注', allin: '全下' }[c.act] || '没有跟注'}`, 'Hero 跟注');
  });
  near.push(...odd); return { why, tab, near, odd, set, pos: one(h) ? v.pos : null };
}

/* ---------- 搭成一串 ---------- 到了哪条街就有哪条街；报告接在最后一条街上 */
function graph(h, r, ex) {
  const g = G.create(), end = last(h), no = STREETS.filter(t => !h[t]), seen = r.why.length ? Object.assign({ hand: h, why: r.why }, ex ? { ex: true } : null) : null, put = (id, p) => { G.node(g, id).p = p; };
  g.nodes = g.nodes.filter(n => !no.includes(n.id)); g.links = g.links.filter(l => G.node(g, l.from) && G.node(g, l.to)); if (end !== 'river') G.connect(g, end, 'report', 'res');
  const hero = order(h.hero.cards).join(''); put('hand', seen ? { hero, seen } : { hero });
  if (seen) put('pre', { you: {}, opp: {}, seen }); else Object.assign(G.node(g, 'pre').p, r.pos === G.HOME ? {} : G.posPatch(r.pos));
  STREETS.filter(t => h[t]).forEach(t => { put(t, seen ? Object.assign(t === 'flop' ? {} : { card: h[t].cards[0] }, { seen }) : Object.assign({}, G.node(g, t).p, r.set[t])); });
  return G.clone(g);
}
/* 这个节点、或者它前面的节点，是照截图摆的：返回那一份 seen */
function of(g, id) { const n = G.node(g, id); if (!n) return null; if (n.p.seen) return n.p.seen; const u = [...G.upstream(g, id)].map(i => G.node(g, i)).find(x => x && x.p.seen); return u ? u.p.seen : null; }
const opp = s => s.hand.villains.map(v => v.pos).join('、');

/* ---------- 节点和报告上的字 ---------- */
const walked = new WeakMap(), W = s => { if (!walked.has(s.hand)) walked.set(s.hand, walk(s.hand)); return walked.get(s.hand); };
const did = (a, pre) => { const x = a.opens && !pre && pctOf(a), pc = x ? `（${Math.round(x * 100)}%）` : '', amt = v => (v == null ? '' : ' ' + BB(v));
  return a.act === 'fold' ? '弃牌' : a.act === 'check' ? '过牌' : a.act === 'call' ? '跟注' + (pre ? '' : amt(a.more)) : a.act === 'allin' ? '全下' + amt(a.to) + pc : a.act === 'bet' ? '下注' + amt(a.more) + pc : pre ? '加注' + amt(a.to) : `加注${a.to == null ? '' : '到' + amt(a.to)}`; };
const money = (s, t) => { const x = W(s)[t]; return x ? { pot: x.pot, stack: x.left } : null; };
const inPre = s => { const came = new Set([s.hand.hero.pos, ...s.hand.villains.map(v => v.pos)]); return W(s).pre.acts.filter(a => a.act !== 'fold' || came.has(a.pos)); };      // 翻前一上来就弃牌的不列
function rows(s, t) {                                  // 节点里每一下动作：[谁, 做了什么]
  const me = s.hand.hero.pos, his = s.hand.villains.map(v => v.pos); return (t === 'pre' ? inPre(s) : W(s)[t].acts).map(a => [a.pos === me ? `${a.pos} · Hero` : his.includes(a.pos) ? `${a.pos} · 对手` : a.pos, did(a, t === 'pre')]);
}
const table = s => [s.hand.players && `${s.hand.players} 人`, s.hand.ante > 0 && `前注 ${BB(s.hand.ante)}`, W(s).pre.left != null && `有效 ${BB(W(s).pre.left)}`].filter(Boolean).join(' · ');
function lineOf(s, t) {                                // 一条街连起来写，一下动作接一下动作
  const me = s.hand.hero.pos, solo = one(s.hand), as = t === 'pre' ? inPre(s) : W(s)[t].acts; if (!as.length) return '—'; if (t !== 'pre' && as.every(a => a.act === 'check')) return as.map(() => '过牌').join(' → ');
  return as.map(a => `${a.pos === me ? 'Hero' : t !== 'pre' && solo ? '对手' : a.pos} ${did(a, t === 'pre').replace(/^跟注 .*/, '跟注')}`).join(' → ');
}
function odds(s) {                                     // 最后一条街最后一次下注：面对它的人要多少胜率。返回几个读数 [标签, 数, 悬停]
  const h = s.hand, t = last(h); if (t === 'pre' || !one(h)) return ''; const as = W(s)[t].acts, i = as.map(a => ['bet', 'raise', 'allin'].includes(a.act) && a.more > a.need).lastIndexOf(true), a = as[i]; if (!a || a.was == null || a.more == null) return '';
  const he = a.pos === h.hero.pos, face = he ? h.villains[0].pos : h.hero.pos, mine = as.slice(0, i).filter(x => x.pos === face).reduce((v, x) => v + x.more, 0), c = as[i + 1], room = c && c.pos === face ? c.left : null, call = Math.min(a.to - mine, room == null ? Infinity : room), put = a.more - (a.to - mine - call), pot = a.was + put + call;
  if (!(call > 0) || !(pot > 0)) return ''; const n1 = v => +(Math.round(v * 10 + 1e-6) / 10).toFixed(1); return [['底池赔率', `${(call / pot * 100).toFixed(1)}%`, `${he ? '对手' : 'Hero '}跟注要的胜率：${n1(call)} ÷ ${n1(pot)}`], ['MDF', `${(a.was / (a.was + put) * 100).toFixed(1)}%`, '最低防守频率']];
}
function shown(s) {
  const h = s.hand, vs = h.villains.filter(v => v.cards), r = h.result; if (!vs.length) return ''; const who = r.winner === h.hero.pos ? 'Hero' : r.winner ? (one(h) ? '对手' : r.winner) : '';
  return vs.map(v => [one(h) ? '对手' : v.pos, cards(v.cards)]).concat(who ? [[`${who} 赢`, r.pot == null ? '' : BB(r.pot)]] : []);
}
const say = t => t.replace(/[♠♥♦♣](?!\uFE0E)/g, '$&\uFE0E');
function report(s, rr) {                               // 报告的两块：[名字, 内容]。rr 是 report.js 里画一行读数的那个
  const ts = ['pre'].concat(STREETS.filter(t => s.hand[t])), w = W(s), od = odds(s), sd = shown(s), tab = fit(s.hand).tab;
  return [['msg', `<table class="tbl seen-no"><thead><tr><th data-title>还不能算</th><th>这手牌</th><th>支持</th></tr></thead><tbody>${tab.map(r => `<tr>${r.map(x => `<td>${say(String(x))}</td>`).join('')}</tr>`).join('')}</tbody></table>`],
    ['head', `<div class="seen-t"><table class="tbl"><thead><tr><th data-title>街</th><th>底池</th><th>行动</th></tr></thead><tbody>${ts.map(t => `<tr><td>${G.STREET[t]}${w[t].cards ? ' ' + cards(w[t].cards) : ''}</td><td>${w[t].pot == null ? '—' : BB(w[t].pot)}</td><td>${lineOf(s, t)}</td></tr>`).join('')}</tbody></table>${od ? rr('赔率', od) : ''}${sd && sd.length ? rr('摊牌', sd) : ''}</div>`]];
}
const API = { clean, fit, graph, of, opp, money, rows, table, lineOf, report, BB, say, noteOf: s => `${s.ex ? '编的例子' : '照截图摆的'} · 还不能算`, NOT: '这种牌局还不能算' };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SEEN = API;
})(typeof window !== 'undefined' ? window : globalThis);
