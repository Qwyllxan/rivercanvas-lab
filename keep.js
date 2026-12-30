/* 存和打开。三件事：
   一、改过的图自动记在这台电脑的浏览器里，刷新不丢；二、存成一个文件；三、打开别人的文件接着改。
   文件里只有设置（节点、线、为什么这么设），没有算出来的数：打开以后重新算，不会拿到旧结果。
   别人的文件、浏览器里存的那份都不能直接信：check 一样一样认，只收认识的写法，照认出来的重新搭一张图；认不出就整份不收，说清哪里不对。 */
(function (root) {
'use strict';
const G = root.GRAPH, SN = root.SEEN, doc = root.document, KIND = 'river-review', V = 1, BIG = 300000, KEY = 'fupan.now', MAXN = 80, WHY = 300;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o), num = (v, a, b) => typeof v === 'number' && isFinite(v) && v >= a && v <= b, str = (v, n) => typeof v === 'string' && v.length <= n;
const CARD = /^[2-9TJQKA][shdc]$/, one = f => o => Object.prototype.hasOwnProperty.call(f, o);
function no(t) { throw { why: t }; }
const hand4 = h => { try { return str(h, 4) && /^([2-9TJQKA][shdc]){2}$/.test(h) && G.combosOf(G.cellOf(h) || '').includes(h); } catch (e) { return false; } };
const list = (v, ok, what) => { if (v == null) return []; if (!Array.isArray(v) || v.length > 1400 || !v.every(ok)) no(what); return [...new Set(v)]; };
const cell = c => G.CELLS.includes(c), cls = c => G.CLASSES.includes(c), betRiver = v => v === 'x' || v === 'allin' || num(v, 0.1, 3);
function range(o, name) { if (o == null) return {}; if (!isObj(o)) no(`${name}看不懂`); const r = {}; Object.keys(o).forEach(k => { if (!cell(k) || !num(o[k], 0, 1)) no(`${name}里有认不出的牌型或权重`); r[k] = o[k]; }); return r; }
const raw = h => (isObj(h) ? Object.assign({}, h, { unit: 'bb', turn: h.turn && { card: (h.turn.cards || [])[0], pot: h.turn.pot, acts: h.turn.acts }, river: h.river && { card: (h.river.cards || [])[0], pot: h.river.pot, acts: h.river.acts }, result: h.result && { winner_pos: h.result.winner, pot: h.result.pot } }) : h);      // 图上存的是整理过的写法，换回没整理的再查一遍
function seenOf(s, name) {                             // 照截图摆的：把那份牌局记录重新检查一遍，原因也重新算，不用文件里写的
  if (!isObj(s)) no(`${name}的牌局记录看不懂`); let c = null; try { c = SN.clean(raw(s.hand)); } catch (e) {} if (!c || !c.ok) no(`${name}的牌局记录不对：${c ? c.why[0] : '看不懂'}`); let f = null; try { f = SN.fit(c.hand); } catch (e) {} if (!f || !f.why.length) no(`${name}的牌局记录不对`);
  return Object.assign({ hand: c.hand, why: f.why }, s.ex === true ? { ex: true } : null);
}
const P = {
  hand(p, nm) { if (!hand4(p.hero)) no(`${nm}的手牌认不出`); const o = { hero: p.hero }; if (p.group != null) { if (!['suit', 'type', 'own'].includes(p.group)) no(`${nm}的“类似的牌”看不懂`); o.group = p.group; } if (p.cells != null) o.cells = list(p.cells, cell, `${nm}里有认不出的牌型`); if (p.off != null) o.off = list(p.off, hand4, `${nm}里有认不出的牌`); return o; },
  pre(p, nm) { const o = { you: range(p.you, 'Hero 范围'), opp: range(p.opp, '对手范围') }; if (p.pos != null) { if (!G.SEATS.includes(p.pos)) no('对手的位置看不懂'); o.pos = p.pos; } return o; },
  flop(p, nm) { return street('flop', p, nm); }, turn(p, nm) { return street('turn', p, nm); }, river(p, nm) { return street('river', p, nm); },
  lock(p, nm, at) {
    const o = {}, act = a => a === 'x' || a === 'allin' || num(a, 0.1, 3) || G.TYPES.flop.opts.concat(G.TYPES.turn.opts).includes(a); if (p.at != null) { if (!['flop', 'turn', 'river'].includes(p.at)) no(`${nm}看不懂`); o.at = p.at; } if (p.act != null) { if (!act(p.act)) no(`${nm}锁的下注看不懂`); o.act = p.act; }
    if (p.rows != null) { if (!Array.isArray(p.rows) || p.rows.length > 180) no(`${nm}看不懂`); o.rows = p.rows.map(r => { if (!isObj(r)) no(`${nm}看不懂`); const q = { cls: list(r.cls, cls, `${nm}里有认不出的牌类`), hands: list(r.hands, cell, `${nm}里有认不出的牌型`) }; if (r.to != null) { if (!num(r.to, 0, 1)) no(`${nm}的频率要在 0 到 100% 之间`); q.to = r.to; } else { if (r.factor != null && !num(r.factor, 0, 2)) no(`${nm}的倍数看不懂`); q.factor = r.factor == null ? 1 : r.factor; } return q; }); if (p.spill != null && !['prop', 'check'].includes(p.spill)) no(`${nm}看不懂`); o.spill = p.spill || 'prop'; }
    else { o.classes = list(p.classes, cls, `${nm}里有认不出的牌类`); if (!o.classes.length) no(`${nm}没写锁哪些牌`); if (!num(p.factor, 0, 2)) no(`${nm}的倍数看不懂`); o.factor = p.factor; if (p.spill === 'check') o.spill = 'check'; }
    return o;
  },
  report(p, nm) { if (p.step == null) return {}; if (!str(p.step, 30) || !/^[a-z]+\d*\.(you1|opp|you2|opp2)$/.test(p.step)) no('报告在看哪一步看不懂'); return { step: p.step }; },
};
function street(t, p, nm) {
  const o = {}; if (t !== 'flop') { if (!str(p.card, 2) || !CARD.test(p.card)) no(`${nm}的公共牌认不出`); if (G.FLOP.includes(p.card)) no(`${nm}的公共牌和翻牌重复`); o.card = p.card; }
  if (!(t === 'river' ? betRiver(p.opp) : G.TYPES[t].opts.includes(p.opp))) no(`${nm}的下注尺度看不懂`); o.opp = p.opp;
  if (p.lead != null) { if (t !== 'river' || ![0.33, 0.75, 'allin'].includes(p.lead)) no(`${nm}的领打看不懂`); o.lead = p.lead; }
  if (p.resp != null) { if (!(t === 'river' ? ['F', 'C', 'R', 'A'] : ['F']).includes(p.resp)) no(`${nm}的 Hero 行动看不懂`); o.resp = p.resp; }
  return o;
}
function graphOf(x) {                                  // x：文件里的那张图。返回重新搭的一张；不行就抛 { why }
  if (!isObj(x) || !Array.isArray(x.nodes) || !Array.isArray(x.links)) no('里面没有节点图'); if (!x.nodes.length || x.nodes.length > MAXN || x.links.length > MAXN * 6) no(`节点数不对（最多 ${MAXN} 个）`);
  const g = { nodes: [], links: [] }, ids = new Set();
  x.nodes.forEach((n, i) => {
    const at = `第 ${i + 1} 个节点`; if (!isObj(n) || !str(n.type, 10) || !one(G.TYPES)(n.type)) no(`${at}的种类认不出`); const nm = `“${G.TYPES[n.type].name}”节点`;
    if (!str(n.id, 24) || !/^[a-z]+\d*$/.test(n.id) || ids.has(n.id)) no(`${at}的编号不对`); ids.add(n.id); if (!num(n.x, -1e5, 1e5) || !num(n.y, -1e5, 1e5)) no(`${at}的位置不对`); const p = n.p == null ? {} : n.p; if (!isObj(p)) no(`${nm}的设置看不懂`);
    let q; if (p.seen != null) { if (!['pre', 'flop', 'turn', 'river', 'hand'].includes(n.type)) no(`${nm}的设置看不懂`); q = { seen: seenOf(p.seen, nm) }; if (n.type === 'hand') q.hero = P.hand(p, nm).hero; if (n.type === 'pre') { q.you = {}; q.opp = {}; } if (n.type === 'turn' || n.type === 'river') { if (!str(p.card, 2) || !CARD.test(p.card)) no(`${nm}的公共牌认不出`); q.card = p.card; } } else q = P[n.type](p, nm);
    const o = { id: n.id, type: n.type, x: Math.round(n.x), y: Math.round(n.y), p: q }; if (n.off === true) o.off = true; if (n.fold === true) o.fold = true; g.nodes.push(o);
  });
  if (g.nodes.filter(n => n.type === 'hand').length > 1) no('手牌节点多了，只能有一个');
  x.links.forEach((l, i) => { const at = `第 ${i + 1} 根线`; if (!isObj(l) || !str(l.from, 24) || !str(l.to, 24) || !ids.has(l.from) || !ids.has(l.to) || !str(l.t, 6) || !one(G.PORTS)(l.t)) no(`${at}接的地方不对`);
    if (l.out != null && !(str(l.out, 6) && ['you', 'opp', 'res'].includes(l.out) && G.TYPES[G.node(g, l.from).type].outs.includes(l.out))) no(`${at}接的口不对`); const c = l.out != null && l.out !== l.t ? (l.t === 'res' && G.node(g, l.to).type === 'report' ? { ok: true } : { ok: false }) : G.canConnect(g, l.from, l.to, l.t); if (!c.ok) no(`${at}不能这么接${c.why ? '：' + c.why : ''}`);
    if (G.inLink(g, l.to, l.t)) no(`${at}：同一个口接了两根线`); g.links.push(l.out != null ? { from: l.from, to: l.to, t: l.t, out: l.out } : { from: l.from, to: l.to, t: l.t }); });
  g.nodes.forEach(n => { if (n.type !== 'river' || n.p.seen) return; const s = G.settingsOf(g, n.id), cs = s ? s.streets.map(q => q.card).filter(Boolean) : []; if (new Set(cs).size !== cs.length) no('转牌和河牌是同一张'); });
  g.nodes.forEach(n => { if (n.p.step && !ids.has(n.p.step.split('.')[0])) delete n.p.step; });
  if (x.sweep != null) { const w = x.sweep, t = isObj(w) && ids.has(w.id) && G.node(g, w.id).type; if (!t || !(w.row === 'how' ? t === 'lock' && [w.from, w.to, w.step].every(v => num(v, 0, 100) && Number.isInteger(v)) && !G.sweepBad(w) : t === 'river' && ['card', 'opp'].includes(w.row))) no('换多档的设置看不懂'); g.sweep = w.row === 'how' ? { id: w.id, row: 'how', from: w.from, to: w.to, step: w.step } : { id: w.id, row: w.row }; }
  if (x.manual === true) g.manual = true;
  if (x.from != null) { const f = x.from, l = v => list(v, s => str(s, 200), '来历看不懂').slice(0, 12); if (!isObj(f)) no('来历看不懂'); g.from = { kind: f.kind === 'ex' ? 'ex' : 'shot', near: l(f.near), unsure: l(f.unsure) }; }
  if (x.why != null) { if (!str(x.why, WHY)) no(`“为什么这么设”太长，最多 ${WHY} 字`); if (x.why.trim()) g.why = x.why.trim(); }
  g.nodes.forEach(G.norm); return g;
}
function read(text) {                                  // 一份文件的字 → { ok, g, seats } 或 { ok:false, why }
  try {
    if (typeof text !== 'string' || !text.trim()) no('是空的'); if (text.length > BIG) no('太大了，不像这个页面存的'); let x; try { x = JSON.parse(text); } catch (e) { no('不是这个页面存的文件'); }
    if (!isObj(x) || x.kind !== KIND) no('不是这个页面存的文件'); if (x.v !== V) no('版本不一样，这一版打不开');
    const g = graphOf(x.graph); return { ok: true, g, seats: [...new Set(g.nodes.filter(n => n.type === 'pre' && !n.p.seen).map(n => G.posOf(n.p)))] };
  } catch (e) { return { ok: false, why: e && typeof e.why === 'string' ? e.why : '内容看不懂' }; }
}
const text = g => JSON.stringify({ kind: KIND, v: V, saved: new Date().toISOString(), graph: g }, null, 1);

/* ---------- 刷新不丢 ----------
   这一页自己的放 sessionStorage（几页开着互不影响）；关掉以后再打开用 localStorage 里最后那份。网址带了别的设置（别人发来的链接）时听网址的 */
const SETS = ['h', 'g', 'sw', 'pos', 'lock', 'bet', 'bb'], bare = s => { const q = new URLSearchParams(s); return !SETS.some(k => q.get(k)); };
const get = k => { try { return root[k].getItem(KEY); } catch (e) { return null; } }, put = (k, v) => { try { if (v == null) root[k].removeItem(KEY); else root[k].setItem(KEY, v); } catch (e) {} };
function peek(own) {                                      // 打开页面时有没有该接着的一份：{ g, seats } 或 null
  const pick = (k, same) => { const s = get(k); if (!s || s.length > BIG * 2) return null; try { const o = JSON.parse(s); if (!isObj(o) || typeof o.t !== 'string' || (o.q !== root.location.search && !(same && bare(root.location.search)))) return null; const r = read(o.t); return r.ok ? r : null; } catch (e) { return null; } };
  return pick('sessionStorage', false) || (own ? null : pick('localStorage', true));      // own：从案例页点进来的演示，只接着这个标签页自己的，不碰你上次存的那张
}
let timer = 0, last = null;
function keep() { clearTimeout(timer); timer = 0; const A = root.__app; if (!A || !A.S.ready) return; const now = JSON.stringify(A.S.g), q = root.location.search; if (now + q === last) return; last = now + q; const v = JSON.stringify({ q, t: text(A.S.g) }); put('sessionStorage', v); if (!new URLSearchParams(q).get('path')) put('localStorage', v); }
function touch() { if (!timer) timer = setTimeout(keep, 300); }
root.addEventListener('pagehide', keep); doc.addEventListener('visibilitychange', () => { if (doc.hidden) keep(); });
function forget() { clearTimeout(timer); timer = 0; put('sessionStorage', null); put('localStorage', null); }

/* ---------- 面板 ---------- */
let panel = null, file = null, saver = null;
const el = (tag, c, t) => { const e = doc.createElement(tag); if (c) e.className = c; if (t) e.textContent = t; if (tag === 'button') e.type = 'button'; return e; };
const line = (...x) => { const p = el('p', 'in-l'); p.append(...x); return p; }, btn = (n, t, f) => { const b = el('button', 'tool', t); b.dataset.keep = n; b.addEventListener('click', f); return b; };
function box(name, ...rows) {
  if (!panel) { panel = el('div', 'pop intake keep'); panel.id = 'keep'; panel.tabIndex = -1; panel.setAttribute('role', 'dialog'); panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (!(e.metaKey || e.ctrlKey) || e.target.tagName === 'TEXTAREA') e.stopPropagation(); }); doc.body.append(panel);
    file = el('input'); file.type = 'file'; file.accept = '.json,application/json'; file.id = 'keepFile'; file.hidden = true; file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) openFile(f); }); doc.body.append(file); }
  panel.setAttribute('aria-label', name); panel.replaceChildren(el('b', '', name), ...rows); panel.hidden = false; const b = doc.getElementById('btnMenu').getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = Math.max(8, Math.min(b.left, root.innerWidth - w - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(b.bottom + 4, root.innerHeight - h - 8)) + 'px'; panel.focus({ preventScroll: true });
}
function close() { if (panel && !panel.hidden) { panel.hidden = true; panel.replaceChildren(); } }
doc.addEventListener('pointerdown', e => { if (panel && !panel.hidden && !panel.contains(e.target)) close(); }, true);
const area = (name, v, hint) => { const t = el('textarea'); t.rows = 3; t.value = v; t.placeholder = hint; t.setAttribute('aria-label', name); t.spellcheck = false; return t; };
async function give(name, data) {                      // 在 Claude 里打开的页面用它给的存文件；别处用浏览器自己的下载
  const c = root.claude; if (c && typeof c.use === 'function') { const d = saver || (saver = await Promise.race([c.use('downloads').catch(() => null), new Promise(r => setTimeout(() => r(null), 4000))])); if (d) { await d.save({ filename: name, data }); return; } }
  const u = URL.createObjectURL(new Blob([data], { type: 'application/json' })), a = el('a'); a.href = u; a.download = name; doc.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
}
function openSave() {
  const A = root.__app, w = area('备注', A.S.g.why || '', '备注（可选）'), out = el('span', 'in-msg'), tell = (t, why) => { out.textContent = t; out.title = why || ''; }, note = () => { const v = w.value.trim(); if (v === (A.S.g.why || '')) return; if (v) A.S.g.why = v; else delete A.S.g.why; A.refresh({ fit: false, layout: false }); }; w.maxLength = WHY;
  box('存成文件', w, line(btn('save', '保存', async () => { note(); try { await give('河牌复盘.json', text(A.S.g)); tell('已开始下载', '没看到文件，就用“复制文字”'); } catch (e) { tell('保存失败 · 改用复制', '对方在“打开文件”里粘贴，效果一样'); } }),
    btn('copy', '复制文字', async () => { note(); const t = text(A.S.g); try { await root.navigator.clipboard.writeText(t); tell('已复制'); } catch (e) { const a = area('文件的字', t, ''); panel.append(a); a.select(); tell('按 ⌘C'); } })), line(out), line(el('span', 'in-foot', '仅设置 · 不含结果和截图')));
}
/* 打不开的原因在 read 里是一句整话：面板上只写标签，原话进悬停 */
const short = why => '无法打开：' + (/是空的/.test(why) ? '内容为空' : /太大/.test(why) ? '文件过大' : /版本/.test(why) ? '版本不符' : '格式不符');
function openLoad(why) {
  const w = area('文件内容', '', '粘贴文件内容'); const bad = el('span', 'in-msg', why ? short(why) : ''); if (why) bad.title = `${why}。现在的图没有动`;
  box('打开文件', line(btn('file', '选文件', () => file.click())), w, line(btn('put', '打开', () => use(w.value))), why ? line(bad) : '');
}
function use(t) { const r = read(t); if (!r.ok) { openLoad(r.why); return r; } close(); root.__app.openGraph(r.g, r.seats); return r; }
async function openFile(f) { if (f.size > BIG) { openLoad('太大了，不像这个页面存的'); return { ok: false }; } let t = ''; try { t = await f.text(); } catch (e) {} return use(t); }
root.KEEP = { read, text, peek, touch, keep, forget, openSave, openLoad, openFile, use };
})(window);
