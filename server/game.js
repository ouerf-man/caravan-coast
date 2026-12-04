// Caravan Coast rules engine. Server-authoritative; every action is validated here.
const { generateBoard, RES, shuffle, rint } = require('./board');
const bot = require('./bot');

const COST = {
  trail: { cedar: 1, clay: 1 },
  village: { cedar: 1, clay: 1, wool: 1, dates: 1 },
  kasbah: { dates: 2, salt: 3 },
  scroll: { wool: 1, dates: 1, salt: 1 },
};
const SCROLL_NAMES = {
  guard: 'Guard', route: 'Caravan Route', harvest: 'Harvest Festival', decree: "Merchant's Decree", monument: 'Monument',
};
const RES_NAMES = { cedar: 'Cedar', clay: 'Clay', wool: 'Wool', dates: 'Dates', salt: 'Salt' };
const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);
const emptyRes = () => ({ cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 });
const total = r => RES.reduce((s, k) => s + (r[k] || 0), 0);
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const fmt = r => RES.filter(k => r[k]).map(k => `${r[k]} ${RES_NAMES[k]}`).join(', ') || 'nothing';

function validRes(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const out = emptyRes();
  for (const k of RES) {
    const v = obj[k] ?? 0;
    if (!Number.isInteger(v) || v < 0 || v > 99) return null;
    out[k] = v;
  }
  return out;
}

class Game {
  constructor(seats, settings) {
    // seats: [{id, name, color, bot}]
    this.settings = {
      mapId: 'classic', vpTarget: 10, discardLimit: 7, friendlyCorsair: false,
      turnTimer: 0, dice: 'random', ...settings,
    };
    const n = seats.length;
    this.board = generateBoard(this.settings.mapId);
    this.corsair = this.board.hexes.find(h => h.res === 'dunes')?.id ?? 0;
    this.bank = emptyRes();
    RES.forEach(k => (this.bank[k] = this.board.bankEach + Math.max(0, n - 4) * 2));
    const scale = n <= 4 ? 1 : n <= 6 ? 1.4 : 1.8;
    const deck = [];
    const add = (t, c) => { for (let i = 0; i < Math.round(c * scale); i++) deck.push(t); };
    add('guard', 14); add('route', 2); add('harvest', 2); add('decree', 2); add('monument', 5);
    this.deck = shuffle(deck);
    this.players = seats.map((s, i) => ({
      id: s.id, name: s.name, color: s.color, bot: !!s.bot, seat: i,
      res: emptyRes(), scrolls: [], guards: 0, trailsLeft: 15, villagesLeft: 5, kasbahsLeft: 4,
      trailLen: 0,
    }));
    // random seat order
    shuffle(this.players);
    this.players.forEach((p, i) => (p.seat = i));
    this.buildings = {}; // vertexId -> {owner, type}
    this.trails = {}; // edgeId -> owner
    this.awards = { caravan: null, guard: null };
    this.phase = 'setup';
    const order = this.players.map((_, i) => i);
    this.setup = { order: [...order, ...order.slice().reverse()], idx: 0, step: 'village', lastVillage: null };
    this.turn = null;
    this.turnCount = 0;
    this.trade = null;
    this.extra = null;
    this.log = [];
    this.diceHist = Array(13).fill(0);
    this.lastRoll = null;
    this.winner = null;
    this.diceDeck = [];
    this.version = 0;
    this.deadline = null;
    this.addLog(`Game started on ${this.board.mapName}. First to ${this.settings.vpTarget} points wins.`);
    this.resetDeadline();
  }

