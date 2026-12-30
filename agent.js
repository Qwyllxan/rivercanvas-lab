/* AI 改节点：用一句中文说想怎么比较，模型返回一份结构化的意图，这里检查、写成预览，点“应用”才动图。
   分工：模型只说“锁哪个节点、单档还是多档、几个百分数”；能不能做、图怎么改、数怎么算，全是程序的事。模型返回的东西一律当数据，不执行。
   只在“河牌前面、对手空气 / A高、正在看的那个下注”这一处锁定上动手。应用以后是普通节点，手动照样改；整份变更只占一步撤销。
   没有接上模型时：三条示例可以放，自由输入关掉，不装作成功。 */
(function () {
'use strict';
const A = window.__app, G = window.GRAPH, K = window.CALC; if (!A || !G) return;
const S = A.S, box = document.getElementById('agent'), btn = document.getElementById('btnAgent'), body = box.parentNode, AIR = G.AIR, WHO = '空气 / A高', MAXT = 200, WAIT = 60000;
const node = id => G.node(S.g, id), pct = v => Math.round(v * 100);

/* ---------- 读图 ---------- */
/* 图的版本：只看节点、设置、连线、多档；挪位置、折叠不算改动 */
const version = g => JSON.stringify([g.nodes.map(n => [n.id, n.type, n.p, !!n.off]).sort(), g.links.map(l => [l.from, l.to, l.t, l.out || '']).sort(), g.sweep || null]);
/* 当前河牌：报告正在看的那张；没有报告就看图上是不是只有一张 */
function river(g) {
  const rs = g.nodes.filter(n => n.type === 'river'), v = A.viewId(), a = rs.find(n => n.id === v) || (rs.length === 1 ? rs[0] : null);
  if (!rs.length) return { why: '图上没有河牌节点' }; if (!a) return { why: '图上有几张河牌，先打开要改的那张的报告' };
  if (a.p.seen) return { why: '这手牌不在能计算的范围里' }; if (!G.settingsOf(g, a.id)) return { why: '河牌前面的线没有接完整' };
  if (a.p.lead != null) return { why: '河牌现在是 Hero 先下注，没有“面对下注”这一步' }; if (a.p.opp === 'x') return { why: '河牌上对手现在是过牌，先选一个下注尺度' };
  return { id: a.id, n: a };
}
/* 河牌前面的锁定。ok：只锁空气 / A高、锁的就是正在看的这个下注，这种才能改 */
function locks(g, r) {
  return g.nodes.filter(n => n.type === 'lock' && (G.lockStreet(g, n.id) || {}).id === r.id).map(n => {
    const it = G.lockItems(n.p), same = n.p.act == null || G.sameBet(n.p.act, r.n.p.opp), air = it.some(x => x.cls[0] === AIR), only = it.length === 1 && air, w = g.sweep && g.sweep.id === n.id ? g.sweep : null;
    return { id: n.id, n, same, air, ok: same && only, w, f: only ? (it[0].to != null ? pct(it[0].to) : pct(it[0].factor) === 100 ? null : undefined) : undefined };      // f：null 是原频率，undefined 是写成倍数的
  });
}
function context() {
  const g = S.g, r = river(g), rep = A.repId(); if (r.why) return { why: r.why };
  return { v: version(g), river: r.id, data: {
    current_river: { id: r.id, opponent_bet: G.show(G.betOf(r.n)) }, report: rep ? { id: rep, viewing: A.viewId() } : null,
    nodes: g.nodes.map(n => ({ id: n.id, type: n.type })), links: g.links.map(l => ({ from: l.from, to: l.to, kind: l.t })),
    locks_before_river: locks(g, r).map(k => ({ id: k.id, target: k.ok ? '空气/A高' : '其他', editable: k.ok, enabled: !k.n.off, mode: k.w ? 'multi' : 'single', frequency_percent: k.f === undefined ? null : k.f, frequency_note: k.f === null ? '原频率，没有指定' : k.f === undefined ? '按倍数或锁了多类牌' : '', sweep: k.w ? { from: k.w.from, to: k.w.to, step: k.w.step } : null })),
    sweep_in_use: g.sweep ? { node_id: g.sweep.id, on: { how: '锁定频率', card: '公共牌', opp: '下注尺度' }[g.sweep.row] } : null,
  } };
}

/* ---------- 检查意图，变成一份方案 ----------
   返回 { ok, plan } 或 { ask 要追问的 } 或 { no 做不到的原因 }。这里不改图 */
const LIMIT = '能做的只有一件事：在当前河牌前，锁定对手空气 / A高的下注频率，填一个数，或者换多档比较。';
const isP = v => typeof v === 'number' && isFinite(v);
function check(x, replay) {
  if (!x || typeof x !== 'object' || Array.isArray(x) || !['plan', 'clarify', 'unsupported'].includes(x.status)) return { no: '模型返回的内容看不懂，图没有动' };
  if (x.status === 'unsupported') return { no: `这个做不了，图没有动。${LIMIT}` }; if (x.status === 'clarify') return { ask: typeof x.message === 'string' && x.message.trim() ? x.message.trim().slice(0, 120) : '要改哪个频率、改成多少？' };
  if (!['single', 'multi'].includes(x.mode)) return { ask: '是固定成一个频率，还是换多档比较？' };
  for (const k of ['frequency', 'from', 'to', 'step']) { const v = x[k]; if (v == null) continue; if (!isP(v)) return { no: '模型返回的数看不懂，图没有动' }; if (v < 0 || v > 100) return { no: '频率要在 0% 到 100% 之间' }; if (!Number.isInteger(v)) return { no: '频率只能填整数的百分数' }; }
  const g = S.g, r = river(g); if (r.why) return { no: r.why }; const ks = locks(g, r), can = ks.filter(k => k.ok); let k = null, note = '';
  if (x.lock_id && x.lock_id !== 'new') { k = ks.find(q => q.id === x.lock_id) || null; if (!k && replay && can.length === 1) k = can[0]; if (!k) return replay ? { no: '图上还没有可以改的节点锁定，先放第一条或第二条示例' } : { no: '模型指的那个节点不在图上，图没有动' }; if (!k.ok) return { no: '那个节点锁定锁的不是空气 / A高，或者锁的是别的下注，请手动改' }; }
  else if (can.length > 1) return { ask: `河牌前有 ${can.length} 个空气 / A高的锁定，要改哪一个？` };
  else if (can.length) { k = can[0]; note = '河牌前已经有一个空气 / A高的锁定，改它，不再加一个'; }
  else if (ks.some(q => q.same && q.air)) return { no: '河牌前的锁定里，空气 / A高和别的牌型锁在一起，请手动改' };
  const p = { v: version(g), river: r.id, lock: k ? k.id : null, mode: x.mode, note, act: r.n.p.opp, on: !!(k && k.n.off) };
  if (x.mode === 'multi') {
    const w = k && k.w, o = {}, miss = [['from', '起点'], ['to', '终点'], ['step', '步长']].filter(([q]) => { o[q] = x[q] != null ? x[q] : w ? w[q] : null; return o[q] == null; }); if (miss.length) return { ask: `还差${miss.map(m => m[1]).join('、')}，各是多少？` };
    const bad = G.sweepBad(o); if (bad) return { no: `${bad}。图没有动，换一个范围或步长再试` };
    if (g.sweep && !w) { const on = node(g.sweep.id); return { no: `换多档已经开在“${on ? G.TYPES[on.type].name : '别的节点'}”上，一张图只能开一处。先到那个节点把它关掉` }; }
    p.w = o; p.old = w ? { from: w.from, to: w.to, step: w.step } : null; p.f0 = k ? k.f : null;
  } else { if (x.frequency == null && !(k && k.w)) return { ask: '要固定成百分之几？' }; p.f = x.frequency == null ? (k.f === undefined ? null : k.f) : x.frequency; p.f0 = k ? k.f : null; p.old = k && k.w ? { from: k.w.from, to: k.w.to, step: k.w.step } : null; }
  p.rep = !G.repOf(g, r.id, 'res'); const d = draft(p); if (!d) return { no: '这份改动没有通过图的检查，图没有动' };
  if (version(d.g) === p.v) return { no: '现在就是这样设置的，不用改' }; return { ok: true, plan: p };
}
/* 在副本上改好，再按“打开别人的文件”那套规则从头查一遍；不合格返回 null */
function draft(p) {
  const g = G.clone(S.g); let id = p.lock, nu = null, n;
  if (!id) { const l = G.inLink(g, p.river, 'opp'); if (!l || !G.lockable(g, l)) return null; n = G.addNode(g, 'lock', 0, 0, { rows: [{ cls: [AIR], hands: [], factor: 1 }], spill: 'prop', act: p.act }); if (!G.insertOn(g, n.id, l)) return null; id = nu = n.id; } else n = G.node(g, id);
  if (!n) return null; delete n.off; n.p.rows = G.lockItems(n.p); n.p.spill = n.p.spill || 'prop'; delete n.p.classes; delete n.p.factor;
  if (p.mode === 'multi') g.sweep = { id, row: 'how', from: p.w.from, to: p.w.to, step: p.w.step };
  else { if (g.sweep && g.sweep.id === id) delete g.sweep; n.p.rows = [Object.assign({ cls: [AIR], hands: [] }, p.f == null ? { factor: 1 } : { to: p.f / 100 })]; }
  if (p.rep) { const r = G.node(g, p.river), q = G.addNode(g, 'report', r.x + 220, r.y, {}); G.connect(g, p.river, q.id, 'res'); G.linkHand(g, q.id); }
  G.norm(n); if ((G.lockStreet(g, id) || {}).id !== p.river || !G.settingsOf(g, p.river)) return null; const ok = window.KEEP.read(window.KEEP.text(g)); return ok.ok ? { g, nu, id } : null;
}
const freq = f => (f == null ? '原频率' : f + '%'), span = w => `${w.from}%–${w.to}%，步长 ${w.step}`;
/* 预览：[哪一类, 内容] */
function lines(p) {
  const o = []; if (!p.lock) o.push(['新增', `1 个节点锁定，接在转牌和河牌之间。锁：对手${WHO}，${G.show(G.betName(p.act))}`]); if (p.rep) o.push(['新增', '河牌的报告，接上现有的 Hero 手牌']);
  if (p.on) o.push(['修改', '节点锁定：停用 → 启用']);
  if (p.mode === 'multi') { if (!p.old) o.push([p.lock ? '修改' : '新增', `换多档：${p.lock ? '关 → ' : ''}${span(p.w)}，共 ${G.sweepVals(p.w).length} 档`]); else [['from', '起点'], ['to', '终点'], ['step', '步长']].forEach(([k, t]) => { if (p.old[k] !== p.w[k]) o.push(['修改', `${t}：${p.old[k]}${k === 'step' ? '' : '%'} → ${p.w[k]}${k === 'step' ? '' : '%'}`]); }); if (p.old) { const same = [['from', '起点'], ['to', '终点'], ['step', '步长']].filter(([k]) => p.old[k] === p.w[k]).map(([k, t]) => `${t} ${p.w[k]}${k === 'step' ? '' : '%'}`); if (same.length) o.push(['不变', same.join('，')]); } }
  else { if (p.old) o.push(['修改', `换多档：${span(p.old)} → 关`]); if (!p.lock || p.f0 !== p.f) o.push([p.lock ? '修改' : '新增', `下注频率：${p.lock ? (p.f0 === undefined ? '按倍数' : freq(p.f0)) : '原频率'} → ${freq(p.f)}`]); }
  o.push(['不变', 'Hero 手牌、公共牌、双方范围、下注尺度，其他节点']); return o;
}

/* ---------- 问模型 ----------
   只在本机服务打开的页面里才有（地址是 127.0.0.1 或 localhost）。双击打开的文件、放到网上的页面都不联网 */
const local = /^https?:$/.test(location.protocol) && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname); let live = null;      // live：{ model } 接上了；null 没有
async function hello() { if (!local) return; try { const r = await fetch('/api/status', { cache: 'no-store' }), j = await r.json(); live = r.ok && j && j.ok === true ? { model: String(j.model || '').slice(0, 60) } : null; if (!live && j && j.why) U.off = String(j.why).slice(0, 120); } catch (e) { live = null; } draw(); }
const U = { st: 'idle', text: '', plan: null, msg: '', bad: false, src: '', ctl: null, at: -1, off: '' };      // st：idle ask preview done；at：应用那一步在撤销记录里的编号
/* 撤销记录现在正停在 AI 应用的那一步上。比编号不比位置：全局撤销后再手动改，位置会和原来一样，编号不会，旧的“撤销这次改动”就不会删掉新节点 */
const mine = () => U.st === 'done' && U.at != null && U.at !== -1 && A.hist.at() === U.at;
const log = [];      // 每次请求留一条，测试和排错用；只在内存里
async function ask(text) {
  const c = context(); if (c.why) return tell(c.why, true); const rec = { at: new Date().toISOString(), text, before: c.v, sent: c.data }; log.push(rec);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort('timeout'), WAIT); Object.assign(U, { st: 'ask', ctl, plan: null, msg: '', bad: false, src: '' }); draw();
  let j = null, why = ''; try { const r = await fetch('/api/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, graph: c.data }), signal: ctl.signal }); let raw = ''; raw = await r.text(); try { j = JSON.parse(raw); } catch (e) { why = '返回的内容不是约定的格式'; } if (j && (!r.ok || j.error)) { why = String(j.error || '服务出错').slice(0, 160); j = null; } } catch (e) { why = ctl.signal.aborted ? (ctl.signal.reason === 'timeout' ? '等太久了，已停止' : 'cancel') : '连不上本机服务'; }
  clearTimeout(t); if (U.ctl !== ctl) return; U.ctl = null; if (why) { rec.error = why; return why === 'cancel' ? tell('已取消，图没有动') : tell(`${why}。图没有动`, true); }
  rec.model = j.model; rec.intent = j.intent; if (version(S.g) !== c.v) { rec.result = 'stale'; return tell('等回复的时候图改过了，这次的结果不用。请再发一次', true); }
  take(j.intent, `真实模型 ${String(j.model || '').slice(0, 60)}`, false, rec);
}
function take(x, src, replay, rec) {
  const c = check(x, replay); if (rec) rec.result = c.ok ? 'preview' : c.ask ? 'ask' : 'no'; U.src = src;
  if (c.ok) { Object.assign(U, { st: 'preview', plan: c.plan, msg: c.plan.note, bad: false }); if (rec) rec.lines = lines(c.plan); draw(); const b = box.querySelector('[data-a="ok"]'); if (b) b.focus({ preventScroll: true }); return; } if (rec) rec.say = c.ask || c.no; tell(c.ask || c.no, !c.ask, src);
}
function play(i) { const p = window.AGENT_PLANS[i]; if (!p || U.st === 'ask') return; if (live) { U.text = p.text; draw(); ask(p.text); return; } U.text = ''; const rec = { at: new Date().toISOString(), text: p.text, kind: p.kind, before: version(S.g), intent: p.intent }; log.push(rec); take(p.intent, p.kind === 'recorded' ? `录制回放（${p.model}，${p.date}）` : '示例计划，人工写好的', true, rec); }
function tell(t, bad, src) { Object.assign(U, { st: 'idle', plan: null, msg: t, bad: !!bad }); if (src !== undefined) U.src = src; draw(); }
function stop() { if (U.ctl) { const c = U.ctl; U.ctl = null; c.abort('cancel'); const r = log.at(-1); if (r) r.result = 'cancel'; } tell('已取消，图没有动'); }
const stale = () => U.st === 'preview' && U.plan && version(S.g) !== U.plan.v;
function apply() {
  const p = U.plan; if (U.st !== 'preview' || !p) return; if (stale()) return expire(); const d = draft(p); if (!d) return tell('这份改动没有通过图的检查，图没有动', true);
  U.at = A.applyDraft(d.g, d.nu, d.id); const r = log.at(-1); if (r) { r.applied = true; r.after = version(S.g); } Object.assign(U, { st: 'done', plan: null, msg: '', bad: false, lock: d.id, river: p.river, many: p.mode === 'multi' }); draw();
}
function expire() { const r = log.at(-1); if (r) r.result = 'stale'; tell('预览之后图改过了，这份方案作废，你手动改的都留着。请重新发送', true); }
/* 应用以后算到哪了。数只在报告里看，这里不抄 */
function calc() {
  if (!node(U.river)) return ''; if (S.g.sweep && S.g.sweep.id === U.lock) { const q = K.swept(); if (!q) return '计算中'; if (q.stopped && !q.done) return `已停在 ${q.n}/${q.total} 档`; const no = q.pts.filter(p => p.st === 'no' || p.st === 'err').length; return q.done ? `算完了，${q.total} 档${no ? `，其中 ${no} 档没有算稳，报告里有标记` : ''}` : `计算中 ${q.n}/${q.total} 档`; }
  const e = S.ev[U.river] || {}; if (e.st !== 'ok') return '这张河牌现在算不了'; if (K.running(U.river) || K.busy(U.river)) return '计算中'; if (K.rough(U.river)) return '计算中，先出的数还会变'; const j = K.job(U.river), a = j && j.at(node(U.river).p.card); return a && a.err ? '这一次没有算出来' : a ? '算完了' : '计算中';
}

function look() { const r = G.repOf(S.g, U.river, 'res'), e = r && A.els[r.id]; if (e) A.look(r.id, e.querySelector(S.g.sweep && S.g.sweep.id === U.lock ? '.sweep' : '[data-b="hand"]')); }

/* ---------- 画 ---------- */
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === 'button') e.type = 'button'; return e; }, B = (a, t, c) => { const b = el('button', 'tool' + (c ? ' ' + c : ''), t); b.dataset.a = a; return b; };
function draw() {
  if (box.hidden) return; const f = document.activeElement, keep = f && box.contains(f) && f.tagName === 'TEXTAREA' ? [f.selectionStart, f.selectionEnd] : null, was = f && box.contains(f) && f.dataset && f.dataset.a;
  const hd = el('div', 'ag-h'); hd.append(el('b', '', 'AI 改节点'), B('x', '×', 'sq')); hd.lastChild.setAttribute('aria-label', '收起');
  const mode = el('p', 'ag-m' + (live ? ' on' : '')); mode.append(el('i'), el('span', '', live ? `真实模型 · ${live.model}` : '未接模型 · 只能放示例')); mode.dataset.mode = live ? 'live' : 'offline';
  const ex = el('div', 'ag-ex'); ex.append(el('span', 'ag-l', live ? '试试' : '示例')); window.AGENT_PLANS.forEach((p, i) => { const b = el('button', 'ag-e', p.text); b.dataset.i = i; b.disabled = U.st === 'ask'; ex.append(b); });
  const t = el('textarea'); t.rows = 3; t.maxLength = MAXT; t.value = U.text; t.placeholder = live ? '例：把河牌前空气 / A高的下注频率固定为 6%' : '没有接上模型，自由输入不可用。可以放上面的示例，或直接在画布上改'; t.disabled = !live || U.st === 'ask'; t.setAttribute('aria-label', '想怎么改'); t.spellcheck = false;
  const row = el('div', 'ag-r'); if (U.st === 'ask') row.append(el('span', 'ag-w', '等模型回复'), B('stop', '取消')); else { const b = B('send', '发送', 'pri'); b.disabled = !live; row.append(b); }
  const out = el('div', 'ag-o'); out.setAttribute('aria-live', 'polite');
  if (U.src && U.st !== 'ask') out.append(el('p', 'ag-s', `来源：${U.src}`)); if (U.msg) out.append(el('p', 'ag-t' + (U.bad ? ' bad' : ''), U.msg));
  if (U.st === 'preview') { const c = el('div', 'ag-p'); c.append(el('b', '', '预览，还没有改图')); const d = el('dl'); lines(U.plan).forEach(([k, v]) => { const w = el('div', { 新增: 'add', 修改: 'mod', 不变: 'same' }[k]); w.append(el('dt', '', k), el('dd', '', v)); d.append(w); }); const r = el('div', 'ag-r'); r.append(B('ok', '应用', 'pri'), B('no', '取消')); c.append(d, r); out.append(c); }
  if (U.st === 'done') { const c = el('div', 'ag-p'), r = el('div', 'ag-r'), u = B('undo', '撤销这次改动'), k = B('look', '看结果', 'pri'); c.append(el('b', '', '已应用'), el('p', 'ag-c', calc()), el('p', 'ag-n', '结果在报告里。节点可以接着手动改。')); u.hidden = !mine(); r.append(k, u); c.append(r); out.append(c); }
  const foot = el('p', 'ag-f', live ? '发给模型的只有这句话和节点结构，不含手牌和公共牌。' : U.off || '离线页面不联网。真实模型要用“本地运行”里的服务打开。'); box.replaceChildren(hd, mode, ex, t, row, out, foot);
  if (keep) { t.focus(); t.setSelectionRange(...keep); } else if (was) { const b = box.querySelector(`[data-a="${was}"]`); if (b) b.focus({ preventScroll: true }); }
}
function toggle(on) { const open = on == null ? box.hidden : on; if (open === !box.hidden) return; box.hidden = !open; body.classList.toggle('with-agent', open); btn.setAttribute('aria-expanded', open); btn.classList.toggle('on', open); draw(); dispatchEvent(new Event('resize')); if (open) { const f = box.querySelector(live ? 'textarea' : '.ag-e'); if (f) f.focus({ preventScroll: true }); } else btn.focus({ preventScroll: true }); }
const send = () => { const v = U.text.trim(); if (!live || U.st === 'ask') return; if (!v) return tell('先写一句想怎么改', true); ask(v); };
btn.addEventListener('click', () => toggle());
box.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (x) return play(+x.dataset.i); const b = e.target.closest('[data-a]'); if (!b) return; ({ x: () => toggle(false), send, stop, ok: apply, no: () => { const r = log.at(-1); if (r) r.result = 'cancel'; tell('已取消，图没有动'); }, look, undo: () => { if (mine()) { A.undo(); tell('已撤销，回到应用之前'); } else draw(); } })[b.dataset.a](); });
box.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') U.text = e.target.value; });
box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.tagName === 'TEXTAREA') { e.preventDefault(); send(); } else if (e.key === 'Escape') { if (U.st === 'ask') stop(); else toggle(false); } });
setInterval(() => { if (box.hidden && U.st !== 'preview') return; if (stale()) return expire(); if (U.st !== 'done' || box.hidden) return; const c = box.querySelector('.ag-c'), t = calc(), u = box.querySelector('[data-a="undo"]'); if (c && c.textContent !== t) c.textContent = t; if (u) u.hidden = !mine(); }, 200);
hello();
/* run：引导和案例页的一键演示用，走同一套检查和应用 */
window.AGENT = { open: () => toggle(true), close: () => toggle(false), log, version, state: () => ({ st: U.st, msg: U.msg, src: U.src, live: live && live.model, lines: U.plan ? lines(U.plan) : null }), run: x => { const c = check(x, true); if (!c.ok) return c.ask || c.no; const d = draft(c.plan); A.applyDraft(d.g, d.nu, d.id); return ''; } };
/* RiverGoal：把“这个结论对对手下注频率有多敏感”变成一次多档计算。这是确定性执行器，不是模型；开放意图由外面另接。
   检查、草稿、应用都走上面现成的 check / draft / A.applyDraft，数只从 K.swept() 读。不碰 U、log 和旧面板。
   EV 是 me.ev：面对下注时跟注的 EV，单位 bb，弃牌为 0。变号的界线和 calc.js 的 pays 一致（> -0.005 算不亏）。
   status().state：idle rejected preview cancelled expired running blocked stopped done stale undone error
   这段按贴出来的代码写成，还没有在页面里运行过。 */
