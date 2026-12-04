// Targeted rule checks for the engine.
const assert = require('assert');
const { Game, COST } = require('../server/game');
const seats = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, color: '#000', bot: false }));
let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name, e.message); process.exitCode = 1; } };

function setupAll(g) {
  while (g.phase === 'setup') {
    const id = g.currentId();
    const v = g.legalVillages(id, true)[0];
    assert.equal(g.act(id, { type: 'placeVillage', vertex: v }), null);
    assert.equal(g.act(id, { type: 'placeTrail', edge: g.legalTrails(id)[0] }), null);
  }
}

t('distance rule and setup order', () => {
  const g = new Game(seats(3), {});
  const first = g.currentId();
  const v = g.legalVillages(first, true)[0];
  g.act(first, { type: 'placeVillage', vertex: v });
  assert.equal(g.act(first, { type: 'placeVillage', vertex: v }), 'Place a trail first');
  g.act(first, { type: 'placeTrail', edge: g.legalTrails(first)[0] });
  const second = g.currentId();
  assert.notEqual(first, second);
  for (const a of g.board.vertices[v].adj) assert.ok(!g.legalVillages(second, true).includes(a));
  assert.notEqual(g.act(second, { type: 'placeVillage', vertex: g.board.vertices[v].adj[0] }), null);
});

t('snake order and second village pays out', () => {
  const g = new Game(seats(3), {});
  const order = [];
  while (g.phase === 'setup') {
    const id = g.currentId(); order.push(id);
    const v = g.legalVillages(id, true).find(x => g.board.vertices[x].hexes.some(h => g.board.hexes[h].res !== 'dunes'));
    g.act(id, { type: 'placeVillage', vertex: v }); g.act(id, { type: 'placeTrail', edge: g.legalTrails(id)[0] });
  }
  assert.deepEqual(order.slice(3), order.slice(0, 3).reverse());
  assert.ok(g.players.every(p => Object.values(p.res).reduce((a, b) => a + b) >= 1));
  assert.equal(g.phase, 'play');
  assert.equal(g.currentId(), order[0]);
});

t('cannot act out of turn or build before roll', () => {
  const g = new Game(seats(3), {}); setupAll(g);
  const other = g.players.find(p => p.id !== g.currentId()).id;
  assert.equal(g.act(other, { type: 'roll' }), 'Not your turn');
  assert.equal(g.act(g.currentId(), { type: 'endTurn' }), 'Roll first');
});

t('seven makes big hands discard then corsair moves and steals', () => {
  const g = new Game(seats(3), {}); setupAll(g);
  const cur = g.players[g.turn.player];
  const victim = g.players.find(p => p.id !== cur.id);
  victim.res = { cedar: 5, clay: 5, wool: 0, dates: 0, salt: 0 };
  g.rollDice = () => [3, 4];
  g.act(cur.id, { type: 'roll' });
  assert.equal(g.turn.pending.type, 'discard');
  assert.equal(g.turn.pending.need[victim.id], 5);
  assert.notEqual(g.act(victim.id, { type: 'discard', res: { cedar: 4 } }), null);
  assert.equal(g.act(victim.id, { type: 'discard', res: { cedar: 3, clay: 2 } }), null);
  assert.equal(g.turn.pending.type, 'corsair');
  const hex = Object.keys(g.buildings).map(Number).filter(v => g.buildings[v].owner === victim.id).flatMap(v => g.board.vertices[v].hexes).find(h => h !== g.corsair);
  const before = Object.values(victim.res).reduce((a, b) => a + b);
  assert.equal(g.act(cur.id, { type: 'moveCorsair', hex }), null);
  if (g.turn.pending?.type === 'steal') g.act(cur.id, { type: 'steal', target: victim.id });
  assert.equal(Object.values(victim.res).reduce((a, b) => a + b), before - 1);
});

t('corsair blocks production', () => {
  const g = new Game(seats(2), {}); setupAll(g);
  const [vid, b] = Object.entries(g.buildings)[0];
  const h = g.board.vertices[vid].hexes.map(x => g.board.hexes[x]).find(x => x.num);
  g.corsair = h.id;
  const pl = g.p(b.owner); const before = pl.res[h.res];
  g.produce(h.num);
  // other hexes with same number could pay, so only check that this hex did not
  const others = g.board.hexes.filter(x => x.num === h.num && x.id !== h.id && x.res === h.res && x.vertices.some(v => g.buildings[v]?.owner === pl.id)).length;
  if (!others) assert.equal(pl.res[h.res], before);
});