  // ---------- helpers ----------
  p(id) { return this.players.find(x => x.id === id); }
  idx(id) { return this.players.findIndex(x => x.id === id); }
  addLog(msg, who) { this.log.push({ t: Date.now(), msg, who: who ?? null }); if (this.log.length > 200) this.log.shift(); }
  name(id) { return this.p(id)?.name ?? '?'; }
  currentId() {
    if (this.phase === 'setup') return this.players[this.setup.order[this.setup.idx]].id;
    if (this.phase === 'play') return this.players[this.turn.player].id;
    return null;
  }
  pay(pl, cost) { RES.forEach(k => { pl.res[k] -= cost[k] || 0; this.bank[k] += cost[k] || 0; }); }
  vp(pl, hidden = true) {
    let v = 0;
    for (const b of Object.values(this.buildings)) if (b.owner === pl.id) v += b.type === 'kasbah' ? 2 : 1;
    if (this.awards.caravan === pl.id) v += 2;
    if (this.awards.guard === pl.id) v += 2;
    if (hidden) v += pl.scrolls.filter(s => s.type === 'monument').length;
    return v;
  }

  // ---------- geometry rules ----------
  vertexFree(v) {
    if (this.buildings[v]) return false;
    return this.board.vertices[v].adj.every(a => !this.buildings[a]);
  }
  edgeTouchesOwn(e, pid) {
    const [a, b] = this.board.edges[e].v;
    for (const v of [a, b]) {
      const bld = this.buildings[v];
      if (bld && bld.owner === pid) return true;
      if (bld && bld.owner !== pid) continue; // blocked through opponent building
      if (this.board.vertices[v].edges.some(x => x !== e && this.trails[x] === pid)) return true;
    }
    return false;
  }
  legalVillages(pid, setup = false) {
    const out = [];
    for (const v of this.board.vertices) {
      if (!this.vertexFree(v.id)) continue;
      if (!setup && !v.edges.some(e => this.trails[e] === pid)) continue;
      out.push(v.id);
    }
    return out;
  }
  legalTrails(pid) {
    if (this.phase === 'setup') {
      const lv = this.setup.lastVillage;
      return lv == null ? [] : this.board.vertices[lv].edges.filter(e => this.trails[e] == null);
    }
    return this.board.edges.filter(e => this.trails[e.id] == null && this.edgeTouchesOwn(e.id, pid)).map(e => e.id);
  }
  legalKasbahs(pid) {
    return Object.entries(this.buildings).filter(([, b]) => b.owner === pid && b.type === 'village').map(([v]) => +v);
  }
  playersOnHex(h) {
    const ids = new Set();
    for (const v of this.board.hexes[h].vertices) if (this.buildings[v]) ids.add(this.buildings[v].owner);
    return [...ids];
  }
  legalCorsair(pid) {
    let hexes = this.board.hexes.filter(h => h.id !== this.corsair).map(h => h.id);
    if (this.settings.friendlyCorsair) {
      const f = hexes.filter(h => this.playersOnHex(h).every(o => o === pid || this.vp(this.p(o), false) > 2));
      if (f.length) hexes = f;
    }
    return hexes;
  }
  stealVictims(pid, h) {
    return this.playersOnHex(h).filter(o => o !== pid && total(this.p(o).res) > 0 &&
      !(this.settings.friendlyCorsair && this.vp(this.p(o), false) <= 2));
  }
  portRatios(pid) {
    const r = { cedar: 4, clay: 4, wool: 4, dates: 4, salt: 4 };
    for (const port of this.board.ports) {
      if (!port.vertices.some(v => this.buildings[v]?.owner === pid)) continue;
      if (port.type === 'any') RES.forEach(k => (r[k] = Math.min(r[k], 3)));
      else r[port.type] = 2;
    }
    return r;
  }

