// HTTP + WebSocket server. Private rooms only: create a room, share the link.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');
const { MAPS } = require('./board');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, '..', 'public');
const COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#F5F5F5'];
const BOT_NAMES = ['Amira', 'Youssef', 'Leila', 'Karim', 'Nour', 'Sami', 'Ines', 'Hedi'];
const MAX_PLAYERS = 8;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const rooms = new Map();
const newId = (n = 10) => crypto.randomBytes(n).toString('base64url');
function roomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const clean = (s, n = 20) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/health') { res.end('ok'); return; }
  if (url === '/maps') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, { name: m.name, players: m.players }])))); return; }
  if (url === '/' || url.startsWith('/r/')) url = '/index.html';
  const file = path.normalize(path.join(PUB, url));
  if (!file.startsWith(PUB)) { res.statusCode = 403; res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; res.end('Not found'); return; }
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
    res.setHeader('cache-control', 'no-cache');
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

function lobbyInfo(room) {
  return {
    code: room.code, host: room.host, settings: room.settings,
    seats: room.seats.map(s => ({ id: s.id, name: s.name, color: s.color, bot: s.bot, online: s.bot || (room.clients.get(s.id)?.size > 0) })),
    started: !!room.game, maps: Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, { name: m.name, players: m.players }])),
  };
}
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(room) {
  const lobby = lobbyInfo(room);
  for (const [pid, set] of room.clients) {
    const view = room.game ? room.game.viewFor(pid) : null;
    for (const ws of set) send(ws, { t: 'update', lobby, view, chat: room.chat.slice(-40) });
  }
  room.touched = Date.now();
}

function attach(ws, room, seat) {
  ws.room = room; ws.pid = seat.id;
  if (!room.clients.has(seat.id)) room.clients.set(seat.id, new Set());
  room.clients.get(seat.id).add(ws);
  send(ws, { t: 'joined', code: room.code, pid: seat.id, token: seat.token });
  broadcast(room);
}

function freeColor(room) { return COLORS.find(c => !room.seats.some(s => s.color === c)); }

