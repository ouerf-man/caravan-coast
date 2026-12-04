// Simple bot used to fill seats and to auto-play when the turn timer runs out.
const { RES } = require('./board');
const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
const total = r => RES.reduce((s, k) => s + (r[k] || 0), 0);
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const COSTS = {
  trail: { cedar: 1, clay: 1 }, village: { cedar: 1, clay: 1, wool: 1, dates: 1 },
  kasbah: { dates: 2, salt: 3 }, scroll: { wool: 1, dates: 1, salt: 1 },
};
const pick = a => a[Math.floor(Math.random() * a.length)];

function vertexScore(g, v, pl) {
  const seen = new Set();
  let s = 0;
  for (const h of g.board.vertices[v].hexes) {
    const hex = g.board.hexes[h];
    if (hex.res === 'dunes') continue;
    s += PIPS(hex.num) * (g.corsair === h ? 0.3 : 1);
    if (!seen.has(hex.res)) { s += 1.2; seen.add(hex.res); }
    if (pl && pl.res && ['dates', 'salt'].includes(hex.res)) s += 0.4;
  }
  const port = g.board.ports.find(p => p.vertices.includes(v));
  if (port) s += port.type === 'any' ? 1 : 0.8;
  return s + Math.random() * 0.5;
}
function best(arr, f) { let b = null, bs = -Infinity; for (const x of arr) { const s = f(x); if (s > bs) { bs = s; b = x; } } return b; }

// score a trail by the best free vertex it leads toward
function trailScore(g, e, pl) {
  let s = 0;
  for (const v of g.board.edges[e].v) {
    if (g.vertexFree(v)) s = Math.max(s, vertexScore(g, v, pl));
    for (const a of g.board.vertices[v].adj) if (g.vertexFree(a)) s = Math.max(s, vertexScore(g, a, pl) * 0.7);
  }
  return s + Math.random();
}

function tradeToward(g, pl, cost) {
  const ratios = g.portRatios(pl.id);
  const need = RES.filter(k => (pl.res[k] || 0) < (cost[k] || 0));
  if (need.length !== 1) return null;
  const k = need[0];
  for (const give of RES) {
    if (give === k) continue;
    const spare = pl.res[give] - (cost[give] || 0);
    if (spare >= ratios[give] && g.bank[k] > 0) return { type: 'bankTrade', give, get: k };
  }
  return null;
}