  longestFor(pid) {
    const myEdges = Object.keys(this.trails).filter(e => this.trails[e] === pid).map(Number);
    if (!myEdges.length) return 0;
    let best = 0;
    const blocked = v => this.buildings[v] && this.buildings[v].owner !== pid;
    const dfs = (v, used, len) => {
      if (len > best) best = len;
      if (blocked(v) && len > 0) return;
      for (const e of this.board.vertices[v].edges) {
        if (used.has(e) || this.trails[e] !== pid) continue;
        used.add(e);
        const [a, b] = this.board.edges[e].v;
        dfs(a === v ? b : a, used, len + 1);
        used.delete(e);
      }
    };
    const starts = new Set();
    myEdges.forEach(e => this.board.edges[e].v.forEach(v => starts.add(v)));
    for (const v of starts) dfs(v, new Set(), 0);
    return best;
  }
  updateCaravan() {
    this.players.forEach(pl => (pl.trailLen = this.longestFor(pl.id)));
    const holder = this.awards.caravan ? this.p(this.awards.caravan) : null;
    const max = Math.max(...this.players.map(p => p.trailLen));
    let next = null;
    if (holder && holder.trailLen >= 5 && holder.trailLen >= max) next = holder.id;
    else if (max >= 5) {
      const top = this.players.filter(p => p.trailLen === max);
      if (top.length === 1) next = top[0].id;
    }
    if (next !== this.awards.caravan) {
      if (next) this.addLog(`${this.name(next)} now holds the Grand Caravan (${this.p(next).trailLen} trails).`);
      else this.addLog('Nobody holds the Grand Caravan now.');
      this.awards.caravan = next;
    }
  }
  updateGuard(pl) {
    const holder = this.awards.guard ? this.p(this.awards.guard) : null;
    if (pl.guards >= 3 && (!holder || pl.guards > holder.guards) && this.awards.guard !== pl.id) {
      this.awards.guard = pl.id;
      this.addLog(`${pl.name} now holds the Strongest Guard (${pl.guards} guards).`);
    }
  }
  checkWin() {
    if (this.phase !== 'play') return;
    const pl = this.players[this.turn.player];
    if (this.vp(pl) >= this.settings.vpTarget) {
      this.phase = 'ended';
      this.winner = pl.id;
      this.trade = null;
      this.deadline = null;
      this.addLog(`🏆 ${pl.name} wins with ${this.vp(pl)} points!`);
    }
  }

