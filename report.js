/* 报告。接在哪个节点上，就画哪一步：翻前（两张范围图）、翻牌、转牌、河牌（你这手怎么办，下面是两边的 13×13 策略）。
   接在“结果”口上就是那条街的整页；接在 Hero 范围、对手范围口上只画那一方的范围；接在锁定上画它管的那条街上对手的策略。
   画在画布上的“报告”节点里（最大化时借用整页那一格），可以同时开几个，各画各的：每个报告一份 CTX，画之前、收到点击之前先 use() 换成那一份。
   报告按进口分两块，一个口一块：上面一块是“结果”（双方两张 13×13，和手牌无关），下面一块是“Hero 手牌”（只跟这手牌有关的：结论、对手范围里比它大的占多少、一组手牌）。没接手牌时下面只剩一行。哪样东西归哪块看 B2：第 11 轮起，前面几条街、换多档、路线对比也在手牌那块（都只说这手牌）。
   报告里不放设置，也不放“看哪个”：要换都在节点上换。收着的几段标题排成一横排（tab），点哪个在下面展开哪个，两块各有一排；手牌那块的几张表默认展开，也能折起来（fold）。
   两块各自能收成一行（标题行最左边的小三角，或者点标题行）：只是藏起来，照样画着，见 paint 最后。
   13×13 的格子都用 mxHTML 画（window.REPORT.mxHTML，节点里弹出来的范围框也能用）。
   数全部来自 calc.js（它去问 engine.js）；这里只管画。
   字的规矩：报告是读数面板，正文里只有块标题、读数（rr）、表、图、状态标签（mark）和右下角的“假设 ?”。
   成句的话只放在悬停里；要提醒什么就加一个状态标签（tagH 放手牌那块标题行右边，tagR 放结果那块），不往正文加句子。 */