t('build costs, piece checks and kasbah upgrade', () => {
  const g = new Game(seats(2), {}); setupAll(g);
  const pl = g.players[g.turn.player];
  g.rollDice = () => [1, 1]; g.act(pl.id, { type: 'roll' });
  pl.res = { cedar: 0, clay: 0, wool: 0, dates: 2, salt: 3 };
  const v = g.legalKasbahs(pl.id)[0];
  assert.equal(g.act(pl.id, { type: 'build', what: 'kasbah', vertex: v }), null);
  assert.equal(g.buildings[v].type, 'kasbah');
  assert.equal(g.vp(pl), 3);
  assert.equal(g.act(pl.id, { type: 'build', what: 'trail', edge: g.legalTrails(pl.id)[0] }), 'Not enough resources');
});

t('bank and port trades', () => {
  const g = new Game(seats(2), {}); setupAll(g);
  const pl = g.players[g.turn.player];
  g.rollDice = () => [1, 1]; g.act(pl.id, { type: 'roll' });
  pl.res = { cedar: 4, clay: 0, wool: 0, dates: 0, salt: 0 };
  const r = g.portRatios(pl.id).cedar;
  assert.equal(g.act(pl.id, { type: 'bankTrade', give: 'cedar', get: 'salt' }), null);
  assert.equal(pl.res.salt, 1); assert.equal(pl.res.cedar, 4 - r);
  // give a port
  const port = g.board.ports.find(p => p.type === 'wool');
  if (port) { g.buildings[port.vertices[0]] = { owner: pl.id, type: 'village' }; assert.equal(g.portRatios(pl.id).wool, 2); }
});

t('player trade with counter-offer', () => {
  const g = new Game(seats(3), {}); setupAll(g);
  const a = g.players[g.turn.player], b = g.players.find(p => p.id !== a.id);
  g.rollDice = () => [1, 1]; g.act(a.id, { type: 'roll' });
  a.res = { cedar: 2, clay: 0, wool: 0, dates: 0, salt: 0 }; b.res = { cedar: 0, clay: 0, wool: 0, dates: 0, salt: 3 };
  assert.equal(g.act(a.id, { type: 'offer', give: { cedar: 1 }, want: { salt: 1 } }), null);
  assert.equal(g.act(b.id, { type: 'tradeRespond', answer: 'counter', give: { cedar: 2 }, want: { salt: 1 } }), null);
  assert.equal(g.act(a.id, { type: 'confirmTrade', with: b.id }), null);
  assert.deepEqual([a.res.cedar, a.res.salt, b.res.cedar, b.res.salt], [0, 1, 2, 2]);
});

t('scroll cannot be played the turn it is bought; one per turn', () => {
  const g = new Game(seats(2), {}); setupAll(g);
  const pl = g.players[g.turn.player];
  g.rollDice = () => [1, 1]; g.act(pl.id, { type: 'roll' });
  g.deck.push('harvest');
  pl.res = { cedar: 0, clay: 0, wool: 1, dates: 1, salt: 1 };
  assert.equal(g.act(pl.id, { type: 'buyScroll' }), null);
  assert.match(g.act(pl.id, { type: 'playScroll', scroll: 'harvest', res: { salt: 2 } }), /turn you buy/);
  pl.scrolls.push({ type: 'decree', fresh: false }, { type: 'harvest', fresh: false });
  assert.equal(g.act(pl.id, { type: 'playScroll', scroll: 'harvest', res: { salt: 2 } }), null);
  assert.equal(g.act(pl.id, { type: 'playScroll', scroll: 'decree', res: 'salt' }), 'Only one scroll per turn');
});

