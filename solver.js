// 河牌求解器，从 solver/river.rs 原样搬过来的 JavaScript 版，不依赖任何库。
// 算法：DCFR（正遗憾按 t^1.5/(t^1.5+1) 打折，负遗憾减半，平均打法按 (t/(t+1))^2 打折），双方交替更新。
// 每 25 轮算一次双方真正的最佳应对，得到可剥削度（占底池百分比），到目标就停。
// 收益口径：从河牌开始算，底池是死钱；赢家拿“底池 + 对方下注”，输家亏自己下注。双方收益加起来恒等于底池。
//
// 三处可用：Node（require）、浏览器主线程（window.RiverSolver）、Worker（直接把本文件当 Worker 脚本）。
(function solver(root) {
  'use strict';

  const RANKS = '23456789TJQKA', SUITS = 'cdhs';
  const now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();

  // ---------- 牌 ----------
  function parseCard(s) {
    const r = RANKS.indexOf(s[0]), u = SUITS.indexOf(s[1]);
    if (s.length !== 2 || r < 0 || u < 0) throw new Error('认不出这张牌：' + s);
    return r * 4 + u;
  }
  const cardStr = c => RANKS[c >> 2] + SUITS[c & 3];

  // 5 张牌的牌力，越大越强（数值和 Rust 版一样）
  const cnt = new Uint8Array(13), suitCnt = new Uint8Array(4);
  function eval5(c0, c1, c2, c3, c4) {
    cnt.fill(0); suitCnt.fill(0);
    cnt[c0 >> 2]++; cnt[c1 >> 2]++; cnt[c2 >> 2]++; cnt[c3 >> 2]++; cnt[c4 >> 2]++;
    suitCnt[c0 & 3]++; suitCnt[c1 & 3]++; suitCnt[c2 & 3]++; suitCnt[c3 & 3]++; suitCnt[c4 & 3]++;
    const flush = suitCnt[c0 & 3] === 5;
    // 先比张数、再比点数，从大到小拼成一个数
    let kinds = 0, mask = 0, k = 0, first = 0, second = 0;
    for (let m = 4; m >= 1; m--) for (let r = 12; r >= 0; r--) if (cnt[r] === m) {
      if (kinds === 0) first = m; else if (kinds === 1) second = m;
      kinds++; mask |= 1 << r; k = k * 16 + r;
    }
    let hi = -1;
    if (kinds === 5) {
      for (let h = 12; h >= 4; h--) if (mask === (31 << (h - 4))) { hi = h; break; }
      if (hi < 0 && mask === ((1 << 12) | 15)) hi = 3; // A2345
    }
    let cat;
    if (hi >= 0 && flush) { cat = 8; k = hi; }
    else if (first === 4) cat = 7;
    else if (first === 3 && second === 2) cat = 6;
    else if (flush) cat = 5;
    else if (hi >= 0) { cat = 4; k = hi; }
    else if (first === 3) cat = 3;
    else if (first === 2 && second === 2) cat = 2;
    else if (first === 2) cat = 1;
    else cat = 0;
    return cat * 1048576 + k;
  }
  const seven = new Uint8Array(7), five = new Uint8Array(5);
  function eval7(board, a, b) {
    for (let i = 0; i < 5; i++) seven[i] = board[i];
    seven[5] = a; seven[6] = b;
    let best = 0;
    for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) {
      let n = 0;
      for (let k = 0; k < 7; k++) if (k !== i && k !== j) five[n++] = seven[k];
      const v = eval5(five[0], five[1], five[2], five[3], five[4]);
      if (v > best) best = v;
    }
    return best;
  }

  // ---------- 下注树 ----------
  const ACT = 0, FOLD = 1, SHOW = 2;
  const join = (p, l) => p === '' ? l : p + '-' + l;
  const sizeLabel = f => String(Math.round(f * 100));

  function buildTree(c) {
    const nodes = [];
    const leaf = (kind, b0, b1, path, folder) => {
      nodes.push({ kind, player: -1, folder, b0, b1, path, labels: null, kids: null });
      return nodes.length - 1;
    };
    function go(player, b0, b1, nraise, checked, path) {
      const idx = leaf(ACT, b0, b1, path, -1);
      const mine = player === 0 ? b0 : b1, his = player === 0 ? b1 : b0;
      const toCall = his - mine, potNow = c.pot + b0 + b1, opp = 1 - player;
      const labels = [], kids = [];
      // 行动方把自己的下注加到 amt，轮到对方
      const betTo = (label, amt) => {
        labels.push(label);
        kids.push(go(opp, player === 0 ? amt : b0, player === 1 ? amt : b1, nraise + 1, false, join(path, label)));
      };
      if (toCall <= 1e-9) {
        labels.push('X');
        const p2 = join(path, 'X');
        if (checked || player === 1) kids.push(leaf(SHOW, b0, b1, p2, -1));
        else kids.push(go(opp, b0, b1, nraise, true, p2));
        const seen = [];
        for (const f of player === 0 ? c.oopBet : c.ipBet) {
          const amt = Math.min(f * potNow, c.stack);
          if (amt >= c.stack * 0.97 || seen.some(s => Math.abs(s - amt) < 1e-6)) continue;
          seen.push(amt); betTo('B' + sizeLabel(f), amt);
        }
        if (c.allin) betTo('A', c.stack);
      } else {
        labels.push('F'); kids.push(leaf(FOLD, b0, b1, join(path, 'F'), player));
        labels.push('C'); kids.push(leaf(SHOW, his, his, join(path, 'C'), -1));
        if (his < c.stack - 1e-9 && nraise < c.maxRaises) {
          const seen = [];
          for (const f of c.raise) {
            const amt = his + f * (potNow + toCall);
            if (amt >= c.stack * 0.97 || seen.some(s => Math.abs(s - amt) < 1e-6)) continue;
            seen.push(amt); betTo('R' + sizeLabel(f), amt);
          }
          if (c.allin) betTo('A', c.stack);
        }
      }
      const nd = nodes[idx];
      nd.player = player; nd.labels = labels; nd.kids = kids;
      return idx;
    }
    go(0, 0, 0, 0, false, '');
    return nodes;
  }

  // ---------- 范围 ----------
  // 每手牌用 “大牌编号*52+小牌编号” 当钥匙
  function handKey(h) {
    if (typeof h !== 'string' || h.length !== 4) throw new Error('认不出这手牌：' + h);
    const a = parseCard(h.slice(0, 2)), b = parseCard(h.slice(2, 4));
    return a > b ? a * 52 + b : b * 52 + a;
  }
  function readRange(range, board, who) {
    const ca = [], cb = [], w = [], index = new Map();
    for (const h of Object.keys(range || {})) {
      const wt = Number(range[h]);
      if (!Number.isFinite(wt)) throw new Error(who + ' 范围里 ' + h + ' 的权重不是数');
      if (wt <= 0) continue;
      const key = handKey(h), a = Math.floor(key / 52), b = key % 52;
      if (a === b || board.includes(a) || board.includes(b) || index.has(key)) continue;
      index.set(key, w.length); ca.push(a); cb.push(b); w.push(wt);
    }
    if (!w.length) throw new Error(who + ' 的范围是空的（或全和公共牌冲突）');
    const n = w.length, st = new Int32Array(n);
    for (let i = 0; i < n; i++) st[i] = eval7(board, ca[i], cb[i]);
    const ord = Array.from({ length: n }, (_, i) => i).sort((x, y) => st[x] - st[y]);
    return {
      n, index, w: Float64Array.from(w), a: Uint8Array.from(ca), b: Uint8Array.from(cb), st,
      // 下面四个按牌力从小到大排好，摊牌结算时顺着扫
      ord: Int32Array.from(ord), ordA: Uint8Array.from(ord, i => ca[i]), ordB: Uint8Array.from(ord, i => cb[i]), ordSt: Int32Array.from(ord, i => st[i]),
      same: null, // 对手范围里同一手牌的位置，没有就是 -1
    };
  }

  const numList = (x, name, dflt) => {
    const v = x === undefined ? dflt : x;
    if (!Array.isArray(v) || v.some(f => !(Number.isFinite(f) && f > 0))) throw new Error(name + ' 要是一串正数');
    return v;
  };

  // ---------- 求解 ----------
  class Job {
    constructor(cfg) {
      const board = (cfg.board || []).map(parseCard);
      if (board.length !== 5 || new Set(board).size !== 5) throw new Error('公共牌要正好 5 张且不重复');
      if (!(cfg.pot > 0) || !(cfg.stack > 0)) throw new Error('底池和筹码要是正数');
      this.board = board;
      this.pot = cfg.pot; this.stack = cfg.stack;
      this.maxIters = cfg.iters === undefined ? 3000 : cfg.iters;
      this.target = cfg.target === undefined ? 0.1 : cfg.target;
      if (!(this.maxIters >= 1)) throw new Error('iters 至少是 1');
      this.nodes = buildTree({
        pot: cfg.pot, stack: cfg.stack,
        oopBet: numList(cfg.oopBet, 'oopBet', []), ipBet: numList(cfg.ipBet, 'ipBet', []), raise: numList(cfg.raise, 'raise', []),
        allin: cfg.allin === undefined ? true : !!cfg.allin, maxRaises: cfg.maxRaises === undefined ? 3 : cfg.maxRaises,
      });
      const r0 = readRange(cfg.oop, board, 'oop'), r1 = readRange(cfg.ip, board, 'ip');
      const same = (x, y) => { const s = new Int32Array(x.n).fill(-1); for (const [k, i] of x.index) if (y.index.has(k)) s[i] = y.index.get(k); return s; };
      r0.same = same(r0, r1); r1.same = same(r1, r0);
      this.R = [r0, r1];
      this.card = new Float64Array(52);
      const big = Math.max(r0.n, r1.n);
      this.win = new Float64Array(big); this.lose = new Float64Array(big); this.sum = new Float64Array(big);
      // 每个行动节点要用的数组全部先开好，迭代时不再开新的
      for (const nd of this.nodes) {
        if (nd.kind !== ACT) continue;
        const na = nd.kids.length, nh = this.R[nd.player].n, no = this.R[1 - nd.player].n;
        nd.regret = new Float64Array(na * nh);
        nd.ssum = new Float64Array(na * nh);
        nd.strat = new Float64Array(na * nh);
        nd.reach = new Float64Array(nh);              // 往下一层传的到达量
        nd.vals = nd.kids.map(() => new Float64Array(nh)); // 行动方：每个动作的收益
        nd.oval = nd.kids.map(() => new Float64Array(no)); // 另一方：每个动作下的收益
        nd.fixed = null; nd.fixP = null;              // 被钉死的手牌和比例
      }
      this.readFix(cfg.fix);
      this.out = [new Float64Array(r0.n), new Float64Array(r1.n)];
      this.compat(0, r1.w, this.out[0]);
      this.mass = 0;
      for (let i = 0; i < r0.n; i++) this.mass += r0.w[i] * this.out[0][i];
      if (!(this.mass > 1e-12)) throw new Error('双方范围互相撞牌，没有能同时出现的两手牌');
      this.iters = 0; this.expl = null; this.done = false; this.ms = 0; this.curve = []; this.res = null;
    }

    readFix(fix) {
      for (const f of fix || []) {
        const nd = this.nodes.find(x => x.kind === ACT && x.path === f.path);
        if (!nd) throw new Error('fix 里的节点不存在：' + f.path);
        const r = this.R[nd.player], na = nd.kids.length, nh = r.n;
        if (!nd.fixed) { nd.fixed = new Uint8Array(nh); nd.fixP = new Float64Array(na * nh); }
        for (const h of Object.keys(f.hands || {})) {
          const p = f.hands[h];
          let s = 0;
          if (p && p.length === na) for (let a = 0; a < na; a++) s = p[a] >= 0 ? s + p[a] : NaN;
          if (!(Math.abs(s - 1) < 0.01)) throw new Error('fix 里 ' + (f.path || '根节点') + ' 的 ' + h + ' 要给 ' + na + ' 个非负比例，加起来是 1');
          const i = r.index.get(handKey(h));
          if (i === undefined) continue; // 不在范围里（或撞公共牌）的手牌不用管
          nd.fixed[i] = 1;
          for (let a = 0; a < na; a++) nd.fixP[a * nh + i] = p[a] / s;
        }
      }
    }

    // 对手和我不撞牌的总到达量
    compat(p, opp, out) {
      const q = this.R[1 - p], me = this.R[p], card = this.card, qa = q.a, qb = q.b, nq = q.n;
      card.fill(0);
      let tot = 0;
      for (let j = 0; j < nq; j++) { const r = opp[j]; tot += r; card[qa[j]] += r; card[qb[j]] += r; }
      const a = me.a, b = me.b, same = me.same, n = me.n;
      for (let i = 0; i < n; i++) {
        let v = tot - card[a[i]] - card[b[i]];
        const j = same[i];
        if (j >= 0) v += opp[j];
        out[i] = v;
      }
    }

    // 摊牌：按牌力从小到大扫一遍得“赢”的量，从大到小扫一遍得“输”的量，都扣掉撞牌；剩下的是平
    showdown(p, opp, bet, out) {
      const q = this.R[1 - p], me = this.R[p], card = this.card, win = this.win, lose = this.lose;
      const n = me.n, nq = q.n, po = me.ord, pa = me.ordA, pb = me.ordB, ps = me.ordSt, qo = q.ord, qa = q.ordA, qb = q.ordB, qs = q.ordSt;
      card.fill(0);
      let tot = 0, j = 0;
      for (let k = 0; k < n; k++) {
        const s = ps[k];
        while (j < nq && qs[j] < s) { const r = opp[qo[j]]; tot += r; card[qa[j]] += r; card[qb[j]] += r; j++; }
        win[k] = tot - card[pa[k]] - card[pb[k]];
      }
      card.fill(0);
      tot = 0; j = nq - 1;
      for (let k = n - 1; k >= 0; k--) {
        const s = ps[k];
        while (j >= 0 && qs[j] > s) { const r = opp[qo[j]]; tot += r; card[qa[j]] += r; card[qb[j]] += r; j--; }
        lose[k] = tot - card[pa[k]] - card[pb[k]];
      }
      this.compat(p, opp, out);
      const pot = this.pot, up = pot + bet;
      for (let k = 0; k < n; k++) {
        const i = po[k], w = win[k], l = lose[k];
        out[i] = w * up - l * bet + (out[i] - w - l) * pot * 0.5;
      }
    }

    terminal(nd, p, opp, out) {
      if (nd.kind === SHOW) { this.showdown(p, opp, nd.b0, out); return; }
      this.compat(p, opp, out);
      const pay = p === nd.folder ? -(p === 0 ? nd.b0 : nd.b1) : this.pot + (nd.folder === 0 ? nd.b0 : nd.b1);
      for (let i = 0, n = this.R[p].n; i < n; i++) out[i] *= pay;
    }

    // 把一张“动作 × 手牌”的表按手牌归一成比例写进 nd.strat（只认正数；全是 0 就平均分），再盖上被钉死的手牌
    normalize(nd, src) {
      const na = nd.kids.length, nh = nd.reach.length, st = nd.strat, sum = this.sum;
      sum.fill(0);
      for (let a = 0, k = 0; a < na; a++) for (let h = 0; h < nh; h++, k++) {
        const x = src[k], y = x > 0 ? x : 0;
        st[k] = y; sum[h] += y;
      }
      const even = 1 / na;
      for (let a = 0, k = 0; a < na; a++) for (let h = 0; h < nh; h++, k++) {
        const s = sum[h];
        st[k] = s > 0 ? st[k] / s : even;
      }
      if (nd.fixed) for (let h = 0; h < nh; h++) if (nd.fixed[h]) for (let a = 0; a < na; a++) st[a * nh + h] = nd.fixP[a * nh + h];
    }

    // 一轮迭代，更新玩家 p；结果（p 每手牌的收益）写进 out
    cfr(n, p, own, opp, pos, gam, out) {
      const nd = this.nodes[n];
      if (nd.kind !== ACT) { this.terminal(nd, p, opp, out); return; }
      const kids = nd.kids, na = kids.length, nh = nd.reach.length, st = nd.strat, reach = nd.reach;
      out.fill(0);
      if (nd.player === p) {
        const reg = nd.regret, ss = nd.ssum, len = reg.length;
        for (let k = 0; k < len; k++) { const x = reg[k]; reg[k] = x > 0 ? x * pos : x * 0.5; }
        for (let k = 0; k < len; k++) ss[k] *= gam;
        this.normalize(nd, reg);
        for (let a = 0; a < na; a++) {
          const o = a * nh, cv = nd.vals[a];
          for (let h = 0; h < nh; h++) reach[h] = own[h] * st[o + h];
          this.cfr(kids[a], p, reach, opp, pos, gam, cv);
          for (let h = 0; h < nh; h++) out[h] += st[o + h] * cv[h];
        }
        for (let a = 0; a < na; a++) {
          const o = a * nh, cv = nd.vals[a];
          for (let h = 0; h < nh; h++) { reg[o + h] += cv[h] - out[h]; ss[o + h] += own[h] * st[o + h]; }
        }
        // 被钉死的手牌不参加遗憾更新
        if (nd.fixed) for (let h = 0; h < nh; h++) if (nd.fixed[h]) for (let a = 0; a < na; a++) reg[a * nh + h] = 0;
      } else {
        this.normalize(nd, nd.regret);
        const no = out.length;
        for (let a = 0; a < na; a++) {
          const o = a * nh, cv = nd.oval[a];
          for (let h = 0; h < nh; h++) reach[h] = opp[h] * st[o + h];
          this.cfr(kids[a], p, own, reach, pos, gam, cv);
          for (let h = 0; h < no; h++) out[h] += cv[h];
        }
      }
    }

    // 按平均打法算玩家 p 每手牌的收益；br 为真时 p 改打最佳应对（被钉死的手牌不能改）
    // 调之前要先 averageAll()，把每个节点的平均打法写进 nd.strat
    evalNode(n, p, opp, br, out) {
      const nd = this.nodes[n];
      if (nd.kind !== ACT) { this.terminal(nd, p, opp, out); return; }
      const kids = nd.kids, na = kids.length, nh = nd.reach.length, st = nd.strat;
      if (nd.player === p) {
        const fx = nd.fixed;
        for (let a = 0; a < na; a++) this.evalNode(kids[a], p, opp, br, nd.vals[a]);
        out.fill(br ? -Infinity : 0);
        for (let a = 0; a < na; a++) {
          const o = a * nh, cv = nd.vals[a];
          if (br) { for (let h = 0; h < nh; h++) if (cv[h] > out[h]) out[h] = cv[h]; }
          else for (let h = 0; h < nh; h++) out[h] += st[o + h] * cv[h];
        }
        if (br && fx) for (let h = 0; h < nh; h++) if (fx[h]) {
          let v = 0;
          for (let a = 0; a < na; a++) v += st[a * nh + h] * nd.vals[a][h];
          out[h] = v;
        }
      } else {
        const reach = nd.reach, no = out.length;
        out.fill(0);
        for (let a = 0; a < na; a++) {
          const o = a * nh, cv = nd.oval[a];
          for (let h = 0; h < nh; h++) reach[h] = opp[h] * st[o + h];
          this.evalNode(kids[a], p, reach, br, cv);
          for (let h = 0; h < no; h++) out[h] += cv[h];
        }
      }
    }
    averageAll() { for (const nd of this.nodes) if (nd.kind === ACT) this.normalize(nd, nd.ssum); }
    value(p, br) {
      const w = this.R[p].w, out = this.out[p];
      this.evalNode(0, p, this.R[1 - p].w, br, out);
      let s = 0;
      for (let i = 0; i < w.length; i++) s += w[i] * out[i];
      return s / this.mass;
    }
    exploitability() {
      this.averageAll();
      return (this.value(0, true) + this.value(1, true) - this.pot) / 2 / this.pot * 100;
    }

    iterate() {
      // tt 的 1.5 次方写成 sqrt(tt^3)：JS 引擎自带的 pow 最后一位常有误差，这样写舍入最准，和 Rust 版对得最齐
      const t = this.iters + 1, tt = t - 1, x = Math.sqrt(tt * tt * tt), g = tt / (tt + 1);
      for (let p = 0; p < 2; p++) this.cfr(0, p, this.R[p].w, this.R[1 - p].w, x / (x + 1), g * g, this.out[p]);
      this.iters = t;
      if (t % 25 === 0 || t >= this.maxIters) {
        this.expl = this.exploitability();
        this.curve.push([t, this.expl]);
        if (this.expl <= this.target || t >= this.maxIters) this.done = true;
      }
    }

    step(ms) {
      const t0 = now();
      let used = 0;
      while (!this.done) { this.iterate(); used = now() - t0; if (used >= ms) break; }
      this.ms += used;
      return { done: this.done, iters: this.iters, expl: this.expl };
    }

    result() {
      if (!this.done) throw new Error('还没算完，不能取结果');
      if (this.res) return this.res;
      const { nodes, R, pot } = this, NN = nodes.length;
      this.averageAll();
      const v0 = this.value(0, false), v1 = this.value(1, false);
      const gain = [(this.value(0, true) - v0) / pot * 100, (this.value(1, true) - v1) / pot * 100];
      // 双方的到达量从上往下乘一遍（孩子的编号总比父节点大）
      const reach = new Array(NN);
      reach[0] = [R[0].w, R[1].w];
      for (let n = 0; n < NN; n++) {
        const nd = nodes[n];
        if (nd.kind !== ACT) continue;
        const p = nd.player, nh = R[p].n;
        nd.kids.forEach((c, a) => {
          const x = new Float64Array(nh);
          for (let h = 0; h < nh; h++) x[h] = reach[n][p][h] * nd.strat[a * nh + h];
          reach[c] = p === 0 ? [x, reach[n][1]] : [reach[n][0], x];
        });
      }
      // 每方从根走一遍，路过的每个节点上每个动作的收益就都在 nd.vals 里了
      this.value(0, false); const list = [];
      const collect = p => nodes.forEach((nd, n) => {
        if (nd.kind !== ACT || nd.player !== p) return;
        const nh = R[p].n, na = nd.kids.length, mass = new Float64Array(nh);
        this.compat(p, reach[n][1 - p], mass);
        list.push([n, {
          path: nd.path, player: p, bets: [nd.b0, nd.b1], actions: nd.labels.slice(),
          reach0: Array.from(reach[n][0]), reach1: Array.from(reach[n][1]),
          strategy: Array.from({ length: na }, (_, a) => Array.from(nd.strat.subarray(a * nh, a * nh + nh))),
          ev: nd.vals.map(v => Array.from(v, (x, h) => mass[h] > 1e-12 ? x / mass[h] : null)), // 对手到不了这里时没有 EV
        }]);
      });
      collect(0); this.value(1, false); collect(1);
      list.sort((x, y) => x[0] - y[0]);
      const names = r => Array.from(r.a, (a, i) => cardStr(a) + cardStr(r.b[i]));
      this.res = {
        pot, stack: this.stack, board: this.board.map(cardStr), iters: this.iters, seconds: this.ms / 1000,
        exploitability_pct: this.expl, oop_ev: v0, curve: this.curve, lock: null,
        br_gain_pct: gain, // 每一方改打最佳应对还能多拿多少（占底池百分比），[oop, ip]，两者平均就是可剥削度
        hands0: names(R[0]), weights0: Array.from(R[0].w), strength0: Array.from(R[0].st),
        hands1: names(R[1]), weights1: Array.from(R[1].w), strength1: Array.from(R[1].st),
        nodes: list.map(x => x[1]),
      };
      return this.res;
    }
  }

  const RiverSolver = {
    start: cfg => new Job(cfg),
    solve(cfg) { const j = new Job(cfg); j.step(Infinity); return j.result(); },
    source: () => '(' + solver + ')(self)',        // 本文件的源码：页面拿它直接开 Worker，双击打开文件（file://，读不到别的文件）时也能用
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = RiverSolver;
  else root.RiverSolver = RiverSolver;

  // ---------- Worker ----------
  // 收 { id, cfg } 开始算，收 { id, cancel: true } 停；每算一小段就让出一次，这样停的消息进得来
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    const jobs = new Map();
    root.addEventListener('message', e => {
      const m = e.data || {};
      if (m.cancel) { jobs.delete(m.id); return; }
      if (!m.cfg) return;
      let job, last = now();
      const fail = err => { if (jobs.get(m.id) === job) jobs.delete(m.id); root.postMessage({ id: m.id, error: String(err && err.message || err) }); };
      jobs.delete(m.id); // 同一个 id 又来了新的：不管新的对不对，旧的先作废
      try { job = new Job(m.cfg); } catch (err) { fail(err); return; }
      jobs.set(m.id, job);
      const loop = () => {
        if (jobs.get(m.id) !== job) return; // 已经叫停，或同一个 id 又来了新的
        try {
          const s = job.step(30);
          if (s.done) { const result = job.result(); jobs.delete(m.id); root.postMessage({ id: m.id, result }); return; }
          if (now() - last >= 150) { last = now(); root.postMessage({ id: m.id, progress: { iters: s.iters, expl: s.expl } }); }
          setTimeout(loop, 0);
        } catch (err) { fail(err); }
      };
      setTimeout(loop, 0);
    });
  }
})(typeof self !== 'undefined' ? self : globalThis);
