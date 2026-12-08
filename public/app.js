// Caravan Coast client. Every name players see lives in TEXT, so the theme can be renamed in one place.
'use strict';
const TEXT = {
  game: 'Caravan Coast',
  tagline: 'Build trails, trade goods and grow your villages into kasbahs. Private rooms for 2 to 8 friends.',
  res: { cedar: 'Cedar', clay: 'Clay', wool: 'Wool', dates: 'Dates', salt: 'Salt' },
  trail: 'Trail', village: 'Village', kasbah: 'Kasbah', scroll: 'Scroll', corsair: 'Corsair',
  scrolls: {
    guard: ['Guard', 'Move the Corsair and steal a card. Counts toward Strongest Guard.'],
    route: ['Caravan Route', 'Build 2 trails for free.'],
    harvest: ['Harvest Festival', 'Take any 2 resources from the bank.'],
    decree: ["Merchant's Decree", 'Name a resource. Every player hands you all of theirs.'],
    monument: ['Monument', 'Worth 1 hidden point. Counts automatically.'],
  },
  awards: { caravan: 'Grand Caravan', guard: 'Strongest Guard' },
};
const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];
const COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#F5F5F5'];
const SC = 50;
const icon = ART.icon;

const S = {
  screen: 'home', code: null, pid: null, lobby: null, view: null, prev: null, chat: [], emote: null,
  mode: null, pick: null, sheet: null, sheetArg: null, draft: null, vb: null, bb: null, boardKey: null,
  ws: null, connected: false, wantClose: false, retry: 0,
  sideTab: 'log', seenChat: 0, unread: 0, sound: true, lastRollN: 0, lastTurnKey: null,
};
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
S.sound = store.get('cc:sound') !== '0';
const emptyRes = () => ({ cedar: 0, clay: 0, wool: 0, dates: 0, salt: 0 });
const tot = r => RES.reduce((s, k) => s + (r?.[k] || 0), 0);
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const ink = c => { const n = parseInt(c.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)); return l > 150 ? '#1b1b1b' : '#fff'; };
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${p.color};color:${ink(p.color)}">${esc((p.name || '?').replace(/\s*\(bot\)$/, '')[0]?.toUpperCase() || '?')}</span>`;
const costIcons = c => `<span class="cost">${Object.entries(c).flatMap(([k, n]) => Array(n).fill(icon(k, 16))).join('')}</span>`;
const chips = r => `<span class="chips">${RES.filter(k => r[k]).map(k => `<span class="chip ${k}">${icon(k, 18)}${r[k]}</span>`).join('') || '<span class="chip">nothing</span>'}</span>`;

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), ms);
}

// ---------------- sound ----------------
let actx = null;
function beep(kind) {
  if (!S.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = { roll: [[180, .04], [140, .04], [220, .05], [160, .05]], turn: [[523, .1], [659, .1], [784, .16]], build: [[392, .06], [523, .1]], gain: [[880, .05]], bad: [[220, .12], [165, .18]], win: [[523, .12], [659, .12], [784, .12], [1046, .3]] }[kind] || [[440, .1]];
    let t = actx.currentTime;
    for (const [f, d] of notes) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = kind === 'roll' ? 'square' : 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'roll' ? .04 : .12, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d + .02); t += d * .9;
    }
  } catch {}
}

// ---------------- connection ----------------
function connect(target, first) {
  S.wantClose = true;
  try { S.ws?.close(); } catch {}
  S.wantClose = false;
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/' + target);
  S.ws = ws;
  ws.onopen = () => { S.connected = true; S.retry = 0; if (first) ws.send(JSON.stringify(first)); render(); };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.connected = false; render();
    if (S.code && !S.wantClose) {
      const token = store.get('cc:' + S.code);
      setTimeout(() => { if (S.ws === ws) connect(S.code, { t: 'join', code: S.code, token }); }, Math.min(8000, 800 * 2 ** S.retry++));
    }
  };
  ws.onmessage = e => onMessage(JSON.parse(e.data));
}
function send(m) { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(m)); else toast('Reconnecting…'); }
function act(a) { send({ t: 'act', a }); }
function roomFromUrl() { const m = location.pathname.match(/^\/r\/([A-Z0-9]{5})/i); return m ? m[1].toUpperCase() : null; }
function goHome(msg) { S.code = null; S.screen = 'home'; S.view = null; S.lobby = null; S.wantClose = true; try { S.ws?.close(); } catch {} history.replaceState(null, '', '/'); if (msg) toast(msg); render(); }

function onMessage(m) {
  if (m.t === 'joined') {
    S.code = m.code; S.pid = m.pid; store.set('cc:' + m.code, m.token);
    if (location.pathname !== '/r/' + m.code) history.replaceState(null, '', '/r/' + m.code);
    return;
  }
  if (m.t === 'error') {
    toast(m.msg);
    if (/Room not found|already started|full/.test(m.msg) && S.screen !== 'game') { S.code = null; S.screen = 'home'; render(); }
    return;
  }
  if (m.t === 'kicked') return goHome('You were removed from the room');
  if (m.t === 'emote') return showEmote(m);
  if (m.t !== 'update') return;
  S.prev = S.view;
  S.lobby = m.lobby; S.view = m.view; S.chat = m.chat || [];
  if (S.chat.length < S.seenChat) S.seenChat = 0;
  const reading = S.sideTab === 'chat' && (isDesktop() || S.sheet === 'feed');
  if (reading) S.seenChat = S.chat.length; S.unread = Math.max(0, S.chat.length - S.seenChat);
  const was = S.screen;
  S.screen = m.view ? 'game' : 'lobby';
  if (was !== S.screen) { S.sheet = null; S.mode = null; S.pick = null; }
  if (m.view) syncSheets();
  render();
  if (m.view) effects(S.prev, S.view);
}
const isDesktop = () => matchMedia('(min-width: 900px) and (min-height: 560px)').matches;
const pById = id => S.view?.players.find(p => p.id === id) || S.lobby?.seats.find(s => s.id === id);
const pName = id => esc(pById(id)?.name || '?');
const pColor = id => pById(id)?.color || '#888';

function syncSheets() {
  const v = S.view;
  const pend = v.turn?.pending;
  const needDiscard = pend?.type === 'discard' && pend.need[S.pid];
  if (needDiscard && S.sheet !== 'discard') { S.sheet = 'discard'; S.draft = emptyRes(); }
  if (!needDiscard && S.sheet === 'discard') S.sheet = null;
  if (pend?.type === 'steal' && v.current === S.pid) S.sheet = 'steal';
  else if (S.sheet === 'steal') S.sheet = null;
  if (v.phase === 'ended' && !S.sawEnd) { S.sheet = 'ended'; S.sawEnd = true; }
  if (v.phase !== 'ended') S.sawEnd = false;
  if (S.sheet === 'counter' && !v.trade) S.sheet = null;
  if (S.sheet === 'trade' && !(v.current === S.pid && v.turn?.rolled && !pend)) S.sheet = null;
  if (S.pick) {
    const { V, E, K, H } = legalSets();
    const p = S.pick;
    const ok = p.kind === 'trail' ? E.includes(p.id) : p.kind === 'corsair' ? H.includes(p.id) : p.kind === 'kasbah' ? K.includes(p.id) : V.includes(p.id);
    if (!ok) S.pick = null;
  }
  if (S.mode) {
    const L = v.me?.legal || {};
    const ok = S.mode === 'trail' ? L.trails?.length : S.mode === 'village' ? L.villages?.length : L.kasbahs?.length;
    if (!ok || pend) S.mode = null;
  }
}

// ---------------- render: home ----------------
function render() {
  const ae = document.activeElement;
  const keep = ae && ae.id ? { id: ae.id, val: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
  if (S.screen === 'home') $('#app').innerHTML = homeHTML();
  else if (S.screen === 'lobby') $('#app').innerHTML = lobbyHTML();
  else renderGame();
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el && el !== ae) { el.value = keep.val; try { el.setSelectionRange(keep.s, keep.e); } catch {} el.focus(); }
  }
}

function heroArt() {
  const tiles = [['cedar', 0, 0], ['dates', 1, 0], ['salt', -1, 1], ['wool', 0, 1], ['clay', 1, 1], ['dunes', -0.5, -0.9], ['wool', 1.5, -0.9]];
  return `<svg class="art" viewBox="-130 -110 300 230">${ART.defs()}
    ${tiles.map(([k, q, r]) => { const x = (q + r / 2) * 86.6, y = r * 75; return `<polygon points="${ART.HEX(54)}" transform="translate(${x} ${y})" fill="#ecd9a6"/>`; }).join('')}
    ${tiles.map(([k, q, r]) => { const x = (q + r / 2) * 86.6, y = r * 75; return `<use href="#t-${k}" x="${x - 50}" y="${y - 50}" width="100" height="100"/>`; }).join('')}
    <g transform="translate(43 37)">${ART.kasbah('#E69F00')}</g><g transform="translate(-43 37) scale(.9)">${ART.village('#56B4E9')}</g>
    <g transform="translate(130 -20) scale(1.2)">${ART.corsair()}</g></svg>`;
}

