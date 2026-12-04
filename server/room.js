// One private room: lobby, seats, settings, chat and the running game.
// Transport-agnostic: used by the Node server (local dev) and the Cloudflare Durable Object.
const { Game } = require('./game');
const { MAPS } = require('./board');
const { randomId } = require('./rand');

const COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#F5F5F5'];
const BOT_NAMES = ['Amira', 'Youssef', 'Leila', 'Karim', 'Nour', 'Sami', 'Ines', 'Hedi'];
const MAX_PLAYERS = 8;
const MAP_LIST = Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, { name: m.name, players: m.players, art: m.art }]));
const clean = (s, n = 20) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

class Room {
  constructor(code) {
    this.code = code;
    this.host = null;
    this.seats = [];
    this.chat = [];
    this.game = null;
    this.created = false;
    this.touched = Date.now();
    this.settings = { mapId: 'classic', vpTarget: 10, discardLimit: 7, friendlyCorsair: false, turnTimer: 0, dice: 'random' };
  }

  toJSON() {
    return { code: this.code, host: this.host, seats: this.seats, chat: this.chat, created: this.created, touched: this.touched, settings: this.settings, game: this.game };
  }
  static fromJSON(d) {
    const r = new Room(d.code);
    Object.assign(r, d);
    if (d.game) r.game = Game.fromJSON(d.game);
    return r;
  }

  lobbyInfo(online) {
    return {
      code: this.code, host: this.host, settings: this.settings,
      seats: this.seats.map(s => ({ id: s.id, name: s.name, color: s.color, bot: s.bot, online: s.bot || online.has(s.id) })),
      started: !!this.game, maps: MAP_LIST,
    };
  }

  // conns: array of {pid, send(obj)}
  broadcast(conns) {
    const online = new Set(conns.map(c => c.pid).filter(Boolean));
    const lobby = this.lobbyInfo(online);
    const chat = this.chat.slice(-40);
    const views = new Map();
    for (const c of conns) {
      if (!c.pid) continue;
      if (!views.has(c.pid)) views.set(c.pid, this.game ? this.game.viewFor(c.pid) : null);
      c.send({ t: 'update', lobby, view: views.get(c.pid), chat });
    }
    this.touched = Date.now();
  }

  freeColor() { return COLORS.find(c => !this.seats.some(s => s.color === c)); }