wss.on('connection', ws => {
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    const err = msg => send(ws, { t: 'error', msg });
    try {
      switch (m.t) {
        case 'create': {
          const code = roomCode();
          const seat = { id: newId(6), token: newId(16), name: clean(m.name) || 'Host', color: COLORS[0], bot: false };
          const r = { code, host: seat.id, seats: [seat], clients: new Map(), chat: [], game: null, touched: Date.now(),
            settings: { mapId: 'classic', vpTarget: 10, discardLimit: 7, friendlyCorsair: false, turnTimer: 0, dice: 'random' } };
          rooms.set(code, r);
          attach(ws, r, seat);
          return;
        }
        case 'join': {
          const r = rooms.get(String(m.code || '').toUpperCase());
          if (!r) return err('Room not found. Ask your friend for a new link.');
          const mine = m.token && r.seats.find(s => s.token === m.token);
          if (mine) { if (m.name && !r.game) mine.name = clean(m.name); return attach(ws, r, mine); }
          if (r.game) return err('This game has already started.');
          if (r.seats.length >= MAX_PLAYERS) return err('This room is full (8 players).');
          const seat = { id: newId(6), token: newId(16), name: clean(m.name) || 'Player', color: freeColor(r), bot: false };
          r.seats.push(seat);
          return attach(ws, r, seat);
        }
      }
      if (!room) return err('Join a room first');
      const isHost = room.host === ws.pid;
      switch (m.t) {
        case 'settings': {
          if (!isHost || room.game) return;
          const s = m.settings || {};
          if (MAPS[s.mapId]) room.settings.mapId = s.mapId;
          if (Number.isInteger(s.vpTarget) && s.vpTarget >= 5 && s.vpTarget <= 20) room.settings.vpTarget = s.vpTarget;
          if (Number.isInteger(s.discardLimit) && s.discardLimit >= 7 && s.discardLimit <= 12) room.settings.discardLimit = s.discardLimit;
          if (typeof s.friendlyCorsair === 'boolean') room.settings.friendlyCorsair = s.friendlyCorsair;
          if ([0, 60, 90, 120, 180].includes(s.turnTimer)) room.settings.turnTimer = s.turnTimer;
          if (['random', 'balanced'].includes(s.dice)) room.settings.dice = s.dice;
          break;
        }
        case 'addBot': {
          if (!isHost || room.game || room.seats.length >= MAX_PLAYERS) return;
          const name = BOT_NAMES.find(n => !room.seats.some(s => s.name.toLowerCase().startsWith(n.toLowerCase()))) || 'Bot';
          room.seats.push({ id: newId(6), token: newId(16), name: name + ' (bot)', color: freeColor(room), bot: true });
          break;
        }
        case 'kick': {
          if (!isHost || room.game || m.id === room.host) return;
          room.seats = room.seats.filter(s => s.id !== m.id);
          const set = room.clients.get(m.id);
          if (set) for (const w of set) { send(w, { t: 'kicked' }); w.room = null; }
          room.clients.delete(m.id);
          break;
        }
        case 'leave': {
          if (room.game) return;
          if (ws.pid === room.host) return err('The host cannot leave the lobby; close the room instead');
          room.seats = room.seats.filter(s => s.id !== ws.pid);
          room.clients.delete(ws.pid);
          ws.room = null;
          break;
        }
        case 'color': {
          if (room.game || !COLORS.includes(m.color) || room.seats.some(s => s.color === m.color)) return;
          room.seats.find(s => s.id === ws.pid).color = m.color;
          break;
        }
        case 'rename': {
          if (room.game) return;
          room.seats.find(s => s.id === ws.pid).name = clean(m.name) || 'Player';
          break;
        }
        case 'start': {
          if (!isHost || room.game) return;
          if (room.seats.length < 2) return err('You need at least 2 players (add a bot to practise)');
          room.game = new Game(room.seats.map(s => ({ id: s.id, name: s.name, color: s.color, bot: s.bot })), room.settings);
          break;
        }
        case 'rematch': {
          if (!isHost || !room.game || room.game.phase !== 'ended') return;
          room.game = null;
          break;
        }
        case 'takeOver': {
          // host can hand a disconnected player's seat to a bot so the game keeps going
          if (!isHost || !room.game) return;
          const pl = room.game.p(m.id);
          if (!pl || m.id === room.host) return;
          pl.bot = !pl.bot;
          room.game.addLog(pl.bot ? `${pl.name} is now played by a bot.` : `${pl.name} is back in control.`);
          break;
        }
        case 'act': {
          if (!room.game) return;
          const pl = room.game.p(ws.pid);
          if (pl && pl.bot) { pl.bot = false; room.game.addLog(`${pl.name} is back in control.`); }
          const e = room.game.act(ws.pid, m.a);
          if (e) err(e);
          break;
        }
        case 'chat': {
          const text = clean(m.text, 200);
          if (!text) return;
          const seat = room.seats.find(s => s.id === ws.pid);
          room.chat.push({ from: seat?.name, color: seat?.color, text, t: Date.now() });
          if (room.chat.length > 100) room.chat.shift();
          break;
        }
        case 'ping': return send(ws, { t: 'pong' });
        default: return;
      }
      broadcast(room);
    } catch (e) {
      console.error(e);
      err('Server error');
    }
  });
  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    room.clients.get(ws.pid)?.delete(ws);
    broadcast(room);
  });
});

// game clock: bots and turn timers
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.touched > 6 * 3600e3) { rooms.delete(code); continue; }
    if (!room.game) continue;
    const v = room.game.version;
    let changed = false;
    try { changed = room.game.tick(now); } catch (e) { console.error(e); }
    if (changed || room.game.version !== v) broadcast(room);
  }
}, 200);

server.listen(PORT, () => console.log(`Caravan Coast on http://localhost:${PORT}`));
module.exports = server;