(function () {
  const EX = '这个结论对对手下注频率有多敏感', NAME = { F: '弃牌', C: '跟注', R: '加注', A: '全下' };
  const NOTE = '频率是锁定的设定值。报告里标了“最多”或“低频线路”的档，要按那里的说明看。';
  let P = null, T = null, note = null;      // P：等确认的预览；T：已经应用的那一次；note：最近一条提示
  const say = (ok, state, message) => { note = { state, message }; return { ok, message }; };
  const paysAt = ev => ev > -0.005, num = v => (Math.abs(v) < 0.005 ? '0.00' : (v > 0 ? '+' : '') + v.toFixed(2)) + 'bb';
  const sameW = (a, b) => !!a && !!b && a.from === b.from && a.to === b.to && a.step === b.step;

  /* 只认一种问题：对手（空气 / A高）的下注频率，问的是敏感程度或临界点。返回拒绝的原因，空串是通过 */
  function badGoal(goal, w) {
    if (typeof goal !== 'string' || !goal.trim()) return `先写清楚要问什么，例如“${EX}”`;
    if (goal.length > MAXT) return `问题太长了，最多 ${MAXT} 个字`;
    const t = goal.replace(/[\s“”"'‘’「」]/g, '');
    if (/翻前|翻牌|转牌|preflop|flop|turn/i.test(t)) return '只支持当前河牌的下注频率，别的街做不了';
    if (/(加注|跟注|弃牌|过牌)的?频率|尺度|尺寸|下注大小|下注额/.test(t)) return '只能比较下注频率，不能比较别的动作或下注尺度';
    if (/(我|hero)(的|在|自己|河牌|空气|A高)*下注/i.test(t)) return '只能比较对手的下注频率，不能改 Hero 的';
    if (/顶对|中对|底对|超对|对子|两对|三条|暗三|顺子|同花|葫芦|四条|听牌|成牌|坚果|价值|强牌|整个范围|全部|所有牌|[KQJ]高/i.test(t)) return `只支持对手${WHO}，别的牌型做不了`;
    if (/不要|不用|别(改|动|算|做|用)|取消|撤销|固定|改成|改为|设为|设成|锁成/.test(t)) return '这句话不是在问敏感程度，没有执行';
    if (!/(对手|对方|空气|A高).*下注的?频率/i.test(t)) return `没有说清是谁的下注频率。可以这样问：“${EX}”`;
    if (!/敏感|临界|影响(有)?多大|多大(的)?影响|(什么时候|到多少|多少时|哪一档).*(变|翻)/.test(t)) return `没有说清要看什么。可以这样问：“${EX}”`;
    if ((t.match(/\d+(\.\d+)?/g) || []).some(x => ![w.from, w.to, w.step].includes(+x))) return '问题里的数字和传入的范围对不上，请先统一';
    return '';
  }
  function badRange(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return '缺少范围，要给起点、终点和步长';
    for (const [k, t] of [['from', '起点'], ['to', '终点'], ['step', '步长']]) {
      if (!isP(x[k]) || !Number.isInteger(x[k])) return `${t}要填整数的百分数`;
      if (x[k] < 0 || x[k] > 100) return `${t}要在 0 到 100 之间`;
    }
    if (x.step < 1) return '步长至少是 1'; if (x.from >= x.to) return '起点要小于终点';
    return G.sweepBad({ from: x.from, to: x.to, step: x.step }) || '';
  }

  function preview(goal, range) {
    P = null;
    const no = m => say(false, 'rejected', `${m}。图没有动`.replace(/([。？！])。/, '$1'));
    const br = badRange(range); if (br) return no(br);
    const w = { from: range.from, to: range.to, step: range.step }, bg = badGoal(goal, w); if (bg) return no(bg);
    const g = S.g, r = river(g); if (r.why) return no(r.why);
    const ks = locks(g, r), can = ks.filter(k => k.ok);
    if (can.length && ks.some(k => k.same && k.air && !k.ok && !k.n.off)) return no('河牌前另有一个锁定也锁了空气 / A高，两处会冲突，请先手动处理');
    const k = can.length === 1 ? can[0] : null, vals = G.sweepVals(w).slice();
    const base = { goal: goal.trim(), v: version(g), river: r.id, w, vals };
    const head = `按对手${WHO}在河牌${G.show(G.betOf(r.n))}的频率来比较`;
    if (k && !k.n.off && sameW(k.w, w) && G.repOf(g, r.id, 'res')) {      // 图上已经是这个设置：不写图，确认后直接读
      P = Object.assign(base, { noop: true, lock: k.id, lines: [['复用', `现有的节点锁定，${span(w)}，共 ${vals.length} 档`], ['不变', '整张图，不用改']] });
    } else {
      const c = check({ status: 'plan', mode: 'multi', lock_id: null, from: w.from, to: w.to, step: w.step }, false);
      if (!c.ok) return no(c.ask || c.no);
      P = Object.assign(base, { plan: c.plan, lock: c.plan.lock, lines: lines(c.plan) });
      if (c.plan.lock) P.lines.unshift(['复用', '河牌前现有的空气 / A高锁定，不再新增']);
    }
    P.message = `${head}。预览，还没有改图：\n${P.lines.map(([a, b]) => `${a}：${b}`).join('\n')}`;
    note = null; return { ok: true, message: P.message };
  }

  /* 预览之后图改过，或者换到了另一张河牌，都算过期 */
  function expired() {
    if (!P) return false; const r = river(S.g); if (version(S.g) === P.v && r.id === P.river) return false;
    P = null; say(false, 'expired', '预览之后图或正在看的河牌变了，这份预览作废，手动改的都留着。请重新预览'); return true;
  }

  function apply() {
    if (expired()) return { ok: false, message: note.message };
    if (!P) return { ok: false, message: '没有等待确认的预览' };
    const p = P, t = { goal: p.goal, river: p.river, w: p.w, vals: p.vals, before: p.v, noop: !!p.noop, at: null, old: null, res: null };
    if (p.noop) { t.lock = p.lock; t.after = p.v; }
    else {
      const d = draft(p.plan); P = null; if (!d) return say(false, 'error', '这份改动没有通过图的检查，图没有动');
      const q = K.swept(), o = p.plan.old, changed = p.plan.on || !o || JSON.stringify(G.sweepVals(o)) !== JSON.stringify(p.vals);
      if (q && changed) t.old = new Set(q.pts);      // 上一批的点，应用后不能当成这一批的
      t.at = A.applyDraft(d.g, d.nu, d.id); t.lock = d.id; t.after = version(S.g);
      if (t.after === p.v) return say(false, 'error', '应用没有生效，图没有变');
    }
    P = null; T = t; note = null;
    return { ok: true, message: t.noop ? '图没有改，直接读取现有的多档计算' : '已应用，正在用现有引擎计算。整份改动占一步撤销' };
  }

  function cancel() {
    if (!P) return { ok: false, message: '没有等待确认的预览。已经应用的改动用 undo()' };
    P = null; return say(true, 'cancelled', '已取消，图没有动');
  }

  const canUndo = () => !!T && !T.noop && T.at != null && T.at !== -1 && version(S.g) !== T.before && A.hist.at() === T.at;
  function undo() {
    if (!T) return { ok: false, message: '没有可以撤销的改动' };
    if (T.noop) return { ok: false, message: '这次没有改图，不用撤销' };
    if (version(S.g) === T.before) { P = null; T = null; return say(true, 'undone', '这次改动已经不在图上了'); }
    if (!canUndo()) return { ok: false, message: '应用之后图上还有别的操作，没有撤销，手动改的都留着。要退回请用画布的撤销一步步来' };
    const before = T.before; A.undo(); P = null;
    if (version(S.g) !== before) return say(false, 'error', '执行了撤销，但图和应用之前不一致，请在画布上核对');
    T = null; return say(true, 'undone', '已撤销，回到应用之前，之前手动调的都在');
  }

  /* ---------- 读结果 ---------- */
  const usable = p => p.st === 'ok' && !!p.me && p.me.s !== 'x' && isP(p.me.ev);
  const bestAct = p => { const a = p.me.acts[K.bestOf(p.me)]; return a == null ? null : NAME[a] || NAME[String(a)[0]] || String(a); };
  const rowOf = p => ({ v: p.v, ev: usable(p) ? p.me.ev : null, best: usable(p) ? bestAct(p) : null, st: p.st === 'ok' && !usable(p) ? 'no' : p.st, added: !!p.more });

  /* 这一批是不是这次要的：起始各档要对得上，也不能是应用之前留下的那批 */
  function batch() {
    const v = A.viewId(); if (v && v !== T.river) return null;
    const q = K.swept(); if (!q || (T.old && q.pts.some(p => T.old.has(p)))) return null;
    const b = q.pts.filter(p => !p.more).map(p => p.v); return b.length === T.vals.length && T.vals.every(x => b.includes(x)) ? q : null;
  }
  function conclude(q) {
    const rows = q.pts.map(rowOf), ok = rows.filter(r => r.ev != null), lost = rows.length - ok.length, critical = [], actionChanges = [];
    ok.forEach((b, i) => {
      const a = ok[i - 1]; if (!a) return;
      if (paysAt(a.ev) !== paysAt(b.ev)) critical.push({ from: a.v, to: b.v, evFrom: a.ev, evTo: b.ev, refined: b.v - a.v < 2 });
    });
    q.flips.forEach(([a, b]) => { if (usable(a) && usable(b) && paysAt(a.me.ev) === paysAt(b.me.ev)) actionChanges.push({ from: a.v, to: b.v, bestFrom: bestAct(a), bestTo: bestAct(b) }); });
    const tail = lost ? `另有 ${lost} 档没有算稳，没有用来下结论。` : '';
    if (ok.length < 2) return { rows, critical, actionChanges, sensitive: null, message: `算稳的不到两档，判断不了敏感程度。${tail}` };
    const lo = ok[0], hi = ok[ok.length - 1], evs = ok.map(r => r.ev), added = rows.filter(r => r.added).length;
    let m;
    if (critical.length) {
      m = `跟注的结论对这个频率敏感。${critical.map(c => `${c.from}%–${c.to}% 之间，跟注 EV 从 ${num(c.evFrom)} 变到 ${num(c.evTo)}，${paysAt(c.evTo) ? '由亏变为不亏' : '由不亏变为亏'}${c.refined ? '' : '（没能缩到 1%）'}`).join('；')}。`;
      if (added) m += `引擎在变化处自动加算了 ${added} 档。`;
    } else m = `算稳的 ${ok.length} 档（${lo.v}%–${hi.v}%）里，跟注 EV 没有变号，一直${paysAt(lo.ev) ? '不亏' : '亏'}，在 ${num(Math.min(...evs))} 到 ${num(Math.max(...evs))} 之间，没有找到临界点。`;
    if (actionChanges.length) m += `最优动作有变化：${actionChanges.map(c => `${c.from}%–${c.to}% 之间${c.bestFrom}变${c.bestTo}`).join('；')}。`;
    m += `从 ${lo.v}% 到 ${hi.v}%，跟注 EV 平均每 1 个百分点变 ${num((hi.ev - lo.ev) / (hi.v - lo.v))}。${tail}`;
    return { rows, critical, actionChanges, sensitive: critical.length > 0, message: m };
  }

  function status() {
    expired();
    const out = (state, message, x) => Object.assign({ state, message, rows: [], critical: [], actionChanges: [], sensitive: null, unit: 'bb', done: 0, total: 0, canApply: !!P, canUndo: canUndo(), notice: note ? note.message : '', note: NOTE }, x);
    if (P) return out('preview', P.message, { goal: P.goal, range: Object.assign({}, P.w), lines: P.lines.map(l => l.slice()), total: P.vals.length });
    if (!T) return note ? out(note.state, note.message) : out('idle', '还没有开始');
    const info = { goal: T.goal, range: Object.assign({}, T.w), river: T.river, lock: T.lock, total: T.vals.length }, v = version(S.g);
    if (v !== T.after) return v === T.before ? out('undone', '这次改动已经撤销', info) : out('stale', '应用之后图改过了，之前的结果不再对应现在的图。请重新预览', info);
    if (!T.res) {
      const q = batch();
      if (!q) {
        const at = A.viewId(), e = S.ev[T.river]; if (at && at !== T.river) return out('blocked', '请打开这张河牌的报告，多档计算才会继续', info);
        return e && e.st !== 'ok' ? out('blocked', '这张河牌现在算不了', info) : out('running', '等待引擎开始计算', info);
      }
      const n = { done: q.n, total: q.total };
      if (!q.done) return out(q.stopped ? 'stopped' : 'running', q.stopped ? `已停在 ${q.n}/${q.total} 档，还没有结论` : `计算中 ${q.n}/${q.total} 档`, Object.assign(info, n, { rows: q.pts.map(rowOf) }));
      T.res = Object.assign(conclude(q), n);
    }
    const copy = a => a.map(x => Object.assign({}, x)), z = T.res;
    return out('done', z.message, Object.assign(info, z, { rows: copy(z.rows), critical: copy(z.critical), actionChanges: copy(z.actionChanges) }));
  }

  window.RiverGoal = Object.freeze({ preview, apply, cancel, status, undo });
})();

window.Goals=(()=>{
 let pending=null,last=null
 function state(){
 const r=river(S.g);if(r.why)throw Error(r.why)
 const a=locks(S.g,r),arr=a.filter(k=>k.ok),k=arr[0],w=k?.w
 return {v:version(S.g)+'|'+r.id,graph:{locks:arr.length,current:k?.f??null,range:w?{from:w.from,to:w.to,step:w.step}:null,conflict:!!(a.some(x=>x.air&&!x.ok)||S.g.sweep&&!w||k?.n.off)}}
 }
 function preview(x,v){
 pending=null;const snap=state(),g=snap.graph
 if(v!==snap.v)throw Error('画布已改变，请重新规划。')
 if(g.conflict||g.locks>1)throw Error('请先确认锁定节点，或关闭冲突的比较。')
 if(['ask','reject'].includes(x.action))throw Error((x.action==='ask'?'请补充 · ':'无法执行 · ')+x.reason)
 const {from,to,step,action}=x
 if(![from,to,step].every(Number.isInteger)||from<0||to>100||step<1||step>100||!(action==='single'&&from===to&&step===1||action==='sweep'&&from<to&&(to-from)%step===0&&(to-from)/step<=20))throw Error('参数未通过本地校验。')
 let o=check({status:'plan',mode:action==='single'?'single':'multi',frequency:from,from,to,step},false)
 if(!o.ok)throw Error(o.ask||o.no)
 pending={p:o.plan,v,x}
 return lines(o.plan).map(z=>z.join(' · ')).join('\n')
 }
 function apply(){
 let t=pending;pending=null
 if(!t||state().v!==t.v)throw Error('预览已过期，请重新规划。')
 if(t.x.action==='sweep'){
 const a=RiverGoal.preview('这个结论对对手下注频率有多敏感',t.x)
 if(!a.ok)throw Error(a.message)
 const b=RiverGoal.apply();if(!b.ok)throw Error(b.message)
 }else{let d=draft(t.p);if(!d)throw Error('节点连接无效');A.applyDraft(d.g,d.nu,d.id)}
 last={type:t.x.action,v:state().v,at:A.hist.at(),prev:t.v}
 }
 function undo(){
 if(!last||state().v!==last.v||A.hist.at()!==last.at)throw Error('后续编辑已保留，请使用画布撤销。')
 if(last.type==='single')A.undo();else{const r=RiverGoal.undo();if(!r.ok)throw Error(r.message)}
 if(state().v!==last.prev)throw Error('未能恢复，请检查画布。')
 last=null
 }
 return {state,preview,apply,undo,cancel:()=>pending=null}
})()

})();