function homeHTML() {
  const code = roomFromUrl();
  const name = store.get('cc:name') || '';
  return `<div class="scene"><div class="wrap">
    <div class="hero">${heroArt()}<h1>${TEXT.game}</h1><p>${TEXT.tagline}</p></div>
    <div class="panel">
      <label class="lbl" for="name">Your name</label>
      <input id="name" maxlength="20" placeholder="e.g. Raed" value="${esc(name)}" autocomplete="nickname">
      ${code ? `<p style="margin:14px 0 10px">You're invited to room <b class="code" style="font-size:22px;letter-spacing:3px">${code}</b></p>
          <button class="btn primary wide" data-do="join">Join the room</button>
          <div class="or"><a href="/" data-do="homeplain">or create your own room</a></div>`
        : `<div style="margin-top:14px"><button class="btn primary wide" data-do="create">${icon('kasbah', 22, 'style="color:#fff3d6"')} Create a private room</button></div>
          <div class="or">HAVE A CODE?</div>
          <div class="row"><input id="joincode" maxlength="5" placeholder="ABCDE" style="text-transform:uppercase;letter-spacing:4px;font-weight:900"><button class="btn teal" data-do="joincode">Join</button></div>`}
    </div>
    <div class="panel rules">${rulesHTML()}</div>
    <div class="footer">No sign-up. Free. All maps included.</div>
  </div></div>`;
}

function rulesHTML() {
  return `<h2>How to play</h2>
    <p>Roll two dice each turn. Every tile showing that number pays its resource to each ${TEXT.village} (1 card) and ${TEXT.kasbah} (2 cards) on its corners.</p>
    <p><b>${icon('trail', 18, 'style="color:#c8693f"')} ${TEXT.trail}</b> ${costIcons({ cedar: 1, clay: 1 })} &nbsp; <b>${icon('village', 18, 'style="color:#c8693f"')} ${TEXT.village}</b> ${costIcons({ cedar: 1, clay: 1, wool: 1, dates: 1 })}<br>
      <b>${icon('kasbah', 18, 'style="color:#c8693f"')} ${TEXT.kasbah}</b> ${costIcons({ dates: 2, salt: 3 })} &nbsp; <b>${icon('scroll', 18)} ${TEXT.scroll}</b> ${costIcons({ wool: 1, dates: 1, salt: 1 })}</p>
    <p>Villages need a free corner with no building next to it, connected to your trails. A ${TEXT.kasbah} upgrades one of your villages.</p>
    <p><b>Rolling 7:</b> big hands discard half, then the roller moves the ${TEXT.corsair} ${icon('corsair', 18)}. It blocks that tile and steals a card.</p>
    <p><b>Trade</b> with players, or with the bank at 4:1. Ports give 3:1, or 2:1 for their resource.</p>
    <p><b>Points:</b> ${TEXT.village} 1, ${TEXT.kasbah} 2, Monument 1, ${TEXT.awards.caravan} (longest trail, 5+) 2, ${TEXT.awards.guard} (3+ Guards) 2.</p>`;
}

// ---------------- render: lobby ----------------
function lobbyHTML() {
  const L = S.lobby; if (!L) return `<div class="scene"><div class="wrap"><div class="panel">Connecting… <span class="spinner"></span></div></div></div>`;
  const host = L.host === S.pid;
  const me = L.seats.find(s => s.id === S.pid);
  const st = L.settings;
  const n = L.seats.length;
  const dis = host ? '' : 'disabled';
  const rec = L.maps[st.mapId]?.players || '';
  const [lo, hi] = rec.split('-').map(Number);
  const warn = n > hi ? `${L.maps[st.mapId].name} is made for ${rec} players. A bigger map will play better.` : '';
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-do="set" data-k="${key}" data-v="${v}" class="${st[key] === v ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div>`;
  return `<div class="scene"><div class="wrap">
    <div class="panel" style="text-align:center">
      <div class="sub">ROOM CODE</div><div class="code">${L.code}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary grow" data-do="share">Invite friends</button><button class="btn" data-do="copy">Copy link</button></div>
    </div>
    <div class="panel">
      <div class="row"><h2 class="grow">Players</h2><span class="sub">${n} of 8</span></div>
      <div class="seats">
        ${L.seats.map(s => `<div class="seat">${avatar(s)}<span class="grow"><span class="nm">${esc(s.name)}</span> ${s.id === L.host ? '<span class="tag">HOST</span>' : ''} ${s.id === S.pid ? '<span class="sub">(you)</span>' : ''} ${!s.online ? '<span class="tag off">OFFLINE</span>' : ''}</span>
          ${host && s.id !== L.host ? `<button class="btn small ghost" data-do="kick" data-id="${s.id}" aria-label="remove">✕</button>` : ''}</div>`).join('')}
        ${host && n < 8 ? `<button class="seat empty" data-do="addBot" style="cursor:pointer;font:inherit">+ Add a bot</button>` : ''}
      </div>
      ${me ? `<label class="lbl">Your color</label><div class="swatches">${COLORS.map(c => {
        const taken = L.seats.some(s => s.color === c && s.id !== S.pid);
        return `<button class="swatch ${me.color === c ? 'on' : ''}" style="background:${c}" data-do="color" data-c="${c}" ${taken ? 'disabled' : ''} aria-label="color"></button>`;
      }).join('')}</div>` : ''}
    </div>
    <div class="panel">
      <h2>Settings ${host ? '' : '<span class="sub">(the host picks)</span>'}</h2>
      <label class="lbl">Map</label>
      <div class="maps">${Object.entries(L.maps).map(([k, m]) => `<button class="mapcard ${st.mapId === k ? 'on' : ''}" data-do="set" data-k="mapId" data-v="${k}" ${dis}>${ART.mapThumb(m.art)}<b>${esc(m.name)}</b><small>${m.players} players</small></button>`).join('')}</div>
      ${warn ? `<div class="warn">${warn}</div>` : ''}
      <label class="lbl">Points to win</label>${seg('vpTarget', [[8, '8'], [10, '10'], [12, '12'], [14, '14'], [15, '15']])}
      <label class="lbl">Turn timer</label>${seg('turnTimer', [[0, 'Off'], [60, '60s'], [90, '90s'], [120, '2m'], [180, '3m']])}
      <label class="lbl">Dice</label>${seg('dice', [['random', 'Random'], ['balanced', 'Balanced deck']])}
      <label class="lbl">Discard when holding more than</label>${seg('discardLimit', [[7, '7'], [8, '8'], [9, '9'], [10, '10']])}
      <label class="switch"><input type="checkbox" data-do="setbool" data-k="friendlyCorsair" ${st.friendlyCorsair ? 'checked' : ''} ${dis}><span class="tg"></span><span>Friendly ${TEXT.corsair}: it leaves players with 2 points or fewer alone</span></label>
      ${n >= 5 ? `<p class="sub" style="margin-top:12px">With 5 or more players, everyone gets a quick build-only phase after each turn.</p>` : ''}
    </div>
    ${host ? `<button class="btn primary wide" style="min-height:58px;font-size:20px" data-do="start" ${n < 2 ? 'disabled' : ''}>Start the game</button>${n < 2 ? '<p class="footer">Invite a friend or add a bot to start.</p>' : ''}`
      : `<div class="panel" style="text-align:center"><span class="spinner"></span> Waiting for the host to start…</div><button class="btn wide" data-do="leave">Leave room</button>`}
    <div class="panel rules">${rulesHTML()}</div>
  </div></div>`;
}