t('grand caravan for 5+ trails and is lost when broken', () => {
  const g = new Game(seats(2), {}); setupAll(g);
  const a = g.players[g.turn.player], b = g.players.find(p => p.id !== a.id);
  g.rollDice = () => [1, 1]; g.act(a.id, { type: 'roll' });
  for (let i = 0; i < 6; i++) {
    a.res = { cedar: 1, clay: 1, wool: 0, dates: 0, salt: 0 };
    const opts = g.legalTrails(a.id);
    // extend greedily to maximize length
    const e = opts.map(e => { g.trails[e] = a.id; const l = g.longestFor(a.id); delete g.trails[e]; return [l, e]; }).sort((x, y) => y[0] - x[0])[0][1];
    assert.equal(g.act(a.id, { type: 'build', what: 'trail', edge: e }), null);
  }
  assert.ok(a.trailLen >= 5, 'len ' + a.trailLen);
  assert.equal(g.awards.caravan, a.id);
  // break it: drop an opponent village in the middle of the path
  const mid = Object.keys(g.trails).filter(e => g.trails[e] === a.id).flatMap(e => g.board.edges[e].v)
    .find(v => !g.buildings[v] && g.board.vertices[v].edges.filter(e => g.trails[e] === a.id).length === 2 && g.longestFor(a.id) > (() => { g.buildings[v] = { owner: b.id, type: 'village' }; const l = g.longestFor(a.id); delete g.buildings[v]; return l; })());
  if (mid != null) {
    const was = a.trailLen;
    g.buildings[mid] = { owner: b.id, type: 'village' };
    g.updateCaravan();
    assert.ok(a.trailLen < was, `${a.trailLen} < ${was}`);
    if (a.trailLen < 5) assert.equal(g.awards.caravan, null);
  }
});

t('extra build phase with 5 players', () => {
  const g = new Game(seats(5), {}); setupAll(g);
  const cur = g.players[g.turn.player];
  g.rollDice = () => [1, 1]; g.act(cur.id, { type: 'roll' });
  const nxt = g.players[(g.turn.player + 1) % 5];
  nxt.res = { cedar: 1, clay: 1, wool: 0, dates: 0, salt: 0 };
  g.players.forEach(p => { if (p !== nxt) p.res = { cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 }; });
  g.act(cur.id, { type: 'endTurn' });
  assert.equal(g.phase, 'extra');
  assert.equal(g.extraPlayer ?? g.players[g.extra.queue[g.extra.idx]].id, nxt.id);
  assert.match(g.act(nxt.id, { type: 'bankTrade', give: 'cedar', get: 'salt' }), /Only building/);
  assert.equal(g.act(nxt.id, { type: 'build', what: 'trail', edge: g.legalTrails(nxt.id)[0] }), null);
  // the others can't afford anything so the phase ends right after nxt passes
  assert.equal(g.act(nxt.id, { type: 'pass' }), null);
  assert.equal(g.phase, 'play');
  assert.equal(g.currentId(), nxt.id);
});

t('winning ends the game', () => {
  const g = new Game(seats(2), { vpTarget: 5 }); setupAll(g);
  const pl = g.players[g.turn.player];
  g.rollDice = () => [1, 1]; g.act(pl.id, { type: 'roll' });
  pl.scrolls.push({ type: 'monument' }, { type: 'monument' });
  pl.res = { cedar: 0, clay: 0, wool: 0, dates: 2, salt: 3 };
  g.act(pl.id, { type: 'build', what: 'kasbah', vertex: g.legalKasbahs(pl.id)[0] });
  assert.equal(g.phase, 'ended'); assert.equal(g.winner, pl.id);
});

t('hidden info in views', () => {
  const g = new Game(seats(3), {}); setupAll(g);
  const a = g.players[0], b = g.players[1];
  a.scrolls.push({ type: 'monument' });
  const vb = g.viewFor(b.id);
  assert.equal(vb.me.res, b.res);
  assert.equal(vb.players.find(p => p.id === a.id).res, undefined);
  assert.equal(vb.players.find(p => p.id === a.id).vp, 2);
  assert.equal(g.viewFor(a.id).players.find(p => p.id === a.id).vp, 3);
});

t('turn timer auto-plays', () => {
  const g = new Game(seats(3), { turnTimer: 60 });
  let now = Date.now();
  for (let i = 0; i < 40 && g.phase === 'setup'; i++) { now += 61000; g.tick(now); }
  assert.equal(g.phase, 'play');
  const before = g.turnCount;
  for (let i = 0; i < 10 && g.turnCount === before; i++) { now += 61000; g.tick(now); }
  assert.ok(g.turnCount > before);
});

console.log(`${passed} rule checks passed`);
