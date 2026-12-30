/* 引导：六步，每步指着真的控件，做完自己跳下一步。不遮挡画布（占页面底下一条），随时能跳过、退出、重来；退出以后图留着，接着改。
   也管案例页的一键演示：网址里的 path=default（看默认报告）、lock6（锁成 6%）、sweep（0–30% 每 3%），guide=1 直接开始引导 */
(function () {
'use strict';
const A = window.__app, G = window.GRAPH, K = window.CALC, bar = document.getElementById('guide'), btn = document.getElementById('btnGuide'); if (!A || !bar) return; const S = A.S, ring = document.createElement('div'); ring.className = 'g-ring'; ring.hidden = true; document.body.append(ring);
const river = () => { const v = A.viewId(), n = v && G.node(S.g, v); return n && n.type === 'river' ? n : null; }, mine = () => { const r = river(); return r && S.g.nodes.filter(n => n.type === 'lock' && (G.lockStreet(S.g, n.id) || {}).id === r.id).at(-1) || null; };
const at = id => A.els[id], calm = () => { const r = river(); if (!r) return false; try { return !K.running(r.id) && !K.busy(r.id) && !K.rough(r.id) && !!(K.job(r.id) && K.job(r.id).at(r.p.card)); } catch (e) { return false; } };
const pop = () => { const p = document.getElementById('pop'); return p && !p.hidden ? p : null; }, set1 = () => { const n = mine(), i = n && G.lockItems(n.p); return !!i && i.length === 1 && i[0].to != null; }, on = () => { const n = mine(); return !!n && !!S.g.sweep && S.g.sweep.id === n.id; };
const rep = q => { const r = A.repId(), e = r && at(r); return e && e.querySelector(q); };
const STEPS = [
  { t: '先看默认报告', d: '“策略”是现在推荐的动作，“EV”是照模型假设长期平均的输赢，单位 bb 是大盲注。跟注的 EV 是负的，所以弃牌。', at: () => rep('[data-b="hand"]'), look: '[data-b="hand"]', wait: () => !calm(), ok: calm, next: true },
  { t: '插入一个条件', d: '点转牌和河牌之间的加号，加一个“节点锁定”。它固定对手某一类牌的打法。', at: () => { const r = river(), l = r && G.inLink(S.g, r.id, 'opp'); return l && [...document.querySelectorAll('.mid')].find(e => { const k = e.dataset.l || ''; return k.startsWith(l.from + '|' + l.to); }); }, done: () => !!mine() },
  { t: '只改一处', d: '点“锁定频率”，把它改成 6。意思是：对手没成牌时，比原来更少下注。公共牌、手牌和下注尺度都不变。', at: () => (pop() && pop().querySelector('.ni')) || (mine() && at(mine().id) && at(mine().id).querySelector('[data-pick="how"]:last-of-type,[data-row="how"]')), done: () => set1() && calm(), wait: () => set1() && !calm() },
  { t: '一次比较多档', d: '点“换多档”，填从 0 到 30、步长 3，再点“开”。', at: () => (pop() && pop().querySelector('[data-sw="how"]')) || (mine() && at(mine().id) && at(mine().id).querySelector('[data-pick="sweep"]')), done: on },
  { t: '读曲线', d: '横轴是对手用这类牌下注的频率，绿线是跟注的 EV。绿线过 0 的那一档，就是跟注从亏变成不亏的地方，下面的表里能看到两边差多少。不亏不等于最好。', at: () => rep('.sweep'), look: '.sweep', wait: () => { const q = K.swept(); return !!S.g.sweep && (!q || !q.done); }, ok: () => { const q = K.swept(); return !!q && q.done; }, next: true },
  { t: '接着自己试', d: '可以换一种下注尺度、换一张河牌，或者用“AI 改节点”。改错了用撤销，一步一步退回去。', at: () => document.getElementById('hist'), last: true },
];
let i = -1, seen = false, t0 = 0;
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === 'button') e.type = 'button'; return e; }, B = (a, t, c) => { const b = el('button', 'tool' + (c ? ' ' + c : ''), t); b.dataset.g = a; return b; };
function draw() {
  const s = STEPS[i], x = el('div', 'g-x'), h = el('b', '', `${i + 1}/${STEPS.length}　${s.t}`), w = el('span', 'g-w'), r = el('div', 'g-r'); w.setAttribute('aria-live', 'polite'); x.append(h, el('p', '', s.d), w);
  if (s.next) { const n = B('next', '下一步', 'pri'); r.append(n); } else if (s.last) r.append(B('back', '恢复默认示例'), B('end', '自由探索', 'pri')); else r.append(B('skip', '跳过，替我做')); r.append(B('again', '重来'), B('end', '退出')); if (s.last) r.lastChild.remove(); bar.replaceChildren(x, r); tick();
}
/* 跳过：后面几步要用到这一步的结果，所以替他做好再往下走（照样能撤销）。做不了就直接到最后一步 */
function skip() { const x = i === 3 ? { status: 'plan', lock_id: 'new', mode: 'multi', from: 0, to: 30, step: 3 } : { status: 'plan', lock_id: 'new', mode: 'single', frequency: 6 }; if (window.AGENT && !AGENT.run(x)) { tick(); return; } go(STEPS.length - 1); }
const def = () => A.openGraph(G.create(), [G.HOME], '引导：默认示例');
function start() {      // 从默认示例开始。你正在改的图没有丢：撤销一步就回来
  t0 = Date.now(); const same = window.AGENT && AGENT.version(S.g) === AGENT.version(G.create()); if (window.AGENT) AGENT.close(); if (A.S.mode !== 'graph') A.setMode('graph'); if (!same) def(); go(0);
}
function go(n) { i = n; bar.hidden = false; btn.classList.add('on'); if (n === 0) dispatchEvent(new Event('resize')); draw(); seen = false; }
function end() { i = -1; bar.hidden = true; ring.hidden = true; btn.classList.remove('on'); dispatchEvent(new Event('resize')); btn.focus({ preventScroll: true }); }
function tick() {
  if (i < 0) return; const s = STEPS[i]; if (S.mode !== 'graph') { ring.hidden = true; return; } if (s.done && s.done()) { go(i + 1); return; } if (s.look && !seen && rep(s.look)) { seen = true; A.look(A.repId(), rep(s.look)); }
  const w = bar.querySelector('.g-w'), n = bar.querySelector('[data-g="next"]'), wt = s.wait && s.wait(), q = i === 4 && K.swept(), msg = wt ? (q ? `计算中 ${q.n}/${q.total} 档，没算稳的点是空心的` : '计算中，数还会变') : ''; if (w && w.textContent !== msg) w.textContent = msg; if (n && s.next) n.disabled = !!wt;
  const e = s.at(), b = e && e.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect(); if (!b || !b.width || b.right < 0 || b.left > innerWidth || b.top > innerHeight || b.bottom < 0) { ring.hidden = true; return; }
  const l = Math.max(2, b.left - 4), t = Math.max(2, b.top - 4), rr = Math.min(innerWidth - 2, b.right + 4), bb = Math.min(e.closest('#pop') ? innerHeight - 2 : st.bottom - 2, b.bottom + 4); ring.hidden = rr <= l || bb <= t; ring.style.cssText = `left:${l}px;top:${t}px;width:${rr - l}px;height:${bb - t}px`;
}
setInterval(tick, 120); btn.addEventListener('click', () => (i < 0 ? start() : end()));
bar.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (!b) return; ({ next: () => go(Math.min(i + 1, STEPS.length - 1)), skip, again: start, end, back: () => { def(); end(); } })[b.dataset.g](); });
bar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); end(); } });
const Q = new URLSearchParams(location.search), path = Q.get('path'), wait = setInterval(() => {
  if (!S.ready) return; clearInterval(wait); if (Q.get('guide')) { start(); return; } const fresh = A.hist.stack.length === 1 && AGENT.version(S.g) === AGENT.version(G.create()); if (!fresh) return;
  if (path === 'lock6') AGENT.run({ status: 'plan', lock_id: 'new', mode: 'single', frequency: 6 }); if (path === 'sweep') AGENT.run({ status: 'plan', lock_id: 'new', mode: 'multi', from: 0, to: 30, step: 3 });
}, 60);
window.GUIDE = { start, end, step: () => i, since: () => t0 };
})();