// ---------------- render: game ----------------
function renderGame() {
  const v = S.view;
  if (!$('.game')) {
    $('#app').innerHTML = `<div class="game">
      <div class="topbar m-only"></div>
      <div class="board"><svg id="svg"><g id="L-static"></g><g id="L-dyn"></g></svg>
        <div class="status"></div><div class="offerwrap"></div><div class="confirmwrap"></div>
        <div class="tools"><button class="btn" data-do="zin" aria-label="zoom in">${icon('zoomin', 22)}</button><button class="btn" data-do="zout" aria-label="zoom out">${icon('zoomout', 22)}</button><button class="btn" data-do="zfit" aria-label="fit board">${icon('fit', 22)}</button><button class="btn" data-do="menu" aria-label="menu">${icon('menu', 22)}</button></div>
        <button class="dicebox" data-do="dice" aria-label="dice history"></button>
        <div id="fxboard"></div>
      </div>
      <div class="dock"></div>
      <aside class="side d-only"></aside>
    </div><div id="sheet"></div>`;
    setupPanZoom($('.board'));
    S.boardKey = null;
  }
  const key = v.board.mapId + ':' + v.board.hexes.map(h => h.num).join(',');
  if (S.boardKey !== key) {
    S.boardKey = key; S.bb = boardBounds(v.board); S.vb = { ...S.bb };
    $('#svg').innerHTML = ART.defs() + `<g id="L-static">${staticBoard(v.board)}</g><g id="L-dyn"></g>`;
  }
  setViewBox();
  $('#L-dyn').innerHTML = dynBoard();
  $('.topbar').innerHTML = topbarHTML();
  $('.side').innerHTML = sideHTML();
  $('.status').innerHTML = statusHTML();
  $('.dicebox').innerHTML = v.lastRoll ? dieHTML(v.lastRoll[0]) + dieHTML(v.lastRoll[1], 'red') : icon('dice', 30);
  $('.offerwrap').innerHTML = offerHTML();
  $('.confirmwrap').innerHTML = confirmHTML();
  $('.dock').innerHTML = dockHTML();
  $('#sheet').innerHTML = sheetHTML();
  const feed = $('.side .feed'); if (feed && S.sideTab !== 'rules') feed.scrollTop = 0;
}

function boardBounds(b) {
  const pts = [...b.hexes, ...b.sea.filter(s => !s.lake)];
  const xs = pts.map(h => h.x), ys = pts.map(h => h.y);
  const pad = 0.2;
  const minX = Math.min(...xs) - .9 + pad, maxX = Math.max(...xs) + .9 - pad, minY = Math.min(...ys) - 1 + pad, maxY = Math.max(...ys) + 1 - pad;
  return { x: minX * SC, y: minY * SC, w: (maxX - minX) * SC, h: (maxY - minY) * SC };
}
function setViewBox() { $('#svg')?.setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`); }
const hp = (x, y, r) => [[0.866, -0.5], [0.866, 0.5], [0, 1], [-0.866, 0.5], [-0.866, -0.5], [0, -1]].map(([a, b]) => `${((x + a * r) * SC).toFixed(1)},${((y + b * r) * SC).toFixed(1)}`).join(' ');

const pips = n => { const c = 6 - Math.abs(7 - n); return Array.from({ length: c }, (_, i) => `<circle cx="${(i - (c - 1) / 2) * 3.4}" cy="9" r="1.15"/>`).join(''); };
function staticBoard(b) {
  const o = [];
  o.push(`<rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#waves)"/>`);
  for (const s of b.sea) if (s.lake) o.push(`<polygon points="${hp(s.x, s.y, 1.02)}" fill="#2e8fb0"/><polygon points="${hp(s.x, s.y, 1.02)}" fill="url(#waves)"/>`);
  // beach and grout
  for (const h of b.hexes) o.push(`<polygon points="${hp(h.x, h.y, 1.14)}" fill="#e3c98d"/>`);
  for (const h of b.hexes) o.push(`<polygon points="${hp(h.x, h.y, 1.04)}" fill="#f2e2b4"/>`);
  // ports: piers
  for (const p of b.ports) {
    for (const vid of p.vertices) {
      const vv = b.vertices[vid];
      o.push(`<line x1="${p.x * SC}" y1="${p.y * SC}" x2="${vv.x * SC}" y2="${vv.y * SC}" stroke="#7a5230" stroke-width="7" stroke-linecap="round"/><line x1="${p.x * SC}" y1="${p.y * SC}" x2="${vv.x * SC}" y2="${vv.y * SC}" stroke="#b98a52" stroke-width="4" stroke-linecap="round" stroke-dasharray="3 3"/>`);
    }
  }
  for (const h of b.hexes) {
    const t = h.num === 6 || h.num === 8;
    o.push(`<g class="tile" data-tile="${h.id}" style="transform-origin:${h.x * SC}px ${h.y * SC}px"><use href="#t-${h.res}" x="${(h.x - .98) * SC}" y="${(h.y - .98) * SC}" width="${1.96 * SC}" height="${1.96 * SC}"/>
      ${h.num ? `<g transform="translate(${h.x * SC} ${(h.y + .08) * SC})" filter="url(#soft)"><circle r="15.5" fill="url(#tokenG)" stroke="#b79a62" stroke-width="1.5"/>
        <text y="3.5" text-anchor="middle" font-family="Baloo 2, Nunito, sans-serif" font-weight="800" font-size="${t ? 17 : 15}" fill="${t ? '#b8321f' : '#2a1a05'}">${h.num}</text>
        <g fill="${t ? '#b8321f' : '#2a1a05'}">${pips(h.num)}</g></g>` : ''}</g>`);
  }
  for (const p of b.ports) {
    const label = p.type === 'any' ? '3:1' : '2:1';
    o.push(`<g transform="translate(${p.x * SC} ${p.y * SC})" filter="url(#soft)"><circle r="16" fill="${p.type === 'any' ? '#fbf3e0' : { cedar: '#b9e0b3', clay: '#f6c3a6', wool: '#e2f2b9', dates: '#fbe0a0', salt: '#eef2f5' }[p.type]}" stroke="#7a5230" stroke-width="2.5"/>
      <svg x="-9" y="-13" width="18" height="18" viewBox="0 0 24 24">${ART.ICON[p.type]}</svg><text y="12" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="8.5" fill="#2a1a05">${label}</text></g>`);
  }
  return o.join('');
}

function legalSets() {
  const v = S.view, L = v.me?.legal || {};
  const my = v.current === S.pid || v.extraPlayer === S.pid;
  const pend = v.turn?.pending;
  const r = { V: [], E: [], K: [], H: [] };
  if (v.phase === 'setup' && v.current === S.pid) { r.V = L.villages || []; r.E = L.trails || []; }
  else if (pend?.type === 'route' && v.current === S.pid) r.E = L.trails || [];
  else if (pend?.type === 'corsair' && v.current === S.pid) r.H = L.corsair || [];
  else if (my && S.mode === 'trail') r.E = L.trails || [];
  else if (my && S.mode === 'village') r.V = L.villages || [];
  else if (my && S.mode === 'kasbah') r.K = L.kasbahs || [];
  return r;
}

function dynBoard() {
  const v = S.view, b = v.board, prev = S.prev;
  const { V, E, K, H } = legalSets();
  const o = [];
  for (const hid of H) { const h = b.hexes[hid]; o.push(`<g class="spot hex-spot" data-hex="${hid}"><polygon class="hl" points="${hp(h.x, h.y, .9)}" fill="#fff" fill-opacity=".12" stroke="#fff" stroke-width="3" stroke-dasharray="7 5"/></g>`); }
  for (const [eid, owner] of Object.entries(v.trails)) {
    const e = b.edges[eid], a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    const f = .17, x1 = (a.x + (c.x - a.x) * f) * SC, y1 = (a.y + (c.y - a.y) * f) * SC, x2 = (c.x + (a.x - c.x) * f) * SC, y2 = (c.y + (a.y - c.y) * f) * SC;
    const isNew = prev && prev.trails && prev.trails[eid] == null;
    o.push(`<g class="${isNew ? 'newpiece' : ''}" filter="url(#softline)"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1b1b1b" stroke-width="11" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${pColor(owner)}" stroke-width="7" stroke-linecap="round"/><line x1="${x1}" y1="${y1 - 1.5}" x2="${x2}" y2="${y2 - 1.5}" stroke="#fff" stroke-opacity=".3" stroke-width="2" stroke-linecap="round"/></g>`);
  }
  for (const eid of E) {
    const e = b.edges[eid], a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    const f = .2;
    o.push(`<g class="spot edge-spot" data-edge="${eid}"><line x1="${a.x * SC}" y1="${a.y * SC}" x2="${c.x * SC}" y2="${c.y * SC}" stroke="transparent" stroke-width="24"/>
      <line class="dash" x1="${(a.x + (c.x - a.x) * f) * SC}" y1="${(a.y + (c.y - a.y) * f) * SC}" x2="${(c.x + (a.x - c.x) * f) * SC}" y2="${(c.y + (a.y - c.y) * f) * SC}" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-dasharray="6 3"/></g>`);
  }
  const ch = b.hexes[v.corsair];
  o.push(`<g id="corsair" style="transform:translate(${(ch.x + .45) * SC}px,${(ch.y - .38) * SC}px)">${ART.corsair()}</g>`);
  for (const [vid, bl] of Object.entries(v.buildings)) {
    const p = b.vertices[vid], col = pColor(bl.owner);
    const isNew = prev && prev.buildings && (!prev.buildings[vid] || prev.buildings[vid].type !== bl.type);
    const hl = K.includes(+vid);
    o.push(`<g ${hl ? `class="spot" data-vertex="${vid}"` : ''}><g transform="translate(${p.x * SC} ${p.y * SC})"><g class="${isNew ? 'newpiece' : ''}">${bl.type === 'kasbah' ? ART.kasbah(col) : ART.village(col)}</g>
      ${hl ? `<circle class="pulse" r="18" fill="none" stroke="#fff" stroke-width="3"/><circle r="22" fill="transparent"/>` : ''}</g></g>`);
  }
  for (const vid of V) {
    const p = b.vertices[vid];
    o.push(`<g class="spot" data-vertex="${vid}" transform="translate(${p.x * SC} ${p.y * SC})"><circle r="18" fill="transparent"/><circle class="pulse" r="9" fill="#fff" opacity=".45"/><circle r="7" fill="#fff" stroke="#0b2d3a" stroke-width="2.5"/></g>`);
  }
  o.push(pickGhost(b));
  return o.join('');
}

