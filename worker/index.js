// Cloudflare Worker entry: static files come from public/ (Workers Static Assets),
// and each room is a Durable Object holding its sockets and game state.
import { DurableObject } from 'cloudflare:workers';
import roomMod from '../server/room.js';
import randMod from '../server/rand.js';
const { Room } = roomMod;
const { roomCode } = randMod;

const IDLE_CLEANUP_MS = 48 * 3600e3;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    const m = url.pathname.match(/^\/ws\/(new|[A-Z0-9]{5})$/i);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const code = m[1].toUpperCase() === 'NEW' ? roomCode() : m[1].toUpperCase();
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const fwd = new Request(request);
      fwd.headers.set('x-room-code', code);
      return stub.fetch(fwd);
    }
    return env.ASSETS.fetch(request);
  },
};

export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.timer = null;
    ctx.blockConcurrencyWhile(async () => {
      const d = await ctx.storage.get('room');
      if (d) this.room = Room.fromJSON(d);
    });
  }

  async fetch(request) {
    const code = request.headers.get('x-room-code');
    if (!this.room) this.room = new Room(code);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: null });
    this.kick();
    return new Response(null, { status: 101, webSocket: client });
  }

  conn(ws) {
    const att = ws.deserializeAttachment() || {};
    const c = {
      pid: att.pid || null,
      send: obj => { try { ws.send(JSON.stringify(obj)); } catch {} },
      setPid: pid => { c.pid = pid; ws.serializeAttachment({ pid }); },
    };
    return c;
  }
  conns() { return this.ctx.getWebSockets().map(ws => this.conn(ws)); }

  async save() { await this.ctx.storage.put('room', JSON.parse(JSON.stringify(this.room))); }

  async webSocketMessage(ws, raw) {
    if (!this.room) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const conn = this.conn(ws);
    let r;
    try { r = this.room.handle(conn, m); } catch (e) { console.error(e); conn.send({ t: 'error', msg: 'Server error' }); return; }
    if (r.kicked) for (const w of this.ctx.getWebSockets()) { const c = this.conn(w); if (c.pid === r.kicked) { c.send({ t: 'kicked' }); c.setPid(null); } }
    if (r.emote) for (const c of this.conns()) c.send({ t: 'emote', ...r.emote });
    if (r.broadcast) {
      this.room.broadcast(this.conns());
      await this.save();
      await this.schedule();
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch {}
    if (this.room?.created) this.room.broadcast(this.conns().filter(c => c.pid));
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }

  // Bots move with an in-memory timer (no storage writes); turn timers and cleanup use the alarm.
  kick() {
    if (this.timer || !this.room) return;
    const step = async () => {
      this.timer = null;
      const now = Date.now();
      const wake = this.room.nextWake(now);
      if (this.room.tick(now)) { this.room.broadcast(this.conns()); await this.save(); }
      const next = this.room.nextWake(Date.now());
      if (next && next - Date.now() <= 1000) this.timer = setTimeout(step, Math.max(100, next - Date.now()));
      else await this.schedule();
      return wake;
    };
    this.timer = setTimeout(step, 300);
  }

  async schedule() {
    const now = Date.now();
    const next = this.room?.nextWake(now);
    if (next && next - now <= 1000) { this.kick(); return; }
    const at = next || now + IDLE_CLEANUP_MS;
    const cur = await this.ctx.storage.getAlarm();
    if (cur !== at) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    if (!this.room) return;
    const now = Date.now();
    if (now - this.room.touched >= IDLE_CLEANUP_MS && this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    if (this.room.tick(now)) { this.room.broadcast(this.conns()); await this.save(); }
    await this.schedule();
  }
}
