/* 放入牌局：拖进、粘贴或选一张牌局记录的截图 → 请 Claude 抄成一份牌局记录 → 检查、整理 → __app.loadHand 搭节点。
   对外只有 window.INTAKE = { open(), read(file), normalize(raw), EXAMPLE }。
   没打开过面板时不往页面里加任何东西。图读完就丢，不存；来自 Claude 的字一律用 textContent 放。 */
(function (root) {
'use strict';
const doc = document;

/* ---------- 给 Claude 的话（任务书第二节原样，不要改写） ---------- */
const PROMPT = `你在读一张德州扑克（无限注）牌局记录的截图。把这一手牌抄成一个 JSON。只回 JSON，不要别的字。

只抄截图上看得见的，不要推算，不要补。看不清或截图上没有的写 null，并在 unsure 里用一句话说明。
不要抄任何玩家的名字、ID、头像、牌局编号。

金额照截图上的数字原样抄（去掉单位），在 unit 里写单位："bb"（大盲数）、"chips"（筹码）或 "money"（钱）。

位置用英文缩写：UTG、UTG+1、UTG+2、MP、LJ、HJ、CO、BTN、SB、BB。中文对照：枪口=UTG，枪口1=UTG+1，枪口2=UTG+2，中位=MP，劫位=HJ，关位=CO，庄家或按钮=BTN，小盲=SB，大盲=BB。
牌用两位写法：点数 A K Q J T 9 8 7 6 5 4 3 2，花色 s（黑桃♠）h（红桃♥）d（方块♦）c（梅花♣），例如 "As"、"Td"。10 写成 T。

Hero 是截图的主人：底牌亮着、坐在牌桌正下方的那个人。GG 的牌局记录里，Hero 自己的动作是黄色、靠右、不带头像的标签，别人的动作带头像和位置；Hero 的位置从他下的盲注或行动的先后看出来。

JSON 的字段（都要有）：
{
 "game": "mtt" 或 "cash" 或 "unknown"（有前注、标题像锦标赛就是 mtt）,
 "players": 这手牌发了牌的人数（翻牌前行动里出现的人数，含大小盲；没发牌的空座不算；数不清写 null）,
 "unit": "bb" 或 "chips" 或 "money",
 "ante": 所有人前注合计（没有写 0）,
 "sb": 小盲, "bb": 大盲,
 "hero": {"pos": 位置, "cards": [两张牌], "stack": 截图上 Hero 的筹码},
 "villains": [{"pos": 位置, "stack": 筹码, "cards": [摊牌亮出的两张] 或 null}]（只写翻牌前没有弃牌的对手）,
 "preflop": [{"pos": 位置, "act": "fold"|"call"|"raise"|"check"|"allin", "amt": 数, "to": true 或 false}]（按先后，盲注和前注不算；amt 是“加到多少”时 to 写 true）,
 "flop": {"cards": [三张，按截图从左到右], "pot": 这条街开始时的底池, "acts": [{"pos": 位置, "act": "check"|"bet"|"call"|"raise"|"fold"|"allin", "amt": 数}]} 或 null,
 "turn": {"card": 一张, "pot": 数, "acts": [...]} 或 null,
 "river": {"card": 一张, "pot": 数, "acts": [...]} 或 null,
 "result": {"winner_pos": 位置 或 null, "pot": 最后的底池 或 null},
 "unsure": [读不清或拿不准的地方，一条一句；没有就是空数组]
}`;

/* ---------- 内置例子（编的一手，不是谁打过的牌） ---------- */
const EXAMPLE = {
  game: 'mtt', players: 8, unit: 'bb', ante: 1, sb: 0.5, bb: 1,
  hero: { pos: 'SB', cards: ['Jh', 'Th'], stack: 26.4 },
  villains: [{ pos: 'LJ', stack: 41.2, cards: ['Ad', 'Qs'] }],
  preflop: [
    { pos: 'UTG', act: 'fold' }, { pos: 'UTG+1', act: 'fold' }, { pos: 'LJ', act: 'raise', amt: 2.3, to: true }, { pos: 'HJ', act: 'fold' }, { pos: 'CO', act: 'fold' }, { pos: 'BTN', act: 'fold' },
    { pos: 'SB', act: 'call', amt: 1.8 }, { pos: 'BB', act: 'fold' },
  ],
  flop: { cards: ['Qh', '9c', '4d'], pot: 6.6, acts: [{ pos: 'SB', act: 'check' }, { pos: 'LJ', act: 'bet', amt: 3 }, { pos: 'SB', act: 'call', amt: 3 }] },
  turn: { card: '2h', pot: 12.6, acts: [{ pos: 'SB', act: 'check' }, { pos: 'LJ', act: 'check' }] },
  river: { card: '8s', pot: 12.6, acts: [{ pos: 'SB', act: 'bet', amt: 9.5 }, { pos: 'LJ', act: 'call', amt: 9.5 }] },
  result: { winner_pos: 'SB', pot: 31.6 },
  unsure: [],
};

/* ---------- 检查、整理：回来的东西不可信，只挑认得的字段重新抄一份 ---------- */
const POS = ['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], CARD = /^[AKQJT98765432][shdc]$/;
const PRE = ['fold', 'call', 'raise', 'check', 'allin'], POST = ['check', 'bet', 'call', 'raise', 'fold', 'allin'];
const MAX = 1e5;                                        // 换成 bb 以后还比这大的数，肯定是读错了
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x), nil = x => x === null || x === undefined;
const plain = s => s.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
function normalize(raw) {
  try { return { ok: true, spec: clean(raw) }; } catch (e) { return { ok: false, why: e && e.bad || '记录的写法不对。' }; }
}
function clean(raw) {
  const no = why => { throw { bad: why + '。' }; };
  if (!isObj(raw)) no('回来的不是一份牌局记录');
  const seen = new Set(), unsure = (Array.isArray(raw.unsure) ? raw.unsure : []).filter(x => typeof x === 'string').map(x => { const a = [...plain(x).replace(/[。．.；;，,\s]+$/, '')]; return a.length > 40 ? a.slice(0, 39).join('') + '…' : a.join(''); }).filter(Boolean);
  const pos = (x, what) => (POS.includes(x) ? x : no(what + '的位置没读出来'));
  const card = (x, what) => { if (typeof x !== 'string' || !CARD.test(x)) no(what + '没读出来'); if (seen.has(x)) no('有一张牌出现了两次'); seen.add(x); return x; };
  const cards = (x, n, what) => (Array.isArray(x) && x.length === n ? x.map(c => card(c, what)) : no(what + '没读全'));

  // 金额：chips、money 都除以大盲，留一位小数
  const good = (x, zero) => typeof x === 'number' && Number.isFinite(x) && (x > 0 || !!zero && x === 0);
  const unit = nil(raw.unit) && raw.bb === 1 ? 'bb' : raw.unit;
  if (!['bb', 'chips', 'money'].includes(unit)) no('看不出金额的单位');
  const bb = unit === 'bb' && nil(raw.bb) ? 1 : raw.bb; if (!good(bb)) no('大盲没读出来');
  const by = unit === 'bb' ? 1 : bb, conv = (x, d) => (d === 1 ? x : Math.round(x / d * 10) / 10);
  const num = (x, what, zero) => { if (!good(x, zero)) no(what + '没读出来'); const v = conv(x, by); if (v > MAX || !zero && !(v > 0)) no(what + '不对'); return v; };
  const maybe = (x, what) => (nil(x) ? null : num(x, what));
  if (!good(raw.sb)) no('小盲没读出来');
  const sb = conv(raw.sb, bb);                          // 金额按 bb 显示、盲注却写成筹码（500/1000）时也对
  const ante = nil(raw.ante) ? (unsure.unshift('前注按 0'), 0) : num(raw.ante, '前注', true);
  if (ante > 10) no('前注不对');

  if (!isObj(raw.hero)) no('没读出 Hero');
  const hero = { pos: pos(raw.hero.pos, 'Hero '), cards: cards(raw.hero.cards, 2, 'Hero 的底牌'), stack: maybe(raw.hero.stack, 'Hero 的筹码') };
  if (!Array.isArray(raw.villains) || !raw.villains.length || raw.villains.length > 9) no('没读出对手');
  const inHand = new Set([hero.pos]);
  const villains = raw.villains.map(v => {
    if (!isObj(v)) no('没读出对手'); const p = pos(v.pos, '对手'); if (inHand.has(p)) no('有两个人在同一个位置'); inHand.add(p);
    return { pos: p, stack: maybe(v.stack, '对手的筹码'), cards: nil(v.cards) ? null : cards(v.cards, 2, '对手亮的牌') };
  });

  const acts = (list, kinds, street) => {
    if (nil(list)) list = []; if (!Array.isArray(list) || list.length > 60) no(street + '的行动没读出来');
    return list.map(a => {
      if (!isObj(a) || !kinds.includes(a.act)) no(street + '有一下行动没读出来');
      const o = { pos: pos(a.pos, street + '有一下行动'), act: a.act }; if (kinds === POST && !inHand.has(o.pos)) no(street + '有一下行动对不上是谁');
      if (a.act !== 'fold' && a.act !== 'check') { o.amt = num(a.amt, street + '有一下的数'); if (a.to === true) o.to = true; }
      return o;
    });
  };
  const preflop = acts(raw.preflop, PRE, '翻前'); if (!preflop.length) no('翻前的行动没读出来');
  const street = (x, name, n) => {
    if (nil(x)) return null; if (!isObj(x)) no(name + '没读出来');
    const o = n === 3 ? { cards: cards(x.cards, 3, name + '的牌') } : { card: card(x.card, name + '的牌') };
    o.pot = num(x.pot, name + '的底池'); o.acts = acts(x.acts, POST, name); return o;
  };
  const flop = street(raw.flop, '翻牌', 3), turn = street(raw.turn, '转牌', 1), river = street(raw.river, '河牌', 1);
  if (turn && !flop) no('翻牌没读出来'); if (river && !turn) no('转牌没读出来');
  const r = nil(raw.result) ? {} : isObj(raw.result) ? raw.result : no('结果没读出来');
  return {
    game: raw.game === 'mtt' || raw.game === 'cash' ? raw.game : 'unknown', players: Number.isInteger(raw.players) && raw.players >= 2 && raw.players <= 10 ? raw.players : null,
    unit: 'bb', ante, sb, bb: 1, hero, villains, preflop, flop, turn, river,
    result: { winner_pos: nil(r.winner_pos) ? null : pos(r.winner_pos, '赢家'), pot: maybe(r.pot, '最后的底池') }, unsure: unsure.slice(0, 5),
  };
}

/* ---------- 这里能不能读图 ---------- */
const T = {      // 面板上只写状态标签；为什么、怎么办在 TIP 里，放进悬停
  probe: '检测中…', none: '需在 Claude 内打开', denied: '未授权读图', rate: '请求过多', image: '仅支持 JPEG / PNG', hand: '未识别牌局', cut: '读取中断', reading: '识别中…', ask: '拖入 / 粘贴截图', send: '图会发给 Claude · 先遮名字',
};
const TIP = {
  none: '在 Claude 里打开这个页面才能读截图', denied: '没有拿到用 Claude 读图的许可', rate: '过一会儿再放', image: '换一张 JPEG 或 PNG，不超过 20MB', hand: '换一张把整手牌都截进去的图', cut: '再放一次', reading: '一般十几秒到一分钟', ask: '牌局记录的截图', send: '整张图会发给 Claude 读，图上有别人的名字，先遮掉再放',
};
const tipOf = s => { const k = Object.keys(T).find(x => T[x] === s); return k && TIP[k] || ''; };
/* 识别结果哪里不合格：“大盲没读出来。”→“缺：大盲”，原话进悬停 */
function brief(why) {
  const w = String(why || '').replace(/。$/, ''), m = /^(.+?)(没读出来|没读全)$/.exec(w) || /^没读出\s*(.+)$/.exec(w); if (!w) return '';
  return w === '看不出金额的单位' ? '单位不明' : m ? '缺：' + m[1].replace(/底牌$/, '手牌').replace(/的手牌$/, ' 手牌').trim() : /两次/.test(w) ? '牌重复' : /同一个位置/.test(w) ? '位置重复' : /不对$/.test(w) ? '有误：' + w.replace(/不对$/, '') : '记录有误';
}
const DENY = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'images_unavailable'], NOHAND = ['refused', 'empty_completion', 'invalid_json'];
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], WAIT = 10000, BIG = 20 * 1024 * 1024;
const codeOf = e => (e && typeof e.code === 'string' ? e.code : '');
const tell = me => { if (can === me && panel && !panel.hidden && !job) show(null); };
let can = null;                                         // { from: 哪个 window.claude, st: 'wait' | 'yes' | 'none' | 'denied', sample, done }
function probe() {                                      // 回来就是有结论了：最多等 10 秒，超时先按读不了；以后真的回了再改过来
  const c = root.claude;
  if (!c || typeof c.use !== 'function') { can = { from: null, st: 'none', done: Promise.resolve() }; return can.done; }
  if (can && can.from === c) return can.done;
  const me = can = { from: c, st: 'wait', sample: null };
  const got = Promise.resolve().then(() => c.use('sample')).then(s => { me.sample = s; me.st = s ? 'yes' : 'none'; }, e => { me.st = DENY.includes(codeOf(e)) ? 'denied' : 'none'; if (me.st === 'none') me.from = null; })
    .then(() => tell(me));
  me.done = Promise.race([got, new Promise(r => setTimeout(r, WAIT))]).then(() => { if (me.st === 'wait') { me.st = 'none'; tell(me); } });
  return me.done;
}