function dieHTML(n, cls = '') {
  const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n] || [];
  return `<div class="die ${cls}">${Array.from({ length: 9 }, (_, i) => `<i class="${on.includes(i) ? 'on' : ''}"></i>`).join('')}</div>`;
}

function playerMeta(p) {
  const v = S.view;
  const online = S.lobby?.seats.find(s => s.id === p.id)?.online;
  return {
    turn: p.id === v.current || p.id === v.extraPlayer,
    wait: v.waiting.includes(p.id),
    off: !online && !p.bot,
  };
}
function topbarHTML() {
  return S.view.players.map(p => {
    const m = playerMeta(p);
    return `<div class="pc ${m.turn ? 'turn' : ''} ${m.wait ? 'wait' : ''} ${m.off ? 'off' : ''}" data-do="player" data-id="${p.id}" data-pid="${p.id}">
      <span style="position:relative">${avatar(p, 'sm')}<span class="vp">${p.vp}</span></span>
      <span><div class="nm">${esc(p.name.replace(/\s*\(bot\)$/, ''))}${p.id === S.pid ? ' ★' : ''}</div><div class="st"><span>${icon('cards', 13)}${p.cards}</span><span>${icon('scroll', 13)}${p.scrolls}</span>${S.view.awards.caravan === p.id ? icon('caravan', 14) : ''}${S.view.awards.guard === p.id ? icon('guard', 14) : ''}</div></span></div>`;
  }).join('');
}
function sideHTML() {
  const v = S.view;
  const players = v.players.map(p => {
    const m = playerMeta(p);
    return `<div class="pcard ${m.turn ? 'turn' : ''} ${m.wait ? 'wait' : ''} ${m.off ? 'off' : ''}" data-do="player" data-id="${p.id}" data-pid="${p.id}">
      ${avatar(p)}<span class="nm">${esc(p.name)}${p.id === S.pid ? ' <span class="sub">(you)</span>' : ''}${m.off ? ' <span class="tag off">OFFLINE</span>' : ''}</span><span class="bigvp">${icon('star', 20)}${p.vp}</span>
      <div class="st"><span title="cards">${icon('cards', 16)}${p.cards}</span><span title="scrolls">${icon('scroll', 16)}${p.scrolls}</span><span title="longest trail">${icon('trail', 16, `style="color:${p.color}"`)}${p.trailLen}</span><span title="guards played">${icon('guard', 16)}${p.guards}</span>
        ${v.awards.caravan === p.id ? `<span class="award">${icon('caravan', 16)}${TEXT.awards.caravan}</span>` : ''}${v.awards.guard === p.id ? `<span class="award">${icon('guard', 16)}${TEXT.awards.guard}</span>` : ''}</div></div>`;
  }).join('');
  return `<div class="side-head"><h3>${TEXT.game}</h3><span class="sub">Room ${S.code}</span><button class="btn small ghost" data-do="sound" aria-label="sound">${icon(S.sound ? 'sound' : 'mute', 20)}</button><button class="btn small ghost" data-do="menu" aria-label="menu">${icon('menu', 20)}</button></div>
    <div class="plist">${players}</div>
    ${feedHTML()}`;
}
function feedHTML() {
  const v = S.view;
  const tabs = `<div class="tabs"><button class="${S.sideTab === 'log' ? 'on' : ''}" data-do="tab" data-t="log">Log</button><button class="${S.sideTab === 'chat' ? 'on' : ''}" data-do="tab" data-t="chat">Chat${S.unread ? ` <span class="tag">${S.unread}</span>` : ''}</button><button class="${S.sideTab === 'rules' ? 'on' : ''}" data-do="tab" data-t="rules">Rules</button></div>`;
  let body;
  if (S.sideTab === 'log') body = v.log.slice().reverse().map(l => `<div class="li">${l.who ? `<span class="dot" style="background:${pColor(l.who)}"></span>` : '<span class="dot" style="background:transparent;border-color:transparent"></span>'}<span>${esc(l.msg)}</span></div>`).join('');
  else if (S.sideTab === 'chat') body = S.chat.slice().reverse().map(c => `<div class="li"><span class="dot" style="background:${c.color}"></span><span><b>${esc(c.from)}</b> ${esc(c.text)}</span></div>`).join('') || '<div class="sub" style="padding:10px 0">No messages yet. Say hi!</div>';
  else body = `<div class="rules">${rulesHTML()}</div>`;
  const chat = S.sideTab === 'chat' ? `<div class="emotes">${['👍', '😂', '😮', '😡', '🎉', '🤝'].map(e => `<button data-do="emote" data-e="${e}">${e}</button>`).join('')}</div><div class="chatbox"><input id="chatin" maxlength="200" placeholder="Message…" autocomplete="off"><button class="btn small primary" data-do="chat">Send</button></div>` : '';
  return `${tabs}<div class="feed">${body}</div>${chat}`;
}

function statusText() {
  const v = S.view, me = S.pid, pend = v.turn?.pending, cur = v.current, mine = cur === me;
  if (v.phase === 'ended') return [`${pName(v.winner)} wins!`, false];
  if (v.phase === 'setup') return mine ? [v.setupStep === 'village' ? `Place a ${TEXT.village} on a glowing corner` : `Place a ${TEXT.trail} next to it`, true] : [`${pName(cur)} is placing…`, false];
  if (v.phase === 'extra') return v.extraPlayer === me ? ['Bonus build phase: build or tap Done', true] : [`Bonus build: ${pName(v.extraPlayer)}…`, false];
  if (pend?.type === 'discard') return pend.need[me] ? [`Discard ${pend.need[me]} cards`, true] : ['Waiting for discards…', false];
  if (pend?.type === 'corsair') return mine ? [`Tap a tile to send the ${TEXT.corsair}`, true] : [`${pName(cur)} moves the ${TEXT.corsair}…`, false];
  if (pend?.type === 'steal') return mine ? ['Choose who to rob', true] : [`${pName(cur)} is robbing…`, false];
  if (pend?.type === 'route') return mine ? [`Place ${pend.left} free ${pend.left > 1 ? 'trails' : 'trail'}`, true] : [`${pName(cur)} lays trails…`, false];
  if (mine) {
    if (!v.turn.rolled) return ['Your turn: roll the dice', true];
    if (S.mode) return [`Tap a glowing spot for your ${TEXT[S.mode]}`, true];
    return ['Build, trade or end your turn', true];
  }
  return [`${pName(cur)}'s turn`, false];
}
function statusHTML() {
  const [txt, mine] = statusText();
  const v = S.view;
  const secs = v.deadline ? Math.max(0, Math.round((v.deadline - Date.now()) / 1000)) : null;
  return `<span class="pill ${mine ? 'mine' : ''}">${txt}${secs != null && v.phase !== 'ended' ? `<span class="timer ${secs <= 10 ? 'low' : ''}">${secs}s</span>` : ''}${!S.connected ? ' <span class="spinner"></span>' : ''}</span>`;
}

