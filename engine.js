// 小將棋搜尋引擎，支援 3×4 與 4×4 棋盤（寬 W 為 3 或 4，縱深固定 4）。
// 整個引擎包在 makeEngine() 裡，方便用 toString() 丟進 Web Worker，也能在 node 裡測試。
//
// 棋盤：index = row*W + col，row 0 在後手那一側。
// 玩家 0（先手）往 row 變小的方向走；玩家 1（後手）往 row 變大的方向走。
// 棋子：1 王、2 斜、3 直、4 兵、5 金（兵升變）。玩家 1 的棋子以負數表示。
// 持駒：hand[player*6 + type]，type 為 2、3、4，每種最多 15 個。
function makeEngine() {
  'use strict';
  var MATE = 30000, MATE_T = 29000, INF = 32000, MAXPLY = 128;
  var EXACT = 1, LOWER = 2, UPPER = 3;
  var ABORT = { abort: true };
  var H = 4, DROP = 16;      // 打入的 from = DROP + type

  var board = new Int8Array(16), hand = new Int8Array(12), side = 0;
  var W = 3, N = 12;

  var DIRS = [
    null,
    [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]],
    [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    [[-1, 0], [1, 0], [0, -1], [0, 1]],
    [[-1, 0]],
    [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1]]
  ];
  // TGW[W][player][type][sq] = 可到達的格子
  var TGW = {}, TG = null;
  (function () {
    for (var w = 3; w <= 4; w++) {
      var tg = [[], []];
      for (var p = 0; p < 2; p++) {
        for (var t = 1; t <= 5; t++) {
          tg[p][t] = [];
          for (var sq = 0; sq < w * H; sq++) {
            var r = (sq / w) | 0, c = sq % w, list = [];
            for (var i = 0; i < DIRS[t].length; i++) {
              var rr = r + (p ? -DIRS[t][i][0] : DIRS[t][i][0]), cc = c + DIRS[t][i][1];
              if (rr >= 0 && rr < H && cc >= 0 && cc < w) list.push(rr * w + cc);
            }
            tg[p][t][sq] = list;
          }
        }
      }
      TGW[w] = tg;
    }
    TG = TGW[3];
  })();

  function farRank(p, sq) { return p ? sq >= N - W : sq < W; }

  function attacked(sq, by) {
    for (var s = 0; s < N; s++) {
      var v = board[s];
      if (by ? v < 0 : v > 0) {
        var L = TG[by][v < 0 ? -v : v][s];
        for (var i = 0; i < L.length; i++) if (L[i] === sq) return true;
      }
    }
    return false;
  }

  // 走法編碼：(from << 5) | to
  function gen(p, capsOnly) {
    var caps = [], quiet = [], s, to, i;
    for (s = 0; s < N; s++) {
      var v = board[s];
      if (p ? v < 0 : v > 0) {
        var L = TG[p][v < 0 ? -v : v][s];
        for (i = 0; i < L.length; i++) {
          to = L[i];
          var w = board[to];
          if (w === 0) { if (!capsOnly) quiet.push((s << 5) | to); }
          else if (p ? w > 0 : w < 0) {
            if (w === 1 || w === -1) caps.unshift((s << 5) | to);
            else caps.push((s << 5) | to);
          }
        }
      }
    }
    if (!capsOnly) {
      for (var t = 2; t <= 4; t++) {
        if (hand[p * 6 + t] > 0) {
          for (to = 0; to < N; to++) if (board[to] === 0) quiet.push(((DROP + t) << 5) | to);
        }
      }
    }
    return capsOnly ? caps : caps.concat(quiet);
  }

  function make(m, p) {
    var from = m >> 5, to = m & 31, t;
    if (from >= DROP) {
      t = from - DROP;
      hand[p * 6 + t]--;
      board[to] = p ? -t : t;
      return 8;
    }
    var v = board[from], cap = board[to], promo = 0;
    t = v < 0 ? -v : v;
    board[from] = 0;
    if (t === 4 && farRank(p, to)) { t = 5; promo = 1; }
    board[to] = p ? -t : t;
    if (cap) {
      var ct = cap < 0 ? -cap : cap;
      if (ct === 5) ct = 4;
      if (ct !== 1) hand[p * 6 + ct]++;
    }
    return (cap + 8) | (promo << 5);
  }

  function unmake(m, p, u) {
    var from = m >> 5, to = m & 31;
    if (from >= DROP) { hand[p * 6 + from - DROP]++; board[to] = 0; return; }
    var cap = (u & 31) - 8, v = board[to];
    if (u >> 5) v = p ? -4 : 4;
    board[from] = v;
    board[to] = cap;
    if (cap) {
      var ct = cap < 0 ? -cap : cap;
      if (ct === 5) ct = 4;
      if (ct !== 1) hand[p * 6 + ct]--;
    }
  }

  // 走完 m 之後，p 是否立刻獲勝：吃掉王，或王進入對方底線且不會被吃。
  function winAfter(m, p, u) {
    if ((m >> 5) >= DROP) return false;
    var cap = (u & 31) - 8;
    if (cap === 1 || cap === -1) return true;
    var to = m & 31, v = board[to];
    if ((v === 1 || v === -1) && farRank(p, to) && !attacked(to, 1 - p)) return true;
    return false;
  }

  var BV = [0, 0, 30, 35, 10, 45], HV = [0, 0, 33, 38, 12, 0];
  function evaluate(p) {
    var sc = 0;
    for (var s = 0; s < N; s++) {
      var v = board[s];
      if (v > 0) sc += v === 1 ? (3 - ((s / W) | 0)) * 4 : BV[v];
      else if (v < 0) sc -= v === -1 ? ((s / W) | 0) * 4 : BV[-v];
    }
    for (var t = 2; t <= 4; t++) sc += HV[t] * (hand[t] - hand[6 + t]);
    return p ? -sc : sc;
  }

  // 局面的精確編碼（三個 32 位元整數），不會碰撞。
  var k0 = 0, k1 = 0, k2 = 0;
  function key() {
    var a = 0, b = 0, i;
    for (i = 0; i < 8; i++) a |= (board[i] + 5) << (i * 4);
    for (i = 0; i < 8; i++) b |= (board[8 + i] + 5) << (i * 4);
    k0 = a; k1 = b;
    k2 = hand[2] | (hand[3] << 4) | (hand[4] << 8) | (hand[8] << 12) | (hand[9] << 16) | (hand[10] << 20) | (side << 24);
  }

  var TT_BITS = 21, TT_SIZE = 1 << TT_BITS;
  var tt0 = null, tt1, tt2, ttV, ttD, ttF, ttM;
  function allocTT() {
    if (tt0) return;
    tt0 = new Int32Array(TT_SIZE); tt1 = new Int32Array(TT_SIZE); tt2 = new Int32Array(TT_SIZE);
    ttV = new Int16Array(TT_SIZE); ttD = new Int8Array(TT_SIZE);
    ttF = new Int8Array(TT_SIZE); ttM = new Int16Array(TT_SIZE);
  }
  function ttIndex(a, b, c) {
    var h = Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA6B) ^ Math.imul(c, 0xC2B2AE35);
    h ^= h >>> 15;
    return Math.imul(h, 0x2C1B3C6D) >>> (32 - TT_BITS);
  }

  var nodes = 0, deadline = 0;
  var p0 = new Int32Array(MAXPLY + 8), p1 = new Int32Array(MAXPLY + 8), p2 = new Int32Array(MAXPLY + 8);

  function quiesce(alpha, beta, ply) {
    if ((++nodes & 4095) === 0 && Date.now() > deadline) throw ABORT;
    var p = side, stand = evaluate(p);
    if (ply >= MAXPLY - 1) return stand;
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var moves = gen(p, true), best = stand;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], u = make(m, p);
      if (winAfter(m, p, u)) { unmake(m, p, u); return MATE - (ply + 1); }
      side = 1 - p;
      var sc = -quiesce(-beta, -alpha, ply + 1);
      side = p;
      unmake(m, p, u);
      if (sc > best) { best = sc; if (sc > alpha) { alpha = sc; if (sc >= beta) break; } }
    }
    return best;
  }

  function search(depth, alpha, beta, ply) {
    if ((++nodes & 4095) === 0 && Date.now() > deadline) throw ABORT;
    key();
    var a = k0, b = k1, c = k2, i;
    // 搜尋路徑上的重複局面視為和棋
    for (i = ply - 2; i >= 0; i -= 2) if (p0[i] === a && p1[i] === b && p2[i] === c) return 0;
    p0[ply] = a; p1[ply] = b; p2[ply] = c;
    if (depth <= 0 || ply >= MAXPLY - 1) return quiesce(alpha, beta, ply);

    var idx = ttIndex(a, b, c), ttMove = 0;
    if (tt0[idx] === a && tt1[idx] === b && tt2[idx] === c) {
      ttMove = ttM[idx];
      var s = ttV[idx], decided = s > MATE_T || s < -MATE_T;
      if (ttD[idx] >= depth || decided) {
        if (s > MATE_T) s -= ply; else if (s < -MATE_T) s += ply;
        var f = ttF[idx];
        if (f === EXACT) return s;
        if (f === LOWER && s >= beta) return s;
        if (f === UPPER && s <= alpha) return s;
      }
    }

    var p = side, moves = gen(p, false);
    if (ttMove) {
      for (i = 1; i < moves.length; i++) {
        if (moves[i] === ttMove) { moves[i] = moves[0]; moves[0] = ttMove; break; }
      }
    }
    var best = -INF, bestMove = 0, a0 = alpha;
    if (moves.length === 0) best = -(MATE - ply);
    for (i = 0; i < moves.length; i++) {
      var m = moves[i], u = make(m, p), sc;
      if (winAfter(m, p, u)) sc = MATE - (ply + 1);
      else {
        side = 1 - p;
        sc = -search(depth - 1, -beta, -alpha, ply + 1);
        side = p;
      }
      unmake(m, p, u);
      if (sc > best) {
        best = sc; bestMove = m;
        if (sc > alpha) { alpha = sc; if (sc >= beta) break; }
      }
    }
    var sv = best;
    if (sv > MATE_T) sv += ply; else if (sv < -MATE_T) sv -= ply;
    tt0[idx] = a; tt1[idx] = b; tt2[idx] = c; ttV[idx] = sv; ttD[idx] = depth; ttM[idx] = bestMove;
    ttF[idx] = best <= a0 ? UPPER : (best >= beta ? LOWER : EXACT);
    return best;
  }

  // 必須在 make 之前呼叫
  function describe(m, p) {
    var from = m >> 5, to = m & 31;
    if (from >= DROP) return { m: m, drop: true, t: from - DROP, from: -1, to: to, cap: 0, promo: false };
    var t = Math.abs(board[from]);
    return {
      m: m, drop: false, t: t, from: from, to: to, cap: Math.abs(board[to]),
      promo: t === 4 && farRank(p, to)
    };
  }

  var rootMoves = null, totalNodes = 0;

  function load(pos) {
    W = pos.w === 4 ? 4 : 3; N = W * H; TG = TGW[W];
    for (var i = 0; i < 16; i++) board[i] = i < N ? pos.board[i] : 0;
    for (i = 0; i < 12; i++) hand[i] = pos.hand[i];
    side = pos.side;
  }
  function setPosition(pos) { load(pos); rootMoves = null; totalNodes = 0; }
  function getPosition() {
    return {
      w: W, board: Array.prototype.slice.call(board, 0, N),
      hand: Array.prototype.slice.call(hand), side: side
    };
  }

  function legalMoves() {
    var p = side;
    return gen(p, false).map(function (m) { return describe(m, p); });
  }
  function apply(m) {
    var p = side, u = make(m, p), win = winAfter(m, p, u);
    side = 1 - p;
    return { win: win };
  }

  // 走完根節點走法後，沿著置換表取出後續主要變化
  function pvAfter(rm, p, saved) {
    var line = [], seen = {}, u = make(rm.m, p);
    if (!winAfter(rm.m, p, u)) {
      side = 1 - p;
      for (var n = 0; n < 40; n++) {
        key();
        var k = k0 + ',' + k1 + ',' + k2;
        if (seen[k]) break;
        seen[k] = 1;
        var idx = ttIndex(k0, k1, k2);
        if (tt0[idx] !== k0 || tt1[idx] !== k1 || tt2[idx] !== k2 || !ttM[idx]) break;
        var m = ttM[idx], cp = side;
        if (gen(cp, false).indexOf(m) < 0) break;
        line.push(describe(m, cp));
        var uu = make(m, cp);
        if (winAfter(m, cp, uu)) break;
        side = 1 - cp;
      }
    }
    load(saved);
    return line;
  }

  // 對目前局面做一層固定深度的搜尋；超時回傳 null（局面保持不變）。
  // 每個根節點走法都用完整視窗搜尋，所以每一手都有確切分數。
  function iterate(depth, dl) {
    allocTT();
    deadline = dl; nodes = 0;
    var saved = getPosition(), p = side, i;
    key(); p0[0] = k0; p1[0] = k1; p2[0] = k2;
    if (!rootMoves) {
      rootMoves = gen(p, false).map(function (m) { return { m: m, d: describe(m, p), score: 0, ns: 0 }; });
    }
    try {
      for (i = 0; i < rootMoves.length; i++) {
        var rm = rootMoves[i], u = make(rm.m, p), sc;
        if (winAfter(rm.m, p, u)) sc = MATE - 1;
        else {
          side = 1 - p;
          sc = -search(depth - 1, -INF, INF, 1);
          side = p;
        }
        unmake(rm.m, p, u);
        rm.ns = sc + 0;
      }
    } catch (e) {
      load(saved);
      totalNodes += nodes;
      if (e !== ABORT) throw e;
      return null;
    }
    totalNodes += nodes;
    for (i = 0; i < rootMoves.length; i++) { rootMoves[i].score = rootMoves[i].ns; rootMoves[i].ord = i; }
    rootMoves.sort(function (x, y) { return y.score - x.score || x.ord - y.ord; });
    var out = [], allDecided = true;
    for (i = 0; i < rootMoves.length; i++) {
      var r = rootMoves[i];
      if (r.score <= MATE_T && r.score >= -MATE_T) allDecided = false;
      out.push({ d: r.d, score: r.score, pv: pvAfter(r, p, saved) });
    }
    var done = out.length === 0 || allDecided || out[0].score > MATE_T;
    return { depth: depth, nodes: totalNodes, moves: out, done: done };
  }

  return {
    MATE: MATE, MATE_T: MATE_T,
    setPosition: setPosition, getPosition: getPosition,
    legalMoves: legalMoves, apply: apply, iterate: iterate
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = makeEngine;