  // Handles one client message. Returns { broadcast: bool }.
  // conn: {pid, send(obj), setPid(pid)}
  handle(conn, m) {
    const err = msg => { conn.send({ t: 'error', msg }); return { broadcast: false }; };
    const seatJoined = seat => { conn.setPid(seat.id); conn.send({ t: 'joined', code: this.code, pid: seat.id, token: seat.token }); return { broadcast: true }; };
    if (m.t === 'create') {
      if (this.created) return err('That room code is taken, please try again');
      const seat = { id: randomId(6), token: randomId(16), name: clean(m.name) || 'Host', color: COLORS[0], bot: false };
      this.created = true; this.host = seat.id; this.seats = [seat];
      return seatJoined(seat);
    }
    if (m.t === 'join') {
      if (!this.created) return err('Room not found. Ask your friend for a new link.');
      const mine = m.token && this.seats.find(s => s.token === m.token);
      if (mine) { if (m.name && !this.game) mine.name = clean(m.name); return seatJoined(mine); }
      if (this.game) return err('This game has already started.');
      if (this.seats.length >= MAX_PLAYERS) return err('This room is full (8 players).');
      const seat = { id: randomId(6), token: randomId(16), name: clean(m.name) || 'Player', color: this.freeColor(), bot: false };
      this.seats.push(seat);
      return seatJoined(seat);
    }
    if (m.t === 'ping') { conn.send({ t: 'pong' }); return { broadcast: false }; }
    if (!conn.pid || !this.seats.some(s => s.id === conn.pid)) return err('Join the room first');
    const isHost = this.host === conn.pid;
    const me = this.seats.find(s => s.id === conn.pid);
    switch (m.t) {
      case 'settings': {
        if (!isHost || this.game) return { broadcast: false };
        const s = m.settings || {};
        if (MAPS[s.mapId]) this.settings.mapId = s.mapId;
        if (Number.isInteger(s.vpTarget) && s.vpTarget >= 5 && s.vpTarget <= 20) this.settings.vpTarget = s.vpTarget;
        if (Number.isInteger(s.discardLimit) && s.discardLimit >= 7 && s.discardLimit <= 12) this.settings.discardLimit = s.discardLimit;
        if (typeof s.friendlyCorsair === 'boolean') this.settings.friendlyCorsair = s.friendlyCorsair;
        if ([0, 60, 90, 120, 180].includes(s.turnTimer)) this.settings.turnTimer = s.turnTimer;
        if (['random', 'balanced'].includes(s.dice)) this.settings.dice = s.dice;
        break;
      }
      case 'addBot': {
        if (!isHost || this.game || this.seats.length >= MAX_PLAYERS) return { broadcast: false };
        const name = BOT_NAMES.find(n => !this.seats.some(s => s.name.toLowerCase().startsWith(n.toLowerCase()))) || 'Bot';
        this.seats.push({ id: randomId(6), token: randomId(16), name: name + ' (bot)', color: this.freeColor(), bot: true });
        break;
      }
      case 'kick': {
        if (!isHost || this.game || m.id === this.host) return { broadcast: false };
        this.seats = this.seats.filter(s => s.id !== m.id);
        return { broadcast: true, kicked: m.id };
      }
      case 'leave': {
        if (this.game) return { broadcast: false };
        if (isHost) return err('The host cannot leave the lobby');
        this.seats = this.seats.filter(s => s.id !== conn.pid);
        conn.setPid(null);
        break;
      }
      case 'color': {
        if (this.game || !COLORS.includes(m.color) || this.seats.some(s => s.color === m.color)) return { broadcast: false };
        me.color = m.color;
        break;
      }
      case 'rename': {
        if (this.game) return { broadcast: false };
        me.name = clean(m.name) || 'Player';
        break;
      }
      case 'start': {
        if (!isHost || this.game) return { broadcast: false };
        if (this.seats.length < 2) return err('You need at least 2 players (add a bot to practise)');
        this.game = new Game(this.seats.map(s => ({ id: s.id, name: s.name, color: s.color, bot: s.bot })), this.settings);
        break;
      }
      case 'rematch': {
        if (!isHost || !this.game || this.game.phase !== 'ended') return { broadcast: false };
        this.game = null;
        break;
      }
      case 'takeOver': {
        if (!isHost || !this.game) return { broadcast: false };
        const pl = this.game.p(m.id);
        if (!pl || m.id === this.host) return { broadcast: false };
        pl.bot = !pl.bot;
        this.game.addLog(pl.bot ? `${pl.name} is now played by a bot.` : `${pl.name} is back in control.`);
        break;
      }
      case 'act': {
        if (!this.game) return { broadcast: false };
        const pl = this.game.p(conn.pid);
        if (pl && pl.bot) { pl.bot = false; this.game.addLog(`${pl.name} is back in control.`); }
        const e = this.game.act(conn.pid, m.a);
        if (e) { conn.send({ t: 'error', msg: e }); return { broadcast: false }; }
        break;
      }
      case 'chat': {
        const text = clean(m.text, 200);
        if (!text) return { broadcast: false };
        this.chat.push({ from: me.name, color: me.color, text, t: Date.now() });
        if (this.chat.length > 100) this.chat.shift();
        break;
      }
      case 'emote': {
        const e = ['👍', '😂', '😮', '😡', '🎉', '🤝'].includes(m.e) ? m.e : null;
        if (!e) return { broadcast: false };
        this.emote = { pid: conn.pid, e, t: Date.now() };
        return { broadcast: false, emote: this.emote };
      }
      default: return { broadcast: false };
    }
    return { broadcast: true };
  }

  // Advances bots and turn timers. Returns true when state changed.
  tick(now = Date.now()) {
    if (!this.game) return false;
    const v = this.game.version;
    const changed = this.game.tick(now);
    return changed || this.game.version !== v;
  }
  // When the room next needs a tick without any player input (ms timestamp), or null.
  nextWake(now = Date.now()) {
    const g = this.game;
    if (!g || g.phase === 'ended') return null;
    const botTurn = g.waitingOn().some(id => g.p(id)?.bot) || (g.trade && g.players.some(p => p.bot && !g.trade.responses[p.id] && p.id !== g.trade.from));
    if (botTurn) return now + 500;
    return g.deadline || null;
  }
}

module.exports = { Room, COLORS };