function offerHTML() {
  const v = S.view, t = v.trade;
  if (!t || v.phase !== 'play') return '';
  if (t.from === S.pid) {
    return `<div class="offer"><div class="row"><b class="grow">Your offer</b><button class="btn small" data-do="cancelOffer">Cancel</button></div>
      <div style="margin:6px 0;font-size:14px">You give ${chips(t.give)} for ${chips(t.want)}</div>
      ${v.players.filter(p => p.id !== S.pid).map(p => {
        const r = t.responses[p.id];
        const st = !r ? '<span class="sub">thinking…</span>' : r.status === 'decline' ? '<span class="sub">no thanks</span>'
          : r.status === 'accept' ? `<button class="btn small primary" data-do="confirmTrade" data-id="${p.id}">Trade</button>`
          : `<span class="sub" style="font-size:12px">wants ${chips(r.want)} for ${chips(r.give)}</span><button class="btn small primary" data-do="confirmTrade" data-id="${p.id}">Accept</button>`;
        return `<div class="resp">${avatar(p, 'xs')}<span class="grow">${esc(p.name)}</span>${st}</div>`;
      }).join('')}</div>`;
  }
  const r = t.responses[S.pid];
  const can = has(v.me.res, t.want);
  return `<div class="offer"><div class="who">${avatar(pById(t.from), 'sm')} ${pName(t.from)} wants to trade</div>
    <div style="margin:8px 0;font-size:14px">You get ${chips(t.give)} and give ${chips(t.want)}</div>
    ${r ? `<div class="sub">${r.status === 'decline' ? 'You declined.' : r.status === 'accept' ? 'Accepted. Waiting for them…' : 'Counter-offer sent.'}</div>` :
      `<div class="row"><button class="btn small primary grow" data-do="respond" data-a="accept" ${can ? '' : 'disabled'}>Accept</button><button class="btn small grow" data-do="counter">Counter</button><button class="btn small grow" data-do="respond" data-a="decline">Decline</button></div>${can ? '' : '<div class="sub" style="margin-top:4px">You don\'t have those cards.</div>'}`}</div>`;
}

function dockHTML() {
  const v = S.view, me = v.me;
  if (!me) return '';
  const L = me.legal || {};
  const pend = v.turn?.pending;
  const mine = v.current === S.pid && v.phase === 'play';
  const extraMine = v.phase === 'extra' && v.extraPlayer === S.pid;
  const free = mine && v.turn.rolled && !pend;
  const canBuild = free || extraMine;
  const ready = me.scrolls.some(s => !s.fresh && s.type !== 'monument') && mine && !v.turn.scrollPlayed && !pend;
  const hand = RES.map(k => `<div class="card ${k} ${me.res[k] ? '' : 'zero'}" data-card="${k}" title="${TEXT.res[k]}">${icon(k, 40)}<span class="n">${me.res[k]}</span>${me.ratios[k] < 4 ? `<span class="rt">${me.ratios[k]}:1</span>` : ''}</div>`).join('');
  const btn = (m, label, cost, ok) => `<button class="btn act ${S.mode === m ? 'on' : ''}" data-do="mode" data-m="${m}" ${ok ? '' : 'disabled'}>${icon(m, 26, `style="color:${pColor(S.pid)}"`)}<span>${label}</span>${costIcons(cost)}</button>`;
  let main = '';
  if (v.phase === 'play' && mine && !v.turn.rolled && !pend) main = `<button class="btn primary act main" data-do="roll">${icon('dice', 30)}<span>Roll</span></button>`;
  else if (free) main = `<button class="btn terra act main" data-do="endTurn"><span style="font-size:16px">End turn</span></button>`;
  else if (extraMine) main = `<button class="btn terra act main" data-do="pass"><span style="font-size:16px">Done</span></button>`;
  else if (pend?.type === 'route' && mine) main = `<button class="btn act main" data-do="skipRoute"><span>Skip</span></button>`;
  const actions = v.phase === 'setup' || v.phase === 'ended' ? '' : `<div class="actions">
    ${btn('trail', TEXT.trail, v.costs.trail, canBuild && L.trails?.length)}
    ${btn('village', TEXT.village, v.costs.village, canBuild && L.villages?.length)}
    ${btn('kasbah', TEXT.kasbah, v.costs.kasbah, canBuild && L.kasbahs?.length)}
    <button class="btn act" data-do="buyScroll" ${canBuild && L.scroll ? '' : 'disabled'}>${icon('scroll', 26)}<span>${TEXT.scroll}</span>${costIcons(v.costs.scroll)}</button>
    <button class="btn act teal" data-do="trade" ${free ? '' : 'disabled'}>${icon('trade', 26)}<span>Trade</span></button>
    ${main}</div>`;
  return `<div class="dockrow"><div class="hand">${hand}</div>
    <button class="scrollstack ${ready ? 'ready' : ''}" data-do="scrolls" aria-label="scrolls">${icon('scroll', 34)}<span class="n">${me.scrolls.length}</span></button>
    <button class="scrollstack m-only" style="background:var(--parch-2)" data-do="feed" aria-label="log and chat">${icon('chat', 26)}${S.unread ? `<span class="n">${S.unread}</span>` : ''}</button></div>
    ${actions}`;
}

