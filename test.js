// node test.js — 引擎的基本檢查
const assert = require('assert');
const makeEngine = require('./engine.js');
const E = makeEngine();
const H0 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function analyze(pos, ms, maxDepth) {
  E.setPosition(pos);
  const dl = Date.now() + ms;
  let last = null;
  for (let d = 1; d <= (maxDepth || 90); d++) {
    const r = E.iterate(d, dl);
    if (!r) break;
    last = r;
    if (r.done) break;
  }
  return last;
}

// 1. 初始局面先手有 4 種走法
const INIT = { board: [-3, -1, -2, 0, -4, 0, 0, 4, 0, 2, 1, 3], hand: H0, side: 0 };
E.setPosition(INIT);
assert.strictEqual(E.legalMoves().length, 4);

// 2. 一手吃王
let r = analyze({ board: [0, -1, 0, 0, 3, 0, 0, 0, 0, 0, 1, 0], hand: H0, side: 0 }, 1000);
assert.strictEqual(r.moves[0].score, E.MATE - 1);
assert.strictEqual(r.moves[0].d.to, 1);

// 3. 王進底線且不被吃 → 一手勝；被守住的格子不算
r = analyze({ board: [0, 0, -1, 1, 0, 0, 0, 0, 0, 0, 0, 0], hand: H0, side: 0 }, 1000);
assert.strictEqual(r.moves[0].score, E.MATE - 1);
assert.strictEqual(r.moves[0].d.to, 0, '只有 a1 不在對方王的攻擊範圍');

// 4. 兵進底線升變、吃到的金回到持駒變成兵
E.setPosition({ board: [0, 0, -5, 0, 0, 3, -1, 0, 0, 0, 1, 0], hand: H0, side: 0 });
const cap = E.legalMoves().find(m => m.from === 5 && m.to === 2);
E.apply(cap.m);
assert.strictEqual(E.getPosition().hand[4], 1);
E.setPosition({ board: [0, 0, 0, 4, 0, 0, -1, 0, 0, 0, 1, 0], hand: H0, side: 0 });
const pr = E.legalMoves().find(m => m.from === 3);
assert.ok(pr.promo);
E.apply(pr.m);
assert.strictEqual(E.getPosition().board[0], 5);

// 5. 走完再還原，局面不變（搜尋中途超時也一樣）
E.setPosition(INIT);
assert.strictEqual(E.iterate(30, Date.now() + 50), null);
assert.deepStrictEqual(E.getPosition(), { w: 3, board: INIT.board, hand: H0, side: 0 });

// 5b. 4×4：走法數、吃王、王進底線、升變
const K4 = [0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0];
E.setPosition({ w: 4, board: K4, hand: H0, side: 0 });
assert.strictEqual(E.legalMoves().length, 5, '王在底線中間有 5 格可走');
E.setPosition({ w: 4, board: K4, hand: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], side: 0 });
assert.strictEqual(E.legalMoves().length, 5 + 14);
r = analyze({ w: 4, board: [0, 0, 0, -1, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 0, 0], hand: H0, side: 0 }, 1000);
assert.strictEqual(r.moves[0].score, E.MATE - 1);
assert.strictEqual(r.moves[0].d.to, 3);
r = analyze({ w: 4, board: [0, 0, 0, -1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], hand: H0, side: 0 }, 1000);
assert.strictEqual(r.moves[0].score, E.MATE - 1);
E.setPosition({ w: 4, board: [0, 0, 0, -1, 4, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0], hand: H0, side: 0 });
const pr4 = E.legalMoves().find(m => m.from === 4);
assert.ok(pr4.promo && pr4.to === 0);
// 後手視角：兵往 row 變大的方向走，進到 row 3 升變
E.setPosition({ w: 4, board: [0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, -4, 0, 1, 0, 0], hand: H0, side: 1 });
const pg = E.legalMoves().find(m => m.from === 11);
assert.ok(pg.promo && pg.to === 15);
// 4×4 中局搜尋
let t4 = Date.now();
r = analyze({ w: 4, board: [-3, -1, -2, 0, 0, -4, 0, 0, 0, 0, 4, 0, 0, 2, 1, 3], hand: H0, side: 0 }, 3000);
console.log('4×4 範例: 深度', r.depth, '節點', r.nodes, '耗時', Date.now() - t4, 'ms', '最佳', r.moves[0].score);

// 6. 初始局面跑幾秒，看能搜多深
const t = Date.now();
r = analyze(INIT, 5000);
console.log('初始局面: 深度', r.depth, '節點', r.nodes, '耗時', Date.now() - t, 'ms');
for (const m of r.moves) console.log('  ', JSON.stringify(m.d), m.score, 'pv長度', m.pv.length);
console.log('全部通過');