/* ---------- 读一张 ---------- */
let job = null;                                         // 正在读的那一次：{ ac }。有它在，再放图不理
async function read(file) {
  if (job) return { ok: false, why: 'busy' };
  const me = job = { ac: new AbortController() }, stop = new Promise((_, no) => me.ac.signal.addEventListener('abort', () => no({ code: 'cancelled' }), { once: true })), or = p => Promise.race([p, stop]);
  stop.catch(() => {});
  const end = (msg, more) => { job = null; reveal(); show(msg, more); return { ok: false, why: [msg, more].filter(Boolean).join('') }; };
  try {
    reveal(); const w = probe(); if (can.st === 'wait') show(null); await or(w);
    if (can.st !== 'yes') return end(null);             // 读不了的那句由 show 按 can.st 写
    if (!file || !TYPES.includes(file.type) || file.size > BIG) return end(T.image);
    me.reading = true; show(null);
    const lim = await or(can.sample.limits()); if (!lim || !lim.images) { can.st = 'denied'; return end(null); }
    const raw = await or(can.sample.json(PROMPT, { images: [file], signal: me.ac.signal }));
    const n = normalize(raw); if (!n.ok) return end(T.hand, n.why);
    const u = n.spec.unsure, r = place(n.spec, { stage: true, unsure: u });
    if (!r.ok) return end(T.hand, r.why && r.why[0]);
    job = null; close(); return r;
  } catch (e) {
    if (me.ac.signal.aborted) { if (job === me) job = null; if (panel && !panel.hidden) show(null); return { ok: false, why: 'cancelled' }; }
    const c = codeOf(e);
    if (DENY.includes(c)) { can.st = 'denied'; return end(null); }
    return end(c === 'cancelled' ? null : c === 'rate_limited' ? T.rate : c === 'image_rejected' ? T.image : NOHAND.includes(c) ? T.hand : T.cut);
  }
}
function place(spec, opts) {
  try { return root.__app.loadHand(spec, opts) || { ok: false }; } catch (e) { console.warn(e); return { ok: false }; }
}
function example() {
  stop();                                               // 还在看能不能读图的那一次不要了
  const r = place(JSON.parse(JSON.stringify(EXAMPLE)), { stage: true, ex: true }); if (r.ok) close(); else show(T.hand, r.why && r.why[0]);
}