// ---------------- sheets ----------------
function pickHTML(field, values, opts = {}) {
  return `<div class="pick">${RES.map(k => {
    const val = values[k];
    return `<div class="card ${k} ${opts.max && opts.max[k] === 0 ? 'zero' : ''} ${opts.sel === k ? 'sel' : ''}" data-do="${opts.action || 'step'}" data-f="${field}" data-k="${k}">${icon(k, 40)}
      ${opts.noCount ? '' : `<span class="n">${val}</span>`}${val && !opts.noMinus ? `<span class="minus" data-do="unstep" data-f="${field}" data-k="${k}">−</span>` : ''}
      ${opts.max ? `<span class="have">${opts.maxLabel || 'have'} ${opts.max[k]}</span>` : ''}${opts.label ? `<span class="have">${opts.label(k)}</span>` : ''}</div>`;
  }).join('')}</div>`;
}
function bankTradeOf(d, ratios) {
  // a valid bank trade: give exactly ratio*n of one resource, want n of one other resource
  const g = RES.filter(k => d.give[k]), w = RES.filter(k => d.want[k]);
  if (g.length !== 1 || w.length !== 1 || g[0] === w[0]) return null;
  const n = d.want[w[0]];
  if (d.give[g[0]] !== ratios[g[0]] * n) return null;
  return { give: g[0], get: w[0], count: n };
}
function sheetHTML() {
  const v = S.view, me = v.me;
  if (!me && S.sheet !== 'ended') return '';
  const wrap = (inner, closable = true) => `<div class="sheet-bg" ${closable ? 'data-do="closeSheet"' : ''}><div class="sheet" data-stop>${closable ? `<button class="btn small ghost x" data-do="closeSheet" aria-label="close">✕</button>` : ''}${inner}</div></div>`;
  switch (S.sheet) {
    case 'discard': {
      const need = v.turn?.pending?.need?.[S.pid] || 0;
      return wrap(`<h2>${icon('corsair', 28)} Corsair raid!</h2><p class="sub">You hold too many cards. Pick ${need} to discard (${tot(S.draft)}/${need}).</p>
        ${pickHTML('draft', S.draft, { max: me.res })}<button class="btn terra wide" data-do="discard" ${tot(S.draft) === need ? '' : 'disabled'}>Discard ${need}</button>`, false);
    }
    case 'steal': {
      const vs = v.turn.pending.victims;
      return wrap(`<h2>Rob a player</h2><p class="sub">You take one random card.</p>${vs.map(id => { const p = pById(id); return `<button class="btn wide" style="justify-content:flex-start;margin:6px 0" data-do="steal" data-id="${id}">${avatar(p, 'sm')} ${esc(p.name)} <span class="grow"></span>${icon('cards', 18)} ${p.cards}</button>`; }).join('')}`, false);
    }
    case 'trade': {
      const d = S.draft, ratios = me.ratios;
      const bank = bankTradeOf(d, ratios);
      const canBankAny = RES.some(k => me.res[k] >= ratios[k]);
      return wrap(`<h2>Trade</h2>
        <div class="tradebox"><b>You give</b>${pickHTML('give', d.give, { max: me.res })}</div>
        <div class="tradebox"><b>You want</b>${pickHTML('want', d.want, { label: k => `bank ${v.bank[k]}` })}</div>
        <div class="row" style="margin-top:10px"><button class="btn primary grow" data-do="offer" ${tot(d.give) && tot(d.want) ? '' : 'disabled'}>Offer to players</button>
          <button class="btn teal grow" data-do="bankTrade" ${bank && v.bank[bank.get] >= bank.count ? '' : 'disabled'}>Trade with bank</button></div>
        <p class="sub" style="margin-top:10px">Bank rates for you: ${RES.map(k => `${icon(k, 16)}${ratios[k]}:1`).join(' &nbsp;')}. ${canBankAny ? 'Quick bank trades:' : ''}</p>
        ${canBankAny ? `<div class="row" style="flex-wrap:wrap">${RES.filter(k => me.res[k] >= ratios[k]).map(k => `<button class="btn small" data-do="quickbank" data-k="${k}">${ratios[k]} ${icon(k, 18)} → 1 ?</button>`).join('')}</div>` : ''}`);
    }
    case 'quickbank': {
      const k = S.sheetArg;
      return wrap(`<h2>${me.ratios[k]} ${TEXT.res[k]} for…</h2>${pickHTML('x', emptyRes(), { action: 'quickbankGet', noCount: true, noMinus: true, label: kk => kk === k ? '' : `bank ${v.bank[kk]}` })}`);
    }
    case 'counter': {
      const d = S.draft, t = v.trade;
      if (!t) return '';
      return wrap(`<h2>Counter-offer to ${pName(t.from)}</h2>
        <div class="tradebox"><b>You give</b>${pickHTML('want', d.want, { max: me.res })}</div>
        <div class="tradebox"><b>You get</b>${pickHTML('give', d.give)}</div>
        <button class="btn primary wide" data-do="sendCounter" ${tot(d.give) && tot(d.want) && has(me.res, d.want) ? '' : 'disabled'}>Send counter-offer</button>`);
    }
    case 'scrolls': {
      const mine = v.current === S.pid && v.phase === 'play' && !v.turn.pending;
      const counts = {};
      me.scrolls.forEach(s => { counts[s.type] = counts[s.type] || { n: 0, ready: 0 }; counts[s.type].n++; if (!s.fresh) counts[s.type].ready++; });
      const list = Object.entries(counts).map(([t, c]) => {
        const playable = mine && !v.turn.scrollPlayed && c.ready > 0 && t !== 'monument' && (t === 'guard' || v.turn.rolled);
        return `<div class="scrollcard"><div class="art">${icon(t, 36)}</div><div class="grow"><b>${TEXT.scrolls[t][0]}</b> ×${c.n}<small>${TEXT.scrolls[t][1]}${c.ready < c.n ? ' New ones can be played next turn.' : ''}</small></div>
          ${t !== 'monument' ? `<button class="btn primary small" data-do="playScroll" data-s="${t}" ${playable ? '' : 'disabled'}>Play</button>` : ''}</div>`;
      }).join('');
      return wrap(`<h2>Your scrolls</h2>${list || `<p class="sub">No scrolls yet. Buy one for ${costIcons(v.costs.scroll)}.</p>`}
        <p class="sub">You can play one scroll per turn. ${v.deckLeft} left in the deck.</p>`);
    }
    case 'harvest':
      return wrap(`<h2>${icon('harvest', 28)} ${TEXT.scrolls.harvest[0]}</h2><p class="sub">Pick any 2 resources.</p>${pickHTML('draft', S.draft, { label: k => `bank ${v.bank[k]}` })}<button class="btn primary wide" data-do="harvest" ${tot(S.draft) === 2 ? '' : 'disabled'}>Take them</button>`);
    case 'decree':
      return wrap(`<h2>${icon('decree', 28)} ${TEXT.scrolls.decree[0]}</h2><p class="sub">Every player hands you all their cards of one resource.</p>${pickHTML('x', emptyRes(), { action: 'decree', noCount: true, noMinus: true, label: k => TEXT.res[k] })}`);
    case 'feed': return wrap(`<h2>Room ${S.code}</h2>${feedHTML().replace('class="feed"', 'class="feed" style="max-height:55vh"')}`);
    case 'dice': {
      const h = v.diceHist, n = h.reduce((a, b) => a + b, 0);
      const exp = k => (6 - Math.abs(7 - k)) / 36 * n;
      const max = Math.max(1, ...h.slice(2), ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(exp));
      return wrap(`<h2>Dice history</h2><p class="sub">${n} rolls. Dashed lines show what fair dice would give on average. Dice mode: ${v.settings.dice === 'balanced' ? 'balanced deck' : 'random'}.</p>
        <div class="hist">${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(k => `<div class="bar"><div class="fill" style="height:${h[k] / max * 100}%"></div><div class="exp" style="bottom:${exp(k) / max * 100}%"></div><span class="v">${h[k]}</span><span class="k">${k}</span></div>`).join('')}</div>`);
    }
    case 'player': {
      const p = v.players.find(x => x.id === S.sheetArg); if (!p) return '';
      return wrap(`<div class="row">${avatar(p)}<h2 class="grow">${esc(p.name)}</h2></div>
        <p>${icon('star', 18)} <b>${p.vp}</b> points${p.id === S.pid ? '' : ' (hidden Monuments not shown)'} · ${icon('cards', 18)} ${p.cards} cards · ${icon('scroll', 18)} ${p.scrolls} scrolls</p>
        <p>${icon('guard', 18)} ${p.guards} Guards played · ${icon('trail', 18, `style="color:${p.color}"`)} longest trail ${p.trailLen}</p>
        <p class="sub">Pieces left: ${p.trailsLeft} trails, ${p.villagesLeft} villages, ${p.kasbahsLeft} kasbahs</p>
        ${v.awards.caravan === p.id ? `<p><span class="award">${icon('caravan', 16)}${TEXT.awards.caravan}</span></p>` : ''}${v.awards.guard === p.id ? `<p><span class="award">${icon('guard', 16)}${TEXT.awards.guard}</span></p>` : ''}`);
    }
    case 'menu': {
      const host = S.lobby?.host === S.pid;
      return wrap(`<h2>Menu</h2>
        <div class="row" style="margin:10px 0"><button class="btn grow" data-do="copy">Copy room link</button><button class="btn grow" data-do="sound">${icon(S.sound ? 'sound' : 'mute', 20)} Sound ${S.sound ? 'on' : 'off'}</button></div>
        ${host && v.phase !== 'ended' ? `<div class="tradebox"><b>Host tools</b><p class="sub">If someone drops out, a bot can play their seat. They take it back with their next move.</p>
          ${v.players.filter(p => p.id !== S.pid).map(p => `<div class="row" style="margin:6px 0">${avatar(p, 'xs')}<span class="grow">${esc(p.name)}</span><button class="btn small" data-do="takeOver" data-id="${p.id}">${p.bot ? 'Give back' : 'Bot plays'}</button></div>`).join('')}</div>` : ''}
        <div class="rules" style="margin-top:10px">${rulesHTML()}</div>`);
    }
    case 'ended': {
      const ranked = v.players.slice().sort((a, b) => b.vp - a.vp);
      return wrap(`<div class="winner"><span class="trophy">🏆</span><h2>${pName(v.winner)} wins!</h2></div>
        <div style="margin:12px 0">${ranked.map((p, i) => `<div class="rank"><b>${i + 1}</b>${avatar(p, 'sm')}<span class="grow">${esc(p.name)}</span>${icon('star', 18)}<b>${p.vp}</b></div>`).join('')}</div>
        ${S.lobby?.host === S.pid ? `<button class="btn primary wide" data-do="rematch">Play again</button>` : '<p class="sub" style="text-align:center">The host can start a new game.</p>'}
        <button class="btn wide" style="margin-top:8px" data-do="closeSheet">Look at the board</button>`);
    }
  }
  return '';
}

// ---------------- effects ----------------
function screenOf(x, y) {
  const svg = $('#svg'); if (!svg) return null;
  const pt = svg.createSVGPoint(); pt.x = x * SC; pt.y = y * SC;
  const m = svg.getScreenCTM(); if (!m) return null;
  const r = pt.matrixTransform(m); return { x: r.x, y: r.y };
}
function rectOf(el) { const r = el?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }
function flyCard(res, from, to, delay = 0) {
  if (!from || !to) return;
  const el = document.createElement('div');
  el.className = 'fly card ' + res; el.innerHTML = icon(res, 24);
  el.style.left = (from.x - 17) + 'px'; el.style.top = (from.y - 23) + 'px'; el.style.transform = 'scale(.4)';
  $('#fx').appendChild(el);
  setTimeout(() => { el.style.transform = `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(1)`; el.style.opacity = '0'; }, 30 + delay);
  setTimeout(() => el.remove(), 1000 + delay);
}
function floatText(txt, at, color = '#fff') {
  if (!at) return;
  const el = document.createElement('div'); el.className = 'float'; el.textContent = txt; el.style.color = color;
  el.style.left = (at.x - 10) + 'px'; el.style.top = (at.y - 20) + 'px';
  $('#fx').appendChild(el); setTimeout(() => el.remove(), 1500);
}
function playerAnchor(id) { return rectOf($(`.side [data-pid="${id}"] .avatar`)) || rectOf($(`.topbar [data-pid="${id}"] .avatar`)); }
function showEmote(m) {
  const at = playerAnchor(m.pid); if (!at) return;
  const el = document.createElement('div'); el.className = 'emotefx'; el.textContent = m.e;
  el.style.position = 'fixed'; el.style.left = (at.x - 17) + 'px'; el.style.top = (at.y - 20) + 'px';
  $('#fx').appendChild(el); setTimeout(() => el.remove(), 1900);
}

