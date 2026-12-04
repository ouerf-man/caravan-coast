// Caravan Coast client. All names players see live in TEXT so the theme can be changed in one place.
'use strict';
const TEXT = {
  game: 'Caravan Coast',
  res: { cedar: 'Cedar', clay: 'Clay', wool: 'Wool', dates: 'Dates', salt: 'Salt' },
  icon: { cedar: '🌲', clay: '🧱', wool: '🐐', dates: '🌴', salt: '🧂', dunes: '🏜️', any: '⚖️' },
  trail: 'Trail', village: 'Village', kasbah: 'Kasbah', scroll: 'Scroll', corsair: 'Corsair',
  scrolls: {
    guard: ['Guard', 'Move the Corsair and steal a card. Counts toward Strongest Guard.'],
    route: ['Caravan Route', 'Build 2 trails for free.'],
    harvest: ['Harvest Festival', 'Take any 2 resources from the bank.'],
    decree: ["Merchant's Decree", 'Name a resource. Every player gives you all of theirs.'],
    monument: ['Monument', 'Worth 1 hidden point. Counts automatically.'],
  },
  awards: { caravan: 'Grand Caravan', guard: 'Strongest Guard' },
};
const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];
const TILE = { cedar: '#3f7d4e', clay: '#c8693f', wool: '#a8cf6a', dates: '#e3b04b', salt: '#d9dee3', dunes: '#ead39c' };
const CARD = { cedar: '#7fbf8e', clay: '#ee9a72', wool: '#c9e79a', dates: '#f3cd77', salt: '#eef1f4' };
const COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#F5F5F5'];
const SC = 50; // board scale

const S = {
  screen: 'home', code: null, pid: null, lobby: null, view: null, chat: [], mode: null, sheet: null,
  draft: null, vb: null, ws: null, connected: false, seenSteal: 0, seenChat: 0, unread: 0, logTab: 'log',
};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const emptyRes = () => ({ cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 });
const tot = r => RES.reduce((s, k) => s + (r?.[k] || 0), 0);
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), ms);
}

// ---------------- connection ----------------
function connect() {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  S.ws = ws;
  ws.onopen = () => {
    S.connected = true;
    const code = S.code || roomFromUrl();
    const token = code && store.get('cc:' + code);
    if (code && token) send({ t: 'join', code, token });
    render();
  };
  ws.onclose = () => { S.connected = false; render(); setTimeout(connect, 1500); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'joined') {
      S.code = m.code; S.pid = m.pid; store.set('cc:' + m.code, m.token);
      if (location.pathname !== '/r/' + m.code) history.replaceState(null, '', '/r/' + m.code);
    } else if (m.t === 'update') {
      const prevVersion = S.view?.version;
      S.lobby = m.lobby; S.view = m.view; S.chat = m.chat || [];
      if (S.chat.length > S.seenChat && !(S.sheet === 'log' && S.logTab === 'chat')) S.unread = S.chat.length - S.seenChat;
      S.screen = m.view ? 'game' : 'lobby';
      if (m.view) onGameUpdate(prevVersion);
    } else if (m.t === 'error') toast(m.msg);
    else if (m.t === 'kicked') { S.code = null; S.screen = 'home'; history.replaceState(null, '', '/'); toast('You were removed from the room'); }
    render();
  };
}
function send(m) { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(m)); else toast('Reconnecting…'); }
function act(a) { send({ t: 'act', a }); }
function roomFromUrl() { const m = location.pathname.match(/^\/r\/([A-Z0-9]{5})/i); return m ? m[1].toUpperCase() : null; }

function onGameUpdate() {
  const v = S.view;
  if (v.lastSteal && v.lastSteal.v !== S.seenSteal) {
    S.seenSteal = v.lastSteal.v;
    const other = pName(v.lastSteal.from === S.pid ? v.lastSteal.to : v.lastSteal.from);
    toast(v.lastSteal.from === S.pid ? `${other} stole your ${TEXT.icon[v.lastSteal.res]} ${TEXT.res[v.lastSteal.res]}` : `You stole ${TEXT.icon[v.lastSteal.res]} ${TEXT.res[v.lastSteal.res]} from ${other}`);
  }
  const pend = v.turn?.pending;
  const needDiscard = pend?.type === 'discard' && pend.need[S.pid];
  if (needDiscard && S.sheet !== 'discard') { S.sheet = 'discard'; S.draft = emptyRes(); }
  if (!needDiscard && S.sheet === 'discard') S.sheet = null;
  if (pend?.type === 'steal' && v.current === S.pid) S.sheet = 'steal';
  else if (S.sheet === 'steal') S.sheet = null;
  if (v.phase === 'ended' && S.sheet !== 'log') S.sheet = 'ended';
  if (S.sheet === 'ended' && v.phase !== 'ended') S.sheet = null;
  // drop build mode when it is no longer legal
  if (S.mode) {
    const L = v.me?.legal || {};
    const ok = S.mode === 'trail' ? L.trails?.length : S.mode === 'village' ? L.villages?.length : L.kasbahs?.length;
    if (!ok) S.mode = null;
  }
}
const pName = id => esc(S.view?.players.find(p => p.id === id)?.name || S.lobby?.seats.find(s => s.id === id)?.name || '?');
const pColor = id => S.view?.players.find(p => p.id === id)?.color || '#888';

// ---------------- rendering ----------------
function render() {
  // keep focus/typing across re-renders
  const ae = document.activeElement;
  const keep = ae && ae.id ? { id: ae.id, val: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
  const app = $('#app');
  if (S.screen === 'home') app.innerHTML = homeHTML();
  else if (S.screen === 'lobby') app.innerHTML = lobbyHTML();
  else { renderGame(); }
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el && el !== ae) { if (el.tagName === 'INPUT') { el.value = keep.val; try { el.setSelectionRange(keep.s, keep.e); } catch {} } el.focus(); }
  }
}

const logoSVG = `<svg viewBox="0 0 100 100"><polygon points="50,6 89,28 89,72 50,94 11,72 11,28" fill="#e3b04b" stroke="#fff3d6" stroke-width="4"/><path d="M28 70h44l-6-18H34z" fill="#7a3b1d"/><path d="M40 52V34l10-8 10 8v18" fill="#c8693f"/><path d="M47 52v-9h6v9" fill="#2a1a05"/></svg>`;