(function () {
'use strict';
const E = window.ENGINE, K = window.CALC, G = window.GRAPH;
const RANKS = G.RANKS, SUITS = G.SUITS, FLOP = G.FLOP, CLASSES = G.CLASSES, AIR = 8;
const SAY = window.SAY({ ranks: RANKS, suits: SUITS }), VERDICT = SAY.NAME;
let HERO;               // 看哪手牌：这个报告接着的手牌节点上写的，每次画之前取。没接是 null：双方范围和策略照画，不说这手该怎么打
let GRP = null, GT = null;      // GRP：手牌节点上加的那一组（app.js 的 groupAt）；GT：这一步上这组每一手的数（grpData），每次画之前算
const SUIT = { s: '♠\uFE0E', h: '♥\uFE0E', d: '♦\uFE0E', c: '♣\uFE0E' };
const $ = (q, el) => (el || document).querySelector(q);
const cardChip = c => `<span class="cd s-${c[1]}">${c[0]}<i>${SUIT[c[1]]}</i></span>`;
const chips = cs => `<span class="cds">${cs.map(cardChip).join('')}</span>`;
const cardText = c => `<span class="ct s-${c[1]}">${c[0]}<i>${SUIT[c[1]]}</i></span>`;
const handCards = G.handCards;
const handText = h => handCards(h).map(cardText).join('');
const verdict = st => `<b class="v v-${st}">${vn(st)}</b>`;
const rich = s => s.replace(/\{(..)\}/g, (m, c) => cardText(c)).replace(/\[(.)\]/g, '<b>$1</b>').replace(/<<(.)>>/g, (m, st) => verdict(st));
const fmt = n => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toString();
const ev = v => { const t = fmt(Math.abs(v)); return (t === '0' ? '' : v > 0 ? '+' : '−') + t + 'bb'; };      // EV 都是相对弃牌（弃牌 = 0）
const cnt = n => (n > 0 && n < 9.95 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));      // 少于 10 种时留一位小数
const about = n => (/\./.test(cnt(n)) ? '约 ' : '') + cnt(n);      // 句子里带小数的种数前面加“约”：按几成折算出来的
const pct = x => Math.round(x * 100) + '%';

const settingsAt = id => G.settingsOf(C.graph(), id), posAt = id => { const s = settingsAt(id); return s ? s.pos : G.HOME; };      // 正在看的这一串上，他在哪个位置
let CMP = null;                                       // 和哪一手比：在顶栏“⋯”菜单里选，各步共用
let C = null;                                         // 页面给的接口
/* 每个报告节点一份：id 报告节点，el 画在哪个元素里，cur 现在画的是哪条街，curFrom 线接在哪个节点的哪个口，O.pre.hover 翻前两张图指着哪一格，
   ST 两张 13×13 各自点着、指着什么，HAVE 已经画好的各块，OPEN 哪几段开着，HERO 这一串拿的手牌，其余是“？”和换多档要用的 */
const CTX = new Map(); let X = null, el, cur, curFrom, O, ST, HAVE, OPEN, NEVER, noteArg, swTip, swHot;
const ctxNew = (id, box) => ({ id, el: box, cur: null, curFrom: '', O: { pre: { hover: null } }, ST: { full: { river: true }, opp: secNew(), you: secNew() }, HAVE: {}, OPEN: Object.assign({ sweep: true, grp: true, vs: true, routes: true }, (C.keep('open') || {})[id]), HERO: G.HERO, NEVER: false, noteArg: null, swTip: '', swHot: null });      // 换多档那一块：开了换多档才有，有了就先摊开；手牌那块里的几张表也先摊开。xres、xhand：那一块收成一行了
function use(id) {                                    // 换成这个报告的那一份；没有这个报告返回 false
  const x = CTX.get(id); if (!x) return false; if (x === X) return true;
  if (X) Object.assign(X, { cur, curFrom, O, ST, HAVE, OPEN, HERO, NEVER, noteArg, swTip, swHot });
  X = x; ({ el, cur, curFrom, O, ST, HAVE, OPEN, HERO, NEVER, noteArg, swTip, swHot } = x); return true;
}
const nodeOf = id => G.node(C.graph(), id);
const titleAt = id => (C.title ? C.title(id) : { report: '报告', lock: '节点锁定' }[kindOf(id)] || G.STREET[kindOf(id)] || '');
const lastSt = id => { const s = settingsAt(id); return s ? s.streets[s.streets.length - 1] : null; };      // 这条街自己的设置，连同接在它前面的锁定
const zeroLock = id => { const s = lastSt(id); return !!s && s.type === 'river' && s.locks.some(l => G.lockRows(l).some(r => (r.to != null ? r.to : r.factor) === 0)); };
const kindOf = id => { const n = nodeOf(id); return n ? n.type : null; };

function clsSay(cs) { return G.show(cs[0]) + (cs.length > 1 ? ` 等 ${cs.length} 类` : ''); }
/* NEVER：这个下注大小他一次都不下的时候（比如全下），整页统一说“几乎从不”，不说“很少下” */
const vn = st => (st === 'x' && NEVER ? '频率 0%' : VERDICT[st]);
const was = t => `<span class="old">（原策略 ${t}）</span>`;

/* ---------- 点开才有的一段：一行小标题，前面一个小三角。开没开按名字记着，换一步、改设置都不变 ---------- */
function fold(key, name, body) {
  if (!body) return '';
  return `<div class="fold${OPEN[key] ? ' open' : ''}"><button type="button" class="fh" data-fold="${key}" aria-expanded="${!!OPEN[key]}"><svg class="ic" viewBox="0 0 8 10" aria-hidden="true"><path d="M1.5 1 6 5 1.5 9Z" fill="currentColor"/></svg>${name}</button>${OPEN[key] ? `<div class="fb">${body}</div>` : ''}</div>`;
}
/* 收着的一段：标题排在一横排里（paint 拼），内容在这一排下面 */
const tab = (key, name, body) => (body ? { key, name, body } : ''), tabRow = ts => `<div class="fr">${ts.map(t => `<button type="button" class="fh" data-fold="${t.key}" aria-expanded="${!!OPEN[t.key]}">${t.name}</button>`).join('')}</div>`, tabBody = t => `<div class="fold open"><p class="ft">${t.name}</p><div class="fb">${t.body}</div></div>`;      // .ft：一排里开着两段以上才显示（skin-report.css），只开一段时上面的按钮就是标题
const ME = G.MINE;                                    // 报告里直接写位置：Hero 是 BB，对手写 posAt(正在看的节点)
const bare = h => String(h).replace(/<[^>]+>/g, ''), tip = t => (t ? ` title="${bare(t).replace(/"/g, '&quot;')}"` : '');      // 悬停里只能是字：去掉牌面那些标签
const mark = (t, why, cls) => `<span class="tag dim${cls ? ' ' + cls : ''}"${tip(why)}>${t}</span>`;      // 状态标签，最多六个字；为什么写在悬停里
let TG = { h: [], r: [] };                            // 两块标题行右边的状态标签，每次画之前清空
const tagIn = k => m => { if (m && !TG[k].includes(m)) TG[k].push(m); }, tagH = tagIn('h'), tagR = tagIn('r'), tagAny = m => (HERO ? tagH : tagR)(m), tags = k => (TG[k].length ? `<span class="tgs">${TG[k].join('')}</span>` : '');
/* 一行读数：左边是这一行的名字，右边几个“标签 数”。items：[标签, 数, 悬停] */
const ri = ([k, v, t]) => `<span class="ri"${tip(t)}>${k ? `<i>${k}</i> ` : ''}<b>${v}</b></span>`, rr = (label, items, o) => `<div class="rr${o && o.cls ? ' ' + o.cls : ''}"><span class="rl" data-title${tip(o && o.tip)}>${label}</span>${items.map(q => (Array.isArray(q) ? ri(q) : q)).join('')}</div>`;
const voidBox = (t, why) => `<p class="r-void" data-title${tip(why)}>${t}</p>`;      // 没有内容时的空位
const STALE = mark('原策略', '翻牌、转牌的 Hero 策略没有按调整重新求解，这里是没改动时的策略。河牌会重新求解。');

function blocked(id, e) {                             // 这个节点现在算不了：一路往前找到真正出问题的那个节点，直接说它的原因
  let at = id, ee = e, guard = 0;
  while (ee && ee.st === 'wait' && ee.pred && guard++ < 8) { at = ee.pred; ee = C.evals()[at] || {}; }
  const why = at === id ? (e.why || '') : `上游“${titleAt(at)}”：${ee.why || ''}`;
  if (e.over) { tagR(mark(`${e.over}已弃`, `${ME} 在${e.over}弃牌，这手到${e.over}结束`)); return [['msg', voidBox(`无${G.STREET[kindOf(id)]}`)]]; }
  const todo = /接|少了/.test(ee.why || ''); if (todo) tagR(mark('未接线', `${why}。在节点串里接好连线`));
  return [['msg', voidBox('无法求解', why)]];
}

const realOf = t => G.sameBet(t.opp, G.TYPES[t.type].actual) && (!t.card || t.card === G.TYPES[t.type].card);
const realBefore = id => { const s = G.settingsOf(C.graph(), id); if (!s) return false; const now = s.streets[s.streets.length - 1]; return s.pos === G.HOME && s.hero === G.HERO && s.streets.slice(0, -1).every(realOf) && (!now.card || now.card === G.TYPES[now.type].card); };      // 位置、手牌、前面几条街、这条街发的牌都还是实战那样，这条街的下注上才标“实战”
const boardOf = r => r.board || (r.rep && r.rep.board) || FLOP;
const NOHAND = '接上手牌节点后，这里是这手牌的策略、赔率和对手范围';
const cmpFor = r => (HERO && CMP && CMP !== HERO && !G.handCards(CMP).some(c => boardOf(r).includes(c)) ? CMP : null);      // 要比的那手和牌面撞了：先不比，牌换开了又回来
// noteArg：“？”点开的那一小块要的东西
const expl = v => v.toFixed(3) + '%', p1 = x => (x * 100).toFixed(1).replace(/^-(?=0\.0$)/, '') + '%';      // expl：可剥削度，占底池
/* “?”和顶栏“⋯”里的“关于这一版”是同一份：这一页的读数怎么来的、范围、哪些是假设、算到多准 */
const legendNote = () => { const q = noteArg, p = t => `<p>${t}</p>`;
  return (q ? (q.hand ? p(`<b>牌型</b>：${q.hand}`) : '') + (q.jam ? p(q.jam) : '') + p('<b>EV</b>：以弃牌为 0，单位 bb') + (q.need ? p(`<b>需要胜率</b>：要跟的 ÷ 跟注后的底池 = ${q.need}`) + p(q.back ? `<b>这手胜率</b>由跟注 EV 倒推：${q.back}` : `<b>这手胜率</b>：对 ${q.pos} 下注范围的权益`) : '')
    + p(`<b>结论</b>：EV 最高的动作。${VERDICT.m}：EV 最高的几个动作相差 &lt;${q.band}bb，且没有一个动作的频率到 ${q.pure}%`) + (q.xf ? p(`${VERDICT.x}：${q.pos} 使用该尺度的频率 &lt;${Math.round(q.xf * 100)}%`) : '') + (q.freq ? p(`<b>频率</b>：${q.freq}`) : '') : '')
    + p(`<b>范围</b>：翻前范围为假设，非求解结果。${q && q.range ? q.range : ''}`) + ABOUT + (q && q.expl ? p(`<b>本页可剥削度</b>（% 底池）：${q.expl}`) : ''); };
/* ---------- 13×13 的格子：报告里的范围图、策略图和节点里弹出来的范围编辑框共用 ----------
   mxHTML(cell, o)：cell(i) 给第 i 格（顺序同 G.CELLS）的样子：
     v    从底往上填多高，0~1，就是占比；0 是不在里面（深灰底）
     segs 左右分：[[颜色, 几成], …]，从左到右；不给就是一整块绿色，他的是浅红（范围图）
     num  右下角的数（字符串），不给就不写；share(v) 给出“0~100 之间才写”的那个数
     me   你这手，黑框；chg 改过，右上角蓝色小三角；lock 被锁定碰过，右上角小锁
     cls  另外的类名；attr 另外的属性（写成 ' data-x="1"'）
   o = { tag:'span'（默认）或 'button', cls 整张图另外的类名, attr }。
   只改一格不用重画：paintCell(格子, { v, segs }) */
const cellFill = segs => { let at = 0, last = null; const s = []; segs.forEach(([c, x]) => { if (!(x > 0.0005)) return; const a = (at * 100).toFixed(2), b = Math.min(100, (at + x) * 100).toFixed(2); if (c === last) s.push(`var(--cell) ${a}% calc(${a}% + 1px)`, `${c} calc(${a}% + 1px) ${b}%`); else s.push(`${c} ${a}% ${b}%`); at += x; last = c; }); return s.length ? `linear-gradient(90deg,${s.join(',')})` : ''; };      // 挨着的两段同一个颜色时，中间留一条 1px 的缝
const share = v => (v >= 0.005 && v < 0.995 ? String(Math.round(v * 100)) : '');
const LOCK = '<svg class="lk9" viewBox="0 0 9 9" aria-hidden="true"><path d="M1.5 4h6v4.5h-6zM2.8 4V2.8a1.7 1.7 0 0 1 3.4 0V4" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M1.5 4h6v4.5h-6z" fill="currentColor"/></svg>';
const cellVars = q => `--v:${q.v.toFixed(4)}${q.segs && q.v > 0 ? `;--g:${cellFill(q.segs)}` : ''}`;
function mxHTML(cell, o) {
  o = o || {}; const tag = o.tag || 'span'; let h = `<div class="mx${o.cls ? ' ' + o.cls : ''}"${o.attr || ''}>`;
  for (let i = 0; i < 169; i++) {
    const q = cell(i);
    h += `<${tag} class="mc${q.v > 0 ? '' : ' no'}${q.me ? ' me' : ''}${q.chg ? ' cg' : ''}${q.cls ? ' ' + q.cls : ''}" data-i="${i}" style="${cellVars(q)}"${q.attr || ''}>${G.CELLS[i]}${q.lock ? LOCK : ''}${q.num ? `<b>${q.num}</b>` : ''}</${tag}>`;
  }
  return h + '</div>';
}
function paintCell(el, q) { el.style.setProperty('--v', q.v.toFixed(4)); if (q.segs && q.v > 0) el.style.setProperty('--g', cellFill(q.segs)); else el.style.removeProperty('--g'); el.classList.toggle('no', !(q.v > 0)); }

/* 动作的颜色：过牌、跟注绿，弃牌蓝，加注红，下注红、越大越深。自己填的大小归到最近的一档 */
function actColor(name) {
  if (name === '过牌') return 'var(--check)'; if (name === '跟注') return 'var(--call)'; if (name === '弃牌') return 'var(--fold)'; if (name === '加注') return 'var(--raise)'; if (name === '全下') return 'var(--bet-all)';
  const v = parseFloat(String(name).replace(/[^\d.]/g, '')); return `var(--bet-${[33, 75, 150].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))})`;
}

/* ---------- 策略图、范围图（翻牌、转牌、河牌共用） ----------
   格子上面一行小标题带各动作的颜色和频率；一根通栏条、按牌类的表另收在下面的“牌型”里，两处用 data-g 认成同一份。数全部来自 K.hands()。
   一页上最多两份：Hero 的（you）在前，对手的（opp）在后，各记各的 act / cls 点着的动作、牌类，hot / cell 正指着的牌类、格子，D 画出来的数。
   full：哪条街的格子填满（不管有几成走到这里，只看左右分）；河牌默认填满，因为每手牌走到这里的都只剩几成，按实际填只有一条细线 */
const SECS = ['opp', 'you'], secNew = () => ({ act: null, cls: null, hot: null, cell: null, pin: null, D: null });
const secOf = e => { const r = e.closest('[data-g]'); return r ? ST[r.dataset.g] : null; }, rootOf = g => $(`.stg[data-g="${g}"]`, el);
const lessOne = x => (x > 0.0005 && x < 0.005 ? '&lt;1%' : pct(x));
const NONEW = 0.001;                                  // 少于千分之一当没有（求解器给你手里那手牌补的一点点也在里面）
const rowsBy = (cells, na) => {                       // 169 格加成 9 类：几种、各动作几成
  const R = CLASSES.map(n => ({ n, w: 0, act: new Array(na).fill(0) })), T = { n: '全部', w: 0, act: new Array(na).fill(0) };
  cells.forEach(c => { (c.by || []).forEach(b => { [R[b.c], T].forEach(r => { if (!r) return; r.w += b.w; for (let a = 0; a < na; a++) r.act[a] += b.w * b.act[a]; }); }); });
  R.concat(T).forEach(r => { if (r.w > 0) r.act = r.act.map(v => v / r.w); }); return { rows: R, tot: T };
};
/* s = { id, H: K.hands 的结果, who 画谁的, range 只画范围（不给就是策略）, at “发 T♣，”这类开头, changed 有没有改动, k 正在看的动作, bet } */
function stgData(s) {
  const H = s.H, who = s.who, side = H[who], play = !s.range, you = who === 'you';
  const cells = play ? side.now : leftOf(H, who, s.k), base = play ? side.was : leftOf(H, who, s.k, true), acts = play ? side.acts : [], n = acts.length;
  const sum = rowsBy(cells, n), sum0 = rowsBy(base, n), used = a => a === s.k && !you || [sum, sum0].some(q => q.tot.act[a] >= 0.0005);
  return Object.assign({}, s, { full: !!ST.full[kindOf(s.id)], who, you, play, cells, acts, cols: acts.map(actColor), ord: acts.map((_, i) => n - 1 - i).filter(used), sum, sum0 });      // ord：从左到右怎么排，大注在左、过牌在右；加注、跟注、弃牌。改前改后都一次不做的动作（翻牌的全下）不列
}
/* 从输出口出去的范围：这一步的动作做完以后还剩多少，和接到下一条街上的是同一份。对手是做了 k 这个动作的那部分；Hero 是跟注的那部分。
   河牌后面没有街：Hero 是面对下注时的范围。对手过牌时 Hero 不用做决定，范围不变 */
function leftOf(H, who, k, old) {
  const side = H[who], cells = old ? side.was : side.now, a = who === 'opp' ? k : side.acts && !side.resolved ? side.acts.indexOf('跟注') : -1;
  return a < 0 ? cells.map(c => Object.assign({}, c, { act: null, by: (c.by || []).map(b => ({ c: b.c, w: b.w, act: [] })) }))
    : cells.map(c => { const p = c.act ? c.act[a] : 0; return Object.assign({}, c, { act: null, w: c.w * p, of: c.of * p, by: (c.by || []).map(b => ({ c: b.c, w: b.w * b.act[a], act: [] })) }); });
}
const segsOf = (D, act) => (D.play && act ? D.ord.map(a => [`var(--a${a})`, act[a]]) : null);
const stCell = (D, c, k) => {                          // k：只看第 k 类牌
  const h = v => (D.play && D.full ? 1 : Math.min(1, v));
  if (c.of < NONEW) return { v: 0 }; if (k == null) return { v: h(c.of), segs: segsOf(D, c.act) };
  const b = (c.by || []).find(x => x.c === k); return b ? { v: h(c.of * b.w / c.w), segs: segsOf(D, b.act) } : { v: 0 };
};
/* 返回 { grid 小标题 + 13×13 + 读数, table 按牌类的表（收在下面） } */
function stgHTML(s) {
  const D = ST[s.who].D = stgData(s), hc = heroCell(), his = posAt(s.id), who = D.you ? ME : his, tot = D.sum.tot, tot0 = D.sum0.tot, moved = D.changed;
  const V = D.V = D.play && s.val ? s.val(D.who) : null, hasEq = V && V.tot.eq != null, nEv = v => (v == null ? '' : ev(v).replace('bb', '')), xc = (v, all) => (V ? `<span class="cv">${v ? nEv(v.ev) : ''}</span>${hasEq ? `<span class="cv">${v && v.eq != null ? (all ? p1 : pct)(v.eq) : ''}</span>` : ''}` : '');      // V：这一步行动的那方的 EV 和权益；没有就不加那两列
  const mx = mxHTML(i => { const c = D.cells[i], q = stCell(D, c); return Object.assign(q, { me: D.you && i === hc, cls: D.you ? grpCls(i) : '', attr: D.you ? grpTip(i) : '', lock: D.play && c.lock, num: D.play ? (D.you ? grpNum(i) : '') : !(q.v > 0) ? '' : share(q.v) }); }, { attr: ` data-nid="stgMx${D.sub ? 2 : ''}"` });
  const least = Math.min(0.5, tot.w * 0.01), old = (a, b) => moved && pct(a) !== pct(b);
  let side, acs = `<span class="stg-n"${moved && cnt(tot0.w) !== cnt(tot.w) ? ` title="原策略 ${cnt(tot0.w)} 组合"` : ''}>${about(tot.w)} 组合</span>`;
  if (D.play) {
    acs = `<div class="acs">${D.ord.map(a => { const ch = old(tot.act[a], tot0.act[a]); return `<button type="button" class="ac" data-act="${a}" aria-pressed="false" title="${G.show(D.acts[a])}：${cnt(tot.w * tot.act[a])} 组合${ch ? `，原策略 ${pct(tot0.act[a])}` : ''}"><span style="background:${D.cols[a]}">${D.ord.length > 3 ? G.show(D.acts[a]).replace('下注 ', '') : G.show(D.acts[a])}</span><b${ch ? ' class="amber"' : ''}>${lessOne(tot.act[a])}</b></button>`; }).join('')}</div>`;
    const air = S => { const t = S.tot.w * S.tot.act[D.k]; return t > 0 ? S.rows[AIR].w * S.rows[AIR].act[D.k] / t : 0; }, airTip = !D.you && tot.act[D.k] >= 0.005 ? `占${G.show(D.acts[D.k])}范围 ${pct(air(D.sum))}${moved && pct(air(D.sum)) !== pct(air(D.sum0)) ? `，原策略 ${pct(air(D.sum0))}` : ''}` : '';
    const bar = r => D.ord.map(a => (r.act[a] > 0.0005 && r.w > 0 ? `<i style="flex:${r.act[a].toFixed(4)};background:${D.cols[a]}"></i>` : '')).join('');
    const row = (r, r0, i) => { const empty = r.w < least, was0 = moved && r0.w >= least; if (empty && !was0) return '';
      const nw = moved && Math.abs(r0.w - r.w) >= least && cnt(r0.w) !== cnt(r.w), tag = i == null ? 'span' : `button type="button" data-cl="${i}" aria-pressed="false"`;
      return `<div class="cl${i == null ? ' all' : i === 6 && D.sum.rows.slice(0, 6).some(x => x.w >= least) ? ' gap' : ''}"${i == null ? '' : ` data-k="${i}"`}><${tag} class="cn">${G.show(r.n)}</${i == null ? 'span' : 'button'}><span class="cw${nw ? ' amber' : ''}"${tip([nw && `原策略 ${cnt(r0.w)} 组合`, i === AIR && airTip].filter(Boolean).join('；'))}>${cnt(r.w)}</span><span class="cb">${empty ? '' : bar(r)}</span>${D.ord.map(a => { const ch = !empty && r0.w > 0 && old(r.act[a], r0.act[a]); return `<span class="cp${ch ? ' amber' : ''}"${ch ? ` title="原策略 ${pct(r0.act[a])}"` : ''}>${empty ? '' : pct(r.act[a])}</span>`; }).join('')}${xc(empty ? null : i == null ? V && V.tot : V && V.rows[i], i == null)}</div>`; };
    side = ''
      + `<div class="cls" style="--n:${D.ord.length}${V ? `;--vx:46px${hasEq ? ' 40px' : ''}` : ''}"><div class="cl hd"><span class="cn"></span><span class="cw">组合</span><span></span>${D.ord.map(a => `<span class="cp" title="这类牌里该动作的频率"><i class="sw" style="background:${D.cols[a]}" title="${G.show(D.acts[a])}"></i></span>`).join('')}${V ? `<span class="cv" title="按现在的打法，单位 bb">EV</span>${hasEq ? '<span class="cv" title="对对手范围的胜率">权益</span>' : ''}` : ''}</div>${row(tot, tot0)}${D.sum.rows.map((r, i) => row(r, D.sum0.rows[i], i)).join('')}</div>`;
    if (D.you && moved && !D.H.you.resolved) tagR(STALE);
  } else {
    const max = Math.max(...D.sum.rows.map(r => r.w), 1e-9), row = (r, r0, i) => { if (r.w < least && !(moved && r0.w >= least)) return ''; const nw = moved && cnt(r0.w) !== cnt(r.w);
      return `<div class="cl${i === 6 ? ' gap' : ''}" data-k="${i}"><button type="button" data-cl="${i}" aria-pressed="false" class="cn">${G.show(r.n)}</button><span class="cw${nw ? ' amber' : ''}"${nw ? ` title="原策略 ${cnt(r0.w)} 组合"` : ''}>${cnt(r.w)}</span><span class="cb rg1"><i style="width:${(r.w / max * 100).toFixed(1)}%"></i></span><span class="cp">${pct(tot.w > 0 ? r.w / tot.w : 0)}</span></div>`; };
    side = `<div class="cls" style="--n:1"><div class="cl hd"><span class="cn"></span><span class="cw">组合</span><span></span><span class="cp">占比</span></div>${D.sum.rows.map((r, i) => row(r, D.sum0.rows[i], i)).join('')}</div>`;
  }
  return { grid: `<div class="stg${!D.you && !D.play ? ' p-opp-map' : ''}" data-nid="stg${D.sub ? 2 : ''}" data-g="${D.who}" style="${D.cols.map((c, i) => `--a${i}:${c}`).join(';')}"><div class="stg-h"><span class="stg-c">${D.name || `${who} 范围`}</span>${acs}</div>${mx}<div class="stg-f"><div class="stg-ro${V ? ' two' : ''}" data-nid="stgRo${D.sub ? 2 : ''}"></div>${D.play ? `<button type="button" class="lnk" data-st="full:${D.full ? 0 : 1}">${D.full ? '按权重显示' : '填满'}</button>` : ''}</div></div>`,
    table: `<div class="stg-s" data-g="${D.who}">${side}</div>` };
}
function stgRead(g) {                                  // 格子下面那行：指着哪格说哪格，没指着就说这张图怎么看
  const q = ST[g], D = q.D, root = rootOf(g), r = root && $('.stg-ro', root); if (!r || !D) return; let h;
  const at = q.pin != null ? q.pin : q.cell;
  if (at != null) {
    const c = D.cells[at], has = c.of >= NONEW, nm = a => (D.ord.length > 3 ? G.show(D.acts[a]).replace('下注 ', '') : G.show(D.acts[a]));      // 四五个动作时省掉“下注”两个字，不然一行放不下
    const v = has && D.V && D.V.cells[at], es = v ? D.ord.filter(a => D.acts[a] !== '弃牌' && v.evs[a] != null) : [];
    const l1 = !has ? [mark('不在范围')] : [ri(['组合', cnt(c.w)]), ri(['权重', lessOne(c.of)])].concat(D.play ? D.ord.filter(a => c.act[a] >= 0.005).map(a => ri([nm(a), pct(c.act[a]), '频率'])) : [], c.avg ? [mark('同类平均', '手动加入的牌，按同类牌的平均策略处理')] : [], c.lock && D.play ? [mark('已锁定', '这一格有节点锁定改过的牌')] : []);
    h = `<b class="ro-n">${G.CELLS[at]}</b>${l1.join('')}`;
    if (D.V) h = `<div>${h}</div><div>${(es.length ? ['<b class="ro-n">EV</b>'].concat(es.map(a => ri([nm(a), ev(v.evs[a])]))) : []).concat(v && v.eq != null ? [ri(['权益', p1(v.eq)])] : []).join('')}</div>`;
  } else h = `<span class="dim" title="点一格固定读数">${D.play && D.full ? '' : '<span class="ri"><i>高</i> 权重</span>'}${D.play ? '<span class="ri"><i>宽</i> 频率</span>' : ''}</span>`;
  if (r._h !== h) { r.innerHTML = h; r._h = h; }
}
const paintStg = () => SECS.forEach(paintSec);
function paintSec(g) {                                 // 点着哪个动作、指着哪类牌：原地改颜色和高度，不重画
  const q = ST[g], root = rootOf(g), D = q.D; if (!root || !D) return;
  const k = q.hot != null ? q.hot : q.cls, a = D.play && q.act < D.acts.length ? q.act : null;
  D.cols.forEach((c, i) => { const v = a == null || a === i ? c : `color-mix(in srgb,${c} 25%,var(--cell))`; if (root.style.getPropertyValue(`--a${i}`) !== v) root.style.setProperty(`--a${i}`, v); });
  const all = q => [...el.querySelectorAll(`[data-g="${g}"] ${q}`)];
  all('.ac').forEach(b => { const on = +b.dataset.act === a; b.classList.toggle('off', a != null && !on); b.setAttribute('aria-pressed', on); });
  all('.cl[data-k]').forEach(d => { const on = +d.dataset.k === k; d.classList.toggle('hot', on); d.firstElementChild.setAttribute('aria-pressed', +d.dataset.k === q.cls); });
  const key = String(k), mx = $('.mx', root); if (mx._k !== key && !(mx._k === undefined && k == null)) mx.querySelectorAll('.mc').forEach((n, i) => paintCell(n, stCell(D, D.cells[i], k)));
  mx._k = key; markPin(g); stgRead(g);
}
/* 点着一格（pin）时读数占几行就多高，下面的往下让；只是指着时不动下面的，多出来的几行盖在上面（pio-skin.css） */
function markPin(g) { const q = ST[g], root = rootOf(g), mx = $('.mx', root); root.classList.toggle('pin', q.pin != null); mx.querySelectorAll('.mc.pick').forEach(n => n.classList.remove('pick')); if (q.pin != null) mx.children[q.pin].classList.add('pick'); }
/* 数还可能变的时候：标题行上的状态标签，策略小表的数也写浅一点 */
const busyTag = id => (K.busy(id) ? mark('提高精度中', '后台还在细算，结论可能变化') : '');
const resetStg = () => SECS.forEach(g => { ST[g] = secNew(); });
/* 双方的两张 13×13 和收在下面的两张牌型表。names：{ you, opp } 小标题；轮不到这一方决定的时候画它的范围。s.H() 还没有（河牌这张还在算）就先空着，占的地方一样大 */
const seatName = (id, who) => (who === 'you' ? `${ME} · Hero` : `${posAt(id)} · 对手`);      // 位置在前、身份在后，和街节点里一样
const tabName = (id, who) => `${who === 'you' ? ME : posAt(id)} 牌型`, tabKey = who => (who === 'you' ? 'ty' : 'to');
function bothSides(s) {
  const H = s.H && s.H(), o = [];
  ['you', 'opp'].forEach(who => {
    let h; if (!H) { ST[who].D = null; const t = s.wait ? `<p${tip(s.wait)}>算不了</p>` : '<p class="wt">求解中</p>'; h = { grid: `<div class="stg wait" data-g="${who}"><div class="stg-h"><span class="stg-c">${s.names[who]}</span></div><div class="mx0">${t}</div><div class="stg-f"></div></div>`, table: t }; }
    else { const range = !H[who].acts || s.range === who; h = stgHTML(Object.assign({}, s, { H, who, range, k: range ? -1 : s.k, name: s.names[who], sub: who === 'you' })); }
    o.push([who, h.grid], [tabKey(who), tab(tabKey(who), tabName(s.id, who), h.table)]);
  });
  return o;
}
/* 报告接在街节点的 Hero 范围、对手范围口上：只画那一方从这里出去的范围。接在锁定的口上：画它管的那条街上对手的策略 */
function partReport(kind, id, out) {
  const n = nodeOf(id), lk = nodeOf(out.id).type === 'lock' ? nodeOf(out.id) : null, who = out.t, r = K.of(id), j = kind === 'river' ? K.job(id) : null, at = j && j.at(n.p.card), H = K.hands(id), his = posAt(id);
  const s = H && { id, H, who, range: !lk, at: '', changed: r.rep ? r.rep.stale : !!(j && j.changed), k: r.rep ? r.rep.act : H.act, bet: r.rep ? r.rep.acts[r.rep.act] : at && !at.err ? at.actNames[at.act] : G.betOf(n) };
  const L = K.line(n), led = n.p.lead != null, X = led && j && !lk && j.node(n.p.card, L.path.opp); if (led && !lk && s) { if (X) s.H = X; s.k = -1; }      // Hero 领打：两边都是对手行动之前的范围
  ST.opp.D = ST.you.D = null; const body = s ? stgHTML(Object.assign(s, { name: seatName(id, who) })) : null;
  if (kind === 'river' && !(at && at.err)) tagR(busyTag(id));
  if (lk && lk.off) tagR(mark('未含锁定', `节点锁定先不算，这里不含它：${C.lockSay(lk.id)}`));
  if (!lk && s && who === 'you' && s.changed && kind !== 'river' && n.p.opp !== 'x') tagR(STALE);
  tagH(mark('接结果口', `上面只画了${lk ? `${his} 的策略` : `${who === 'opp' ? his : ME} 的范围`}。这手牌的策略要接街节点的“结果”口`));
  const rp = r.rep || j || {}, st = led ? 'opp' : ''; notes(rp, kind, id, st, 'all'); notes(rp, kind, id, st, 'hand');
  return [[who, body ? body.grid : `<div class="stg wait"><p${at && at.err ? tip(at.err) : ''}>${at && at.err ? '算不了' : '求解中'}</p></div>`], [tabKey(who), body ? tab(tabKey(who), tabName(id, who), body.table) : ''], ['assume', foot(id)]];
}

/* 提醒，用得上才有，都是标题行上的状态标签：你的手牌不在范围里、加进来的牌怎么走、河牌锁定以后别的牌怎么打 */
const goneAt = (id, hand) => { const r = K.of(id); return r ? E.heroGone(r.rep ? r.before : r.wire, hand) : null; }, goneSay = g => `按原策略该手牌在${g.street}${g.act}`;      // 前面的街就不走这条线的手牌
function notes(r, kind, id, at, only) {                // at：正在看哪一步（stepReport 的 you1 / opp / opp2），不给就是默认那一步。only：'hand' 只要说这手牌的，'all' 只要和手牌无关的，不给都要
  const s = HERO && r.heroIn, far = r.rest === 'hold' && (at === 'you1' || at === 'opp2' || at === 'opp' && nodeOf(id).p.lead != null), gone = s === 'in' && kind !== 'flop' && goneAt(id), his = posAt(id);
  if (only !== 'all') {
    if (kind === 'river' && s === 'out') tagH(mark('范围外', `这手牌不在 ${ME} 翻前跟注范围，按假设跟注到河牌计算`)); else if (s === 'cut') tagH(mark('已移出范围', `这手牌已从 ${ME} 范围移除，按假设仍持有计算`));
    if (gone) tagH(mark(`${gone.street}应${gone.act}`, `${goneSay(gone)}${r.board && r.act && !r.me ? '' : '，这里是假设走到此处'}`));      // 这一页本来就没有这手牌的数：只说它前面走掉了
  }
  if (only === 'hand') return; const add = only === 'all' ? tagR : tagAny;
  if (r.added && (r.added.you.length || r.added.opp.length)) add(mark('含手动加牌', '手动加入的手牌按同类牌平均策略处理'));
  if (r.rest === 'hold') add(r.noHit && r.noHit(nodeOf(id).p.card) ? mark('锁定无效果', `发 ${cardText(nodeOf(id).p.card)} 时 ${his} 范围里没有锁定的牌，结论不变`) : far ? mark('其余重解', `节点锁定在 ${his} 面对过牌处，其余节点重新求解`) : mark('锁定后重解', `${his} 没锁的牌这一步保持${r.moved ? '这一处锁定前的' : '原'}策略；${ME} 加注或全下后，他的应对重新算`));
  if (kind === 'river' && r.moved) add(mark('已重解', '前面的范围或锁定改过，河牌双方都已重新求解'));
  { const s = lastSt(id), o = s && !C.sweptBy(X.id) ? [...new Set(s.locks.filter(l => l.act != null && !G.sameBet(l.act, s.opp)).map(l => G.show(G.betName(l.act))))] : []; if (o.length) add(mark('锁定未生效', `这里的锁定锁的是${o.join('、')}，不是现在看的${G.show(G.betName(s.opp))}`)); }
  if (K.solve.dead(id).length) add(mark('锁定未生效', `有节点锁定的手牌不在 ${his} 范围，未生效`));
}
/* 右下角的脚注：“假设 ?”。悬停是这一句，点“?”是整份图例说明 */
const assume = id => `按假设的翻前范围算${posAt(id) === G.HOME ? '（BB 偏宽）' : ''}，不计抽水。`;
const QM = '<button type="button" class="qm" data-q="legend" title="图例说明" aria-label="图例说明">?</button>', foot = (id, extra) => `<p class="r-ask">${extra || ''}<span${tip(assume(id))}>假设</span>${QM}</p>`;
/* 照截图或例子摆的图：哪些数归了档、哪些没看清，一直挂在结果那块的标题行上 */
function fromSay() {
  const f = C.graph().from || {}, y = C.graph().why, safe = t => String(t).slice(0, 300).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), l = x => (Array.isArray(x) ? x : []).map(safe).filter(Boolean), near = l(f.near), un = l(f.unsure), off = near.filter(t => /对不上/.test(t)), ap = near.filter(t => !/对不上/.test(t)), who = f.kind === 'ex' ? '编的例子' : '照截图摆的';
  const put = (t, why, at) => tagR(`<span class="tag dim" ${at} title="${why}">${t}</span>`);      // 这里的字是外面来的，已经转义过，不再走 mark
  if (y) put('设置说明', safe(y), 'data-why'); if (ap.length) put('有近似', `${who}：${ap.join('；')}`, 'data-from'); if (off.length) put('底池对不上', `${who}：${off.join('；')}`, 'data-from'); if (un.length) put('待核对', `${who}，没看清：${un.join('；')}`, 'data-from');
}