  // ---------- turn flow ----------
  startTurn(i) {
    this.phase = 'play';
    this.turn = { player: i, rolled: false, scrollPlayed: false, pending: null, afterCorsair: null };
    this.turnCount++;
    this.trade = null;
    this.extra = null;
    this.players[i].scrolls.forEach(s => (s.fresh = false));
    this.addLog(`${this.players[i].name}'s turn.`);
    this.checkWin();
    this.resetDeadline();
  }
  rollDice() {
    if (this.settings.dice === 'balanced') {
      if (this.diceDeck.length < 6) {
        this.diceDeck = [];
        for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) this.diceDeck.push([a, b]);
        shuffle(this.diceDeck);
      }
      return this.diceDeck.pop();
    }
    return [rint(6) + 1, rint(6) + 1];
  }
  produce(n) {
    const gains = {}; // pid -> res
    const want = emptyRes();
    for (const h of this.board.hexes) {
      if (h.num !== n || h.id === this.corsair) continue;
      for (const v of h.vertices) {
        const b = this.buildings[v];
        if (!b) continue;
        const amt = b.type === 'kasbah' ? 2 : 1;
        gains[b.owner] = gains[b.owner] || emptyRes();
        gains[b.owner][h.res] += amt;
        want[h.res] += amt;
      }
    }
    for (const k of RES) {
      if (want[k] <= this.bank[k]) continue;
      const takers = Object.keys(gains).filter(id => gains[id][k] > 0);
      if (takers.length === 1) gains[takers[0]][k] = this.bank[k];
      else takers.forEach(id => (gains[id][k] = 0));
      this.addLog(`The bank is short of ${RES_NAMES[k]}.`);
    }
    for (const [id, g] of Object.entries(gains)) {
      const pl = this.p(id);
      RES.forEach(k => { pl.res[k] += g[k]; this.bank[k] -= g[k]; });
      if (total(g)) this.addLog(`${pl.name} collects ${fmt(g)}.`, id);
    }
  }
  beginCorsair(after) {
    this.turn.pending = { type: 'corsair' };
    this.turn.afterCorsair = after;
  }
  finishCorsair() {
    this.turn.pending = null;
    this.resetDeadline();
  }
  endTurnNow() {
    const n = this.players.length;
    this.trade = null;
    if (n >= 5) {
      const queue = [];
      for (let k = 1; k < n; k++) queue.push((this.turn.player + k) % n);
      this.phase = 'extra';
      this.extra = { queue, idx: 0, from: this.turn.player };
      this.addLog('Extra build phase: other players may build in turn.');
      this.skipExtraIfNoop();
      this.resetDeadline();
    } else this.startTurn((this.turn.player + 1) % n);
  }
  skipExtraIfNoop() {
    // auto-skip players who cannot afford anything
    while (this.phase === 'extra') {
      const pl = this.players[this.extra.queue[this.extra.idx]];
      const can = ['trail', 'village', 'kasbah', 'scroll'].some(k => has(pl.res, COST[k]));
      if (can) return;
      this.advanceExtra();
    }
  }
  advanceExtra() {
    this.extra.idx++;
    if (this.extra.idx >= this.extra.queue.length) this.startTurn((this.extra.from + 1) % this.players.length);
  }

  // who the game is waiting on
  waitingOn() {
    if (this.phase === 'setup') return [this.currentId()];
    if (this.phase === 'extra') return [this.players[this.extra.queue[this.extra.idx]].id];
    if (this.phase !== 'play') return [];
    const pend = this.turn.pending;
    if (pend?.type === 'discard') return Object.keys(pend.need);
    return [this.currentId()];
  }
  resetDeadline() {
    const t = this.settings.turnTimer;
    this.deadline = t && this.phase !== 'ended' ? Date.now() + t * 1000 : null;
  }

  // ---------- actions ----------
  act(pid, a) {
    if (!a || typeof a.type !== 'string') return 'Bad action';
    const pl = this.p(pid);
    if (!pl) return 'Not in this game';
    if (this.phase === 'ended') return 'The game is over';
    const err = this._act(pl, a);
    if (!err) { this.version++; this.checkWin(); }
    return err;
  }

  _act(pl, a) {
    const pid = pl.id;
    const B = this.board;
    // ---- setup ----
    if (this.phase === 'setup') {
      if (pid !== this.currentId()) return 'Not your turn';
      if (a.type === 'placeVillage' && this.setup.step === 'village') {
        if (!this.legalVillages(pid, true).includes(a.vertex)) return 'You cannot place there';
        this.buildings[a.vertex] = { owner: pid, type: 'village' };
        pl.villagesLeft--;
        this.setup.lastVillage = a.vertex;
        this.setup.step = 'trail';
        if (this.setup.idx >= this.players.length) {
          const g = emptyRes();
          for (const h of B.vertices[a.vertex].hexes) { const r = B.hexes[h].res; if (RES.includes(r) && this.bank[r] > 0) { g[r]++; this.bank[r]--; } }
          RES.forEach(k => (pl.res[k] += g[k]));
          this.addLog(`${pl.name} places a village and collects ${fmt(g)}.`, pid);
        } else this.addLog(`${pl.name} places a village.`, pid);
        return null;
      }
      if (a.type === 'placeTrail' && this.setup.step === 'trail') {
        if (!this.legalTrails(pid).includes(a.edge)) return 'You cannot place there';
        this.trails[a.edge] = pid;
        pl.trailsLeft--;
        this.setup.step = 'village';
        this.setup.lastVillage = null;
        this.setup.idx++;
        if (this.setup.idx >= this.setup.order.length) {
          this.updateCaravan();
          this.startTurn(0);
        } else this.resetDeadline();
        return null;
      }
      return 'Place a ' + this.setup.step + ' first';
    }

    // ---- extra build phase ----
    if (this.phase === 'extra') {
      const cur = this.players[this.extra.queue[this.extra.idx]];
      if (pid !== cur.id) return 'Not your build phase';
      if (a.type === 'pass') { this.advanceExtra(); if (this.phase === 'extra') { this.skipExtraIfNoop(); this.resetDeadline(); } return null; }
      if (['build', 'buyScroll'].includes(a.type)) {
        const e = this.doBuild(pl, a);
        if (!e && this.phase === 'extra') this.resetDeadline();
        return e;
      }
      return 'Only building is allowed in the extra build phase';
    }

    // ---- main play ----
    const isTurn = this.currentId() === pid;
    const pend = this.turn.pending;

    if (a.type === 'discard') {
      if (pend?.type !== 'discard' || !pend.need[pid]) return 'Nothing to discard';
      const d = validRes(a.res);
      if (!d || total(d) !== pend.need[pid] || !has(pl.res, d)) return `Discard exactly ${pend.need[pid]} cards`;
      this.pay(pl, d);
      this.addLog(`${pl.name} discards ${total(d)} cards.`, pid);
      delete pend.need[pid];
      if (!Object.keys(pend.need).length) { this.beginCorsair('rolled'); this.resetDeadline(); }
      return null;
    }

    // trade responses from other players
    if (a.type === 'tradeRespond') {
      if (!this.trade || pid === this.trade.from) return 'No offer to answer';
      if (a.answer === 'decline') { this.trade.responses[pid] = { status: 'decline' }; return null; }
      if (a.answer === 'accept') {
        if (!has(pl.res, this.trade.want)) return "You don't have those cards";
        this.trade.responses[pid] = { status: 'accept' };
        return null;
      }
      if (a.answer === 'counter') {
        const give = validRes(a.give), want = validRes(a.want); // from offerer's perspective
        if (!give || !want || !total(give) || !total(want)) return 'Bad counter-offer';
        if (!has(pl.res, want)) return "You don't have those cards";
        this.trade.responses[pid] = { status: 'counter', give, want };
        return null;
      }
      return 'Bad answer';
    }

    if (!isTurn) return 'Not your turn';

    if (pend?.type === 'discard') return 'Waiting for discards';
    if (pend?.type === 'corsair') {
      if (a.type !== 'moveCorsair') return 'Move the Corsair first';
      if (!this.legalCorsair(pid).includes(a.hex)) return 'The Corsair cannot go there';
      this.corsair = a.hex;
      const h = B.hexes[a.hex];
      this.addLog(`${pl.name} sends the Corsair to a ${h.res === 'dunes' ? 'Dunes' : RES_NAMES[h.res]} ${h.num ?? ''} tile.`, pid);
      const victims = this.stealVictims(pid, a.hex);
      if (victims.length === 0) this.finishCorsair();
      else if (victims.length === 1) { this.steal(pl, victims[0]); this.finishCorsair(); }
      else this.turn.pending = { type: 'steal', victims };
      return null;
    }
    if (pend?.type === 'steal') {
      if (a.type !== 'steal' || !pend.victims.includes(a.target)) return 'Choose a player to steal from';
      this.steal(pl, a.target);
      this.finishCorsair();
      return null;
    }
    if (pend?.type === 'route') {
      if (a.type === 'build' && a.what === 'trail') {
        if (!this.legalTrails(pid).includes(a.edge)) return 'You cannot place a trail there';
        this.trails[a.edge] = pid; pl.trailsLeft--;
        pend.left--;
        this.addLog(`${pl.name} lays a free trail.`, pid);
        this.updateCaravan();
        if (pend.left <= 0 || pl.trailsLeft <= 0 || !this.legalTrails(pid).length) this.turn.pending = null;
        return null;
      }
      if (a.type === 'skipRoute') { this.turn.pending = null; return null; }
      return 'Place your free trails';
    }

    switch (a.type) {
      case 'roll': {
        if (this.turn.rolled) return 'Already rolled';
        const [d1, d2] = this.rollDice();
        const s = d1 + d2;
        this.turn.rolled = true;
        this.lastRoll = [d1, d2];
        this.diceHist[s]++;
        this.addLog(`${pl.name} rolls ${d1} + ${d2} = ${s}.`, pid);
        if (s === 7) {
          const need = {};
          for (const o of this.players) { const c = total(o.res); if (c > this.settings.discardLimit) need[o.id] = Math.floor(c / 2); }
          if (Object.keys(need).length) this.turn.pending = { type: 'discard', need };
          else this.beginCorsair('rolled');
        } else this.produce(s);
        this.resetDeadline();
        return null;
      }
      case 'build': case 'buyScroll':
        if (!this.turn.rolled) return 'Roll first';
        return this.doBuild(pl, a);
      case 'playScroll': return this.playScroll(pl, a);
      case 'bankTrade': {
        if (!this.turn.rolled) return 'Roll first';
        const ratio = this.portRatios(pid);
        if (!RES.includes(a.give) || !RES.includes(a.get) || a.give === a.get) return 'Bad trade';
        const n = Number.isInteger(a.count) && a.count > 0 && a.count < 20 ? a.count : 1;
        if (pl.res[a.give] < ratio[a.give] * n) return `You need ${ratio[a.give] * n} ${RES_NAMES[a.give]}`;
        if (this.bank[a.get] < n) return 'The bank is out of that';
        pl.res[a.give] -= ratio[a.give] * n; this.bank[a.give] += ratio[a.give] * n;
        pl.res[a.get] += n; this.bank[a.get] -= n;
        this.addLog(`${pl.name} trades ${ratio[a.give] * n} ${RES_NAMES[a.give]} with the bank for ${n} ${RES_NAMES[a.get]}.`, pid);
        return null;
      }
      case 'offer': {
        if (!this.turn.rolled) return 'Roll first';
        const give = validRes(a.give), want = validRes(a.want);
        if (!give || !want || !total(give) || !total(want)) return 'Pick cards to give and to get';
        if (!has(pl.res, give)) return "You don't have those cards";
        this.trade = { id: (this.trade?.id || 0) + 1, from: pid, give, want, responses: {} };
        this.addLog(`${pl.name} offers ${fmt(give)} for ${fmt(want)}.`, pid);
        return null;
      }
      case 'cancelOffer': this.trade = null; return null;
      case 'confirmTrade': {
        const t = this.trade;
        if (!t) return 'No open offer';
        const r = t.responses[a.with];
        if (!r || r.status === 'decline') return 'That player has not accepted';
        const other = this.p(a.with);
        const give = r.status === 'counter' ? r.give : t.give;
        const want = r.status === 'counter' ? r.want : t.want;
        if (!has(pl.res, give)) return "You don't have those cards anymore";
        if (!has(other.res, want)) { delete t.responses[a.with]; return `${other.name} no longer has those cards`; }
        RES.forEach(k => { pl.res[k] += want[k] - give[k]; other.res[k] += give[k] - want[k]; });
        this.addLog(`${pl.name} trades ${fmt(give)} with ${other.name} for ${fmt(want)}.`, pid);
        this.trade = null;
        return null;
      }
      case 'endTurn':
        if (!this.turn.rolled) return 'Roll first';
        this.endTurnNow();
        return null;
    }
    return 'Unknown action';
  }

  steal(pl, targetId) {
    const t = this.p(targetId);
    const cards = [];
    RES.forEach(k => { for (let i = 0; i < t.res[k]; i++) cards.push(k); });
    if (!cards.length) return;
    const k = cards[rint(cards.length)];
    t.res[k]--; pl.res[k]++;
    this.addLog(`${pl.name} steals a card from ${t.name}.`, pl.id);
    this.lastSteal = { from: t.id, to: pl.id, res: k, v: this.version + 1 };
  }

  doBuild(pl, a) {
    const pid = pl.id;
    if (a.type === 'buyScroll') {
      if (!this.deck.length) return 'No scrolls left';
      if (!has(pl.res, COST.scroll)) return 'Not enough resources';
      this.pay(pl, COST.scroll);
      pl.scrolls.push({ type: this.deck.pop(), fresh: true });
      this.addLog(`${pl.name} buys a scroll.`, pid);
      return null;
    }
    const what = a.what;
    if (!COST[what] || what === 'scroll') return 'Bad build';
    if (!has(pl.res, COST[what])) return 'Not enough resources';
    if (what === 'trail') {
      if (pl.trailsLeft <= 0) return 'No trails left';
      if (!this.legalTrails(pid).includes(a.edge)) return 'You cannot place a trail there';
      this.pay(pl, COST.trail); this.trails[a.edge] = pid; pl.trailsLeft--;
      this.addLog(`${pl.name} builds a trail.`, pid);
      this.updateCaravan();
      return null;
    }
    if (what === 'village') {
      if (pl.villagesLeft <= 0) return 'No villages left';
      if (!this.legalVillages(pid).includes(a.vertex)) return 'You cannot place a village there';
      this.pay(pl, COST.village); this.buildings[a.vertex] = { owner: pid, type: 'village' }; pl.villagesLeft--;
      this.addLog(`${pl.name} builds a village.`, pid);
      this.updateCaravan();
      return null;
    }
    if (what === 'kasbah') {
      if (pl.kasbahsLeft <= 0) return 'No kasbahs left';
      if (!this.legalKasbahs(pid).includes(a.vertex)) return 'Upgrade one of your villages';
      this.pay(pl, COST.kasbah); this.buildings[a.vertex] = { owner: pid, type: 'kasbah' }; pl.kasbahsLeft--; pl.villagesLeft++;
      this.addLog(`${pl.name} upgrades a village to a kasbah.`, pid);
      return null;
    }
    return 'Bad build';
  }

  playScroll(pl, a) {
    if (this.turn.scrollPlayed) return 'Only one scroll per turn';
    const i = pl.scrolls.findIndex(s => s.type === a.scroll && !s.fresh);
    if (i < 0) return pl.scrolls.some(s => s.type === a.scroll) ? 'You cannot play a scroll the turn you buy it' : "You don't have that scroll";
    const t = a.scroll;
    if (t === 'monument') return 'Monuments count automatically';
    if (t === 'harvest') {
      const pick = validRes(a.res);
      if (!pick || total(pick) !== 2) return 'Pick 2 resources';
      if (!has(this.bank, pick)) return 'The bank does not have those';
      RES.forEach(k => { pl.res[k] += pick[k]; this.bank[k] -= pick[k]; });
      this.addLog(`${pl.name} plays Harvest Festival and takes ${fmt(pick)}.`, pl.id);
    } else if (t === 'decree') {
      if (!RES.includes(a.res)) return 'Pick a resource';
      let n = 0;
      for (const o of this.players) if (o.id !== pl.id) { n += o.res[a.res]; o.res[a.res] = 0; }
      pl.res[a.res] += n;
      this.addLog(`${pl.name} plays Merchant's Decree and collects ${n} ${RES_NAMES[a.res]}.`, pl.id);
    } else if (t === 'route') {
      if (pl.trailsLeft <= 0 || !this.legalTrails(pl.id).length) return 'No place for trails';
      this.turn.pending = { type: 'route', left: Math.min(2, pl.trailsLeft) };
      this.addLog(`${pl.name} plays Caravan Route.`, pl.id);
    } else if (t === 'guard') {
      pl.guards++;
      this.addLog(`${pl.name} plays a Guard.`, pl.id);
      this.updateGuard(pl);
      this.beginCorsair(this.turn.rolled ? 'rolled' : 'pre');
    } else return 'Unknown scroll';
    pl.scrolls.splice(i, 1);
    this.turn.scrollPlayed = true;
    return null;
  }

  // ---------- timer & bots ----------
  // returns true if state changed
  tick(now = Date.now()) {
    if (this.phase === 'ended') return false;
    let changed = false;
    // bots answer open trade offers
    if (this.trade) {
      for (const o of this.players) {
        if (!o.bot || o.id === this.trade.from || this.trade.responses[o.id]) continue;
        const ok = has(o.res, this.trade.want) && total(this.trade.give) >= total(this.trade.want) && rint(3) > 0;
        this.trade.responses[o.id] = { status: ok ? 'accept' : 'decline' };
        changed = true;
      }
    }
    const waiting = this.waitingOn();
    for (const id of waiting) {
      const pl = this.p(id);
      if (!pl.bot) continue;
      if (pl._next && now < pl._next) continue;
      pl._next = now + 450;
      const a = bot.decide(this, pl);
      if (a) { const e = this.act(id, a); if (e) { this.act(id, this.fallback(pl)); } }
      return true;
    }
    if (this.deadline && now >= this.deadline) {
      for (const id of waiting) {
        const pl = this.p(id);
        const a = bot.decide(this, pl, true);
        if (a) { const e = this.act(id, a); if (e) this.act(id, this.fallback(pl)); }
        if (this.phase === 'play' && this.currentId() === id && !this.turn.pending && this.turn.rolled) this.act(id, { type: 'endTurn' });
      }
      this.addLog('Time ran out; moves were made automatically.');
      this.resetDeadline();
      changed = true;
    }
    return changed;
  }
  fallback(pl) {
    if (this.phase === 'extra') return { type: 'pass' };
    if (this.phase === 'play') {
      const p = this.turn.pending;
      if (p?.type === 'route') return { type: 'skipRoute' };
      if (!this.turn.rolled) return { type: 'roll' };
      return { type: 'endTurn' };
    }
    return { type: 'noop' };
  }

  // ---------- views ----------
  viewFor(pid) {
    const me = this.p(pid);
    const cur = this.currentId();
    const waiting = this.waitingOn();
    const pend = this.phase === 'play' ? this.turn.pending : null;
    const v = {
      version: this.version,
      settings: this.settings,
      phase: this.phase,
      board: this.board,
      corsair: this.corsair,
      buildings: this.buildings,
      trails: this.trails,
      awards: this.awards,
      bank: this.bank,
      deckLeft: this.deck.length,
      current: cur,
      waiting,
      deadline: this.deadline,
      lastRoll: this.lastRoll,
      diceHist: this.diceHist,
      log: this.log.slice(-60),
      winner: this.winner,
      setupStep: this.phase === 'setup' ? this.setup.step : null,
      extraPlayer: this.phase === 'extra' ? this.players[this.extra.queue[this.extra.idx]].id : null,
      turn: this.turn ? { rolled: this.turn.rolled, scrollPlayed: this.turn.scrollPlayed, pending: pend ? { ...pend, need: pend.need } : null } : null,
      trade: this.trade,
      players: this.players.map(p => ({
        id: p.id, name: p.name, color: p.color, bot: p.bot, seat: p.seat,
        cards: total(p.res), scrolls: p.scrolls.length, guards: p.guards,
        vp: this.phase === 'ended' || p.id === pid ? this.vp(p) : this.vp(p, false),
        trailLen: p.trailLen, trailsLeft: p.trailsLeft, villagesLeft: p.villagesLeft, kasbahsLeft: p.kasbahsLeft,
        res: this.phase === 'ended' ? p.res : undefined,
      })),
      costs: COST,
    };
    if (this.lastSteal && (this.lastSteal.from === pid || this.lastSteal.to === pid)) v.lastSteal = this.lastSteal;
    if (me) {
      const legal = {};
      const myMove = waiting.includes(pid);
      if (this.phase === 'setup' && cur === pid) {
        if (this.setup.step === 'village') legal.villages = this.legalVillages(pid, true);
        else legal.trails = this.legalTrails(pid);
      }
      const canBuildNow = (this.phase === 'play' && cur === pid && this.turn.rolled && !pend) || (this.phase === 'extra' && myMove);
      if (canBuildNow) {
        if (has(me.res, COST.trail) && me.trailsLeft > 0) legal.trails = this.legalTrails(pid);
        if (has(me.res, COST.village) && me.villagesLeft > 0) legal.villages = this.legalVillages(pid);
        if (has(me.res, COST.kasbah) && me.kasbahsLeft > 0) legal.kasbahs = this.legalKasbahs(pid);
        legal.scroll = has(me.res, COST.scroll) && this.deck.length > 0;
      }
      if (pend?.type === 'route' && cur === pid) legal.trails = this.legalTrails(pid);
      if (pend?.type === 'corsair' && cur === pid) legal.corsair = this.legalCorsair(pid);
      v.me = {
        id: pid, res: me.res, scrolls: me.scrolls.map(s => ({ type: s.type, fresh: !!s.fresh })),
        ratios: this.portRatios(pid), legal,
      };
    }
    return v;
  }
}

module.exports = { Game, COST, SCROLL_NAMES, RES_NAMES, PIPS, total, has, emptyRes };

// Rebuild a Game from JSON saved in storage.
Game.fromJSON = data => Object.assign(Object.create(Game.prototype), data);
