// Full-match multiplayer test over real WebSockets.
// Every seat is a separate client that only sees what the server sends it (its own view), just like a phone.
// The drivers roll, build, trade with each other and the bank, play every kind of Scroll, discard on 7,
// move the Corsair and steal, and drop and resume their connection mid-game. Plays until somebody wins.
//
// Usage: BASE=http://127.0.0.1:8787 node test/multiplayer.js            (wrangler dev, or the live site)
//        node test/multiplayer.js                                       (starts the Node server itself)
// Env: TABLES="3,4,6,8" (humans per game), BOTS=0 (extra bots per game), MAP=classic, LIMIT=240000 (ms per game),
//      DROPS=3 (socket drops per client per game), VERBOSE=1
const WebSocket = require('ws');
const { spawn } = require('child_process');

const PORT = 3150;
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const WS_BASE = BASE.replace(/^http/, 'ws');
const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];
const COST = {
  trail: { cedar: 1, clay: 1 }, village: { cedar: 1, clay: 1, wool: 1, dates: 1 },
  kasbah: { dates: 2, salt: 3 }, scroll: { wool: 1, dates: 1, salt: 1 },
};
const sum = r => RES.reduce((s, k) => s + (r?.[k] || 0), 0);
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const rnd = a => a[Math.floor(Math.random() * a.length)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const V = !!process.env.VERBOSE;

class Client {
  constructor(name, game) {
    this.name = name; this.g = game; this.view = null; this.lobby = null;
    this.pid = null; this.token = null; this.code = null;
    this.inflight = null; this.errors = []; this.serverErrors = [];
    this.lastAct = null; this.drops = 0; this.reconnects = 0; this.closedOnPurpose = false;
    this.offeredTurn = -1; this.offers = 0;
  }
  connect(path, first) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/ws/${path}`);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error(`${this.name}: connect timeout`)), 10000);
      ws.on('open', () => ws.send(JSON.stringify(first)));
      ws.on('message', raw => {
        const m = JSON.parse(raw);
        if (m.t === 'joined') { this.pid = m.pid; this.token = m.token; this.code = m.code; clearTimeout(timer); resolve(); }
        if (m.t === 'update') this.onUpdate(m);
        if (m.t === 'error') this.onError(m.msg);
        // the server answers messages in order, so the pong sent after a move means its result has arrived
        if (m.t === 'pong' && this.inflight) this.inflight = null;
      });
      ws.on('error', e => { clearTimeout(timer); if (!this.closedOnPurpose) reject(e); });
      // like the real app: if the server drops us (deploy, restart), come back with the saved token
      ws.on('close', () => {
        if (this.ws !== ws || this.closedOnPurpose || !this.token) return;
        this.g.serverDrops = (this.g.serverDrops || 0) + 1;
        this.closedOnPurpose = true;
        setTimeout(() => {
          this.closedOnPurpose = false; this.inflight = null;
          this.connect(this.code, { t: 'join', code: this.code, token: this.token })
            .then(() => this.reconnects++, e => this.g.problems.push(`${this.name}: could not rejoin after the server dropped it: ${e.message}`));
        }, 400 + Math.random() * 800);
      });
    });
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  act(a) { this.inflight = { a, at: Date.now(), v: this.view?.version }; this.lastAct = a; this.send({ t: 'act', a }); this.send({ t: 'ping' }); }
  onError(msg) {
    if (msg === 'Server error') this.serverErrors.push(JSON.stringify(this.lastAct));
    // The client offered this move from its own view's legal list: a rejection means view and engine disagree.
    if (this.inflight?.trusted) this.g.problems.push(`${this.name}: server refused a move its view said was legal: ${JSON.stringify(this.inflight.a)} -> ${msg}`);
    if (msg === 'No place for trails') this.routeBlocked = this.view?.turnKey;
    this.errors.push(`${msg} <- ${JSON.stringify(this.inflight?.a)}`);
    if (this.inflight) this.inflight.refused = true;
  }
  onUpdate(m) {
    this.lobby = m.lobby;
    const prev = this.view;
    this.view = m.view;
    if (m.view) m.view.turnKey = `${m.view.current}:${m.view.log.filter(l => /'s turn\.$/.test(l.msg)).length}:${m.view.diceHist.reduce((a, b) => a + b, 0)}`;
    if (m.view) this.g.check(this, m.view);
  }
  async drop() {
    // simulate a phone losing signal: hard-close, wait, come back with the saved token
    this.closedOnPurpose = true;
    try { this.ws.terminate(); } catch {}
    this.drops++;
    await sleep(300 + Math.random() * 1200);
    this.closedOnPurpose = false;
    this.view = null; this.inflight = null;
    await this.connect(this.code, { t: 'join', code: this.code, token: this.token });
    const t0 = Date.now();
    while (!this.view && Date.now() - t0 < 5000) await sleep(20);
    if (!this.view) this.g.problems.push(`${this.name}: no game view after reconnecting`);
    else this.reconnects++;
  }
}

// ---------- the player brain: uses only the client's own view ----------
function decide(c) {
  const v = c.view, me = v?.me;
  if (!v || !me || v.phase === 'ended') return null;
  const id = c.pid, L = me.legal || {}, res = me.res;
  const pend = v.turn?.pending;
  const trusted = a => ({ ...a, _trusted: true });

  // answer someone else's trade offer
  if (v.trade && v.trade.from !== id && !v.trade.responses[id]) {
    const r = Math.random();
    if (has(res, v.trade.want) && r < 0.55) return { type: 'tradeRespond', answer: 'accept' };
    if (r < 0.75) {
      // counter: offer one of my cards for one of theirs I don't have much of
      const mine = RES.filter(k => res[k] > 0);
      if (mine.length) {
        const give = { [rnd(RES)]: 1 }, want = { [rnd(mine)]: 1 };
        return { type: 'tradeRespond', answer: 'counter', give, want };
      }
    }
    return { type: 'tradeRespond', answer: 'decline' };
  }
  if (pend?.type === 'discard' && pend.need[id]) {
    const d = {}, r = { ...res };
    for (let i = 0; i < pend.need[id]; i++) { const k = RES.reduce((a, b) => (r[b] > r[a] ? b : a)); r[k]--; d[k] = (d[k] || 0) + 1; }
    c.g.stats.discards++;
    return { type: 'discard', res: d };
  }
  if (!v.waiting.includes(id)) return null;

  if (v.phase === 'setup') {
    if (L.villages?.length) return trusted({ type: 'placeVillage', vertex: rnd(L.villages) });
    if (L.trails?.length) return trusted({ type: 'placeTrail', edge: rnd(L.trails) });
    c.g.problems.push(`${c.name}: setup turn with nothing legal`);
    return null;
  }
  if (v.phase === 'extra') {
    const b = build(c, L, res);
    if (b) { c.g.stats.extraBuilds++; return b; }
    return { type: 'pass' };
  }
  if (pend?.type === 'corsair') {
    if (!L.corsair?.length) { c.g.problems.push(`${c.name}: must move Corsair but no legal tiles`); return null; }
    // prefer tiles touching opponents so stealing gets exercised
    const opp = L.corsair.filter(h => v.board.hexes[h].vertices.some(x => v.buildings[x] && v.buildings[x].owner !== id));
    c.g.stats.corsair++;
    return trusted({ type: 'moveCorsair', hex: rnd(opp.length && Math.random() < 0.85 ? opp : L.corsair) });
  }
  if (pend?.type === 'steal') { c.g.stats.steals++; return { type: 'steal', target: rnd(pend.victims) }; }
  if (pend?.type === 'route') {
    if (L.trails?.length) return trusted({ type: 'build', what: 'trail', edge: rnd(L.trails) });
    return { type: 'skipRoute' };
  }
  // my open offer: confirm an accept or a counter I can afford, else cancel after a moment
  if (v.trade && v.trade.from === id) {
    const entries = Object.entries(v.trade.responses);
    const acc = entries.find(([, r]) => r.status === 'accept') ||
      entries.find(([, r]) => r.status === 'counter' && has(res, r.give));
    if (acc) { c.g.stats.playerTrades++; if (acc[1].status === 'counter') c.g.stats.counterTrades++; return { type: 'confirmTrade', with: acc[0] }; }
    const others = v.players.filter(p => p.id !== id).length;
    if (entries.length >= others || Date.now() - c.offerAt > 1500) return { type: 'cancelOffer' };
    return null;
  }
  // scrolls
  if (!v.turn.scrollPlayed) {
    const ready = me.scrolls.filter(s => !s.fresh).map(s => s.type);
    if (ready.includes('guard') && (!v.turn.rolled || Math.random() < 0.5)) { c.g.stats.scrolls.guard++; return { type: 'playScroll', scroll: 'guard' }; }
    if (v.turn.rolled) {
      if (ready.includes('route') && c.routeBlocked !== v.turnKey) { c.g.stats.scrolls.route++; return { type: 'playScroll', scroll: 'route' }; }
      if (ready.includes('harvest')) {
        const pick = {}; let n = 0;
        for (const k of RES) while (n < 2 && v.bank[k] > (pick[k] || 0)) { pick[k] = (pick[k] || 0) + 1; n++; if (Math.random() < 0.5) break; }
        if (n === 2) { c.g.stats.scrolls.harvest++; return { type: 'playScroll', scroll: 'harvest', res: pick }; }
      }
      if (ready.includes('decree')) { c.g.stats.scrolls.decree++; return { type: 'playScroll', scroll: 'decree', res: rnd(RES) }; }
    }
  }
  if (!v.turn.rolled) { c.g.stats.rolls++; return { type: 'roll' }; }
  const b = build(c, L, res);
  if (b) return b;
  // player-to-player offer once a turn (sometimes)
  if (c.offeredTurn !== v.log.length && c.offers < 1 && sum(res) >= 2 && Math.random() < 0.6) {
    const mine = RES.filter(k => res[k] > 0);
    const g = rnd(mine), w = rnd(RES.filter(k => k !== g));
    c.offers++; c.offerAt = Date.now();
    c.g.stats.offers++;
    return { type: 'offer', give: { [g]: 1 }, want: { [w]: 1 } };
  }
  // bank or port trade toward a village / kasbah
  for (const goal of ['kasbah', 'village', 'scroll', 'trail']) {
    const cost = COST[goal];
    const need = RES.filter(k => res[k] < (cost[k] || 0));
    if (need.length !== 1) continue;
    const give = RES.find(k => k !== need[0] && res[k] - (cost[k] || 0) >= me.ratios[k]);
    if (give && v.bank[need[0]] > 0 && (c._bt || 0) < 3) {
      c._bt = (c._bt || 0) + 1;
      if (me.ratios[give] < 4) c.g.stats.portTrades++; else c.g.stats.bankTrades++;
      return { type: 'bankTrade', give, get: need[0] };
    }
  }
  c._bt = 0; c.offers = 0;
  c.g.stats.turns++;
  return { type: 'endTurn' };
}

function build(c, L, res) {
  const st = c.g.stats;
  if (L.kasbahs?.length) { st.kasbahs++; return { type: 'build', what: 'kasbah', vertex: rnd(L.kasbahs), _trusted: true }; }
  if (L.villages?.length) { st.villages++; return { type: 'build', what: 'village', vertex: rnd(L.villages), _trusted: true }; }
  if (L.scroll && Math.random() < 0.5) { st.scrollsBought++; return { type: 'buyScroll', _trusted: true }; }
  if (L.trails?.length && Math.random() < 0.6) { st.trails++; return { type: 'build', what: 'trail', edge: rnd(L.trails), _trusted: true }; }
  return null;
}

// ---------- one match ----------
async function playMatch(nHumans, nBots, mapId) {
  const g = {
    problems: [], stats: {
      rolls: 0, turns: 0, discards: 0, corsair: 0, steals: 0, villages: 0, kasbahs: 0, trails: 0, scrollsBought: 0,
      offers: 0, playerTrades: 0, counterTrades: 0, bankTrades: 0, portTrades: 0, extraBuilds: 0,
      scrolls: { guard: 0, route: 0, harvest: 0, decree: 0 },
    },
    cardTotal: null, seenVersions: 0,
    check(c, v) {
      // every client sees the same public totals: bank + all hands is constant
      const t = sum(v.bank) + v.players.reduce((s, p) => s + p.cards, 0);
      if (g.cardTotal == null) g.cardTotal = t;
      else if (t !== g.cardTotal) g.problems.push(`card count changed: ${g.cardTotal} -> ${t} (v${v.version}, seen by ${c.name})`);
      if (v.me) {
        if (sum(v.me.res) !== v.players.find(p => p.id === c.pid).cards) g.problems.push(`${c.name}: hand size mismatch`);
        if (RES.some(k => v.me.res[k] < 0 || v.bank[k] < 0)) g.problems.push(`negative cards at v${v.version}`);
      }
      // nobody should see another player's hand before the end
      if (v.phase !== 'ended' && v.players.some(p => p.res)) g.problems.push(`${c.name}: can see hidden hands`);
    },
  };
  const names = ['Raed', 'Sami', 'Leila', 'Karim', 'Nour', 'Ines', 'Hedi', 'Amira'];
  const clients = Array.from({ length: nHumans }, (_, i) => new Client(names[i], g));
  const [host, ...rest] = clients;
  await host.connect('new', { t: 'create', name: host.name });
  for (const c of rest) await c.connect(host.code, { t: 'join', code: host.code, name: c.name });
  for (let i = 0; i < nBots; i++) host.send({ t: 'addBot' });
  host.send({ t: 'settings', settings: { mapId } });
  const want = nHumans + nBots;
  const t1 = Date.now();
  while ((host.lobby?.seats.length !== want || host.lobby?.settings.mapId !== mapId) && Date.now() - t1 < 5000) await sleep(20);
  if (host.lobby?.seats.length !== want) throw new Error(`lobby has ${host.lobby?.seats.length} seats, expected ${want}`);
  // a late joiner should be refused once the game starts
  host.send({ t: 'start' });
  while (!clients.every(c => c.view) && Date.now() - t1 < 8000) await sleep(20);
  if (!clients.every(c => c.view)) throw new Error('not every client got the game view');
  const late = new Client('Late', g);
  const lateErr = await new Promise(res => {
    const ws = new WebSocket(`${WS_BASE}/ws/${host.code}`);
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', code: host.code, name: 'Late' })));
    ws.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'error' || m.t === 'joined') { ws.close(); res(m.t === 'error' ? m.msg : 'joined!'); } });
    setTimeout(() => res('no answer'), 4000);
  });
  if (!/already started/.test(lateErr)) g.problems.push(`late joiner after start: ${lateErr}`);
  void late;

  const limit = +(process.env.LIMIT || 240000);
  const maxDrops = +(process.env.DROPS ?? 3);
  const t0 = Date.now();
  let lastVersion = -1, lastChange = Date.now(), dropping = 0;
  while (Date.now() - t0 < limit) {
    const v = host.view;
    if (v?.phase === 'ended') break;
    if (v && v.version !== lastVersion) { lastVersion = v.version; lastChange = Date.now(); }
    if (Date.now() - lastChange > 15000) {
      g.problems.push(`STALLED for 15s at v${v.version}: phase=${v.phase} waiting=${v.waiting.map(id => v.players.find(p => p.id === id)?.name)} pending=${JSON.stringify(v.turn?.pending)} trade=${!!v.trade}\n   ` +
        clients.map(c => `${c.name}: last=${JSON.stringify(c.lastAct)} err=${c.errors.slice(-2).join(' | ')}`).join('\n   '));
      break;
    }
    for (const c of clients) {
      if (c.closedOnPurpose || !c.view) continue;
      if (c.inflight && Date.now() - c.inflight.at < 3000) continue;
      if (c.inflight) { g.problems.push(`${c.name}: no reply to ${JSON.stringify(c.inflight.a)} within 3s`); c.inflight = null; }
      // random connection drops, only once the game is under way
      if (dropping < 2 && c.drops < maxDrops && c.view.phase !== 'setup' && Math.random() < 0.02) {
        dropping++; c.drop().catch(e => g.problems.push(`${c.name}: reconnect failed: ${e.message}`)).finally(() => dropping--);
        continue;
      }
      const a = decide(c);
      if (!a) continue;
      const trustedMove = !!a._trusted; delete a._trusted;
      c.act(a);
      if (c.inflight) c.inflight.trusted = trustedMove;
      if (a.type === 'offer') c.offeredTurn = c.view.log.length;
    }
    await sleep(15);
  }
  await sleep(500);
  const v = host.view;
  const result = { n: nHumans + nBots, humans: nHumans, bots: nBots, map: mapId, ms: Date.now() - t0, stats: g.stats };
  if (v.phase !== 'ended') g.problems.push(`no winner after ${Math.round((Date.now() - t0) / 1000)}s (phase ${v.phase}, version ${v.version})`);
  else {
    const w = v.players.find(p => p.id === v.winner);
    result.winner = `${w.name} with ${w.vp} points`;
    if (w.vp < v.settings.vpTarget) g.problems.push(`winner has ${w.vp} < ${v.settings.vpTarget} points`);
    // at the end every client sees every hand and the same winner
    for (const c of clients) {
      if (!c.view || c.view.winner !== v.winner) g.problems.push(`${c.name} sees a different winner`);
      if (c.view && c.view.players.some(p => !p.res)) g.problems.push(`${c.name}: hands not revealed at the end`);
    }
    // rematch goes back to the lobby with the same seats
    host.send({ t: 'rematch' });
    const t2 = Date.now();
    while (host.view && Date.now() - t2 < 4000) await sleep(20);
    if (host.view || host.lobby.seats.length !== nHumans + nBots) g.problems.push('rematch did not return to the lobby with everyone');
  }
  result.awards = v.awards && { caravan: v.players.find(p => p.id === v.awards.caravan)?.name || '-', guard: v.players.find(p => p.id === v.awards.guard)?.name || '-' };
  result.drops = clients.reduce((s, c) => s + c.drops, 0);
  result.serverDrops = g.serverDrops || 0;
  result.reconnects = clients.reduce((s, c) => s + c.reconnects, 0);
  result.serverErrors = clients.flatMap(c => c.serverErrors);
  result.refused = clients.reduce((s, c) => s + c.errors.length, 0);
  result.refusedSample = [...new Set(clients.flatMap(c => c.errors.map(e => e.split(' <- ')[0])))];
  result.problems = g.problems.concat(result.serverErrors.map(e => `server error on ${e}`));
  for (const c of clients) { c.closedOnPurpose = true; try { c.ws.close(); } catch {} }
  return result;
}