/* ---------- 翻牌、转牌、河牌：结论只说这手牌，下面是两边的策略 ---------- */
/* 河牌这一张的结果，摆成和翻牌、转牌的 rep 一个样子。还没算完是 null */
function riverRep(j, card, hand) {
  const a = j && j.at(card, hand && { hero: hand }); if (!a) return null; if (a.err) return { err: a.err };
  return { pot: j.pot, expl: a.expl, board: a.board, act: a.act, acts: a.actNames, tot: a.tot, tot0: a.tot0, me: a.me, me0: a.me0, count: a.count, stale: j.changed, band: j.band, pure: j.pure, xf: j.xf, why: '无结论' };
}
/* 河牌上这手牌先行动时过牌几成。低于 LOWX 就是走不到“过牌后面对下注”这条线：EV 照给，频率不给；不到一半就写出来 */
const LOWX = E.LOWX, lowX = c => c != null && c < LOWX;
const chkOf = (j, card, hand) => { const n = j && j.node(card, '', hand && { hero: hand }), k = n && n.me ? n.codes.indexOf('X') : -1; return k < 0 ? null : n.me.mix[k]; };
const NOCALL = '原策略几乎不跟注这手牌，跟注后的打法没有收敛，EV 会偏低';
const noCall = m => !!m && (m.low || m.never) && m.s === 'F';      // 只剩“弃牌最好”，而跟注的 EV 又没算准：不下结论
const OFTEN = 0.05, often = (mix, i) => !!mix && mix[i] >= OFTEN;      // 均衡里有 5% 以上这么打的动作，不写“错”
const CLOSE = 0.03;                                     // 胜率和需要的差不到 3 个百分点，标“很接近”
const FEW = 5, FEWB = 3;                              // 对手河牌范围、下注范围不到这么多组合：EV 跟着几手牌跳，标成低频线路
const plainHand = h => h.replace(/[shdc]/g, y => SUIT[y]), lowWhy = (c, hand) => `${ME} 先行动时，${plainHand(hand)} 过牌频率 ${lessOne(c)}，很少走到这里`, lowMark = (c, hand, more) => mark('低频线路', lowWhy(c, hand) + (more || ''));
/* 这手牌的策略小表：一个动作一列，两行是频率和 EV。cols：{ n 动作名, f 频率, ev, on 该怎么打的动作（用策略图里那个颜色标出来）, now Hero 实战选的, tip EV 的来历, d 和最好的差多少 } */
const vCls = n => ({ 弃牌: 'F', 跟注: 'C', 过牌: 'C', 全下: 'A' })[n] || 'R';
function strat(cols, soft) {
  const row = (k, name, f, t) => `<tr data-k="${k}"><th>${name}</th>${cols.map(c => `<td${tip(t && t(c))}>${f(c)}</td>`).join('')}</tr>`;
  return `<table class="st r-big${soft ? ' soft' : ''}"><thead><tr><th data-title>策略</th>${cols.map(c => `<th data-a="${c.n}"${c.now ? ' class="now"' : ''}>${c.on ? `<span class="v v-${vCls(c.n)}" style="background:${actColor(c.n)}">${G.show(c.n)}</span>` : G.show(c.n)}${c.now ? '<i>实战</i>' : ''}</th>`).join('')}</tr></thead><tbody>${row('f', '频率', c => c.f)}${row('ev', 'EV', c => c.ev, c => c.tip)}${cols.some(c => c.d) ? row('d', 'EV 差', c => c.d || '') : ''}</tbody></table>`;
}
const frq = x => (x >= 0.005 ? pct(x) : '—');
const headOf = (...h) => { const t = h.filter(Boolean).join(''); return ['head', t && `<div class="r-head"><div class="r-ans" data-nid="ract">${t}</div></div>`]; };
/* 点着节点里某一行看：那一步是谁的决定，就画谁的策略。翻牌、转牌 Hero 面对下注那一步结论不变，只把 Hero 的策略图放到上面（在 streetReport 里） */
function stepReport(kind, id, v) {
  const n = nodeOf(id), p = n.p, r = K.of(id), river = kind === 'river', j = river ? K.job(id) : null, L = v.L, card = p.card, his = posAt(id);
  const viaX = v.at === 'opp' && p.lead == null, a = j && j.at(card), bad = a && a.err, H = bad || river && K.rough(id) ? null : !river && v.at === 'you1' ? K.first(id) : !river || viaX ? K.hands(id) : j && j.node(card, L.path[v.at]), who = v.at === 'you1' ? 'you' : 'opp';
  const names = { you: seatName(id, 'you'), opp: seatName(id, 'opp') };
  notes(r.rep || j || {}, kind, id, v.at); ST.opp.D = ST.you.D = null; if (!H) { tagAny(bad ? mark('算不了', a.err) : mark('求解中')); return bothSides({ id, names, wait: bad ? a.err : '' }); }
  const moved = river ? j.changed : r.rep.stale, side = H[who], T = rowsBy(side.now, side.acts.length).tot; if (river) tagAny(busyTag(id)); VSRC = null;
  let head = '';
  const told = river && who === 'opp' && !(viaX && p.opp === 'x') ? versusHTML(id, L.path[v.at] || 'X', viaX ? { bet: true } : { to: L.face[v.at] }) : river && who === 'you' && p.lead != null ? versusHTML(id, L.path.opp, { to: L.face.opp }) : '';
  if (who === 'you') {
    const me = HERO && H.me, name = i => side.acts[i], k = p.lead == null ? -1 : H.codes.indexOf(L.path.opp); if (moved && !river) tagR(STALE);
    if (me) {
      const jd = river && k >= 0 ? judged(me.evs, me.mix, k, name) : null, on = jd ? jd.on : [me.mix.indexOf(Math.max(...me.mix))]; if (jd) tagH(jd.tag);
      head = strat(side.acts.map((_, i) => i).filter(i => me.evs[i] != null || me.mix[i] >= 0.005).map(i => ({ n: name(i), f: frq(me.mix[i]), ev: (me.evs[i] == null ? '—' : ev(me.evs[i])) + (me.evs[i] != null && T.act[i] < 0.005 ? mark('低置信', `${ME} 整个范围几乎不用这个动作，后面的打法没算准，EV 能差几个 bb`) : ''), on: on.includes(i), now: i === k, d: jd && i === k ? jd.d : '' })), river && K.busy(id));
    } else if (HERO) tagH(mark('无结论'));
  } else {
    const m0 = HERO && river && viaX && j.node(card, ''), chk = m0 && m0.me && m0.me.evs[0];
    if (river && viaX && p.opp === 'x') { tagAny(mark('摊牌', `${ME} 过牌，${his} 过牌`)); if (chk != null) head = rr('过牌 EV', [['', ev(chk), `含 ${his} 下注的情况`]]); }
    else if (!viaX) { const all = rowsBy(H.you.now, 0).tot.w, from = v.at === 'opp2' ? K.hands(id).you : j.node(card, '').you, f0 = rowsBy(from.now, 0).tot.w, f = f0 > 0 ? all / f0 : 0; if (f < j.xf) tagAny(mark('低频线路', `${ME} 走这条线的频率 ${lessOne(f)}，这里的频率不稳定`)); }
  }
  const k = who === 'opp' && viaX ? H.act : -1;
  return [headOf(head), ['vs', told && fold('vs', '对手范围', told)], ['ask', foot(id)], ['assume', HERO ? '' : foot(id)],
    ...bothSides({ id, H: () => H, names, range: who === 'you' ? 'opp' : 'you', told: !!told, changed: moved, k, bet: '', val: () => K.vals(id, river && !viaX ? L.path[v.at] : v.at) })];
}
function streetReport(kind, id) {
  const v = C.step(X.id); if (v && (v.at === 'you1' || v.at === 'opp2' || (v.at === 'opp' && (v.set || kind === 'river')))) return stepReport(kind, id, v);
  const picked = v && v.L.resp;
  const r = K.of(id), river = kind === 'river', j = river ? K.job(id) : null, card = nodeOf(id).p.card, rep = river ? riverRep(j, card) : r.rep, his = posAt(id), name = G.show(G.betName(r.opp)), allin = river && r.label === 'A' && r.opp !== 'allin';      // allin：下这么多已经超过后手，就是全下
  const names = { you: seatName(id, 'you'), opp: seatName(id, 'opp') }, folds = o => bothSides(Object.assign({ id, names }, o)); notes(r.rep || j || {}, kind, id); VSRC = null;
  const wait = river && rep && !rep.err && K.rough(id);      // 只有粗算：结论先不写
  if (!rep || rep.err || wait) { const er = rep && !wait; tagAny(er ? mark('算不了', rep.err) : mark('求解中')); return folds({ wait: er ? rep.err : '' }); }
  const k = rep.act, me = HERO && rep.me, m0 = HERO && rep.stale && rep.me0, none = me && me.s === 'x', never = rep.tot.act[k] < 0.005; NEVER = never;
  const chg = (a, b) => (m0 && m0.s !== 'x' && a != null && ev(a) !== ev(b) ? `<span class="ro-was">${ev(a)}</span><span class="ro-arr">→</span>` : '') + ev(b);      // 河牌才有“原来 → 现在”，翻牌、转牌的 EV 没有重算
  const nameOf = a => ({ F: '弃牌', C: '跟注', A: '全下' })[a] || (/^[A-Z]/.test(a) ? '加注' : a);      // 河牌的动作名是求解器里的字母
  const upNo = m => { const i = m.s === 'A' || m.s === 'R' ? m.acts.findIndex((a, k) => k > 1 && (a === 'A' || a === '全下') === (m.s === 'A')) : -1; return i > 0 ? i : m.evs.indexOf(m.evr, 2); }, evOf = (m, a) => (m && m.acts.indexOf(a) >= 0 ? m.evs[m.acts.indexOf(a)] : null);      // 除了跟注再写一个动作的 EV（河牌上频率里列了的都写）：结论是加注或全下就写它，不然写两者里高的那个。写谁的数就标谁的名字
  const pi = picked ? 'FC'.indexOf(picked) >= 0 ? 'FC'.indexOf(picked) : me ? me.acts.findIndex((a, i) => i > 1 && (a === 'A' || a === '全下') === (picked === 'A')) : -1 : -1;
  const sOf = m => (river && m.s === 'm' && zeroLock(id) && Math.max(...m.evs.filter(v => v != null)) - m.evs[0] < E.TIE ? 'F' : m.s);      // 锁到 0%：全下和弃牌一样多，是因为他的应对重新算了，不拿全下当建议
  const chk = river && me && !none ? chkOf(j, card) : null, low = lowX(chk);      // 这手牌先行动时过牌几成
  const T = rep.tot.act, T0 = rep.tot0.act, bets = 1 - T[0], ch = rep.stale && pct(bets) !== pct(1 - T0[0]);
  const freq = k ? `${his} 下注频率 ${pct(bets)}${ch ? was(pct(1 - T0[0])) : ''}。` : `${his} 过牌频率 ${pct(T[0])}${ch ? was(pct(T0[0])) : ''}。`;
  const sizeName = river && r.label === 'A' ? '全下' : name;      // 下到后手那么多就是全下：范围表、翻转点都这么叫
  const vs = river && k && me && !none ? versusHTML(id, 'X', { bet: true, me }) : '';      // 先算：跟注 EV 的来历要写进策略小表的悬停
  if (allin && k) tagH(mark('按全下算', `下注 ${name.replace('下注 ', '')} 已经超过后手，就是全下`));
  if (rep.stale && !river) tagR(STALE);
  const cost = me && !none ? (river ? me.bet : me.amts[1]) : 0, full = rep.pot + 2 * cost, eq = !cost ? null : river ? (me.ev + cost) / full : K.heroEq(id), odds = river && eq != null && !me.low && !me.never;      // 河牌跟注就摊牌：跟注 EV = 胜率 × 跟注后的底池 − 要跟的，倒过来就是胜率
  let head = '';
  if (!k) tagAny(mark('过牌过牌', `${ME} 过牌，${his} 过牌，看${kind === 'flop' ? '转牌' : '河牌'}`));
  else if (none) tagH(mark(vn('x'), `${never && rep.tot0.act[k] >= 0.005 ? '调整后 ' : ''}${his} 几乎不用这个尺度，不给结论`));
  else if (HERO && !me) tagH(mark('无结论', rep.why));
  else if (me) {
    const s = sOf(me), no = low || noCall(me), z0 = zeroLock(id) && me.acts.some((a, i) => i > 1 && me.mix[i] >= 0.005), cols = me.acts.map((_, i) => i).filter(i => i < 2 || !low && me.mix[i] >= 0.005 || me.evs[i] != null && (i === upNo(me) || i === pi));      // z0：锁到 0%，全下以后他的应对是重新算的
    const jd = river && pi >= 0 && me.evs[pi] != null && !no ? judged(me.evs, me.mix, pi, i => nameOf(me.acts[i])) : null, tie0 = jd && pi > 1 && zeroLock(id) && s === 'F' && Math.abs(me.evs[pi] - me.evs[0]) < E.TIE;      // jd：Hero 选了动作，直接标对错
    const on = no ? [] : s === 'm' ? cols.filter(i => me.mix[i] >= OFTEN) : s === 'F' ? [0] : s === 'C' ? [1] : [upNo(me)];
    if (no && !low) tagH(mark('无结论', '均衡里几乎不跟注，跟注 EV 没有收敛')); if (jd) tagH(tie0 ? mark('EV 相同', `${nameOf(me.acts[pi])}和弃牌 EV 一样，不当建议`) : jd.tag); else if (s === 'm' && !no) tagH(mark(VERDICT.m, '几个动作的 EV 差不多，均衡里混合使用'));
    if (z0 && !low) tagH(mark('低置信', '锁到 0% 时，全下、加注以后他的应对是重新算的，频率不当建议'));
    head = strat(cols.map(i => { const nm = nameOf(me.acts[i]);
      return { n: nm, f: low || z0 ? '—' : frq(me.mix[i]), on: on.includes(i), now: i === pi, d: jd && i === pi && !tie0 ? jd.d : '', tip: i === 1 && !me.low ? VSRC || '' : i ? '' : 'EV 以弃牌为 0',
        ev: !i ? '0' : i === 1 ? (me.low ? '—' : chg(m0 && m0.ev, me.ev)) + (me.low || me.never ? mark(me.low ? '没算准' : '偏低', NOCALL) : '') : me.evs[i] == null ? '—' : chg(evOf(m0, me.acts[i]), evOf(me, me.acts[i])) }; }), river && K.busy(id));
    if (odds) head += rr('赔率', [['底池赔率', p1(cost / full), `要跟的 ÷ 跟注后的底池 = ${one(cost)} ÷ ${one(full)}`], ['胜率', p1(eq), `对 ${his} 下注范围的胜率，由跟注 EV 倒推：（${one(me.ev)} + ${one(cost)}）÷ ${one(full)}`]]);
    if (chk != null && chk < 0.5) head += rr('过牌频率', [['', lessOne(chk), `${ME} 先行动时，这手牌过牌的频率${low ? '。太低，面对下注的频率没有意义' : ''}`]]);
    if (river && K.steady(id) === 'no') tagH(mark('没算稳', '细算到头，EV 还在变'));
    if (m0) { if (m0.s !== s) tagH(mark(`原：${vn(m0.s)}`, `原策略${VERDICT[m0.s]}，调整后${no ? '没有结论' : VERDICT[s]}`)); else tagH(mark('结论未变', '调整前后，最好的动作一样')); }
    if (odds && !low && (me.s === 'F' || me.s === 'C') && Math.abs(eq - cost / full) < CLOSE) tagH(mark('很接近', `需要 ${p1(cost / full)} 胜率，这手 ${p1(eq)}，差不到 ${CLOSE * 100} 个百分点：他的范围稍有出入，结论就会变`));
    SUM = no ? '无结论' : verdict(s);
  }
  if (none && m0 && m0.s !== 'x') tagH(mark(`原：${VERDICT[m0.s]}`, `没改动时的结论是${VERDICT[m0.s]}`));
  if (picked && !river && picked !== 'C') tagH(mark(`${G.STREET[kind]}结束`, `Hero 选${BETS[picked]}，这手到${G.STREET[kind]}结束`)); if (picked && pi < 0) tagH(mark(`实战${BETS[picked]}`, 'Hero 选的动作，这里没有它的 EV'));
  if (river) {
    tagAny(busyTag(id)); const n = rep.count.opp * (k && !none ? rep.tot.act[k] : 1);      // 他真的这样下的有多少：下注这一步也算进去
    const few = rep.count.opp < FEW ? `${his} 河牌范围只有 ${cnt(rep.count.opp)} 组合，EV 不稳定` : n < FEWB ? `${his} ${G.sp(name)}的范围只有 ${cnt(n)} 组合，EV 不稳定` : '';
    if (low) tagH(lowMark(chk, HERO, (me.ev != null && me.ev >= E.tieOf(rep.pot) ? '；真走到这里，跟注是赚的' : '；不给结论') + (few ? '；' + few : ''))); else if (few) tagAny(mark('低频线路', few));
  }
  if (C.sweptBy(X.id)) tagAny(mark('未含锁定', '换多档开着，这里锁定的牌按原频率算；锁了以后的结果看下面“换多档”'));
  const need = `${one(cost)} ÷ ${one(full)} ≈ ${p1(cost / full)}`, back = river && eq != null && `（${one(me.ev)} + ${one(cost)}）÷ ${one(full)} ≈ ${p1(eq)}`, tx = K.treeExpl(id);
  const cmp = k ? cmpFor(r) : null; noteArg = Object.assign({ band: rep.band, pure: rep.pure, pos: his, need: odds && need, back: odds && back, expl: `翻牌、转牌整棵树 ${expl(tx)}${river && rep.expl != null ? `，这张河牌 ${expl(rep.expl)}` : ''}` }, kind === 'flop' ? null : { xf: rep.xf });
  const meOf = h => (h === HERO ? rep : river ? riverRep(j, card, h) : K.repFor(id, h)).me, ups = cmp ? ['加注', '全下'].filter(t => [HERO, cmp].some(h => { const q = meOf(h); return q && q.acts.some((a, i) => i > 1 && nameOf(a) === t && q.evs[i] != null); })) : [];      // 小表里一个动作一列，有哪个写哪个
  const tr = h => { const q = meOf(h), gone = h === HERO ? null : goneAt(id, h), up = t => q.evs[q.acts.findIndex((a, i) => i > 1 && nameOf(a) === t)], num = v => (v == null ? '' : num1(v)), x = !q || q.s === 'x';      // 选了“和另一手牌比”才有的小表
    return `<tr${h === HERO ? ' class="me"' : ''}><td>${chips(handCards(h))}</td><td>${G.show(E.classOf(h, rep.board))}</td><td>${q ? (x ? `<span class="mut">${vn('x')}</span>` : (noCall(q) || river && lowX(chkOf(j, card, h)) ? '<span class="mut">无结论</span>' : verdict(q.s)) + (river && lowX(chkOf(j, card, h)) ? lowMark(chkOf(j, card, h), h) : '') + (gone ? mark(gone.street + gone.act, goneSay(gone)) : '')) : '<span class="mut">不在翻前范围</span>'}</td><td class="num"${!x && (q.low || q.never) ? ` title="${NOCALL}"` : ''}>${x ? '' : q.low ? '—' : num(q.ev)}</td>${ups.map(t => `<td class="num">${x ? '' : num(up(t))}</td>`).join('')}</tr>`; };
  { const c = rep.count, sp = me && river ? SAY.spot(HERO, rep.board) : null; Object.assign(noteArg, { hand: me ? (sp ? sp.name + (sp.note ? '，' + rich(sp.note) : '') : G.show(me.cls)) : '', freq: `${freq}${k ? `该尺度频率 ${lessOne(rep.tot.act[k])}。` : ''}`, jam: river && k && me && !none && !low ? jamSay(id, me, his, sizeName) : '',
    range: river ? `河牌范围：${his} ${cnt(c.opp)} 组合${cnt(c.opp) !== cnt(c.opp0) ? was(cnt(c.opp0)) : ''}，${ME} ${cnt(c.you)} 组合${cnt(c.you) !== cnt(c.you0) ? was(cnt(c.you0)) : ''}。` : '' }); }
  return [
    headOf(head), ['ask', foot(id)], ['assume', HERO ? '' : foot(id)],
    ['tbl', cmp ? `<table class="tbl"><thead><tr><th data-title>手牌</th><th>牌型</th><th>结论</th><th class="num">跟注 EV</th>${ups.map(t => `<th class="num">${t} EV</th>`).join('')}</tr></thead><tbody>${tr(HERO)}${tr(cmp)}</tbody></table>` : ''],
    ['prev', river ? tab('prev', '前面几条街', prevHTML(id)) : ''], ['vs', vs && fold('vs', '对手范围', vs)], ['flip', vs ? flipHTML(id, rep, sizeName) : ''],
    ...folds({ H: () => K.hands(id), told: !!vs, changed: rep.stale, k, bet: rep.acts[k], val: who => K.vals(id, who === 'opp' ? 'opp' : 'you2') }),
  ];
}