function effects(prev, v) {
  if (!v) return;
  const rolls = v.diceHist.reduce((a, b) => a + b, 0);
  const newRoll = prev && rolls > (prev.diceHist || []).reduce((a, b) => a + b, 0);
  if (!prev) S.lastRollN = rolls;
  if (newRoll && v.lastRoll) {
    const sum = v.lastRoll[0] + v.lastRoll[1];
    beep('roll');
    $$('.yourturn').forEach(e => e.remove());
    const fx = document.createElement('div');
    fx.className = 'rollfx';
    fx.innerHTML = dieHTML(v.lastRoll[0], 'big') + dieHTML(v.lastRoll[1], 'big red') + `<div class="sum">${sum === 7 ? `7 · ${TEXT.corsair}!` : sum}</div>`;
    $('#fxboard')?.appendChild(fx);
    setTimeout(() => fx.classList.add('out'), 1300); setTimeout(() => fx.remove(), 1750);
    if (sum !== 7) setTimeout(() => {
      $$(`.tile`).forEach(t => { const h = v.board.hexes[+t.dataset.tile]; if (h.num === sum && h.id !== v.corsair) { t.classList.remove('hit'); void t.getBBox(); t.classList.add('hit'); } });
      // my gains fly from the producing tiles to my hand
      if (prev?.me && v.me) {
        let delay = 0;
        for (const k of RES) {
          const d = v.me.res[k] - prev.me.res[k];
          if (d <= 0) continue;
          const src = v.board.hexes.find(h => h.num === sum && h.res === k && h.id !== v.corsair);
          for (let i = 0; i < d; i++) { flyCard(k, src ? screenOf(src.x, src.y) : null, rectOf($(`.dock [data-card="${k}"]`)), delay); delay += 110; }
          setTimeout(() => $(`.dock [data-card="${k}"]`)?.classList.add('bump'), 800 + delay);
        }
        if (delay) setTimeout(() => beep('gain'), 700);
      }
    }, 650);
  }
  // card count changes for others
  if (prev) for (const p of v.players) {
    const q = prev.players.find(x => x.id === p.id); if (!q || p.id === S.pid) continue;
    const d = p.cards - q.cards;
    if (d) setTimeout(() => floatText((d > 0 ? '+' : '') + d, playerAnchor(p.id), d > 0 ? '#bff5c8' : '#ffb4a6'), newRoll ? 900 : 0);
  }
  // my turn banner
  const turnKey = v.phase + ':' + (v.current || '') + ':' + (v.extraPlayer || '') + ':' + v.diceHist.reduce((a, b) => a + b, 0);
  const myTurnStart = v.phase === 'play' && v.current === S.pid && !v.turn.rolled && !(prev && prev.current === S.pid && prev.phase === 'play');
  if (myTurnStart && S.lastTurnKey !== turnKey) {
    S.lastTurnKey = turnKey;
    const el = document.createElement('div'); el.className = 'yourturn'; el.innerHTML = '<span>Your turn!</span>';
    $('#fxboard')?.appendChild(el); setTimeout(() => el.remove(), 1500); beep('turn');
    if (navigator.vibrate) try { navigator.vibrate(60); } catch {}
  }
  if (prev && Object.keys(v.buildings).length + Object.keys(v.trails).length > Object.keys(prev.buildings).length + Object.keys(prev.trails).length) beep('build');
  if (v.phase === 'ended' && prev && prev.phase !== 'ended') beep('win');
  if (v.lastSteal && v.lastSteal.v !== S.seenSteal && prev) {
    S.seenSteal = v.lastSteal.v;
    const other = pName(v.lastSteal.from === S.pid ? v.lastSteal.to : v.lastSteal.from);
    const r = TEXT.res[v.lastSteal.res];
    if (v.lastSteal.from === S.pid) { toast(`${other} stole your ${r}`); beep('bad'); } else toast(`You stole ${r} from ${other}`);
  }
  // keep the active player chip in view on phones
  const tc = $('.topbar .pc.turn'); if (tc && S.lastChip !== v.current + v.extraPlayer) { S.lastChip = v.current + v.extraPlayer; tc.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
}

// ---------------- input ----------------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  if (el.dataset.do === 'closeSheet' && e.target.closest('[data-stop]') && !e.target.closest('button[data-do="closeSheet"]')) return;
  if (el.disabled) return;
  if (el.tagName === 'A') e.preventDefault();
  handle(el.dataset.do, el, e);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.do === 'setbool') send({ t: 'settings', settings: { [el.dataset.k]: el.checked } });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'chatin') handle('chat');
  if (e.key === 'Enter' && e.target.id === 'joincode') handle('joincode');
  if (e.key === 'Enter' && e.target.id === 'name') handle(roomFromUrl() ? 'join' : 'create');
  if (S.pick && e.key === 'Enter' && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName)) { e.preventDefault(); confirmPick(); return; }
  if (e.key === 'Escape' && S.pick) { S.pick = null; render(); return; }
  if (e.key === 'Escape') { if (S.sheet && !['discard', 'steal'].includes(S.sheet)) { S.sheet = null; render(); } else if (S.mode) { S.mode = null; render(); } }
});
window.addEventListener('resize', () => { if (S.screen === 'game') render(); });

function myName() { const n = ($('#name')?.value || '').trim(); if (n) store.set('cc:name', n); return n || store.get('cc:name') || 'Player'; }