function decide(g, pl, timeout = false) {
  const id = pl.id;
  if (g.phase === 'setup') {
    if (g.setup.step === 'village') return { type: 'placeVillage', vertex: best(g.legalVillages(id, true), v => vertexScore(g, v, pl)) };
    return { type: 'placeTrail', edge: best(g.legalTrails(id), e => trailScore(g, e, pl)) };
  }
  const pend = g.phase === 'play' ? g.turn.pending : null;
  if (pend?.type === 'discard' && pend.need[id]) {
    const d = { cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 };
    const r = { ...pl.res };
    for (let i = 0; i < pend.need[id]; i++) { const k = best(RES.filter(x => r[x] > 0), x => r[x]); r[k]--; d[k]++; }
    return { type: 'discard', res: d };
  }
  if (g.phase === 'extra') {
    if (!timeout) { const b = buildSomething(g, pl); if (b) return b; }
    return { type: 'pass' };
  }
  if (g.phase !== 'play' || g.currentId() !== id) return null;
  if (pend?.type === 'corsair') {
    const opts = g.legalCorsair(id);
    return { type: 'moveCorsair', hex: best(opts, h => {
      const hex = g.board.hexes[h];
      let s = 0;
      for (const v of hex.vertices) { const b = g.buildings[v]; if (!b) continue; s += (b.owner === id ? -3 : 1) * (b.type === 'kasbah' ? 2 : 1); }
      return s * PIPS(hex.num) + Math.random();
    }) };
  }
  if (pend?.type === 'steal') return { type: 'steal', target: best(pend.victims, v => total(g.p(v).res)) };
  if (pend?.type === 'route') {
    const t = g.legalTrails(id);
    return t.length ? { type: 'build', what: 'trail', edge: best(t, e => trailScore(g, e, pl)) } : { type: 'skipRoute' };
  }
  if (g.trade && g.trade.from === id) {
    const acc = Object.entries(g.trade.responses).find(([, r]) => r.status === 'accept');
    if (acc) return { type: 'confirmTrade', with: acc[0] };
    return { type: 'cancelOffer' };
  }
  if (timeout) return g.turn.rolled ? { type: 'endTurn' } : { type: 'roll' };

  // play a scroll
  if (!g.turn.scrollPlayed) {
    const ready = pl.scrolls.filter(s => !s.fresh).map(s => s.type);
    const onMe = g.board.hexes[g.corsair].vertices.some(v => g.buildings[v]?.owner === id);
    if (ready.includes('guard') && (onMe || (pl.guards >= 2 && g.awards.guard !== id))) return { type: 'playScroll', scroll: 'guard' };
    if (g.turn.rolled) {
      if (ready.includes('route') && pl.trailsLeft >= 2 && g.legalTrails(id).length) return { type: 'playScroll', scroll: 'route' };
      if (ready.includes('harvest')) {
        const want = { cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 };
        const target = pl.villagesLeft < 5 ? { dates: 2, salt: 3 } : { cedar: 1, clay: 1, wool: 1, dates: 1 };
        let n = 0;
        for (const k of RES) while (n < 2 && pl.res[k] + want[k] < (target[k] || 0) && g.bank[k] > want[k]) { want[k]++; n++; }
        while (n < 2) { const k = best(RES.filter(x => g.bank[x] > want[x]), x => g.bank[x]); if (!k) break; want[k]++; n++; }
        if (n === 2) return { type: 'playScroll', scroll: 'harvest', res: want };
      }
      if (ready.includes('decree')) {
        const k = best(RES, r => g.players.filter(o => o.id !== id).reduce((s, o) => s + o.res[r], 0));
        const n = g.players.filter(o => o.id !== id).reduce((s, o) => s + o.res[k], 0);
        if (n >= 3) return { type: 'playScroll', scroll: 'decree', res: k };
      }
    }
  }
  if (!g.turn.rolled) return { type: 'roll' };
  const b = buildSomething(g, pl);
  if (b) return b;
  // bank trades toward a goal
  for (const goal of ['kasbah', 'village', 'scroll', 'trail']) {
    const cost = COSTS[goal];
    const t = tradeToward(g, pl, cost);
    if (t && (goal !== 'village' || g.legalVillages(id).length) && (goal !== 'kasbah' || g.legalKasbahs(id).length)) {
      pl._trades = (pl._trades || 0) + 1;
      if (pl._trades < 4) return t;
    }
  }
  pl._trades = 0;
  return { type: 'endTurn' };
}

function buildSomething(g, pl) {
  const COST = COSTS;
  const id = pl.id;
  if (has(pl.res, COST.kasbah) && pl.kasbahsLeft > 0) {
    const k = g.legalKasbahs(id);
    if (k.length) return { type: 'build', what: 'kasbah', vertex: best(k, v => vertexScore(g, v, pl)) };
  }
  if (has(pl.res, COST.village) && pl.villagesLeft > 0) {
    const vs = g.legalVillages(id);
    if (vs.length) return { type: 'build', what: 'village', vertex: best(vs, v => vertexScore(g, v, pl)) };
  }
  const villageSpots = g.legalVillages(id).length;
  if (has(pl.res, COST.trail) && pl.trailsLeft > 0 && (villageSpots === 0 || Math.random() < 0.3)) {
    const t = g.legalTrails(id);
    if (t.length) return { type: 'build', what: 'trail', edge: best(t, e => trailScore(g, e, pl)) };
  }
  if (has(pl.res, COST.scroll) && g.deck.length && (pl.villagesLeft === 0 || !has(pl.res, { cedar: 1, clay: 1 }) || Math.random() < 0.5))
    return { type: 'buyScroll' };
  return null;
}

module.exports = { decide };