/* ---------- 换多档：结论下面多出来的一块（一句话、一张图、一张表） ----------
   数从 K.swept() 来，每一档和单独设那个值算出来的一样。没算稳的画空心，也不拿来找门槛。只看不能点，指着图上哪一档，表里那一行变黄 */
const BETS = { F: '弃牌', C: '跟注', R: '加注', A: '全下' }, codeOf = a => (a === 'F' || a === 'C' || a === 'A' ? a : 'R'), colOf = a => ({ F: 'var(--fold)', C: 'var(--call)', R: 'var(--raise)', A: 'var(--bet-all)' })[codeOf(a)];
const num1 = v => { const t = fmt(Math.abs(v)); return (t === '0' ? '' : v > 0 ? '+' : '−') + t; };
const bestCode = p => codeOf(p.me.acts[K.bestOf(p.me)]), rareAt = p => !p.me || p.me.s === 'x' || p.me.ev == null, nameAt = (o, v) => (o.row === 'how' ? v + '%' : o.row === 'card' ? cardText(v) : G.show(G.betName(v)).replace('下注 ', ''));
const sayWait = p => (p.st === 'run' ? '细化中' : p.st === 'no' ? '没算稳' : p.st === 'stop' ? '没算完' : p.st === 'err' ? '算不了' : '');
const f1 = v => +v.toFixed(1) + '%';                   // 现在的频率写到一位小数：12.9% 不写成 13%，免得和 13% 那一档混
/* 图上面那一行：换到哪一档会变，加上算到第几档。每档的数都在下面的表里，这里不重复 */
const nowRow = o => o.row === 'how' && o.nowMe && o.nowMe.ev != null && o.now != null && Math.abs(o.now - Math.round(o.now)) >= 0.05 && o.now > o.from && o.now < o.to;      // “现在”在表里单占一行（频率不是整数的时候）
function sweepSay(o, q) {
  const good = q.pts.filter(p => p.st === 'ok' && !rareAt(p) && !(o.row === 'card' && lowX(p.chk))), left = q.pts.filter(p => p.st === 'no' || p.st === 'err').length, unit = o.row === 'card' ? '张' : '档', busy = !q.done && !q.stopped;
  const st = (busy ? mark(`求解中 ${q.n}/${q.total}`, '', 'sw-p') : q.stopped && !q.done ? mark(`已停 ${q.n}/${q.total}`, '停下来了，已经算好的照样画着', 'sw-p') : '') + (q.done && left ? mark(`${left} ${unit}没算稳`, '没算稳的画空心，不算进结论', 'sw-p') : '');
  if (o.row !== 'how') return st;
  const now = o.now == null || nowRow(o) ? '' : ri([`现在${o.multi ? '平均' : ''}`, f1(o.now), '没锁这些牌时的频率']), hand = plainHand(HERO), items = [];
  if (!busy && good.length) {
    q.flips.forEach(([a, b]) => { const up = !K.pays(a.me) && K.pays(b.me), dn = K.pays(a.me) && !K.pays(b.me), at = b.v - a.v > 1 ? `${a.v}–${b.v}%` : `${b.v}%`, bb = BETS[bestCode(b)];
      items.push(up || dn ? ri(['盈亏平衡', at, up ? `到 ${at} 以上，${hand} 跟注的 EV 由负转正` : `到 ${at} 以上，${hand} 跟注的 EV 由正转负`]) : ri([`${at} 起`, bb, `到 ${at} 以上，EV 最高的动作从${BETS[bestCode(a)]}变成${bb}`])); });
    if (!q.flips.length && !q.stopped) { const p0 = K.pays(good[0].me); items.push(ri(['盈亏平衡', `无 <i>${o.from}–${o.to}%</i>`, `在 ${o.from}%–${o.to}% 这个范围内不会翻：${hand} 跟注的 EV 都${p0 ? '不低于 0' : '低于 0'}`])); }
  }
  return `<span class="sw-n">${o.name}</span>${items.join('')}${now}${st}`;
}
/* 竖轴刻度：4~6 条，整数间隔 */
function ticks(lo, hi) { const st = [0.5, 1, 2, 5, 10, 20, 50, 100].find(s => (hi - lo) / s <= 6) || 200, a = Math.floor(lo / st) * st, o = []; for (let v = a; v < hi + st - 1e-9; v += st) o.push(+v.toFixed(2)); return o; }
const T = (x, y, s, o) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"${o || ''}>${s}</text>`;
const wide = s => s.replace(/<[^>]+>/g, '').split('').reduce((t, c) => t + (/[\u2E80-\uFFEF]/.test(c) ? 12 : 7), 0);      // 12px 字大约多宽
function lineChart(o, q, W) {
  const H = 264, L = 50, Rr = 14, Tp = 24, B = 40, pts = q.pts.filter(p => !rareAt(p)), n = Math.max(1, o.to - o.from), X = v => L + (v - o.from) / n * (W - L - Rr);
  const nowMe = o.now != null && o.nowMe && o.nowMe.ev != null && o.now >= o.from - 0.5 && o.now <= o.to + 0.5 ? o.nowMe : null, all = [0].concat(...pts.map(p => p.me.evs.filter(v => v != null)), nowMe ? [nowMe.ev] : []), tk = ticks(Math.min(...all), Math.max(...all)), lo = tk[0], hi = Math.max(tk[tk.length - 1], lo + 1), Y = v => Tp + (hi - v) / (hi - lo) * (H - Tp - B);
  let h = tk.map(v => `<path d="M${L} ${Y(v).toFixed(1)}H${W - Rr}" stroke="#e1e1e1"/>` + T(L - 5, Y(v) + 4, v === 0 ? '0' : num1(v), ' text-anchor="end"')).join('') + `<path d="M${L} ${Tp}V${H - B}H${W - Rr}" fill="none" stroke="#7a7a7a"/>`;
  const xs = q.pts.filter(p => !p.more).map(p => p.v); let last = -99; xs.forEach((v, i) => { const x = X(v), end = i === xs.length - 1; h += `<path d="M${x.toFixed(1)} ${H - B}v4" stroke="#7a7a7a"/>`; if (x - last >= 34 && (end || X(o.to) - x >= 34)) { h += T(x, H - B + 16, v + '%', ' text-anchor="middle"'); last = x; } });
  h += T((L + W - Rr) / 2, H - 6, '频率', ' text-anchor="middle"') + T(4, 14, 'EV（bb）');
  const codes = [...new Set(pts.flatMap(p => p.me.acts))].filter(a => a !== 'F');
  h += `<path d="M${L} ${Y(0).toFixed(1)}H${W - Rr}" stroke="var(--fold)" stroke-width="2"/>`;      // 弃牌就是 0 那条线
  codes.slice().reverse().forEach(a => { const v = p => p.me.evs[p.me.acts.indexOf(a)], on = p => p.st === 'ok' && !rareAt(p) && v(p) != null, d = q.pts.map((p, i) => (!on(p) ? '' : (i && on(q.pts[i - 1]) ? 'L' : 'M') + X(p.v).toFixed(1) + ' ' + Y(v(p)).toFixed(1))).join(''); if (/L/.test(d)) h += `<path fill="none" stroke="${colOf(a)}" stroke-width="2" d="${d}"/>`; });      // 中间隔着没算稳的，线就断开
  const crosses = q.done || q.stopped ? q.flips.filter(([a, b]) => K.pays(a.me) !== K.pays(b.me)) : [];
  crosses.forEach(([a, b]) => { const x = X(b.v); h += `<path d="M${x.toFixed(1)} ${Tp}V${H - B}" stroke="#00f"/>` + T(x + (x > W - 150 ? -5 : 5), Tp + 11, '平衡点', ` fill="#00f"${x > W - 150 ? ' text-anchor="end"' : ''}`); });
  codes.slice().reverse().forEach(a => pts.forEach(p => { const v = p.me.evs[p.me.acts.indexOf(a)]; if (v != null) h += `<rect data-sv="${p.v}" x="${(X(p.v) - 3).toFixed(1)}" y="${(Y(v) - 3).toFixed(1)}" width="6" height="6" fill="${p.st === 'ok' ? colOf(a) : '#fff'}" stroke="${colOf(a)}"/>`; }));
  if (nowMe) { const x = X(Math.max(o.from, Math.min(o.to, o.now))), y = Y(nowMe.ev), t = '现在', tw = wide(t), rt = x + 8 + tw < W - Rr; h += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#000"/>` + T(rt ? x + 8 : x - 8, Math.min(H - B - 5, y + 18), t, ' stroke="#fff" stroke-width="3" paint-order="stroke"' + (rt ? '' : ' text-anchor="end"')); }
  const st = q.pts.map(p => X(p.v)); q.pts.forEach((p, i) => { const a = i ? (st[i - 1] + st[i]) / 2 : L - 8, b = i < st.length - 1 ? (st[i] + st[i + 1]) / 2 : W - 2; h += `<rect class="hit" data-sv="${p.v}" x="${a.toFixed(1)}" y="${Tp}" width="${(b - a).toFixed(1)}" height="${H - Tp - B}"/>`; });
  return { svg: `<svg class="swc" width="${W}" height="${H}" role="img" aria-label="${o.name} 换多档时各动作的 EV">${h}</svg>`, key: [['F', BETS.F]].concat(codes.map(a => [a, '' + BETS[codeOf(a)]])).map(([a, t]) => `<span><i class="sw" style="background:${colOf(a)}"></i>${t}</span>`).join('') + '<span title="空心：细化中或没算完"><i class="sw no"></i>没算稳</span>' };
}
/* 换河牌、换尺度：一档一组柱子。河牌只画跟注 EV，颜色是最好的动作；尺度每个动作一根 */
function barChart(o, q, W) {
  const card = o.row === 'card', H = 264, L = 50, Rr = 8, Tp = 24, B = card ? 48 : 40, n = q.pts.length, gw = (W - L - Rr) / n, vals = p => (rareAt(p) || (card && lowX(p.chk)) ? [] : card ? [[bestCol(p), p.me.ev]] : p.me.acts.map((a, i) => [colOf(a), p.me.evs[i], a]).filter(x => x[2] !== 'F' && x[1] != null));
  const all = [0].concat(...q.pts.map(p => vals(p).map(x => x[1]))), big = all.map(Math.abs).sort((a, b) => b - a), k0 = card ? big.findIndex((v, i) => i < 4 && v > 10 && v > 2.5 * (big[i + 1] || 0)) : -1, cut = k0 >= 0 ? Math.max(1, big[k0 + 1]) : Infinity;      // 一两张牌高出一大截时，那几根画到顶、断开，上面写数，别的才看得清
  const sh = all.map(v => clip(v, cut)), pad = card ? 0 : (Math.max(...sh) - Math.min(...sh)) * 0.1, tk = ticks(Math.min(...sh) - (Math.min(...sh) < 0 ? pad : 0), Math.max(...sh) + pad), lo = tk[0], hi = Math.max(tk[tk.length - 1], lo + 1), Y = v => Yy(v > cut ? hi : v < -cut ? lo : v), Yy = v => Tp + (hi - v) / (hi - lo) * (H - Tp - B), y0 = Y(0);
  let h = tk.map(v => `<path d="M${L} ${Y(v).toFixed(1)}H${W - Rr}" stroke="#e1e1e1"/>` + T(L - 5, Y(v) + 4, v === 0 ? '0' : num1(v), ' text-anchor="end"')).join('') + T(4, 14, card ? '跟注 EV（bb）' : 'EV（bb）');
  q.pts.forEach((p, i) => {
    const x = L + i * gw, vs = vals(p), solid = p.st === 'ok', bw = Math.max(5, Math.min(card ? 12 : 34, (gw - 4) / Math.max(1, vs.length))), x0 = x + (gw - bw * vs.length) / 2, cur = G.sameBet(p.v, o.now);
    if (cur) h += `<rect x="${x.toFixed(1)}" y="${H - B + 2}" width="${gw.toFixed(1)}" height="${card ? 31 : 17}" fill="var(--cur)"/>`;
    vs.forEach(([c, v], k) => { const a = Math.min(Y(v), y0), hh = Math.max(2, Math.abs(Y(v) - y0)); h += `<rect data-sv="${p.v}" x="${(x0 + k * bw + 0.5).toFixed(1)}" y="${a.toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${hh.toFixed(1)}" fill="${solid ? c : '#fff'}" stroke="${c}"/>`; if (Math.abs(v) > cut) h += `<path d="M${x.toFixed(1)} ${(Y(v) + (v > 0 ? 12 : -12)).toFixed(1)}l${gw.toFixed(1)} -4" stroke="#fff" stroke-width="3"/>` + T(x + gw / 2, v > 0 ? a - 4 : a + hh + 12, num1(v), ' text-anchor="middle"'); if (!card) h += T(x0 + (k + 0.5) * bw, v >= 0 ? a - 4 : a + hh + 13, num1(v), ' text-anchor="middle"'); });
    if (!vs.length && p.st !== 'run' && p.st !== 'stop') h += card ? T(x + gw / 2, y0 - 4, '—', ' text-anchor="middle"') : T(x + gw / 2, y0 - 6, p.st === 'err' ? '算不了' : VERDICT.x, ' text-anchor="middle"');
    if (card) h += (gw >= 9 ? T(x + gw / 2, H - B + 15, p.v[0], ' text-anchor="middle"') : i && q.pts[i - 1].v[0] === p.v[0] ? '' : T(x, H - B + 15, p.v[0], '')) + T(x + gw / 2, H - B + 29, SUIT[p.v[1]], ` text-anchor="middle" class="s-${p.v[1]}"${gw >= 9 ? '' : ' style="font-size:9px"'}`);      // 报告窄：同一个点数只写一次，花色写小一号，不叠在一起
     else h += T(x + gw / 2, H - B + 15, nameAt(o, p.v), ' text-anchor="middle"');
  });
  h += `<path d="M${L} ${y0.toFixed(1)}H${W - Rr}M${L} ${Tp}V${H - B}" fill="none" stroke="#7a7a7a"/>`;
  if (!card) h += T((L + W - Rr) / 2, H - 6, '下注尺度', ' text-anchor="middle"');
  q.pts.forEach((p, i) => { h += `<rect class="hit" data-sv="${p.v}" x="${(L + i * gw).toFixed(1)}" y="${Tp}" width="${gw.toFixed(1)}" height="${H - Tp}"/>`; });
  const seen = card ? [...new Set(q.pts.filter(p => vals(p).length).map(p => p.me.s))] : [...new Set(q.pts.filter(p => !rareAt(p)).flatMap(p => p.me.acts))].filter(a => a !== 'F');
  const num = f => q.pts.filter(p => p.st === 'ok' && f(p)).length;      // 图例上顺便写有几张
  const key = card ? ['F', 'C', 'R', 'A', 'm'].filter(s => seen.includes(s)).map(s => `<span><i class="sw" style="background:${s === 'm' ? 'var(--mix)' : colOf(s)}"></i>${VERDICT[s]} ${num(p => !rareAt(p) && !lowX(p.chk) && p.me.s === s)}</span>`).join('') + [[VERDICT.x, num(rareAt)], ['低频线路', num(p => !rareAt(p) && lowX(p.chk))]].filter(x => x[1]).map(x => `<span>— ${x[0]} ${x[1]}</span>`).join('') : seen.map(a => `<span><i class="sw" style="background:${colOf(a)}"></i>${BETS[codeOf(a)]}</span>`).join('');
  return { svg: `<svg class="swc" width="${W}" height="${H}" role="img" aria-label="${card ? '每张河牌' : '每个下注尺度'}的 EV">${h}</svg>`, key: key + '<span><i class="sw" style="background:var(--cur)"></i>现在</span>' + '<span title="空心：细化中或没算稳"><i class="sw no"></i>没算稳</span>' };
}
const clip = (v, c) => (Math.abs(v) > c ? Math.sign(v) * c : v);
const bestCol = p => (p.me.s === 'm' ? 'var(--mix)' : colOf(p.me.s));
function sweepTable(o, q) {
  const head = { how: '频率', card: '河牌', opp: '下注尺度' }[o.row];
  const xc = o.row === 'card' || q.pts.some(p => p.chk != null && p.chk < 0.5), z0 = p => o.re && !p.now && p.v === 0 && p.me && p.me.s === 'm' && p.me.evs[0] != null && Math.max(...p.me.evs.filter(v => v != null)) - p.me.evs[0] < E.TIE, pts = q.pts.slice(), m = o.nowMe, acts = ['弃牌', '跟注', '加注', '全下'], mixOf = (p, t) => p.me.acts.reduce((v, a, i) => v + (BETS[codeOf(a)] === t ? p.me.mix[i] : 0), 0), shown = p => !rareAt(p) && !lowX(p.chk) && !z0(p), fc = acts.filter(t => q.pts.concat(m ? [{ me: m, chk: o.nowChk }] : []).some(p => shown(p) && mixOf(p, t) >= 0.005));      // xc：要不要“过牌频率”那一列
  if (nowRow(o)) { const i = pts.findIndex(p => p.v > o.now); pts.splice(i < 0 ? pts.length : i, 0, { v: o.now, now: true, st: 'ok', me: m, chk: o.nowChk }); }      // 图上那个黑点也占一行，和两边的档对得上
  return `<div class="swt"><table class="tbl"><thead><tr><th data-title>${head}</th>${xc ? `<th title="${ME} 先行动时，这手牌过牌的频率">过牌频率</th>` : ''}<th>最优动作</th><th>跟注 EV</th><th>全下 EV</th>${fc.map(t => `<th>${t}频率</th>`).join('')}</tr></thead><tbody>${pts.map(p => {
    const low = lowX(p.chk), w = sayWait(p), cap = p.now ? null : o.cap && o.cap(p.v), x = rareAt(p), ai = p.me ? p.me.acts.indexOf('A') : -1, cur = p.now || o.row !== 'how' && G.sameBet(p.v, o.now), t = p.st === 'no' && p.ev2 != null ? `再细一档，跟注 EV 是 ${ev(p.ev2)}` : '';
    return `<tr${p.now ? '' : ` data-sv="${p.v}"`}${t ? ` title="${t}"` : ''}><td${cur ? ' class="now"' : ''}>${p.now ? `现在${o.multi ? '平均' : ''} ${f1(p.v)}` : nameAt(o, p.v)}${cap != null ? mark(`最多 ${cap}%`, '锁定的牌里有的本来就不走到这里，频率到不了这一档') : ''}</td>${xc ? `<td>${p.chk == null ? '' : lessOne(p.chk)}</td>` : ''}<td>${x ? (p.me && p.st !== 'run' && p.st !== 'stop' ? VERDICT.x : '') : VERDICT[z0(p) ? 'F' : p.me.s]}${(low || o.few(p.v)) && !x ? mark('低频线路', low ? lowWhy(p.chk, HERO) : '对手这样下注的不到几组合，EV 不稳定', 'sw-w') : ''}${w ? mark(w, p.st === 'err' ? p.why : p.st === 'no' ? '再细一档，EV 还在变，不算进结论' : '', 'sw-w') : ''}</td><td>${x ? '' : num1(p.me.ev)}</td><td>${x || ai < 0 || p.me.evs[ai] == null ? '' : num1(p.me.evs[ai])}</td>${fc.map(t => `<td>${shown(p) ? frq(mixOf(p, t)) : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
function sweepHTML(id) {
  const o = HERO && C.sweep(X.id); if (!o) return ''; if (o.msg) return `<div class="sweep"><p>${mark(o.msg, o.tip)}</p></div>`; const q = K.swept(); if (!q) return '';
  const j = K.job(id), a = j && j.at(nodeOf(id).p.card); o.nowMe = a && !a.err && a.me && a.me.s !== 'x' ? a.me : null; o.nowChk = o.nowMe ? chkOf(j, nodeOf(id).p.card) : null;
  { const w = C.graph().sweep, d = w && o.row === 'how' && G.lockStreet(C.graph(), w.id); o.re = !!d && d.type === 'river'; }      // re：锁的是河牌，0% 那一档他的应对重新算，全下的频率不当建议
  o.few = v => { if (o.row !== 'opp' || !a || a.err || !a.tot || !a.count) return false; const i = a.actNames ? a.actNames.indexOf(G.betName(v)) : -1; return i >= 0 && a.count.opp * a.tot.act[i] < FEWB; };      // 他这么下的不到几组合：和单看时一样标出来
  const full = Math.max(320, el.clientWidth - 36), card = o.row === 'card', W = Math.floor(full >= 1100 ? (card ? Math.min(860, full - 540) : 640) : Math.min(full, 860)), c = card || o.row === 'opp' ? barChart(o, q, W) : lineChart(o, q, W);
  swTip = `<p>${{ how: '每一档把锁的这些牌的这个动作设成那个频率，和单独设这个数算出来的一样。没锁的手牌这一步保持锁定前的策略，BB 重新求解；BB 加注或全下后，他的应对也重新算。', card: '每张河牌各解一次，和单独换到那张牌算出来的一样。', opp: '每个尺度和单独选它算出来的一样。' }[o.row]}</p><p>算稳：再细算一档（可剥削度降到约三分之一），跟注 EV 和最好动作的 EV 变化都小于 ${K.STEADY}bb。没过的画空心，不算进结论。别的动作的 EV 可能还差几十分之一到零点几 bb。</p>`
    + (o.row === 'how' ? `<p>门槛：决定不同的相邻两档之间取中间再算，到差 1% 为止。跟注不亏：跟注 EV ≥ 0，不一定是 EV 最高的动作。</p><p>“现在”是没锁这些牌时的频率和结果，上面的策略图也是。没锁时的频率多半不是整数，所以表里单列一行。</p>` : '<p>上面的策略图是现在这个设置的。</p>') + (q.pts.some(p => p.chk != null && p.chk < 0.5) ? `<p>过牌频率：${ME} 先行动时这手牌过牌多少，其余是先下注。低于 ${LOWX * 100}% 是低频线路：给 EV，不给频率${o.row === 'card' ? '，不计入跟注、弃牌、加注的张数' : ''}。</p>` : '');
  return `<div class="sweep" data-row="${o.row}"><p class="sw-s">${sweepSay(o, q)}<button type="button" class="qm" data-q="sweep" title="怎么算的" aria-label="换多档怎么算的">?</button></p><div class="sw-b"><div>${c.svg}<p class="sw-k">${c.key}</p></div>${sweepTable(o, q)}</div></div>`;
}
function hotSweep(v) {                                 // 指着哪一档：表里那一行变黄，表里看不见就滚过去
  swHot = v; const b = el.querySelector('.sweep'); if (!b) return; b.querySelectorAll('tr.hot').forEach(t => t.classList.remove('hot')); b.querySelectorAll('.hit.hot').forEach(t => t.classList.remove('hot')); if (v == null) return;
  const t = b.querySelector(`tr[data-sv="${v}"]`), h = b.querySelector(`.hit[data-sv="${v}"]`); if (h) h.classList.add('hot'); if (t) { t.classList.add('hot'); const w = t.closest('.swt'), a = t.offsetTop - 22, z = t.offsetTop + t.offsetHeight; if (a < w.scrollTop) w.scrollTop = a; else if (z > w.scrollTop + w.clientHeight) w.scrollTop = z - w.clientHeight; }
}
const sweepTab = id => tab('sweep', '换多档', sweepHTML(id));
function drawSweep() { [...CTX.keys()].forEach(id => { use(id); drawSweep1(); }); C.sized(); }      // 只重画这一块
function drawSweep1() {
  const q = HAVE.sweep; if (!q || !cur) return; const b = sweepTab(cur), h = b && tabBody(b); if (h === q.h || !h) return;
  const t = document.createElement('template'), f = focusKey(), w = q.n.querySelector('.swt'), y = w ? w.scrollTop : 0; t.innerHTML = h; const n = t.content.firstElementChild; q.n.replaceWith(n); HAVE.sweep = { n, h }; markIds1();
  const w2 = n.querySelector('.swt'); if (w2) w2.scrollTop = y; if (swHot != null) hotSweep(swHot); if (f === '[data-q="sweep"]') { const b = $(f, el); if (b) b.focus({ preventScroll: true }); }
}

/* ---------- 分了几路：每一路一行，写和别的路哪里不同、结论、EV ----------
   开着报告的几路用各自的主结果（和报告里的数是同一份），别的几路是后台算的 */
function routesHTML(id) {
  const rs = HERO && C.routes(X.id); if (!rs) return ''; const pts = K.routed(), nm = c => (c === 'X' ? '过牌' : c === 'A' ? '全下' : `下注 ${c.slice(1)}%`);
  const row = r => { const n = nodeOf(r.id), cur = r.id === id, L = K.line(n), led = n.p.lead != null; let me, first, run, err = '';
    if (cur || K.job(r.id)) { const j = K.job(r.id), a = j && j.at(n.p.card), f = a && !a.err && j.node(n.p.card, ''); me = a && a.me; first = f && f.me && { codes: f.codes, evs: f.me.evs }; run = K.busy(r.id); err = a && a.err; }
    else { const p = pts.find(x => x.v === r.id); me = p && p.me; first = p && p.first; run = !p || p.st === 'run'; err = p && p.st === 'err' && n.p.opp !== 'x' && !led && p.why; }
    let say = '', evs = ''; if (err) say = mark('算不了', err); else if (led) { if (first) { const b = first.evs.reduce((t, v, i) => (v != null && (t < 0 || v > first.evs[t]) ? i : t), -1), k = first.codes.indexOf(L.path.opp); say = b < 0 ? '无结论' : nm(first.codes[b]); evs = [...new Set([k, first.codes.indexOf('X')])].filter(i => i >= 0 && first.evs[i] != null).map(i => ri([nm(first.codes[i]), ev(first.evs[i])])).join(''); } }
    else if (n.p.opp === 'x') say = '摊牌'; else if (me) { say = me.s === 'x' ? mark(VERDICT.x, '对手几乎不用这个尺度，不给结论') : verdict(me.s); if (me.s !== 'x') evs = me.acts.map((a, i) => [BETS[codeOf(a)], me.evs[i], a]).filter(q => q[2] !== 'F' && q[1] != null).map(q => ri([q[0], ev(q[1])])).join(''); }
    return `<tr${cur ? ' class="me"' : ''} data-route="${r.id}"><td>${r.name}</td><td>${(r.bits && r.bits.length ? r.bits : [r.diff]).map(t => `<span class="ri">${t}</span>`).join('')}</td><td>${say || '求解中'}</td><td>${evs}${run && say ? mark('提高精度中', '提高精度中，结论可能变化') : ''}</td></tr>`; };
  return `<table class="tbl routes"><thead><tr><th data-title>路线</th><th>不同处</th><th>结论</th><th>EV</th></tr></thead><tbody>${rs.map(row).join('')}</tbody></table>`;
}

/* ---------- 打对没有、前面几条街、对手拿什么、翻转点 ---------- */
/* 哪几个动作算对：和 EV 最高的差不到 TIE 的都算；EV 最高的几乎不做、另一个过半，结论是混合，也算 */
function nearOf(evs, mix) { const top = Math.max(...evs.filter(v => v != null)); return { top, near: evs.map((v, k) => (v != null && (top - v < E.TIE || mix && mix[k] >= 0.5 && mix[evs.indexOf(top)] < 0.5) ? k : -1)).filter(k => k >= 0) }; }
/* Hero 选的第 i 个动作对不对。evs、mix 是这一步各动作的 EV、频率（没归整）。差不到 TIE 的都算对，和结论用同一条线。
   返回 { tag 状态标签, on 该怎么打的那几个动作, d 和最好的差多少（该弃牌时就是 EV 本身，不另写） } */
function judged(evs, mix, i, name) {
  const { top, near } = nearOf(evs, mix), d = top - evs[i], main = mix ? near.find(k => Math.round(mix[k] * 100) >= E.PURE) : undefined, nm = G.sp(G.show(name(i))), on = main === undefined ? near : [main], say = k => G.show(name(k));      // near：EV 最高的那几个（EV 最高的几乎不做、另一个过半，结论是混合，也算）；main：其中频率占绝大多数的
  if (near.includes(i) && main !== undefined && main !== i && mix[i] < 0.005) return { on, tag: mark('EV 相同', `${nm}和${say(main)} EV 相差 <${E.TIE}bb，均衡中频率约 0%`) };
  if (near.includes(i)) return { on, tag: near.length === 1 || main === i ? mark('正确', `${nm}是 EV 最高的动作`) : main === undefined ? mark('混合', `${nm}正确，均衡里几个动作混合使用`) : mark('正确', `和${say(main)} EV 相差 <${E.TIE}bb`) };
  if (often(mix, i)) return { on, tag: mark('没算稳', `均衡里 ${pct(mix[i])} ${nm}，EV 还差 ${fmt(d)}bb：这里没解稳，不算错`) };
  const lose = near.some(k => name(k) === '弃牌'); return { on, tag: mark(lose ? '亏' : '少赢', `${nm}${lose ? '亏' : '少赢'} ${fmt(d)}bb，应${on.map(say).join('或')}`, 'bad'), d: lose ? '' : ev(-d) };
}
/* 前面几条街 Hero 的动作和 EV，一条街一行，街名能点过去看 */
function prevHTML(id) {
  if (!HERO) return '';
  const up = [...G.upstream(C.graph(), id)].map(nodeOf), o = [];
  ['flop', 'turn'].forEach(t => { const n = up.find(x => x.type === t), r = n && K.of(n.id); if (!r || !r.rep) return; const m = r.rep.me, f = K.first(n.id), c = f && f.me && f.me.evs, q = [];      // q：[动作, EV, 差多少, 标签]
    if (c && c[0] != null) { const b = c.reduce((a, v, i) => (v != null && v > c[a] ? i : a), 0); if (c[b] - c[0] >= E.tieOf(r.rep.pot) && !often(f.me.mix, 0)) q.push(['过牌', ev(c[0]), ev(c[0] - c[b]), mark(`应${G.show(f.you.acts[b])}`, `过牌少赢 ${fmt(c[b] - c[0])}bb`, 'bad')]); }
    if (n.p.opp !== 'x' && m && m.s !== 'x' && m.ev != null) { const top = Math.max(...m.evs.filter(v => v != null)), no = m.low || m.never, off = top - m.ev >= E.tieOf(r.rep.pot) && m.s !== 'C' && m.s !== 'm', mix = often(m.mix, 1);
      q.push(no ? ['跟注', '—', '', mark('低置信', NOCALL)] : ['跟注', ev(m.ev), off && !mix ? ev(m.ev - top) : '', off ? (mix ? mark('混合', `不算错，均衡里 ${pct(m.mix[1])} 跟注`) : mark(`应${m.acts[m.evs.indexOf(top)]}`, `和最好的动作差 ${fmt(top - m.ev)}bb`, 'bad')) : '']); }
    q.forEach((x, i) => o.push([i ? '' : `<button type="button" class="go" data-go="${n.id}"${r.rep.stale ? ' title="原策略的 EV"' : ''}>${G.STREET[t]}</button>`, ...x])); });
  if (!o.length) return ''; const d = o.some(x => x[3]), g = o.some(x => x[4]);
  return `<table class="tbl r-prev"><thead><tr><th data-title>街</th><th>动作</th><th>EV</th>${d ? '<th title="和最好的动作差多少">EV 差</th>' : ''}${g ? '<th></th>' : ''}</tr></thead><tbody>${o.map(x => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td>${d ? `<td>${x[3]}</td>` : ''}${g ? `<td>${x[4]}</td>` : ''}</tr>`).join('')}</tbody></table>`;
}
/* 对手在一步里拿什么牌做某个动作，按和 Hero 这手牌比大小分两组。通用：面对下注时列他下注的范围，Hero 领打、加注时列他跟注（和再加注）的范围。只管河牌。
   o：{ bet 他在下注, me 这手牌面对下注的 EV（给了就写 EV 的来历）, to Hero 一共下到多少 bb（他在应对） } */
const CATS = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'], VS = { tot: 0.02 };
const p0 = x => (x > 0 && x < 0.0005 ? '&lt;0.1%' : p1(x)), combo = n => (n < 0.005 ? '0' : n < 0.995 ? n.toFixed(2) : cnt(n));
function versusOf(id, path, is, old) {                      // is 这几个动作合起来：{ w 组合数, hit 被挡掉的, win / tie / lose 各 { w, hit, rows } }
  const j = K.job(id), V = j && j.versus(nodeOf(id).p.card, path, HERO, old); if (!V) return null; const g = { w: 0, hit: 0, acts: V.acts }, by = { '1': 'win', '0': 'tie', '-1': 'lose' };
  ['win', 'tie', 'lose'].forEach(k => { g[k] = { w: 0, hit: 0, rows: [] }; });
  V.list.forEach(x => { const w = is.reduce((t, i) => t + x.w[i], 0); if (!(w > 0)) return; const s = g[by[x.rel]], n = x.cls ? G.show(CLASSES[x.cls]) : CATS[x.cat]; let r = s.rows.find(q => q.n === n); if (!r) s.rows.push(r = { n, c: x.cls, w: 0, hit: 0, top: 0, hs: [] });
    [g, s, r].forEach(q => { q.w += w; if (x.hit) q.hit += w; }); r.top = Math.max(r.top, x.r); r.hs.push(x.hit ? { h: x.h, w, hit: true } : { h: x.h, w }); });
  g.left = g.w - g.hit; g.eq = g.left > 0 ? (g.win.w - g.win.hit + (g.tie.w - g.tie.hit) / 2) / g.left : null; ['win', 'tie', 'lose'].forEach(k => g[k].rows.sort((a, b) => b.top - a.top)); return g;
}
/* 去掉阻挡牌以后不到 2% 的几类并成一行“其他”。named：并排的另一张表单列了的牌型，这里也单列，两边叫法一样 */
const isBig = (r, all) => r.w - r.hit >= 0.02 * all, shows = (r, all) => r.w - r.hit >= 0.0005 * all || r.hit >= 0.005;
function few(rows, all, named) {
  const own = r => isBig(r, all) || named.has(r.n), big = rows.filter(own), s = rows.filter(r => !own(r)); if (s.length < 2) return rows.filter(r => shows(r, all));
  const o = { n: '其他', w: 0, hit: 0, hs: [] }; s.forEach(r => { o.w += r.w; o.hit += r.hit; o.hs.push(...r.hs); }); return big.filter(r => shows(r, all)).concat(shows(o, all) ? o : []);
}
const one = v => { const t = Math.abs(v).toFixed(1); return (v < 0 && t !== '0.0' ? '−' : '') + t; };      // 算式里的数：都是一位小数，不写负零
/* “?”里的一句：全下和弃牌 EV 一样时为什么会混着打，Hero 的牌挡掉了他几组合同花。都是现成的数，不成立就不写 */
function jamSay(id, me, his, name) {
  const i = me.acts.indexOf('A'), f = me.acts.indexOf('F'), o = []; if (i < 0 || f < 0 || ev(me.evs[i]) !== '0bb' || !(me.mix[i] >= 0.005) || !(me.mix[f] >= 0.005)) return '';
  o.push(`<b>全下</b>：全下 EV 和弃牌 EV 都是 0bb，所以均衡里两者混合`);
  const j = K.job(id), a = j.at(nodeOf(id).p.card), V = j.versus(nodeOf(id).p.card, 'X', HERO), fl = V ? V.list.filter(x => x.cat === 5 && x.hit) : [];
  handCards(HERO).forEach(c => { const w = fl.filter(x => handCards(x.h).includes(c)).reduce((t, x) => t + x.w[a.act], 0); if (w >= 0.005) o.push(`${cardText(c)} 挡掉 ${his} ${G.sp(name)}范围里 ${combo(w)} 组合同花`); });
  return o.join('；') + '。';
}
function typical(r) {                                  // 几手代表牌：同一格只举一手，没被挡的、下得多的在前
  const seen = new Set(), l = r.hs.slice().sort((a, b) => !!a.hit - !!b.hit || b.w - a.w), o = []; l.forEach(x => { const c = E.cellOf(x.h); if (seen.has(c)) return; seen.add(c); if (x.w >= r.w * 0.01 || !o.length) o.push(x); });
  const open = o.filter(x => !x.hit), o1 = open.length ? open : o;      // 表里的数去掉了阻挡牌，举例也不举被挡的
  return { t: o1.slice(0, 4).map(x => handText(x.h)).join(' ') + (o1.length > 4 ? ' …' : ''), all: l.filter(x => x.w >= 0.005).map(x => `${x.h.replace(/[shdc]/g, y => SUIT[y])} ${x.w.toFixed(2)}${x.hit ? '（阻挡）' : ''}`).join('，') };
}
let VSRC = null;                                      // 跟注 EV 的算式：写进策略小表里那个数的悬停
function versusHTML(id, path, o) {
  if (!HERO) return '';
  const j = K.job(id), n = nodeOf(id), a = j && j.at(n.p.card); if (!a || a.err || !a.me) return ''; const his = posAt(id), V0 = j.versus(n.p.card, path, HERO); if (!V0) return '';
  const nm = c => (c === 'C' ? '跟注' : c === 'A' ? '全下' : c[0] === 'R' ? '加注' : G.show(a.actNames[a.act])), all = V0.list.reduce((t, x) => t + x.w.reduce((p, q) => p + q, 0), 0);
  const no = f => V0.acts.map((_, i) => i).filter(i => f(V0.acts[i])), pick = o.bet ? [[a.act]] : [no(c => c === 'C'), no(c => c !== 'F' && c !== 'C')].filter(l => l.length);
  const less = new Set(V0.list.filter(x => x.rel === 1).map(x => x.cls)), locked = o.bet ? C.lockedCls(id).filter(c => less.has(c)) : [];
  const lockGo = rows => { const has = c => rows.some(r => r.c === c), gone = locked.filter(c => !has(c)), c = !rows.length || has(AIR) || gone.includes(AIR) ? AIR : gone.length ? gone[0] : rows.reduce((p, q) => (q.w > p.w ? q : p)).c; return `<button type="button" class="lnk lkgo" data-lockgo="${c}" title="到节点串里锁定 ${his} ${G.show(CLASSES[c])} ${G.sp(G.show(a.actNames[a.act]))}的频率">节点锁定…</button>`; };      // 去节点串，不在这里改。gone：锁成 0% 以后从表里消失的牌，回到那个锁定，不另锁别的牌
  const z0 = j.get(n.p.card), B0 = z0.base && z0.base !== z0.now ? j.versus(n.p.card, path, HERO, true) : null, same0 = B0 && B0.acts.join() === V0.acts.join();
  const named = new Set(); pick.forEach(is => { const g = versusOf(id, path, is); if (g.left > 1e-6) ['win', 'lose'].forEach(k => g[k].rows.forEach(r => { if (isBig(r, g.left)) named.add(r.n); })); });
  const tb = is => { const i = is[0], g = versusOf(id, path, is), g0 = same0 ? versusOf(id, path, is, true) : null, act = is.map(k => nm(V0.acts[k])).join('、'); if (!(g.w > (o.bet ? VS.tot : 0.005) * all) || !(g.left > 1e-6)) return '';
    const cells = (q, k) => `<td>${combo(q.w - q.hit)}</td><td title="未去阻挡：${p0(q.w / g.w)}${k && g0 && g0.left > 0 ? `；原策略：${p0((g0[k].w - g0[k].hit) / g0.left)}` : ''}">${p0((q.w - q.hit) / g.left)}</td><td>${q.hit >= 0.005 ? combo(q.hit) : ''}</td>`;
    const part = (k, t) => { const l = k === 'tie' ? [] : few(g[k].rows, g.left, named), one1 = l.length === 1 && combo(l[0].w - l[0].hit) === combo(g[k].w - g[k].hit) && combo(l[0].hit) === combo(g[k].hit) ? typical(l[0]) : null; if (!(g[k].w > 0.0005 * g.w || k === 'win')) return '';      // one1：这一组只有一类牌，和组名并成一行，数只写一遍
      return one1 ? `<tr data-vs="${k}" title="${one1.all}"><td>${t}</td><td>${l[0].n} <span class="mut">${one1.t}</span></td>${cells(g[k], k)}</tr>`
        : `<tr data-vs="${k}"><td colspan="2">${t}</td>${cells(g[k], k)}</tr>` + l.map(r => { const y = typical(r); return `<tr title="${y.all}"><td>${r.n}</td><td>${y.t}</td>${cells(r)}</tr>`; }).join(''); };
    const eq = g.eq, t = o.bet ? o.me && { b: o.me.bet, v: o.me.ev } : V0.acts[i] === 'C' && { b: o.to }, w = t && j.pot + t.b, v = t && (t.v != null ? t.v : eq * w - (1 - eq) * t.b);
    const how = t ? `${one(eq * 100)}% × ${one(w)}bb − ${one((1 - eq) * 100)}% × ${one(t.b)}bb ≈ ${ev(v)}${p1(eq) === p1((g.win.w - g.win.hit) / g.left) ? '' : '（平手算一半）'}` : ''; if (o.bet && t) VSRC = how;
    return `<div class="vs1" data-act="${V0.acts[i]}"><table class="vst"><thead><tr><th colspan="2" data-title title="已去掉 Hero 手牌占用的组合">${o.bet ? '牌型' : act}</th><th>组合</th><th title="${his} ${G.sp(act)}的全部手牌里，这一类占多少">占比</th><th title="被 ${ME} 手牌挡掉的组合，不在左边两列里">阻挡</th></tr></thead><tbody>${part('lose', '比这手大')}${part('tie', '平手')}${part('win', '比这手小')}</tbody></table>${t && !o.bet ? rr('被跟注 EV', [['', ev(v), `${how}。只算被跟注的时候，不含 ${his} 弃牌赢下的底池`]], { cls: 'vs-ev' }) : ''}</div>${o.bet ? lockGo(g.win.rows) : ''}`; };
  const h = pick.map(tb).join(''); return h ? `<div class="vs">${h}</div>` : '';
}
/* 盈亏平衡：对手的诈唬频率到多少，跟注的 EV 正好是 0。一行读数，“其余手牌不变”写在悬停里 */
function flipHTML(id, rep, name) {
  const f = C.flip(X.id); if (!f) return ''; const q = f.q; if (!q || !q.pts.length) return q ? '' : rr('盈亏平衡', [mark('计算中')], { cls: 'r-flip' });
  const x = E.partOf(K.job(id).get(nodeOf(id).p.card).now, rep.board, K.job(id).label, AIR), at = p => f1(p.f * 100), first = q.pts[0], last = q.pts[q.pts.length - 1], up = q.cross && K.pays(q.cross[1]), air = G.show(CLASSES[AIR]), act = name === '全下' ? name : '下注', now = f1(x.f * 100);
  const line = (to, why, tag) => rr('盈亏平衡', [ri([`${air} ${act}`, `${now}${to ? ` → ${to}` : ''}`, `${posAt(id)} 的${air}里，现在 ${now} 会${name}。他其余手牌不变时，${why}`]), tag || ''], { cls: 'r-flip' });
  if (q.cross && Math.min(...q.cross.map(p => Math.abs(p.f - x.f))) < 0.001) return line('', `这正好是跟注的盈亏平衡点，${up ? '再低' : '再高'}，跟注亏`, mark('正在平衡点', `${up ? '再低' : '再高'}，跟注亏`));
  if (!q.cross) return !K.pays(first) ? line('', `到 ${at(last)}，跟注仍亏`, mark('无平衡点', `到 ${at(last)}，跟注仍亏`)) : x.f < 0.0005 ? '' : line('', `降到 ${at(first)}，跟注 EV 仍不低于 0`, mark('无平衡点', `降到 ${at(first)}，跟注 EV 仍不低于 0`));      // 已经锁到 0% 还不亏：没有可说的
  return line(at(q.cross[1]), up ? (K.pays(rep.me) ? `低于 ${at(q.cross[1])}，跟注亏` : `到 ${at(q.cross[1])}，跟注盈亏平衡`) : `到 ${at(q.cross[1])} 以上，跟注亏`);
}

/* ---------- 一组手牌 ----------
   手牌节点上加了一组：Hero 那张 13×13 上这组的格子加细框，下面多一张表，一手一行。每手的 EV 直接读这次求解里的结果（K.meOf），和单独换成它时报告里是同一个数，不另外算。
   对错只看河牌节点 Hero 那一行选的动作，和结论用同一条线（nearOf）、同样的说法（judged）：该弃的是“亏”，还有更好的动作是“少赢”，两种分开数。
   “也”和格子上的框只给和当前这手同一种错的（当前这手没错时给“亏”）。粗框：这格里 Hero 有的每一手都错；只错一部分的写“错几手/这格几手”。
   不在 Hero 范围里的手查不到结果，写“不在范围”，不另外估 */
const GSHOW = 12;                                     // 先列这么多行，别的点“再列”
const grpPer = i => (GRP && GT && GT.per && GRP.cells.has(i) && GT.per.get(i)) || null, grpPart = i => { const c = grpPer(i); return !!c && c.bad > 0 && c.bad < c.n; };
const grpCls = i => { if (!GRP || !GRP.cells.has(i)) return ''; const c = grpPer(i); return !c || !c.bad ? 'gp' : c.bad < c.n ? 'gp gy' : 'gx'; };
const grpNum = i => (grpPart(i) ? `${grpPer(i).bad}/${grpPer(i).n}` : ''), grpTip = i => { const c = grpPer(i); return c && c.bad ? ` title="${G.CELLS[i]} ${c.n} 手，这组里 ${c.bad} 手${GT.pick}${GT.kind}"` : ''; };
const actSay = c => ({ F: '弃牌', C: '跟注', R: '加注', A: '全下', X: '过牌' })[c] || (c[0] === 'R' ? '加注' : c[0] === 'b' || c[0] === 'B' ? `下注 ${c.slice(1)}%` : c);
function grpData(kind, id) {
  const v = C.step(X.id), river = kind === 'river', n = nodeOf(id), p = n.p; if (!GRP || !v) return null; if (v.at !== 'you2' && !(river && v.at === 'you1')) return { rows: [], msg: v.at === 'opp' || v.at === 'opp2' ? `这一步是 ${posAt(id)} 行动，不列 Hero 每手牌的 EV` : '这一步不列每手牌的 EV', t: '无 Hero EV' };
  const first = v.at === 'you1', L = v.L, o = { first, river, per: null, kind: '亏', rows: [], cols: [], pick: null }; if (river) { const a = K.job(id) && K.job(id).at(p.card); if (!a || K.rough(id)) return Object.assign(o, { msg: '还在求解', t: '求解中' }); if (a.err) return Object.assign(o, { msg: a.err, t: '算不了' }); }
  const get = h => { const m = K.meOf(id, h, v.at); return m && { codes: m.acts || m.codes, evs: m.evs, mix: m.mix, ev: m.ev, bet: m.bet, s: m.s, low: m.low, never: m.never }; }, r = K.of(id), pot = river && !first ? K.job(id).pot : 0;
  if (!first && GRP.hands.map(get).filter(Boolean).every(m => m.s === 'x')) return Object.assign(o, { msg: `${posAt(id)} 很少用这个尺度，不给结论`, t: VERDICT.x });
  const code = river ? (first ? (p.lead != null ? L.path.opp : null) : L.resp) : null, idx = m => (code == null ? -1 : first ? m.codes.indexOf(code) : code === 'F' ? 0 : code === 'C' ? 1 : m.codes.findIndex((a, i) => i > 1 && (a === 'A') === (code === 'A')));
  o.rows = GRP.hands.map(h => { const m = get(h), q = { h, m, me: h === HERO }; if (!m) return q; const f = river && !first ? K.meOf(id, h, 'you1') : null, chk = f ? f.mix[f.codes.indexOf('X')] : null, mix = lowX(chk) ? null : m.mix;
    q.chk = chk; q.key = m.low ? null : first ? m.evs[m.codes.indexOf('X')] : m.evs[1]; q.top = m.mix.indexOf(Math.max(...m.mix)); const i = idx(m); if (i >= 0 && m.evs[i] != null) { const w = nearOf(m.evs, mix); if (!w.near.includes(i) && !often(mix, i)) { q.bad = w.top - m.evs[i]; q.kind = w.near.some(k => actSay(m.codes[k]) === '弃牌') ? '亏' : '少赢'; } }
    if (!first) { q.eq = river ? (m.ev + m.bet) / (pot + 2 * m.bet) : K.heroEq(id, h); if (river) q.blk = K.blocks(id, h); } return q; });
  const seen = o.rows.filter(q => q.m), names = [...new Set(seen.flatMap(q => q.m.codes.filter((c, i) => c !== 'F' && c !== '弃牌' && q.m.evs[i] != null).map(actSay)))], ord = ['过牌', '跟注', '加注', '全下'], at = t => (ord.indexOf(t) < 0 ? 0.5 : ord.indexOf(t)); o.cols = names.sort((a, b) => at(a) - at(b));
  o.rows.sort((a, b) => (a.m ? 0 : 1) - (b.m ? 0 : 1) || (a.key == null ? 1 : 0) - (b.key == null ? 1 : 0) || (a.key || 0) - (b.key || 0)); if (code != null) { const m = seen[0] && seen[0].m, i = m ? idx(m) : -1; o.pick = i >= 0 ? actSay(m.codes[i]) : null; }
  if (o.pick) { const mine = o.rows.find(q => q.me); o.kind = mine && mine.kind || (o.rows.some(q => q.kind === '亏') || !o.rows.some(q => q.kind) ? '亏' : '少赢'); o.per = new Map(); const has = K.cellHands(id);
    seen.forEach(q => { const c = G.cellOf(q.h), i = G.CELLS.indexOf(c); if (!o.per.has(i)) o.per.set(i, { n: new Set((has[c] || []).map(E.canon).concat(seen.filter(x => G.cellOf(x.h) === c).map(x => E.canon(x.h)))).size, bad: 0 }); if (q.kind === o.kind) o.per.get(i).bad++; }); }
  return o;
}
function grpName(id) {                                // 块标题：“类似的牌”，后面是哪一类、几手
  const nowT = GRP.kind === 'type' && GRP.end !== id && HERO && K.typeAt(id, HERO), away = GRP.kind === 'type' && GRP.end !== id, n = GRP.hands.length;
  return `类似的牌<span class="fh-n">${GRP.name} ${n} 手</span>${away ? mark(`按${G.STREET[kindOf(GRP.end)] || '后面'}归类`, `按${titleAt(GRP.end)}的牌面归类。${nowT ? `在${titleAt(id)}，${handText(HERO)} 是${G.sp(nowT)}，这 ${n} 手里 ${GRP.hands.filter(h => K.typeAt(id, h) === GRP.name).length} 手是${GRP.name}` : ''}`) : ''}`;
}
function grpHTML(id) {
  const o = GT; if (o.msg) return `<p>${mark(o.t, o.msg)}</p>`; const cntOf = k => o.rows.filter(q => q.kind === k).length, all = OPEN.grpAll, big = o.rows.length > GSHOW + 3, list = !big || all ? o.rows : o.rows.filter((q, i) => i < GSHOW || q.me), num = v => (v == null ? '—' : num1(v));
  const part = o.per && [...o.per].find(([, c]) => c.bad && c.bad < c.n), full = o.per && [...o.per.values()].some(c => c.bad && c.bad === c.n);
  const say = o.pick ? [o.kind, o.kind === '亏' ? '少赢' : '亏'].filter((k, i) => !i || cntOf(k)).map(k => ri([k, `${cntOf(k)} / ${o.rows.length} 手`, k === '少赢' ? `Hero 选${o.pick}，EV 最高的动作不是弃牌` : `Hero 选${o.pick}，应弃牌`])).join('') : '';
  const key = (full ? `<span class="g-key"><i class="g-b"></i>全${o.kind}</span>` : '') + (part ? `<span class="g-key g-wd" title="${part[1].bad}/${part[1].n}：这格 ${part[1].n} 手，这组里 ${part[1].bad} 手${o.kind}"><i class="g-b p"></i>${part[1].bad}/${part[1].n} 部分${o.kind}</span><span class="g-key g-nr"><i class="g-b d"></i>部分${o.kind}</span>` : '');
  const row = q => { const m = q.m, k = o.pick ? `<td${q.kind === o.kind ? ' class="bad"' : ''}>${q.bad != null ? `${q.kind} ${fmt(q.bad)}bb` : ''}</td>` : ''; if (!m) return `<tr data-h="${q.h}"${q.me ? ' class="me"' : ''}><td>${handText(q.h)}</td><td class="mut">不在范围</td>${o.cols.map(() => '<td></td>').join('')}${o.first ? '' : '<td></td>'}${o.river && !o.first ? '<td></td><td></td>' : ''}${k}</tr>`;
    const evAt = t => { const i = m.codes.findIndex((c, j) => m.evs[j] != null && actSay(c) === t); return i < 0 ? null : t === '跟注' && m.low ? null : m.evs[i]; }, nm = actSay(m.codes[q.top]);
    return `<tr data-h="${q.h}"${q.me ? ' class="me"' : ''}><td>${handText(q.h)}</td><td${lowX(q.chk) ? ` title="${lowWhy(q.chk, q.h.replace(/[shdc]/g, y => SUIT[y]))}"` : ''}>${lowX(q.chk) ? '低频线路' : `${nm} ${pct(m.mix[q.top])}`}</td>${o.cols.map(t => `<td class="num"${t === '跟注' && (m.low || m.never) ? ` title="${NOCALL}"` : ''}>${num(evAt(t))}</td>`).join('')}${o.first ? '' : `<td class="num">${q.eq == null ? '—' : p1(q.eq)}</td>`}${o.river && !o.first ? `<td class="num">${q.blk ? combo(q.blk.big) : '—'}</td><td class="num">${q.blk ? combo(q.blk.small) : '—'}</td>` : ''}${k}</tr>`; };
  return `${say ? `<p class="g-say">${say}${key}</p>` : ''}<table class="tbl grp"><thead><tr><th data-title>手牌</th><th>均衡</th>${o.cols.map(t => `<th class="num">${t} EV</th>`).join('')}${o.first ? '' : `<th class="num" title="对 ${posAt(id)} 下注范围">胜率</th>`}${o.river && !o.first ? `<th class="num" title="挡掉 ${posAt(id)} 下注范围里比这手大的组合">阻挡价值</th><th class="num" title="挡掉 ${posAt(id)} 下注范围里比这手小的组合">阻挡诈唬</th>` : ''}${o.pick ? `<th title="Hero 实战选的动作">实战${o.pick}</th>` : ''}</tr></thead><tbody>${list.map(row).join('')}</tbody></table>`
    + (big ? `<button type="button" class="lnk g-more" data-fold="grpAll">${all ? '收起' : `再列 ${o.rows.length - list.length} 手`}</button>` : '');
}

/* ---------- 翻前 ---------- */
const heroCell = () => (HERO ? G.CELLS.indexOf(G.cellOf(HERO)) : -1);
const PREHINT = '<span class="dim"><span class="ri"><i>高</i> 权重</span></span>';
function preReadout() {
  const r = $('.readout', el); if (!r) return;
  if (O.pre.hover == null) { r.innerHTML = PREHINT; return; }
  const hc = heroCell(), i = O.pre.hover, name = G.CELLS[i], n = nodeOf(cur), B = K.baseOf(G.posOf(n.p)), W = k => pct(G.weightAt(B[k], n.p[k], i));
  const kind = name.length === 2 ? '对子' : name[2] === 's' ? '同花' : '非同花';
  r.innerHTML = `<span class="ro-main">${i === hc ? '<span class="tag">Hero</span>' : ''}<span class="ro-card"><b>${name.slice(0, 2)}</b> ${kind}</span></span><span class="ro-why">${[['you', ME], ['opp', G.posOf(n.p)]].filter(([k]) => ['res', k].includes((C.viewOut(X.id) || {}).t)).map(([k, t]) => ri([`${t} 权重`, W(k)])).join('')}</span>`;
}
function preReport(id, only) {                         // only：接在 Hero 范围、对手范围口上，只画那一方
  const p = nodeOf(id).p, pos = G.posOf(p), B = K.baseOf(pos), moved = !G.rangeSame(p.you) || !G.rangeSame(p.opp), hc = heroCell();
  const P = E.preRep(K.of(id).wire), Y = P.you.rows, Z = P.opp.rows, max = Math.max(...Y.map(r => r.w), ...Z.map(r => r.w));
  const chart = (who, name) => `<div><div class="gcap"><i class="dot p-${who}"></i><span data-title>${name}</span><span>${cnt(P[who].n)} 组合</span></div>${mxHTML(i => { const v = G.weightAt(B[who], p[who], i); return { v, num: share(v), me: who === 'you' && i === hc, cls: who === 'you' ? grpCls(i) : '', chg: (p[who] || {})[G.CELLS[i]] != null }; }, { attr: ` data-who="${who}"` })}</div>`;
  const bar = (who, r) => `<span class="c2"><i class="p-${who}" style="--w:${(r.w / max).toFixed(3)}"></i><b>${cnt(r.w)}</b></span>`;
  const rows = CLASSES.map((n, i) => (Y[i].w + Z[i].w < 1 ? '' : `<div class="cl2"><span class="cn">${G.show(n)}</span>${bar('you', Y[i])}${bar('opp', Z[i])}</div>`)).join('');
  if (moved) tagR(mark('已调整', '翻前范围改过，和默认的假设不一样')); tagH(mark('翻前无打法', '翻前只有双方范围，没有这手牌的策略'));
  return [
    ['mx', `<div class="mx2${only === 'opp' ? ' p-opp-map' : ''}" data-nid="mx2">${only === 'opp' ? '' : chart('you', G.MINE + ' · Hero')}${only === 'you' ? '' : chart('opp', pos + ' · 对手')}</div>`],
    ['readout', '<div class="readout pre" data-nid="readout"></div>'],
    ['assume', foot(id, moved ? '<span class="cg-k" title="格子角上有小三角的：权重改过"><i></i>已调整</span>' : '')],
    ...(only ? [] : [['made', tab('made', '翻牌牌型分布', `<div class="cls2"><div class="cl2 hd"><span class="cn">牌型</span><span class="c2"><i class="dot p-you"></i>${ME} 组合</span><span class="c2"><i class="dot p-opp"></i>${pos} 组合</span></div>${rows}</div>`)]]),
  ];
}

/* ---------- 画 ---------- */
let SUM = null;                                       // 结论那半句（“弃牌”“跟注正确”…）：手牌那块收成一行时写在标题后面
const chev = t => `<button type="button" class="chev" data-act="blk" data-b1="${t}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
/* 收、开一块只改类名和小三角上的说明，标题行不重画：重画了，双击的第二下就落在换掉的那行上，最大化时双击还原会失灵 */
function shutBlocks() { [...el.children].forEach(w => { const x = !!OPEN['x' + w.dataset.b], b = $('.bh .chev', w), s = x ? '展开' : '收成一行'; w.classList.toggle('shut', x); if (b) { b.setAttribute('aria-expanded', !x); b.setAttribute('aria-label', s); b.title = s; } }); }
function focusKey() {
  const a = document.activeElement; if (!a || !el.contains(a)) return null;
  const d = a.dataset;
  const sec = a.closest('[data-g]'), at = sec ? `[data-g="${sec.dataset.g}"] ` : '';
  return d.act === 'blk' ? `[data-act="blk"][data-b1="${d.b1}"]` : d.lockgo ? '[data-lockgo]' : d.go ? `[data-go="${d.go}"]` : d.fold ? `[data-fold="${d.fold}"]` : d.q ? `[data-q="${d.q}"]` : d.st ? `${at}[data-st]` : d.act ? `${at}.ac[data-act="${d.act}"]` : d.cl ? `${at}[data-cl="${d.cl}"]` : null;
}
/* 报告是一段一段的：[名字, 内容]，分放在两块里（B2 里的放手牌那块）。内容没变的那段不碰 */
const B2 = ['bh2', 'head', 'flip', 'tbl', 'routes', 'vs', 'grp', 'row2', 'prev', 'sweep', 'ask'];      // 也是从上到下的先后
function put(all) {
  if (!el.firstElementChild || !Object.keys(HAVE).length) { el.innerHTML = '<section class="r-wrap" data-b="res" aria-label="结果"></section><section class="r-wrap" data-b="hand" aria-label="Hero 手牌"></section>'; HAVE = {}; }
  const next = {}; [...el.children].forEach((wrap, i) => putIn(wrap, all.filter(p => p[1] && B2.includes(p[0]) === !!i), next)); HAVE = next;
}
function putIn(wrap, parts, next) {
  const names = parts.map(p => p[0]);
  Object.keys(HAVE).forEach(k => { if (HAVE[k].n.parentNode === wrap && !names.includes(k)) HAVE[k].n.remove(); });
  let at = wrap.firstElementChild;
  parts.forEach(([k, h]) => {
    let q = HAVE[k];
    if (q && q.h === h) { at = q.n.nextElementSibling; next[k] = q; return; }
    const t = document.createElement('template'); t.innerHTML = h.trim(); const n = t.content.firstElementChild;
    if (q) { q.n.replaceWith(n); } else wrap.insertBefore(n, at);
    at = n.nextElementSibling; next[k] = { n, h };
  });
}
const TABS = ['ty', 'to', 'made'], TABS2 = ['prev', 'sweep'], ORDER = ['bh1', 'msg', 'you', 'opp', 'mx', 'readout', 'row', ...TABS, 'assume', ...B2];      // 从上到下。TABS：结果那块收着的几段，标题在 row 那一横排里；TABS2：手牌那块的，标题在 row2 里
/* 编号（#stg、#readout 这些）整页只能有一份：只给现在这个报告，别的报告只留 data-nid */
function markIds1() { const on = X.id === C.cur(); if (on !== (el.id === 'rbody')) { if (on) el.id = 'rbody'; else el.removeAttribute('id'); } el.querySelectorAll('[data-nid]').forEach(n => { if (on) n.id = n.dataset.nid; else n.removeAttribute('id'); }); }
function markIds() { const c = C.cur(); [...CTX.keys()].sort((a, b) => (a === c) - (b === c)).forEach(id => { use(id); markIds1(); }); if (c) use(c); }
function render() { C.reps().forEach(id => { if (use(id)) paint(); }); markIds(); C.sized(); }
function paint() {
  NEVER = false; noteArg = SUM = null; TG = { h: [], r: [] };
  const keep = focusKey(), id = C.viewId(X.id), ev = C.evals(), out = C.viewOut(X.id), from = out ? out.id + '.' + out.t : '';
  if (from !== curFrom) { if (C.pane.contains(el)) C.pane.scrollTop = 0; HAVE = {}; resetStg(); }       // 换了一步：从头看起（同一步里切下注大小不动）
  cur = id; curFrom = from;
  HERO = ev[X.id] && ev[X.id].hand ? (id && ev[id] && ev[id].hero) || C.hero() : null; GRP = GT = null;
  const top = () => ['bh1', `<div class="bh" data-port="res">${chev('res')}<b>结果</b><span class="nsub"${tip(C.stepSay(X.id))}>${out && nodeOf(out.id) && nodeOf(out.id).type !== 'lock' ? titleAt(out.id).replace('翻前范围', '翻前') : ''}</span>${tags('r')}</div>`], bh2 = () => ['bh2', `<div class="bh" data-port="hand">${HERO ? `${chev('hand')}<b>Hero 手牌</b><span>${handText(HERO)}</span>${SUM ? `<span class="nsub sum1">${SUM}</span>` : ''}${tags('h')}` : `<b>Hero 手牌</b><span class="tgs nc">${mark('未接', NOHAND)}</span>`}</div>`];      // 正在看哪一步：节点上那一行亮着，这里只写街名，整句在悬停里
  const show = ps => { fromSay(); put([top(), bh2(), ...ps].filter(p => HERO || p[0] === 'bh2' || !B2.includes(p[0])).sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))); shutBlocks(); };      // 没接手牌：手牌那块只剩一行。shut：收成只剩标题行
  if (!id || !nodeOf(id)) { if (out) tagR(mark('锁定未接线', '节点锁定没接在线上。插到街节点前面的红线上，这里才有策略')); show([['msg', out ? voidBox('无结果') : voidBox('结果口未接', '把某个节点的“结果”口接到这里')]]); return; }
  const kind = kindOf(id), e = ev[id], ok = e.st === 'ok' && K.of(id), part = out.t !== 'res';
  if (HERO && ok) { GRP = C.group(id); if (GRP) { GRP.cells = new Set(GRP.hands.map(h => G.CELLS.indexOf(G.cellOf(h)))); if (!part && kind !== 'pre') GT = grpData(kind, id); } }
  if (e.st === 'seen') { const q = nodeOf(id).p.seen; tagH(q.ex ? mark('编的例子') : mark('截图', '照截图读到的牌局')); }
  const parts = e.st === 'seen' ? window.SEEN.report(nodeOf(id).p.seen, rr) : !ok ? blocked(id, e) : kind === 'pre' ? preReport(id, part && out.t) : part ? partReport(kind, id, out) : streetReport(kind, id);
  if (ok && !part && kind !== 'pre') { parts.push(['sweep', sweepTab(id)]); if (kind === 'river') { const h2 = routesHTML(id); parts.push(['routes', h2 && fold('routes', '路线对比', h2)]); } }
  if (GT) parts.push(['grp', fold('grp', grpName(id), grpHTML(id))]);
  [['row', TABS], ['row2', TABS2]].forEach(([row, l]) => { const ts = l.map(k => (parts.find(p => p[0] === k) || [])[1]).filter(Boolean); if (ts.length) parts.push([row, tabRow(ts)]); });
  show(parts.map(p => (TABS.includes(p[0]) || TABS2.includes(p[0]) ? [p[0], p[1] && OPEN[p[0]] ? tabBody(p[1]) : ''] : p))); if (swHot != null) hotSweep(swHot);
  el.dataset.kind = kind;
  if (ok && kind === 'pre') { markCell(); preReadout(); }
  if (ok) paintStg();
  if (keep && !el.contains(document.activeElement)) { const k = $(keep, el); if (k) k.focus({ preventScroll: true }); }
}
function onCard() { if (C.reps().some(id => use(id) && cur && kindOf(cur) === 'river' && K.job(cur))) render(); }      // 河牌算出来了，或者后台算得更细的换上来了
function init(c) {
  C = c;
}
const keepOpen = id => C.keep('open', Object.assign(C.keep('open') || {}, { [id]: OPEN }));
function unmount(id) { if (X && X.id === id) X = null; CTX.delete(id); }      // 报告节点没了
function mount(id, box) {                             // 新的报告节点：box 是画在哪个元素里
  const old = CTX.get(id); if (old && old.el === box) return; if (X && X.id === id) X = null;
  CTX.set(id, ctxNew(id, box)); box.dataset.rep = id; const at = q => `[data-rep="${id}"] ${q}`;
  box.addEventListener('click', e => {
    use(id);
    const mc = e.target.closest('.stg .mc'); if (mc) { const q = secOf(mc), i = +mc.dataset.i; q.pin = q.pin === i ? null : i; q.cell = i; markPin(mc.closest('.stg').dataset.g); stgRead(mc.closest('.stg').dataset.g); C.sized(); return; }      // 点一格：读数固定在这一格，再点一下取消
    const bh = e.target.closest('.bh'); if (bh) { if ($('.chev', bh)) { const k = 'x' + bh.dataset.port; OPEN[k] = !OPEN[k]; keepOpen(id); render(); } return; }      // 这一块收成一行、再展开
    const b = e.target.closest('button'); if (!b) return;
    const kind = cur && kindOf(cur);
    if (b.dataset.st) { const [k, v] = b.dataset.st.split(':'); if (k === 'full') ST.full[kind] = v === '1'; render(); }
    else if (b.dataset.act && b.closest('.acs')) { const a = +b.dataset.act, q = secOf(b); q.act = q.act === a ? null : a; paintStg(); }
    else if (b.dataset.cl) { const k = +b.dataset.cl, q = secOf(b); q.cls = q.cls === k ? null : k; q.hot = null; paintStg(); }
    else if (b.dataset.fold) { const k = b.dataset.fold; OPEN[k] = !OPEN[k]; keepOpen(id); render(); }
    else if (b.dataset.go) C.go(b.dataset.go, id);
    else if (b.dataset.lockgo) C.lockFrom(+b.dataset.lockgo, id);
    else if (b.dataset.q === 'sweep') C.dropMenu(at('[data-q="sweep"]'), [{ text: swTip }], 'note');
    else if (b.dataset.q) C.dropMenu(at('[data-q="legend"]'), [{ text: legendNote() }], 'note');
  });
  box.addEventListener('mouseover', e => {
    use(id);
    const kind = cur && kindOf(cur); if (!kind) return;
    const sv = e.target.closest('.sweep [data-sv]'), v = sv ? sv.dataset.sv : null; if (v !== swHot && (v != null || swHot != null)) hotSweep(v);
    const sc = e.target.closest('.stg .mc'), sl = e.target.closest('.cl[data-k]'), i = sc ? +sc.dataset.i : null, k = sl ? +sl.dataset.k : null;
    const at = secOf(e.target); SECS.forEach(g => { const q = ST[g], c1 = q === at ? i : null, k1 = q === at ? k : null; if (q.cell !== c1) { q.cell = c1; stgRead(g); } if (q.hot !== k1) { q.hot = k1; paintStg(); } });
    const mc = e.target.closest('.mc'); if (mc && kind === 'pre') { O.pre.hover = +mc.dataset.i; markCell(); preReadout(); }
  });
  box.addEventListener('mouseout', e => {
    use(id);
    const kind = cur && kindOf(cur); if (!kind) return;
    const to = e.relatedTarget; if (swHot != null && !(to && el.contains(to))) hotSweep(null);
    if (!(to && el.contains(to)) && SECS.some(g => ST[g].cell != null || ST[g].hot != null)) { SECS.forEach(g => { ST[g].cell = ST[g].hot = null; }); paintStg(); }
    if (kind === 'pre') { if (e.target.closest('.mx2') && !(to && to.closest && to.closest('.mx2'))) { O.pre.hover = null; markCell(); preReadout(); } }
  });
}
function markCell() {                                 // 翻前两张范围图：指到一种牌，两张图上同一格一起亮
  el.querySelectorAll('.mc.pick').forEach(c => c.classList.remove('pick'));
  if (O.pre.hover != null) el.querySelectorAll(`.mc[data-i="${O.pre.hover}"]`).forEach(c => c.classList.add('pick'));
}

/* ---------- 顶栏“⋯”菜单里的两件事：和另一手牌比、关于这一版 ---------- */
function canCompare() { if (!use(C.cur()) || !HERO || (C.viewOut(X.id) || {}).t !== 'res') return false; const k = cur && kindOf(cur), r = cur && K.of(cur), v = C.step(X.id); if (v && v.at !== 'you2') return false; return (C.evals()[cur] || {}).st === 'ok' && (k === 'river' || !!(r && r.rep && r.rep.act)); }      // 翻前、他过牌的那一步没有可比的
function setCompare(h) { CMP = h === HERO ? null : h; }
const ABOUT = '<p><b>假设</b>：现金局单加注底池，单挑，有效筹码 100bb，不计抽水。双方按均衡打，实战对手的范围和频率可能不同。</p><p><b>求解</b>：翻牌、转牌用开源求解器 GTOpen（Apache-2.0，commit c71a561）预先解好，每个位置一次；河牌按当前设置在这个页面里现算，用的是自己写的求解器。GTOpen 的许可证在同一个文件夹的 LICENSE-GTOpen.txt。</p><p><b>下注尺度</b>（% 底池，均含全下）：<br>对手：翻牌 33、75；转牌 75、150；河牌 33、75、150<br>Hero：翻牌 33；转牌 75；河牌 33、75<br>加注：翻牌、转牌 3 倍；河牌加一个底池</p><p><b>精度</b>（可剥削度，% 底池）：翻牌、转牌 ≤0.3%；河牌 0.01%（小底池放宽）。河牌先出结果，再在后台提高精度，EV 可能小幅变化。</p><p><b>调整后</b>：翻牌、转牌的 Hero 策略不重新求解，河牌重新求解。</p>'.replace(/[♠♦]/g, '$&\uFE0E');
const compare = () => (CMP === HERO ? null : CMP), compareFor = id => { const r = K.of(id); return r && r.kind === 'river' && CMP && CMP !== HERO && !G.handCards(CMP).some(c => r.board.includes(c)) ? CMP : null; };      // 这个河牌节点要不要多算一手

/* 给画布那边用的几个公用小工具 */
window.REPORT = { mxHTML, paintCell, cellFill, share, actColor, init, mount, unmount, markIds, render, drawSweep, onCard, clsSay, expl, realBefore, chips, cardText, cardsText: handText, cnt, compare, compareFor, canCompare, setCompare, ABOUT, about: () => { if (use(C.cur())) return legendNote(); noteArg = null; return legendNote(); } };
})();