/* ---------- 面板 ---------- */
let panel = null, input = null, veil = null, skip = false;
const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
function build() {
  panel = el('div', 'pop intake'); panel.id = 'intake'; panel.hidden = true; panel.tabIndex = -1; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '放入牌局');
  input = el('input'); input.type = 'file'; input.accept = 'image/*'; input.id = 'intakeFile'; input.hidden = true;
  input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) read(f); });
  panel.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.stopPropagation(); });      // 焦点在面板里：Delete、数字键这些不传给画布
  doc.body.append(panel, input);
}
function show(msg, more) {                              // 照现在的状态重画一遍面板
  if (!panel) build();
  const st = can ? can.st : 'none', reading = !!(job && job.reading), line = (...x) => { const p = el('p', 'in-l'); p.append(...x); return p; }, btn = (name, t, fn) => { const b = el('button', 'tool', t); b.dataset.in = name; b.addEventListener('click', fn); return b; }, out = [];
  if (reading) { const s = el('span', '', T.reading); s.title = TIP.reading; out.push(line(s, btn('stop', '停止', stop))); }
  else {
    const tag = (t, why, cls) => { const e = el('span', cls == null ? 'in-msg' : cls, t); e.title = why || tipOf(t); return e; }, full = () => tag([msg, brief(more)].filter(Boolean).join(' · '), [more, tipOf(msg)].filter(Boolean).join(''));
    const say = st === 'wait' ? T.probe : st === 'none' ? T.none : st === 'denied' ? T.denied : '';
    if (msg && (st === 'yes' || msg === T.hand)) out.push(line(full()));        // 读图失败，或者例子没搭起来
    if (say) out.push(line(tag(say)));
    if (st === 'yes') { const d = el('div', 'in-drop'); d.append(tag(T.ask, null, ''), btn('file', '选文件', () => input.click())); out.push(d, line(tag(T.send, null, 'in-foot'))); }
    const ex = btn('ex', '示例：MTT SB 对 LJ', example); ex.title = '编的一手牌，不是真实记录'; out.push(line(ex));
  }
  const had = panel.contains(doc.activeElement); panel.replaceChildren(...out); panel.setAttribute('aria-live', 'polite'); if (had) panel.focus({ preventScroll: true }); seat();
}
function seat() {                                       // 挂在“放入牌局”下面；按钮不在就放画布左上角；出了窗口往回收
  const b = doc.getElementById('btnIn'), r = b && b.getBoundingClientRect(), s = doc.getElementById('stage'), q = s && s.getBoundingClientRect(), on = r && r.width > 0;
  const x = on ? r.left : q ? q.left + 8 : 8, y = on ? r.bottom + 4 : q ? q.top + 40 : 40, w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
function reveal() { if (!panel) build(); if (panel.hidden) { panel.hidden = false; panel.focus({ preventScroll: true }); } }
function open() {
  if (skip) { skip = false; return; }                   // 开着时再点一下“放入牌局”是收起
  if (panel && !panel.hidden) return;
  reveal(); if (!job) probe(); show(null);
}
function close() {
  if (!panel || panel.hidden) return; const had = panel.contains(doc.activeElement); panel.hidden = true; panel.replaceChildren();
  const s = doc.getElementById('stage'); if (had && s) s.focus({ preventScroll: true });
}
function stop() { if (job) job.ac.abort(); }
addEventListener('resize', () => { if (panel && !panel.hidden) seat(); });
doc.addEventListener('pointerdown', e => {              // 点外面关。正在读的时候不关：不然看不见还在读，也没有地方点“停”
  skip = false; if (!panel || panel.hidden || panel.contains(e.target) || job) return;
  skip = !!(e.target.closest && e.target.closest('#btnIn')); close();
}, true);
root.addEventListener('keydown', e => {
  skip = false; if (e.key !== 'Escape' || !panel || panel.hidden) return;
  e.preventDefault(); e.stopImmediatePropagation(); stop(); close();       // 正在读的时候按 Esc 等于“停”再关
}, true);

/* ---------- 拖进来 ---------- */
const hasFiles = e => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
let veilT = 0;
const unveil = () => { clearTimeout(veilT); if (veil) veil.hidden = true; };
function over(e) {
  if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = job ? 'none' : 'copy'; if (job) return;
  if (!veil) { veil = el('div', 'in-veil'); veil.append(el('span', '', '识别截图')); doc.body.append(veil); }
  veil.hidden = false; clearTimeout(veilT); veilT = setTimeout(unveil, 800);      // 拖出窗口有时收不到离开的消息
}
root.addEventListener('dragenter', over); root.addEventListener('dragover', over);
root.addEventListener('dragleave', e => { if (!e.relatedTarget) unveil(); });
root.addEventListener('drop', e => {
  if (!hasFiles(e)) return; e.preventDefault(); unveil();
  const f = [...e.dataTransfer.files], g = f.find(x => x.type.startsWith('image/')) || f[0]; if (g && /\.json$/i.test(g.name) && root.KEEP) root.KEEP.openFile(g); else if (g) read(g);
});

/* ---------- 粘贴 ----------
   画布自己的 ⌘V（粘贴节点）会拦下这个键，浏览器就不发 paste 了，图片也就到不了这里。所以：
   没复制过节点，或者复制节点以后离开过这个窗口（多半是去截图了）：先让浏览器发 paste，有图就读图，没图再把 ⌘V 还给画布。
   刚在页面里复制过节点：完全不插手。 */
const typing = e => !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.isContentEditable);
let leftClip = null, owed = null;
const appS = () => (root.__app && root.__app.S) || {};
root.addEventListener('blur', () => { leftClip = appS().clip || null; });
doc.documentElement.addEventListener('keydown', e => {
  const S = appS();
  if (!e.isTrusted || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'v' || typing(doc.activeElement) || S.pop || S.drag || S.mode !== 'graph' || S.clip && S.clip !== leftClip) return;
  e.stopPropagation(); if (!S.clip) return;
  const to = doc.activeElement || doc.body, o = { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, bubbles: true, cancelable: true };
  const back = owed = () => { if (owed !== back) return; owed = null; to.dispatchEvent(new KeyboardEvent('keydown', o)); }; setTimeout(back, 200);
});
doc.addEventListener('paste', e => {
  const d = e.clipboardData, f = d && [...d.files].find(x => x.type.startsWith('image/')), back = owed;
  if (!f || typing(e.target) && [...d.types].includes('text/plain')) { if (back) back(); return; }
  owed = null; e.preventDefault(); read(f);
});

root.INTAKE = { open, read, normalize, EXAMPLE };
})(window);