(async () => {
  const srv = process.env.BASE ? null : spawn('node', ['server/index.js'], { env: { ...process.env, PORT }, stdio: 'inherit' });
  if (srv) await sleep(800);
  const tables = (process.env.TABLES || '3,4,6,8').split(',').map(Number);
  const maps = (process.env.MAP || 'classic').split(',');
  const bots = +(process.env.BOTS || 0);
  let bad = 0;
  for (const map of maps) for (const n of tables) {
    let r;
    try { r = await playMatch(n, bots, map); } catch (e) { r = { n, map, problems: ['crashed: ' + e.stack] }; }
    const ok = !r.problems.length;
    if (!ok) bad++;
    console.log(`\n=== ${n} players (${r.humans ?? n} human clients${r.bots ? `, ${r.bots} bots` : ''}) on ${map}: ${ok ? 'PASS' : 'FAIL'} ===`);
    if (r.winner) console.log(`winner: ${r.winner} in ${Math.round(r.ms / 1000)}s; awards ${JSON.stringify(r.awards)}; drops ${r.drops}${r.serverDrops ? ` + ${r.serverDrops} dropped by the server` : ''}, reconnects ${r.reconnects}`);
    if (r.stats) console.log('covered:', JSON.stringify(r.stats));
    if (V && r.refusedSample) console.log('refused moves (expected, e.g. a counter the other side cannot pay):', r.refused, r.refusedSample.slice(0, 8));
    for (const p of r.problems) console.log('  PROBLEM:', p);
  }
  srv?.kill();
  console.log(`\n${tables.length * maps.length - bad}/${tables.length * maps.length} matches passed`);
  process.exit(bad ? 1 : 0);
})();
