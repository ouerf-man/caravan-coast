// Local development server (Node). Production runs on Cloudflare Workers: see worker/index.js.
// Same URL scheme as the Worker: static files from public/, WebSocket at /ws/<CODE> or /ws/new.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Room } = require('./room');
const { roomCode } = require('./rand');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

const rooms = new Map(); // code -> { room, conns:Set }

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/health') { res.end('ok'); return; }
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

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
server.on('upgrade', (req, sock, head) => {
  const m = req.url.match(/^\/ws\/(new|[A-Z0-9]{5})(\?|$)/i);
  if (!m) { sock.destroy(); return; }
  let code = m[1].toUpperCase();
  if (code === 'NEW') { do { code = roomCode(); } while (rooms.has(code)); }
  wss.handleUpgrade(req, sock, head, ws => onConnect(ws, code));
});

function entry(code) {
  if (!rooms.has(code)) rooms.set(code, { room: new Room(code), conns: new Set() });
  return rooms.get(code);
}
const connList = e => [...e.conns].map(c => c.conn);

function onConnect(ws, code) {
  const e = entry(code);
  const conn = {
    pid: null,
    send: obj => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); },
    setPid: pid => { conn.pid = pid; },
  };
  const rec = { ws, conn };
  e.conns.add(rec);
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    try {
      const r = e.room.handle(conn, m);
      if (r.kicked) for (const c of e.conns) if (c.conn.pid === r.kicked) { c.conn.send({ t: 'kicked' }); c.conn.pid = null; }
      if (r.emote) for (const c of connList(e)) c.send({ t: 'emote', ...r.emote });
      if (r.broadcast) e.room.broadcast(connList(e));
    } catch (err) { console.error(err); conn.send({ t: 'error', msg: 'Server error' }); }
  });
  ws.on('close', () => { e.conns.delete(rec); e.room.broadcast(connList(e)); });
}

setInterval(() => {
  const now = Date.now();
  for (const [code, e] of rooms) {
    if (now - e.room.touched > 6 * 3600e3 || (!e.room.created && !e.conns.size)) { rooms.delete(code); continue; }
    try { if (e.room.tick(now)) e.room.broadcast(connList(e)); } catch (err) { console.error(err); }
  }
}, 200);

server.listen(PORT, () => console.log(`Caravan Coast on http://localhost:${PORT}`));
module.exports = server;