function homeHTML() {
  const code = roomFromUrl();
  const name = store.get('cc:name') || '';
  return `<div class="center">
    <div class="hero">${logoSVG}<h1>${TEXT.game}</h1><div class="muted">Build trails, trade goods and grow your villages into kasbahs. Private rooms for 2 to 8 friends.</div></div>
    <div class="card">
      <label for="name">Your name</label>
      <input id="name" maxlength="20" placeholder="e.g. Raed" value="${esc(name)}" autocomplete="nickname">
      ${code ? `<p>You're joining room <b>${code}</b>.</p><button class="primary" style="width:100%" data-do="join">Join room</button>
        <p class="small muted" style="text-align:center"><a href="/" style="color:inherit">or create your own room</a></p>`
      : `<div style="margin-top:14px"><button class="primary" style="width:100%" data-do="create">Create a private room</button></div>
        <label for="joincode">Have a code?</label>
        <div class="row"><input id="joincode" maxlength="5" placeholder="ABCDE" style="text-transform:uppercase"><button data-do="joincode">Join</button></div>`}
    </div>
    <p class="small muted" style="text-align:center">${S.connected ? 'Connected' : 'Connecting…'} · No sign-up needed</p>
  </div>`;
}

function lobbyHTML() {
  const L = S.lobby; if (!L) return '';
  const host = L.host === S.pid;
  const me = L.seats.find(s => s.id === S.pid);
  const link = location.origin + '/r/' + L.code;
  const st = L.settings;
  const mapOpts = Object.entries(L.maps).map(([k, m]) => `<option value="${k}" ${st.mapId === k ? 'selected' : ''}>${esc(m.name)} (${m.players} players)</option>`).join('');
  const dis = host ? '' : 'disabled';
  const n = L.seats.length;
  const rec = L.maps[st.mapId]?.players || '';
  const [lo, hi] = rec.split('-').map(Number);
  const warn = n > hi ? `This map is meant for ${rec} players. A bigger map will play better.` : n < lo ? `This map is meant for ${rec} players.` : '';
  return `<div class="center">
    <div class="card" style="text-align:center">
      <div class="muted small">Room code</div><div class="code">${L.code}</div>
      <div class="row" style="margin-top:10px"><button class="primary grow" data-do="share">Share invite link</button><button data-do="copy">Copy</button></div>
      <div class="small muted" style="margin-top:6px;word-break:break-all">${esc(link)}</div>
    </div>
    <div class="card">
      <h2>Players (${n}/8)</h2>
      ${L.seats.map(s => `<div class="seat"><span class="dot" style="background:${s.color}"></span>
        <span class="grow">${esc(s.name)} ${s.id === L.host ? '<span class="badge">HOST</span>' : ''} ${s.id === S.pid ? '<span class="muted small">(you)</span>' : ''} ${!s.online ? '<span class="muted small">offline</span>' : ''}</span>
        ${host && s.id !== L.host ? `<button data-do="kick" data-id="${s.id}" style="padding:6px 10px;min-height:34px">Remove</button>` : ''}</div>`).join('')}
      ${host ? `<button style="width:100%;margin-top:10px" data-do="addBot" ${n >= 8 ? 'disabled' : ''}>+ Add a bot</button>` : ''}
      ${me ? `<label>Your color</label><div class="swatches">${COLORS.map(c => {
        const taken = L.seats.some(s => s.color === c && s.id !== S.pid);
        return `<button style="background:${c}" class="${me.color === c ? 'on' : ''}" data-do="color" data-c="${c}" ${taken ? 'disabled' : ''} aria-label="color ${c}"></button>`;
      }).join('')}</div>` : ''}
    </div>
    <div class="card">
      <h2>Game settings ${host ? '' : '<span class="small muted">(host picks)</span>'}</h2>
      <label for="s-map">Map</label><select id="s-map" data-set="mapId" ${dis}>${mapOpts}</select>
      ${warn ? `<div class="small" style="color:var(--accent);margin-top:4px">${warn}</div>` : ''}
      <div class="grid2">
        <div><label for="s-vp">Points to win</label><select id="s-vp" data-set="vpTarget" data-num ${dis}>${[8, 10, 12, 13, 14, 15].map(x => `<option ${st.vpTarget === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div><label for="s-timer">Turn timer</label><select id="s-timer" data-set="turnTimer" data-num ${dis}>${[[0, 'Off'], [60, '60 s'], [90, '90 s'], [120, '2 min'], [180, '3 min']].map(([v, l]) => `<option value="${v}" ${st.turnTimer === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label for="s-dice">Dice</label><select id="s-dice" data-set="dice" ${dis}><option value="random" ${st.dice === 'random' ? 'selected' : ''}>Random</option><option value="balanced" ${st.dice === 'balanced' ? 'selected' : ''}>Balanced deck</option></select></div>
        <div><label for="s-discard">Discard above</label><select id="s-discard" data-set="discardLimit" data-num ${dis}>${[7, 8, 9, 10].map(x => `<option ${st.discardLimit === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      </div>
      <label class="toggle"><input type="checkbox" data-set="friendlyCorsair" ${st.friendlyCorsair ? 'checked' : ''} ${dis}> Friendly ${TEXT.corsair}: it won't target players with 2 points or fewer</label>
      ${n >= 5 ? `<p class="small muted">With 5 or more players, everyone gets a short build-only phase after each turn.</p>` : ''}
    </div>
    ${host ? `<button class="primary" style="width:100%" data-do="start" ${n < 2 ? 'disabled' : ''}>Start game</button>${n < 2 ? '<p class="small muted" style="text-align:center">Invite a friend or add a bot to start.</p>' : ''}`
      : `<p class="muted" style="text-align:center">Waiting for the host to start…</p><button style="width:100%" data-do="leave">Leave room</button>`}
    ${rulesCard()}
  </div>`;
}

function rulesCard() {
  const c = (o) => Object.entries(o).map(([k, n]) => TEXT.icon[k].repeat(n)).join('');
  return `<details class="card"><summary><b>How to play</b></summary>
    <p>Each turn, roll two dice. Every tile showing that number pays its resource to each ${TEXT.village} (1) and ${TEXT.kasbah} (2) on its corners.</p>
    <p><b>Build</b>: ${TEXT.trail} ${c({ cedar: 1, clay: 1 })} · ${TEXT.village} ${c({ cedar: 1, clay: 1, wool: 1, dates: 1 })} · ${TEXT.kasbah} ${c({ dates: 2, salt: 3 })} · ${TEXT.scroll} ${c({ wool: 1, dates: 1, salt: 1 })}</p>
    <p>Villages need a free corner with no building next to it, connected to your trails. A ${TEXT.kasbah} upgrades one of your villages.</p>
    <p><b>Rolling 7</b>: anyone holding more cards than the limit discards half. Then the roller moves the ${TEXT.corsair}, which blocks that tile, and steals a card from someone next to it.</p>
    <p><b>Trade</b> with players, or with the bank at 4:1. Ports on the coast give 3:1, or 2:1 for their resource.</p>
    <p><b>Points</b>: ${TEXT.village} 1, ${TEXT.kasbah} 2, Monument 1, ${TEXT.awards.caravan} (longest trail, 5 or more) 2, ${TEXT.awards.guard} (3 or more Guards played) 2.</p>
  </details>`;
}

// ---------- game ----------
function boardBounds(b) {
  const xs = [...b.hexes, ...b.sea].map(h => h.x), ys = [...b.hexes, ...b.sea].map(h => h.y);
  const pad = 0.3;
  return { x: (Math.min(...xs) - 0.6 - pad) * SC, y: (Math.min(...ys) - 0.7 - pad) * SC, w: (Math.max(...xs) - Math.min(...xs) + 1.2 + 2 * pad) * SC, h: (Math.max(...ys) - Math.min(...ys) + 1.4 + 2 * pad) * SC };
}
function hexPoints(x, y, r = 1) {
  const pts = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); pts.push(((x + r * Math.cos(a)) * SC).toFixed(1) + ',' + ((y + r * Math.sin(a)) * SC).toFixed(1)); }
  return pts.join(' ');
}
function pipDots(n) { const p = n ? 6 - Math.abs(7 - n) : 0; return '•'.repeat(p); }

function boardSVG() {
  const v = S.view, b = v.board, L = v.me?.legal || {};
  const my = v.current === S.pid || v.extraPlayer === S.pid;
  const pend = v.turn?.pending;
  let showV = [], showE = [], showK = [], showH = [];
  if (v.phase === 'setup' && my) { showV = L.villages || []; showE = L.trails || []; }
  else if (pend?.type === 'route' && my) showE = L.trails || [];
  else if (pend?.type === 'corsair' && my) showH = L.corsair || [];
  else if (S.mode === 'trail') showE = L.trails || [];
  else if (S.mode === 'village') showV = L.villages || [];
  else if (S.mode === 'kasbah') showK = L.kasbahs || [];
  const out = [];
  out.push(`<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.2" flood-opacity=".5"/></filter></defs>`);
  for (const s of b.sea) out.push(`<polygon points="${hexPoints(s.x, s.y, 1.0)}" fill="${s.lake ? '#3d93b0' : '#2b7a99'}" stroke="#ffffff14" stroke-width="1"/>`);
  for (const h of b.hexes) {
    const hl = showH.includes(h.id);
    out.push(`<g ${hl ? `data-hex="${h.id}" style="cursor:pointer"` : ''}>
      <polygon points="${hexPoints(h.x, h.y, 0.97)}" fill="${TILE[h.res]}" stroke="#f6e7c8" stroke-width="2.5"/>
      <text x="${h.x * SC}" y="${(h.y - 0.38) * SC}" font-size="20" text-anchor="middle" dominant-baseline="middle">${TEXT.icon[h.res]}</text>
      ${h.num ? `<circle cx="${h.x * SC}" cy="${(h.y + 0.17) * SC}" r="15" fill="#fff7e8" stroke="#0004"/>
        <text x="${h.x * SC}" y="${(h.y + 0.13) * SC}" font-size="${h.num === 6 || h.num === 8 ? 16 : 14}" font-weight="800" text-anchor="middle" dominant-baseline="middle" fill="${h.num === 6 || h.num === 8 ? '#c0392b' : '#2a1a05'}">${h.num}</text>
        <text x="${h.x * SC}" y="${(h.y + 0.36) * SC}" font-size="9" text-anchor="middle" dominant-baseline="middle" fill="${h.num === 6 || h.num === 8 ? '#c0392b' : '#2a1a05'}">${pipDots(h.num)}</text>` : ''}
      ${hl ? `<polygon points="${hexPoints(h.x, h.y, 0.9)}" fill="#fff3" stroke="#fff" stroke-width="3" stroke-dasharray="6 4"/>` : ''}
    </g>`);
  }
  // ports
  for (const p of b.ports) {
    for (const vid of p.vertices) { const vv = b.vertices[vid]; out.push(`<line x1="${p.x * SC}" y1="${p.y * SC}" x2="${vv.x * SC}" y2="${vv.y * SC}" stroke="#f6e7c8" stroke-width="3" stroke-dasharray="3 3"/>`); }
    out.push(`<circle cx="${p.x * SC}" cy="${p.y * SC}" r="15" fill="${p.type === 'any' ? '#fff7e8' : CARD[p.type]}" stroke="#123a4a" stroke-width="2"/>
      <text x="${p.x * SC}" y="${(p.y - 0.09) * SC}" font-size="11" text-anchor="middle" dominant-baseline="middle">${TEXT.icon[p.type]}</text>
      <text x="${p.x * SC}" y="${(p.y + 0.15) * SC}" font-size="9" font-weight="800" text-anchor="middle" dominant-baseline="middle" fill="#2a1a05">${p.type === 'any' ? '3:1' : '2:1'}</text>`);
  }
  // corsair
  const ch = b.hexes[v.corsair];
  out.push(`<g filter="url(#sh)"><circle cx="${(ch.x + 0.42) * SC}" cy="${(ch.y + 0.1) * SC}" r="13" fill="#1d1d1d" stroke="#e0674b" stroke-width="2.5"/>
    <text x="${(ch.x + 0.42) * SC}" y="${(ch.y + 0.11) * SC}" font-size="14" text-anchor="middle" dominant-baseline="middle">🏴‍☠️</text></g>`);
  // trails
  for (const [eid, owner] of Object.entries(v.trails)) {
    const e = b.edges[eid], a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    const x1 = (a.x + (c.x - a.x) * 0.15) * SC, y1 = (a.y + (c.y - a.y) * 0.15) * SC, x2 = (c.x + (a.x - c.x) * 0.15) * SC, y2 = (c.y + (a.y - c.y) * 0.15) * SC;
    out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1b1b1b" stroke-width="10" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${pColor(owner)}" stroke-width="6.5" stroke-linecap="round"/>`);
  }
  for (const eid of showE) {
    const e = b.edges[eid], a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    out.push(`<g data-edge="${eid}" style="cursor:pointer"><line x1="${a.x * SC}" y1="${a.y * SC}" x2="${c.x * SC}" y2="${c.y * SC}" stroke="transparent" stroke-width="22"/>
      <line x1="${(a.x + (c.x - a.x) * .2) * SC}" y1="${(a.y + (c.y - a.y) * .2) * SC}" x2="${(c.x + (a.x - c.x) * .2) * SC}" y2="${(c.y + (a.y - c.y) * .2) * SC}" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-dasharray="4 5" opacity=".95"/></g>`);
  }
  // buildings
  for (const [vid, bl] of Object.entries(v.buildings)) {
    const p = b.vertices[vid], x = p.x * SC, y = p.y * SC, col = pColor(bl.owner);
    const hl = showK.includes(+vid);
    if (bl.type === 'village') out.push(`<g ${hl ? `data-vertex="${vid}" style="cursor:pointer"` : ''} filter="url(#sh)"><path d="M${x - 9} ${y + 8}v-10l9-8 9 8v10z" fill="${col}" stroke="#1b1b1b" stroke-width="2.2" stroke-linejoin="round"/>${hl ? `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="4 3"/>` : ''}</g>`);
    else out.push(`<g filter="url(#sh)"><path d="M${x - 13} ${y + 10}v-12h5v-6l4-4 4 4v6h8v-4l4-4 4 4v16z" fill="${col}" stroke="#1b1b1b" stroke-width="2.2" stroke-linejoin="round"/><rect x="${x - 2}" y="${y + 3}" width="5" height="7" fill="#1b1b1b"/></g>`);
  }
  for (const vid of showV) {
    const p = b.vertices[vid];
    out.push(`<g data-vertex="${vid}" style="cursor:pointer"><circle cx="${p.x * SC}" cy="${p.y * SC}" r="16" fill="transparent"/><circle cx="${p.x * SC}" cy="${p.y * SC}" r="8" fill="#fff" stroke="#123a4a" stroke-width="2.5" opacity=".95"/></g>`);
  }
  return out.join('');
}

function statusText() {
  const v = S.view, me = S.pid, pend = v.turn?.pending;
  const cur = v.current, mine = cur === me;
  if (v.phase === 'ended') return `🏆 ${pName(v.winner)} wins!`;
  if (v.phase === 'setup') return mine ? (v.setupStep === 'village' ? `Place a ${TEXT.village} on a glowing corner` : `Place a ${TEXT.trail} next to it`) : `${pName(cur)} is placing…`;
  if (v.phase === 'extra') return v.extraPlayer === me ? 'Extra build phase: build or pass' : `Extra build: ${pName(v.extraPlayer)}…`;
  if (pend?.type === 'discard') return pend.need[me] ? `Discard ${pend.need[me]} cards` : `Waiting for discards…`;
  if (pend?.type === 'corsair') return mine ? `Tap a tile to send the ${TEXT.corsair}` : `${pName(cur)} is moving the ${TEXT.corsair}…`;
  if (pend?.type === 'steal') return mine ? 'Choose who to steal from' : `${pName(cur)} is stealing…`;
  if (pend?.type === 'route') return mine ? `Place ${pend.left} free ${TEXT.trail.toLowerCase()}${pend.left > 1 ? 's' : ''}` : `${pName(cur)} is laying trails…`;
  if (mine) {
    if (!v.turn.rolled) return 'Your turn: roll the dice';
    if (S.mode) return `Tap a glowing spot to build a ${TEXT[S.mode]}`;
    return 'Build, trade, or end your turn';
  }
  return `${pName(cur)}'s turn`;
}

function costChips(c) { return Object.entries(c).map(([k, n]) => TEXT.icon[k].repeat(n)).join(''); }
function chips(r) { return `<span class="chips">${RES.filter(k => r[k]).map(k => `<span class="chip" style="background:${CARD[k]}">${TEXT.icon[k]}${r[k]}</span>`).join('') || '—'}</span>`; }

function renderGame() {
  const app = $('#app');
  const v = S.view;
  if (!app.querySelector('.game')) {
    app.innerHTML = `<div class="game"><div class="players"></div>
      <div class="boardwrap"><svg id="board"></svg><div class="status"></div><div class="tradebanner"></div>
        <div class="zoombtns"><button data-do="zin" aria-label="zoom in">＋</button><button data-do="zout" aria-label="zoom out">－</button><button data-do="zfit" aria-label="fit board">⤢</button></div>
        <div class="dice" data-do="dicehist"></div></div>
      <div class="bottom"></div></div><div id="sheet"></div>`;
    setupPanZoom($('.boardwrap'));
  }
  const bb = boardBounds(v.board);
  if (!S.vb || S.vbMap !== v.board.mapId + v.board.hexes.length + v.board.hexes[0].num) { S.vb = { ...bb }; S.vbMap = v.board.mapId + v.board.hexes.length + v.board.hexes[0].num; S.bb = bb; }
  const svg = $('#board');
  svg.setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.innerHTML = boardSVG();

  // players
  $('.players').innerHTML = v.players.map(p => {
    const online = S.lobby?.seats.find(s => s.id === p.id)?.online;
    const turn = p.id === v.current || p.id === v.extraPlayer;
    const wait = v.waiting.includes(p.id);
    const aw = (v.awards.caravan === p.id ? '🐪' : '') + (v.awards.guard === p.id ? '🛡️' : '');
    return `<div class="pchip ${turn ? 'turn' : ''} ${wait && !turn ? 'wait' : ''} ${!online && !p.bot ? 'off' : ''}" data-do="player" data-id="${p.id}">
      <div class="nm"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.id === S.pid ? ' (you)' : ''}</div>
      <div class="st"><span class="vp">★${p.vp}</span><span>🂠${p.cards}</span><span>📜${p.scrolls}</span><span title="trail">〰${p.trailLen}</span>${aw ? `<span>${aw}</span>` : ''}${!online && !p.bot ? '<span>offline</span>' : ''}</div></div>`;
  }).join('');

  $('.players').classList.toggle('compact', v.players.length > 4);
  const tc = $('.pchip.turn'); if (tc && S.lastTurnChip !== v.current + v.extraPlayer) { S.lastTurnChip = v.current + v.extraPlayer; tc.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
  // status
  const secs = v.deadline ? Math.max(0, Math.round((v.deadline - Date.now()) / 1000)) : null;
  $('.status').innerHTML = `<span>${statusText()}${secs != null && v.phase !== 'ended' ? `<span class="timer">⏱${secs}s</span>` : ''}${!S.connected ? ' · reconnecting…' : ''}</span>`;
  $('.dice').innerHTML = v.lastRoll ? `<div class="die">${v.lastRoll[0]}</div><div class="die">${v.lastRoll[1]}</div><span class="small">📊</span>` : '<span class="small">📊 dice</span>';

  // trade banner
  $('.tradebanner').innerHTML = tradeBannerHTML();

  // bottom
  const me = v.me;
  const L = me?.legal || {};
  const mine = v.current === S.pid && v.phase === 'play';
  const pend = v.turn?.pending;
  const extraMine = v.phase === 'extra' && v.extraPlayer === S.pid;
  const free = mine && v.turn.rolled && !pend;
  const canBuild = free || extraMine;
  const readyScrolls = me ? me.scrolls.filter(s => !s.fresh && s.type !== 'monument').length : 0;
  let btns = '';
  if (v.phase === 'play' || v.phase === 'extra') {
    if (mine && !v.turn.rolled && !pend) btns += `<button class="primary" data-do="roll" style="flex:2">🎲 Roll</button>`;
    btns += `<button data-do="mode" data-m="trail" class="${S.mode === 'trail' ? 'on' : ''}" ${canBuild && L.trails?.length ? '' : 'disabled'}>${TEXT.trail}<span class="cost">${costChips(v.costs.trail)}</span></button>`;
    btns += `<button data-do="mode" data-m="village" class="${S.mode === 'village' ? 'on' : ''}" ${canBuild && L.villages?.length ? '' : 'disabled'}>${TEXT.village}<span class="cost">${costChips(v.costs.village)}</span></button>`;
    btns += `<button data-do="mode" data-m="kasbah" class="${S.mode === 'kasbah' ? 'on' : ''}" ${canBuild && L.kasbahs?.length ? '' : 'disabled'}>${TEXT.kasbah}<span class="cost">${costChips(v.costs.kasbah)}</span></button>`;
    btns += `<button data-do="buyScroll" ${canBuild && L.scroll ? '' : 'disabled'}>${TEXT.scroll}<span class="cost">${costChips(v.costs.scroll)}</span></button>`;
    btns += `<button data-do="trade" ${free ? '' : 'disabled'}>⇄ Trade</button>`;
    btns += `<button class="mini" data-do="scrolls">📜 ${me?.scrolls.length || 0}${readyScrolls && mine && !v.turn.scrollPlayed ? ' <span class="badge">!</span>' : ''}</button>`;
    if (pend?.type === 'route' && mine) btns += `<button data-do="skipRoute">Skip</button>`;
    if (free) btns += `<button class="primary" data-do="endTurn">End turn</button>`;
    if (extraMine) btns += `<button class="primary" data-do="pass">Done</button>`;
  }
  btns += `<button class="mini" data-do="log">💬${S.unread ? ` <span class="badge">${S.unread}</span>` : ''}</button>`;
  $('.bottom').innerHTML = `<div class="hand">${RES.map(k => `<div class="rc ${me?.res[k] ? '' : 'zero'}" style="background:${CARD[k]}"><span class="ic">${TEXT.icon[k]}</span><span class="n">${me?.res[k] ?? 0}</span><span class="lbl">${TEXT.res[k]}${me && me.ratios[k] < 4 ? ` ${me.ratios[k]}:1` : ''}</span></div>`).join('')}</div>
    <div class="actions">${btns}</div>`;
  $('#sheet').innerHTML = sheetHTML();
}

function tradeBannerHTML() {
  const v = S.view, t = v.trade;
  if (!t || v.phase !== 'play') return '';
  if (t.from === S.pid) {
    const rs = Object.entries(t.responses);
    return `<div class="banner"><div class="row"><b class="grow">Your offer</b><button data-do="cancelOffer" style="min-height:34px;padding:6px 10px">Cancel</button></div>
      <div class="small">Give ${chips(t.give)} for ${chips(t.want)}</div>
      ${v.players.filter(p => p.id !== S.pid).map(p => {
        const r = t.responses[p.id];
        const st = !r ? '<span class="muted small">thinking…</span>' : r.status === 'decline' ? '<span class="muted small">declined</span>'
          : r.status === 'accept' ? `<button class="primary" data-do="confirmTrade" data-id="${p.id}" style="min-height:34px;padding:6px 10px">Trade</button>`
          : `<span class="small">counter: give ${chips(r.give)} get ${chips(r.want)}</span> <button class="primary" data-do="confirmTrade" data-id="${p.id}" style="min-height:34px;padding:6px 10px">Accept</button>`;
        return `<div class="row small" style="margin-top:6px"><span class="dot" style="background:${p.color};width:14px;height:14px"></span><span class="grow">${esc(p.name)}</span>${st}</div>`;
      }).join('')}${rs.length ? '' : ''}</div>`;
  }
  const r = t.responses[S.pid];
  const can = has(v.me.res, t.want);
  return `<div class="banner"><div class="who"><span class="dot" style="background:${pColor(t.from)};width:14px;height:14px"></span>${pName(t.from)} offers</div>
    <div class="small">You get ${chips(t.give)} and give ${chips(t.want)}</div>
    ${r ? `<div class="small muted" style="margin-top:6px">You ${r.status === 'decline' ? 'declined' : r.status === 'accept' ? 'accepted, waiting for them' : 'sent a counter-offer'}.</div>` :
    `<div class="row" style="margin-top:8px"><button class="primary grow" data-do="respond" data-a="accept" ${can ? '' : 'disabled'}>Accept</button><button class="grow" data-do="counter">Counter</button><button class="grow" data-do="respond" data-a="decline">Decline</button></div>`}</div>`;
}

function stepper(name, values, maxes) {
  return `<div class="stepper">${RES.map(k => `<div class="rc ${values[k] ? '' : 'zero'}" style="background:${CARD[k]}" data-do="step" data-f="${name}" data-k="${k}" ${maxes && maxes[k] === 0 ? 'aria-disabled="true"' : ''}>
    <span class="ic">${TEXT.icon[k]}</span><span class="n">${values[k]}</span>${values[k] ? `<span class="minus" data-do="unstep" data-f="${name}" data-k="${k}">−</span>` : ''}${maxes ? `<span class="lbl">of ${maxes[k]}</span>` : ''}</div>`).join('')}</div>`;
}

function sheetHTML() {
  const v = S.view, me = v.me;
  const wrap = (inner, closable = true) => `<div class="sheet-bg" ${closable ? 'data-do="closeSheet"' : ''}><div class="sheet" data-stop>${inner}</div></div>`;
  switch (S.sheet) {
    case 'discard': {
      const need = v.turn?.pending?.need?.[S.pid] || 0;
      const d = S.draft;
      return wrap(`<h2>The ${TEXT.corsair} raids! Discard ${need}</h2><p class="small muted">Tap cards to discard (${tot(d)}/${need}).</p>
        ${stepper('draft', d, me.res)}<button class="primary" style="width:100%" data-do="discard" ${tot(d) === need ? '' : 'disabled'}>Discard</button>`, false);
    }
    case 'steal': {
      const vs = v.turn.pending.victims;
      return wrap(`<h2>Steal a card from…</h2>${vs.map(id => { const p = v.players.find(x => x.id === id); return `<button style="width:100%;margin:4px 0;text-align:left" data-do="steal" data-id="${id}"><span class="dot" style="background:${p.color};display:inline-block;vertical-align:middle"></span> ${esc(p.name)} · ${p.cards} cards</button>`; }).join('')}`, false);
    }
    case 'trade': {
      const d = S.draft; const ratios = me.ratios;
      const bankOpts = RES.filter(k => me.res[k] >= ratios[k]);
      return wrap(`<div class="tabs"><button class="${S.tradeTab !== 'bank' ? 'on' : ''}" data-do="tradeTab" data-t="players">Players</button><button class="${S.tradeTab === 'bank' ? 'on' : ''}" data-do="tradeTab" data-t="bank">Bank and ports</button></div>
        ${S.tradeTab === 'bank' ? `
          <p class="small muted">Give ${ratios.cedar === ratios.salt && RES.every(k => ratios[k] === 4) ? '4' : 'the shown number'} of one resource for 1 of another.</p>
          <label>Give</label><div class="stepper">${RES.map(k => `<div class="rc ${me.res[k] >= ratios[k] ? '' : 'zero'} " style="background:${CARD[k]};${d.bankGive === k ? 'outline:3px solid #fff' : ''}" data-do="bankGive" data-k="${k}"><span class="ic">${TEXT.icon[k]}</span><span class="n">${ratios[k]}:1</span></div>`).join('')}</div>
          <label>Get</label><div class="stepper">${RES.map(k => `<div class="rc ${v.bank[k] ? '' : 'zero'}" style="background:${CARD[k]};${d.bankGet === k ? 'outline:3px solid #fff' : ''}" data-do="bankGet" data-k="${k}"><span class="ic">${TEXT.icon[k]}</span><span class="lbl">bank ${v.bank[k]}</span></div>`).join('')}</div>
          <button class="primary" style="width:100%" data-do="bankTrade" ${d.bankGive && d.bankGet && d.bankGive !== d.bankGet && me.res[d.bankGive] >= ratios[d.bankGive] ? '' : 'disabled'}>Trade with bank</button>
          ${bankOpts.length ? '' : '<p class="small muted">You don\'t have enough of any resource yet.</p>'}`
        : `<label>You give (from your hand)</label>${stepper('give', d.give, me.res)}
          <label>You want</label>${stepper('want', d.want)}
          <button class="primary" style="width:100%" data-do="offer" ${tot(d.give) && tot(d.want) ? '' : 'disabled'}>Offer to everyone</button>`}`);
    }
    case 'counter': {
      const d = S.draft, t = v.trade;
      if (!t) return '';
      return wrap(`<h2>Counter-offer to ${pName(t.from)}</h2>
        <label>You give</label>${stepper('want', d.want, me.res)}
        <label>You get</label>${stepper('give', d.give)}
        <button class="primary" style="width:100%" data-do="sendCounter" ${tot(d.give) && tot(d.want) && has(me.res, d.want) ? '' : 'disabled'}>Send counter-offer</button>`);
    }
    case 'scrolls': {
      const mine = v.current === S.pid && v.phase === 'play' && !v.turn.pending;
      const counts = {};
      me.scrolls.forEach(s => { counts[s.type] = counts[s.type] || { n: 0, ready: 0 }; counts[s.type].n++; if (!s.fresh) counts[s.type].ready++; });
      const list = Object.entries(counts).map(([t, c]) => {
        const playable = mine && !v.turn.scrollPlayed && c.ready > 0 && t !== 'monument' && (t === 'guard' || v.turn.rolled);
        return `<div class="scrollcard"><div style="font-size:26px">${{ guard: '🛡️', route: '🐪', harvest: '🌾', decree: '📣', monument: '🏛️' }[t]}</div>
          <div class="grow"><b>${TEXT.scrolls[t][0]}</b> ×${c.n}<small>${TEXT.scrolls[t][1]}${c.ready < c.n ? ' New scrolls can be played next turn.' : ''}</small></div>
          ${t !== 'monument' ? `<button class="primary" data-do="playScroll" data-s="${t}" ${playable ? '' : 'disabled'}>Play</button>` : ''}</div>`;
      }).join('');
      return wrap(`<h2>Your scrolls</h2>${list || '<p class="muted">No scrolls yet. Buy one for ' + costChips(v.costs.scroll) + '.</p>'}
        <p class="small muted">One scroll per turn. Scrolls left in the deck: ${v.deckLeft}.</p>`);
    }
    case 'harvest': {
      const d = S.draft;
      return wrap(`<h2>${TEXT.scrolls.harvest[0]}: pick 2</h2>${stepper('draft', d)}<button class="primary" style="width:100%" data-do="harvest" ${tot(d) === 2 ? '' : 'disabled'}>Take them</button>`);
    }
    case 'decree': {
      return wrap(`<h2>${TEXT.scrolls.decree[0]}</h2><p class="small muted">Everyone hands you all their cards of one resource.</p>
        <div class="stepper">${RES.map(k => `<div class="rc" style="background:${CARD[k]}" data-do="decree" data-k="${k}"><span class="ic">${TEXT.icon[k]}</span><span class="lbl">${TEXT.res[k]}</span></div>`).join('')}</div>`);
    }
    case 'log': {
      S.seenChat = S.logTab === 'chat' ? S.chat.length : S.seenChat; if (S.logTab === 'chat') S.unread = 0;
      return wrap(`<div class="tabs"><button class="${S.logTab === 'log' ? 'on' : ''}" data-do="logTab" data-t="log">Game log</button><button class="${S.logTab === 'chat' ? 'on' : ''}" data-do="logTab" data-t="chat">Chat${S.unread ? ` (${S.unread})` : ''}</button><button class="${S.logTab === 'rules' ? 'on' : ''}" data-do="logTab" data-t="rules">Rules</button></div>
        ${S.logTab === 'log' ? `<div class="log">${v.log.slice().reverse().map(l => `<div>${l.who ? `<span class="dot" style="background:${pColor(l.who)};display:inline-block;width:10px;height:10px;vertical-align:middle"></span> ` : ''}${esc(l.msg)}</div>`).join('')}</div>`
        : S.logTab === 'chat' ? `<div class="row"><input id="chatin" maxlength="200" placeholder="Say something…"><button class="primary" data-do="chat">Send</button></div>
          <div class="log" style="margin-top:8px">${S.chat.slice().reverse().map(c => `<div><b style="color:${c.color}">${esc(c.from)}</b>: ${esc(c.text)}</div>`).join('') || '<div class="muted">No messages yet.</div>'}</div>`
        : rulesCard().replace('<details class="card">', '<details open class="card">')}
        ${S.lobby?.host === S.pid ? `<details class="card"><summary>Host tools</summary><p class="small muted">If someone drops out, let a bot play their seat. They take it back as soon as they make a move.</p>
          ${v.players.filter(p => p.id !== S.pid).map(p => `<div class="row" style="margin:4px 0"><span class="grow">${esc(p.name)}</span><button data-do="takeOver" data-id="${p.id}" style="min-height:34px;padding:6px 10px">${p.bot ? 'Give back' : 'Bot plays'}</button></div>`).join('')}</details>` : ''}`);
    }
    case 'dice': {
      const h = v.diceHist; const max = Math.max(1, ...h.slice(2));
      const n = h.reduce((a, b) => a + b, 0);
      const exp = k => (6 - Math.abs(7 - k)) / 36;
      return wrap(`<h2>Dice history</h2><p class="small muted">${n} rolls so far. The outline shows the expected share for fair dice. Dice: ${v.settings.dice === 'balanced' ? 'balanced deck' : 'random'}.</p>
        <div class="hist">${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(k => `<div style="height:${(h[k] / max) * 100}%;box-shadow:0 -${Math.round(exp(k) * n / max * 100)}px 0 -1px #fff4 inset"><b>${h[k]}</b><span>${k}</span></div>`).join('')}</div><div style="height:24px"></div>`);
    }
    case 'player': {
      const p = v.players.find(x => x.id === S.sheetArg); if (!p) return '';
      return wrap(`<h2><span class="dot" style="background:${p.color};display:inline-block;vertical-align:middle"></span> ${esc(p.name)}</h2>
        <p>★ ${p.vp} points${p.id === S.pid ? '' : ' (visible)'} · ${p.cards} cards · ${p.scrolls} scrolls</p>
        <p>Guards played: ${p.guards} · Longest trail: ${p.trailLen}</p>
        <p class="small muted">Pieces left: ${p.trailsLeft} trails, ${p.villagesLeft} villages, ${p.kasbahsLeft} kasbahs</p>
        ${v.awards.caravan === p.id ? `<p>🐪 ${TEXT.awards.caravan}</p>` : ''}${v.awards.guard === p.id ? `<p>🛡️ ${TEXT.awards.guard}</p>` : ''}`);
    }
    case 'ended': {
      const ranked = v.players.slice().sort((a, b) => b.vp - a.vp);
      return wrap(`<div class="winner"><div class="big">🏆</div><h2>${pName(v.winner)} wins!</h2></div>
        ${ranked.map(p => `<div class="seat"><span class="dot" style="background:${p.color}"></span><span class="grow">${esc(p.name)}</span><b>★ ${p.vp}</b></div>`).join('')}
        ${S.lobby?.host === S.pid ? `<button class="primary" style="width:100%;margin-top:12px" data-do="rematch">Back to lobby for a rematch</button>` : '<p class="muted small" style="text-align:center">The host can start a rematch.</p>'}
        <button style="width:100%;margin-top:8px" data-do="closeSheet">Look at the board</button>`);
    }
  }
  return '';
}

// ---------------- input ----------------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  if (el.dataset.do === 'closeSheet' && e.target.closest('[data-stop]') && !e.target.closest('button[data-do="closeSheet"]')) return;
  if (el.disabled) return;
  handle(el.dataset.do, el);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.set) {
    const val = el.type === 'checkbox' ? el.checked : el.dataset.num !== undefined ? Number(el.value) : el.value;
    send({ t: 'settings', settings: { [el.dataset.set]: val } });
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'chatin') handle('chat');
  if (e.key === 'Enter' && e.target.id === 'joincode') handle('joincode');
  if (e.key === 'Escape' && S.sheet && !['discard', 'steal'].includes(S.sheet)) { S.sheet = null; render(); }
});

function myName() { const n = ($('#name')?.value || '').trim(); if (n) store.set('cc:name', n); return n || store.get('cc:name') || 'Player'; }

function handle(what, el) {
  const v = S.view;
  switch (what) {
    case 'create': send({ t: 'create', name: myName() }); return;
    case 'join': send({ t: 'join', code: roomFromUrl(), name: myName(), token: store.get('cc:' + roomFromUrl()) }); return;
    case 'joincode': { const c = ($('#joincode').value || '').trim().toUpperCase(); if (c.length === 5) { history.replaceState(null, '', '/r/' + c); send({ t: 'join', code: c, name: myName() }); } else toast('Codes have 5 letters'); return; }
    case 'share': {
      const url = location.origin + '/r/' + S.lobby.code;
      if (navigator.share) navigator.share({ title: TEXT.game, text: `Join my ${TEXT.game} room`, url }).catch(() => {});
      else handle('copy');
      return;
    }
    case 'copy': navigator.clipboard?.writeText(location.origin + '/r/' + S.lobby.code).then(() => toast('Link copied'), () => toast('Copy failed')); return;
    case 'addBot': send({ t: 'addBot' }); return;
    case 'kick': send({ t: 'kick', id: el.dataset.id }); return;
    case 'leave': send({ t: 'leave' }); S.screen = 'home'; S.code = null; history.replaceState(null, '', '/'); render(); return;
    case 'color': send({ t: 'color', color: el.dataset.c }); return;
    case 'start': send({ t: 'start' }); return;
    case 'rematch': send({ t: 'rematch' }); S.sheet = null; S.vb = null; return;
    case 'roll': act({ type: 'roll' }); return;
    case 'endTurn': S.mode = null; act({ type: 'endTurn' }); return;
    case 'pass': S.mode = null; act({ type: 'pass' }); return;
    case 'skipRoute': act({ type: 'skipRoute' }); return;
    case 'buyScroll': act({ type: 'buyScroll' }); return;
    case 'mode': S.mode = S.mode === el.dataset.m ? null : el.dataset.m; render(); return;
    case 'trade': S.sheet = 'trade'; S.draft = { give: emptyRes(), want: emptyRes(), bankGive: null, bankGet: null }; render(); return;
    case 'tradeTab': S.tradeTab = el.dataset.t; render(); return;
    case 'bankGive': S.draft.bankGive = el.dataset.k; render(); return;
    case 'bankGet': S.draft.bankGet = el.dataset.k; render(); return;
    case 'bankTrade': act({ type: 'bankTrade', give: S.draft.bankGive, get: S.draft.bankGet }); S.draft.bankGive = S.draft.bankGet = null; return;
    case 'offer': act({ type: 'offer', give: S.draft.give, want: S.draft.want }); S.sheet = null; render(); return;
    case 'cancelOffer': act({ type: 'cancelOffer' }); return;
    case 'confirmTrade': act({ type: 'confirmTrade', with: el.dataset.id }); return;
    case 'respond': act({ type: 'tradeRespond', answer: el.dataset.a }); return;
    case 'counter': S.sheet = 'counter'; S.draft = { give: { ...v.trade.give }, want: { ...v.trade.want } }; render(); return;
    case 'sendCounter': act({ type: 'tradeRespond', answer: 'counter', give: S.draft.give, want: S.draft.want }); S.sheet = null; render(); return;
    case 'step': case 'unstep': {
      const f = el.dataset.f, k = el.dataset.k;
      const obj = f === 'draft' ? S.draft : S.draft[f];
      if (what === 'unstep') { obj[k] = Math.max(0, obj[k] - 1); }
      else {
        const limit = (S.sheet === 'discard' || (S.sheet === 'trade' && f === 'give') || (S.sheet === 'counter' && f === 'want')) ? v.me.res[k] : 19;
        if (S.sheet === 'discard' && tot(obj) >= v.turn.pending.need[S.pid]) return;
        if (S.sheet === 'harvest' && tot(obj) >= 2) return;
        if (obj[k] < limit) obj[k]++;
      }
      render();
      return;
    }
    case 'discard': act({ type: 'discard', res: S.draft }); return;
    case 'steal': act({ type: 'steal', target: el.dataset.id }); return;
    case 'scrolls': S.sheet = 'scrolls'; render(); return;
    case 'playScroll': {
      const s = el.dataset.s;
      if (s === 'harvest') { S.sheet = 'harvest'; S.draft = emptyRes(); render(); return; }
      if (s === 'decree') { S.sheet = 'decree'; render(); return; }
      act({ type: 'playScroll', scroll: s }); S.sheet = null; render(); return;
    }
    case 'harvest': act({ type: 'playScroll', scroll: 'harvest', res: S.draft }); S.sheet = null; render(); return;
    case 'decree': act({ type: 'playScroll', scroll: 'decree', res: el.dataset.k }); S.sheet = null; render(); return;
    case 'log': S.sheet = 'log'; if (S.logTab === 'chat') { S.unread = 0; S.seenChat = S.chat.length; } render(); return;
    case 'logTab': S.logTab = el.dataset.t; if (S.logTab === 'chat') { S.unread = 0; S.seenChat = S.chat.length; } render(); return;
    case 'chat': { const i = $('#chatin'); const t = i.value.trim(); if (t) { send({ t: 'chat', text: t }); i.value = ''; } return; }
    case 'takeOver': send({ t: 'takeOver', id: el.dataset.id }); return;
    case 'dicehist': S.sheet = 'dice'; render(); return;
    case 'player': S.sheet = 'player'; S.sheetArg = el.dataset.id; render(); return;
    case 'closeSheet': if (['discard', 'steal'].includes(S.sheet)) return; S.sheet = null; render(); return;
    case 'zin': zoom(0.8); return;
    case 'zout': zoom(1.25); return;
    case 'zfit': S.vb = { ...S.bb }; render(); return;
  }
}

function boardTap(target) {
  const v = S.view; if (!v) return;
  const g = target.closest('[data-vertex],[data-edge],[data-hex]');
  if (!g) return;
  if (g.dataset.hex != null) return act({ type: 'moveCorsair', hex: +g.dataset.hex });
  if (v.phase === 'setup') {
    if (g.dataset.vertex != null) return act({ type: 'placeVillage', vertex: +g.dataset.vertex });
    if (g.dataset.edge != null) return act({ type: 'placeTrail', edge: +g.dataset.edge });
  }
  if (g.dataset.edge != null) return act({ type: 'build', what: 'trail', edge: +g.dataset.edge });
  if (g.dataset.vertex != null) {
    const what = S.mode === 'kasbah' ? 'kasbah' : 'village';
    return act({ type: 'build', what, vertex: +g.dataset.vertex });
  }
}

// ---------------- pan & zoom ----------------
function zoom(f, cx, cy) {
  const vb = S.vb; if (!vb) return;
  const nw = Math.min(S.bb.w * 1.6, Math.max(S.bb.w * 0.25, vb.w * f));
  const r = nw / vb.w;
  cx = cx ?? vb.x + vb.w / 2; cy = cy ?? vb.y + vb.h / 2;
  S.vb = { x: cx - (cx - vb.x) * r, y: cy - (cy - vb.y) * r, w: vb.w * r, h: vb.h * r };
  $('#board')?.setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`);
}
function setupPanZoom(el) {
  const pts = new Map();
  let moved = 0, startTarget = null, lastDist = 0;
  const svgPoint = (x, y) => {
    const svg = $('#board'); const r = svg.getBoundingClientRect();
    const s = Math.max(S.vb.w / r.width, S.vb.h / r.height);
    const ox = S.vb.x + S.vb.w / 2 - (r.width / 2) * s, oy = S.vb.y + S.vb.h / 2 - (r.height / 2) * s;
    return { x: ox + (x - r.left) * s, y: oy + (y - r.top) * s, s };
  };
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button,.banner,.dice')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = 0; startTarget = e.target; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; lastDist = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !S.vb) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (pts.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 8) {
        const s = svgPoint(0, 0).s;
        S.vb.x -= dx * s; S.vb.y -= dy * s;
        $('#board').setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`);
      }
    }
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      moved = 99;
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastDist) { const c = svgPoint((a.x + b.x) / 2, (a.y + b.y) / 2); zoom(lastDist / d, c.x, c.y); }
      lastDist = d;
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 0 && moved <= 8 && startTarget) boardTap(startTarget);
    if (pts.size < 2) lastDist = 0;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', e => { pts.delete(e.pointerId); moved = 99; });
  el.addEventListener('wheel', e => { e.preventDefault(); const c = svgPoint(e.clientX, e.clientY); zoom(e.deltaY > 0 ? 1.1 : 0.9, c.x, c.y); }, { passive: false });
}

// timer display refresh
setInterval(() => { if (S.screen === 'game' && S.view?.deadline) { const st = $('.status .timer'); if (st) st.textContent = '⏱' + Math.max(0, Math.round((S.view.deadline - Date.now()) / 1000)) + 's'; } }, 1000);
setInterval(() => send.ping || (S.ws?.readyState === 1 && S.ws.send('{"t":"ping"}')), 25000);

if (roomFromUrl() && store.get('cc:' + roomFromUrl())) S.screen = 'home';
render();
connect();