function handle(what, el) {
  const v = S.view;
  switch (what) {
    case 'create': connect('new', { t: 'create', name: myName() }); return;
    case 'join': { const c = roomFromUrl(); connect(c, { t: 'join', code: c, name: myName(), token: store.get('cc:' + c) }); return; }
    case 'homeplain': history.replaceState(null, '', '/'); render(); return;
    case 'joincode': {
      const c = ($('#joincode').value || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{5}$/.test(c)) return toast('Room codes have 5 letters');
      history.replaceState(null, '', '/r/' + c);
      connect(c, { t: 'join', code: c, name: myName(), token: store.get('cc:' + c) }); return;
    }
    case 'share': {
      const url = location.origin + '/r/' + S.code;
      if (navigator.share) navigator.share({ title: TEXT.game, text: `Join my ${TEXT.game} room!`, url }).catch(() => {});
      else handle('copy');
      return;
    }
    case 'copy': navigator.clipboard?.writeText(location.origin + '/r/' + S.code).then(() => toast('Link copied'), () => toast(location.origin + '/r/' + S.code, 5000)); return;
    case 'addBot': send({ t: 'addBot' }); return;
    case 'kick': send({ t: 'kick', id: el.dataset.id }); return;
    case 'leave': send({ t: 'leave' }); goHome(); return;
    case 'color': send({ t: 'color', color: el.dataset.c }); return;
    case 'set': { const k = el.dataset.k, raw = el.dataset.v; send({ t: 'settings', settings: { [k]: /^\d+$/.test(raw) ? Number(raw) : raw } }); return; }
    case 'start': send({ t: 'start' }); return;
    case 'rematch': send({ t: 'rematch' }); S.sheet = null; return;
    case 'roll': act({ type: 'roll' }); return;
    case 'endTurn': S.mode = null; S.pick = null; act({ type: 'endTurn' }); return;
    case 'pass': S.mode = null; S.pick = null; act({ type: 'pass' }); return;
    case 'skipRoute': act({ type: 'skipRoute' }); return;
    case 'buyScroll': act({ type: 'buyScroll' }); return;
    case 'mode': S.mode = S.mode === el.dataset.m ? null : el.dataset.m; S.pick = null; render(); return;
    case 'confirmPick': confirmPick(); return;
    case 'cancelPick': S.pick = null; render(); return;
    case 'trade': S.sheet = 'trade'; S.draft = { give: emptyRes(), want: emptyRes() }; render(); return;
    case 'quickbank': S.sheet = 'quickbank'; S.sheetArg = el.dataset.k; render(); return;
    case 'quickbankGet': if (el.dataset.k === S.sheetArg) return; act({ type: 'bankTrade', give: S.sheetArg, get: el.dataset.k }); S.sheet = null; render(); return;
    case 'bankTrade': { const b = bankTradeOf(S.draft, v.me.ratios); if (b) act({ type: 'bankTrade', ...b }); S.sheet = null; render(); return; }
    case 'offer': act({ type: 'offer', give: S.draft.give, want: S.draft.want }); S.sheet = null; render(); return;
    case 'cancelOffer': act({ type: 'cancelOffer' }); return;
    case 'confirmTrade': act({ type: 'confirmTrade', with: el.dataset.id }); return;
    case 'respond': act({ type: 'tradeRespond', answer: el.dataset.a }); return;
    case 'counter': S.sheet = 'counter'; S.draft = { give: { ...v.trade.give }, want: { ...v.trade.want } }; render(); return;
    case 'sendCounter': act({ type: 'tradeRespond', answer: 'counter', give: S.draft.give, want: S.draft.want }); S.sheet = null; render(); return;
    case 'step': case 'unstep': {
      const f = el.dataset.f, k = el.dataset.k;
      const obj = f === 'draft' ? S.draft : S.draft[f];
      if (what === 'unstep') obj[k] = Math.max(0, obj[k] - 1);
      else {
        const limited = S.sheet === 'discard' || (S.sheet === 'trade' && f === 'give') || (S.sheet === 'counter' && f === 'want');
        if (S.sheet === 'discard' && tot(obj) >= v.turn.pending.need[S.pid]) return;
        if (S.sheet === 'harvest' && (tot(obj) >= 2 || v.bank[k] <= obj[k])) return;
        if (S.sheet === 'trade' && f === 'give' && S.draft.want[k]) S.draft.want[k] = 0;
        if (S.sheet === 'trade' && f === 'want' && S.draft.give[k]) S.draft.give[k] = 0;
        if (!limited || obj[k] < v.me.res[k]) obj[k]++;
      }
      render(); return;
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
    case 'feed': S.sheet = 'feed'; if (S.sideTab === 'chat') { S.seenChat = S.chat.length; S.unread = 0; } render(); return;
    case 'tab': S.sideTab = el.dataset.t; if (S.sideTab === 'chat') { S.seenChat = S.chat.length; S.unread = 0; } render(); if (S.sideTab === 'chat') $('#chatin')?.focus(); return;
    case 'chat': { const i = $('#chatin'); const t = i?.value.trim(); if (t) { send({ t: 'chat', text: t }); i.value = ''; } return; }
    case 'emote': send({ t: 'emote', e: el.dataset.e }); return;
    case 'takeOver': send({ t: 'takeOver', id: el.dataset.id }); return;
    case 'dice': S.sheet = 'dice'; render(); return;
    case 'menu': S.sheet = 'menu'; render(); return;
    case 'sound': S.sound = !S.sound; store.set('cc:sound', S.sound ? '1' : '0'); render(); return;
    case 'player': S.sheet = 'player'; S.sheetArg = el.dataset.id; render(); return;
    case 'closeSheet': if (['discard', 'steal'].includes(S.sheet)) return; S.sheet = null; render(); return;
    case 'zin': zoom(0.8); return;
    case 'zout': zoom(1.25); return;
    case 'zfit': S.vb = { ...S.bb }; setViewBox(); return;
  }
}

// Placing a piece takes two steps so a slip of the finger never costs a game:
// the first tap shows the piece where it would go, then Confirm (or a second tap on the same spot) places it.
function pickFor(g) {
  const v = S.view;
  if (g.dataset.hex != null) return { kind: 'corsair', id: +g.dataset.hex, a: { type: 'moveCorsair', hex: +g.dataset.hex } };
  if (g.dataset.edge != null) {
    const e = +g.dataset.edge;
    return { kind: 'trail', id: e, a: v.phase === 'setup' ? { type: 'placeTrail', edge: e } : { type: 'build', what: 'trail', edge: e } };
  }
  if (g.dataset.vertex != null) {
    const x = +g.dataset.vertex;
    if (v.phase === 'setup') return { kind: 'village', id: x, a: { type: 'placeVillage', vertex: x } };
    const what = S.mode === 'kasbah' ? 'kasbah' : 'village';
    return { kind: what, id: x, a: { type: 'build', what, vertex: x } };
  }
  return null;
}
function boardTap(target) {
  const v = S.view; if (!v) return;
  const g = target.closest('[data-vertex],[data-edge],[data-hex]');
  if (!g) {
    if (S.pick) { S.pick = null; render(); return; }
    if (S.mode) { S.mode = null; render(); }
    return;
  }
  const p = pickFor(g);
  if (!p) return;
  // a second tap on the same spot confirms, but not a quick double-tap, which would skip the preview
  if (S.pick && S.pick.kind === p.kind && S.pick.id === p.id) { if (Date.now() - S.pick.at > 600) confirmPick(); return; }
  S.pick = { ...p, at: Date.now() }; render();
}
function confirmPick() {
  const p = S.pick; if (!p) return;
  S.pick = null;
  act(p.a);
  render();
}
function pickLabel(p) {
  return p.kind === 'corsair' ? `Send the ${TEXT.corsair} here?` : p.kind === 'kasbah' ? `Upgrade to a ${TEXT.kasbah} here?` : `Place your ${TEXT[p.kind]} here?`;
}
function confirmHTML() {
  const p = S.pick; if (!p) return '';
  const verb = p.kind === 'corsair' ? 'Send' : p.kind === 'kasbah' ? 'Upgrade' : 'Place';
  return `<div class="confirm" role="dialog" aria-label="${esc(pickLabel(p))}"><span class="q">${esc(pickLabel(p))}</span>
    <button class="btn small" data-do="cancelPick" aria-label="cancel">${icon('close', 18)}<span>Cancel</span></button>
    <button class="btn primary" data-do="confirmPick">${icon('check', 20)}<span>${verb}</span></button></div>`;
}
// drawn on top of the board where the piece would go
function pickGhost(b) {
  const p = S.pick; if (!p) return '';
  const col = pColor(S.pid);
  if (p.kind === 'trail') {
    const e = b.edges[p.id], a = b.vertices[e.v[0]], c = b.vertices[e.v[1]], f = .17;
    const x1 = (a.x + (c.x - a.x) * f) * SC, y1 = (a.y + (c.y - a.y) * f) * SC, x2 = (c.x + (a.x - c.x) * f) * SC, y2 = (c.y + (a.y - c.y) * f) * SC;
    return `<g class="ghost" data-edge="${p.id}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="17" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1b1b1b" stroke-width="11" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="7" stroke-linecap="round"/></g>`;
  }
  if (p.kind === 'corsair') {
    const h = b.hexes[p.id];
    return `<g class="ghost" data-hex="${p.id}"><polygon points="${hp(h.x, h.y, .9)}" fill="#000" fill-opacity=".25" stroke="#fff" stroke-width="5"/><g transform="translate(${(h.x + .45) * SC} ${(h.y - .38) * SC})">${ART.corsair()}</g></g>`;
  }
  const v = b.vertices[p.id];
  return `<g class="ghost" data-vertex="${p.id}" transform="translate(${v.x * SC} ${v.y * SC})"><circle r="24" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="3"/>${p.kind === 'kasbah' ? ART.kasbah(col) : ART.village(col)}</g>`;
}

// ---------------- pan & zoom ----------------
function zoom(f, cx, cy) {
  const vb = S.vb; if (!vb) return;
  const nw = Math.min(S.bb.w * 1.5, Math.max(S.bb.w * 0.22, vb.w * f));
  const r = nw / vb.w;
  cx = cx ?? vb.x + vb.w / 2; cy = cy ?? vb.y + vb.h / 2;
  S.vb = { x: cx - (cx - vb.x) * r, y: cy - (cy - vb.y) * r, w: vb.w * r, h: vb.h * r };
  setViewBox();
}
function setupPanZoom(el) {
  const pts = new Map();
  let moved = 0, startTarget = null, lastDist = 0;
  const svgPoint = (x, y) => {
    const svg = $('#svg'); const r = svg.getBoundingClientRect();
    const s = Math.max(S.vb.w / r.width, S.vb.h / r.height);
    const ox = S.vb.x + S.vb.w / 2 - (r.width / 2) * s, oy = S.vb.y + S.vb.h / 2 - (r.height / 2) * s;
    return { x: ox + (x - r.left) * s, y: oy + (y - r.top) * s, s };
  };
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button,.offer,.dicebox,.tools,.confirm')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = 0; startTarget = e.target; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; lastDist = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !S.vb) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (pts.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 10) { const s = svgPoint(0, 0).s; S.vb.x -= dx * s; S.vb.y -= dy * s; setViewBox(); }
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
    if (pts.size === 0 && moved <= 10 && startTarget) boardTap(startTarget);
    if (pts.size < 2) lastDist = 0;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', e => { pts.delete(e.pointerId); moved = 99; });
  el.addEventListener('wheel', e => { e.preventDefault(); const c = svgPoint(e.clientX, e.clientY); zoom(e.deltaY > 0 ? 1.1 : 0.9, c.x, c.y); }, { passive: false });
}

// ---------------- boot ----------------
setInterval(() => {
  if (S.screen !== 'game' || !S.view?.deadline) return;
  const t = $('.status .timer'); if (!t) return;
  const s = Math.max(0, Math.round((S.view.deadline - Date.now()) / 1000));
  t.textContent = s + 's'; t.classList.toggle('low', s <= 10);
}, 1000);
setInterval(() => { if (S.ws?.readyState === 1) S.ws.send('{"t":"ping"}'); }, 25000);

(function boot() {
  const code = roomFromUrl();
  const token = code && store.get('cc:' + code);
  if (code && token) { S.screen = 'lobby'; connect(code, { t: 'join', code, token }); }
  render();
})();
