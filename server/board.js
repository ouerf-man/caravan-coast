// Board generation: maps are drawn as ASCII art ('.' = land tile, 'D' = fixed Dunes,
// ' ' = water). Rows use doubled coordinates, so each row is offset by one column.
const crypto = require('crypto');

const RES = ['cedar', 'clay', 'wool', 'dates', 'salt'];

const MAPS = {
  classic: {
    name: 'Classic Isle', players: '3-4', bankEach: 19,
    art: [
      '  . . .',
      ' . . . .',
      '. . . . .',
      ' . . . .',
      '  . . .',
    ],
    tiles: { cedar: 4, clay: 3, wool: 4, dates: 4, salt: 3, dunes: 1 },
    ports: 9,
  },
  large: {
    name: 'Large Isle', players: '5-6', bankEach: 24,
    art: [
      '   . . .',
      '  . . . .',
      ' . . . . .',
      '. . . . . .',
      ' . . . . .',
      '  . . . .',
      '   . . .',
    ],
    tiles: { cedar: 6, clay: 5, wool: 6, dates: 6, salt: 5, dunes: 2 },
    ports: 11,
  },
  grand: {
    name: 'Grand Isle', players: '7-8', bankEach: 30,
    art: [
      '    . . . . .',
      '   . . . . . .',
      '  . . . . . . .',
      ' . . . . . . . .',
      '  . . . . . . .',
      '   . . . . . .',
      '    . . . . .',
    ],
    tiles: { cedar: 9, clay: 8, wool: 9, dates: 9, salt: 7, dunes: 2 },
    ports: 14,
  },
  oasis: {
    name: 'Oasis Ring', players: '3-6', bankEach: 22,
    art: [
      '   . . . .',
      '  . . . . .',
      ' . . .   . .',
      '. . .   D . .',
      ' . . .   . .',
      '  . . . . .',
      '   . . . .',
    ],
    tiles: { cedar: 7, clay: 6, wool: 7, dates: 7, salt: 6, dunes: 0 },
    ports: 10,
  },
  twin: {
    name: 'Twin Bays', players: '3-5', bankEach: 21,
    art: [
      ' . . .     . . .',
      '. . . .   . . . .',
      ' . . . . . . . .',
      '  . . .   . . .',
    ],
    tiles: { cedar: 6, clay: 5, wool: 6, dates: 6, salt: 4, dunes: 1 },
    ports: 10,
  },
  serpent: {
    name: 'Long Coast', players: '4-6', bankEach: 22,
    art: [
      '. . .',
      ' . . . .',
      '  . . . . .',
      '   . . . . .',
      '    . . . . .',
      '     . . . .',
      '        . . .',
    ],
    tiles: { cedar: 6, clay: 5, wool: 6, dates: 6, salt: 4, dunes: 2 },
    ports: 10,
  },
};

function rint(n) { return crypto.randomInt(n); }
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function numberPool(n) {
  const base = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  const extra = [3, 11, 4, 10, 5, 9, 6, 8, 2, 12];
  const out = [];
  if (n <= base.length) {
    // pick a balanced subset by walking the extra order backwards
    const pool = base.slice();
    const drop = [12, 2, 11, 3, 10, 4, 9, 5, 8, 6];
    let k = 0;
    while (pool.length > n) { const i = pool.indexOf(drop[k++ % drop.length]); if (i >= 0) pool.splice(i, 1); }
    return pool;
  }
  out.push(...base);
  let i = 0;
  while (out.length < n) out.push(extra[i++ % extra.length]);
  return out;
}

const SQ3 = Math.sqrt(3);
function hexCenter(q, r) { return { x: SQ3 * (q + r / 2), y: 1.5 * r }; }
function cornerPos(c, i) { const a = Math.PI / 180 * (60 * i - 30); return { x: c.x + Math.cos(a), y: c.y + Math.sin(a) }; }
const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

function parseArt(art) {
  const cells = [];
  let par = null;
  art.forEach((line, r) => {
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '.' || ch === 'D') {
        if (par === null) par = ((c - r) % 2 + 2) % 2;
        if ((((c - r - par) % 2) + 2) % 2 !== 0) throw new Error('bad art parity at ' + r + ',' + c);
        cells.push({ q: (c - r - par) / 2, r, fixed: ch === 'D' ? 'dunes' : null });
      }
    }
  });
  return cells;
}

function generateBoard(mapId) {
  const def = MAPS[mapId] || MAPS.classic;
  const cells = parseArt(def.art);
  const key = (q, r) => q + ',' + r;
  const landSet = new Set(cells.map(c => key(c.q, c.r)));

  // tiles
  const bag = [];
  for (const [t, n] of Object.entries(def.tiles)) for (let i = 0; i < n; i++) bag.push(t);
  const free = cells.filter(c => !c.fixed);
  if (bag.length !== free.length) throw new Error(`map ${mapId}: ${bag.length} tiles for ${free.length} cells`);

  const hexes = cells.map((c, i) => ({ id: i, q: c.q, r: c.r, res: c.fixed, num: null, ...hexCenter(c.q, c.r) }));
  const hexAt = new Map(hexes.map(h => [key(h.q, h.r), h]));
  const neighbors = h => NB.map(([dq, dr]) => hexAt.get(key(h.q + dq, h.r + dr))).filter(Boolean);

  let ok = false;
  for (let attempt = 0; attempt < 2000 && !ok; attempt++) {
    const tb = shuffle(bag.slice());
    let k = 0;
    hexes.forEach((h, i) => { if (!cells[i].fixed) h.res = tb[k++]; });
    const prod = hexes.filter(h => h.res !== 'dunes');
    const nums = shuffle(numberPool(prod.length));
    hexes.forEach(h => (h.num = null));
    prod.forEach((h, i) => (h.num = nums[i]));
    ok = hexes.every(h => {
      if (!h.num) return true;
      return neighbors(h).every(n => {
        if (!n.num) return true;
        const hot = x => x === 6 || x === 8;
        if (hot(h.num) && hot(n.num)) return false;
        if (n.num === h.num) return false;
        if ((h.num === 2 || h.num === 12) && (n.num === 2 || n.num === 12)) return false;
        return true;
      });
    });
    // also avoid three tiles of same resource touching each other in a clump of 3
    if (ok) ok = hexes.every(h => neighbors(h).filter(n => n.res === h.res && h.res !== 'dunes').length < 2);
  }
  if (!ok) {
    // relax: only hot-number rule
    for (let attempt = 0; attempt < 5000; attempt++) {
      const prod = hexes.filter(h => h.res !== 'dunes');
      const nums = shuffle(numberPool(prod.length));
      prod.forEach((h, i) => (h.num = nums[i]));
      if (hexes.every(h => !(h.num === 6 || h.num === 8) || neighbors(h).every(n => n.num !== 6 && n.num !== 8))) break;
    }
  }

  // vertices and edges
  const vMap = new Map();
  const vertices = [];
  const vkey = p => Math.round(p.x * 1000) + ':' + Math.round(p.y * 1000);
  const edges = [];
  const eMap = new Map();
  for (const h of hexes) {
    h.vertices = [];
    for (let i = 0; i < 6; i++) {
      const p = cornerPos(h, i);
      const k = vkey(p);
      let v = vMap.get(k);
      if (!v) { v = { id: vertices.length, x: p.x, y: p.y, hexes: [], adj: [], edges: [] }; vertices.push(v); vMap.set(k, v); }
      v.hexes.push(h.id);
      h.vertices.push(v.id);
    }
    h.edges = [];
    for (let i = 0; i < 6; i++) {
      const a = h.vertices[i], b = h.vertices[(i + 1) % 6];
      const ek = Math.min(a, b) + '-' + Math.max(a, b);
      let e = eMap.get(ek);
      if (!e) {
        e = { id: edges.length, v: [a, b], hexes: [] };
        edges.push(e); eMap.set(ek, e);
        vertices[a].adj.push(b); vertices[b].adj.push(a);
        vertices[a].edges.push(e.id); vertices[b].edges.push(e.id);
      }
      e.hexes.push(h.id);
      h.edges.push(e.id);
    }
  }

  // outside water: flood fill from bounding box
  let minQ = Infinity, maxQ = -Infinity, minR = Infinity, maxR = -Infinity;
  hexes.forEach(h => { minQ = Math.min(minQ, h.q); maxQ = Math.max(maxQ, h.q); minR = Math.min(minR, h.r); maxR = Math.max(maxR, h.r); });
  minQ -= 3; maxQ += 3; minR -= 2; maxR += 2;
  const outside = new Set();
  const start = [minQ, minR];
  const stack = [start];
  outside.add(key(...start));
  while (stack.length) {
    const [q, r] = stack.pop();
    for (const [dq, dr] of NB) {
      const nq = q + dq, nr = r + dr, k = key(nq, nr);
      if (nq < minQ - 2 || nq > maxQ + 2 || nr < minR || nr > maxR) continue;
      if (landSet.has(k) || outside.has(k)) continue;
      outside.add(k); stack.push([nq, nr]);
    }
  }
  // sea hexes for drawing: water ring around land
  const seaSet = new Set();
  hexes.forEach(h => NB.forEach(([dq, dr]) => { const k = key(h.q + dq, h.r + dr); if (!landSet.has(k)) seaSet.add(k); }));
  const sea = [...seaSet].map(k => { const [q, r] = k.split(',').map(Number); return { q, r, lake: !outside.has(k), ...hexCenter(q, r) }; });

  // coastal edges with outside water
  const cx = hexes.reduce((s, h) => s + h.x, 0) / hexes.length;
  const cy = hexes.reduce((s, h) => s + h.y, 0) / hexes.length;
  const coast = [];
  for (const h of hexes) {
    for (let i = 0; i < 6; i++) {
      // edge i is between corners i and i+1; neighbor direction: corner angles -30+60i, so edge i faces angle 60i
      const ang = 60 * i;
      const dirIdx = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]][i];
      const nk = key(h.q + dirIdx[0], h.r + dirIdx[1]);
      if (landSet.has(nk) || !outside.has(nk)) continue;
      const e = edges[h.edges[i]];
      const mx = (vertices[e.v[0]].x + vertices[e.v[1]].x) / 2, my = (vertices[e.v[0]].y + vertices[e.v[1]].y) / 2;
      coast.push({ edge: e.id, hex: h.id, mx, my, ang: Math.atan2(my - cy, mx - cx), out: ang });
    }
  }
  coast.sort((a, b) => a.ang - b.ang);
  const portTypes = [];
  const nPorts = Math.min(def.ports, Math.floor(coast.length / 3));
  const nSpec = Math.min(RES.length + Math.max(0, Math.floor((nPorts - 9) / 2)), nPorts - Math.ceil(nPorts * 0.4));
  for (let i = 0; i < nSpec; i++) portTypes.push(RES[i % RES.length]);
  while (portTypes.length < nPorts) portTypes.push('any');
  shuffle(portTypes);
  const offset = rint(coast.length);
  const ports = [];
  const usedV = new Set();
  for (let i = 0; i < nPorts; i++) {
    let idx = (offset + Math.round(i * coast.length / nPorts)) % coast.length;
    // nudge forward if it shares a vertex with a previous port
    for (let t = 0; t < 3; t++) {
      const e = edges[coast[idx].edge];
      if (!usedV.has(e.v[0]) && !usedV.has(e.v[1])) break;
      idx = (idx + 1) % coast.length;
    }
    const c = coast[idx];
    const e = edges[c.edge];
    e.v.forEach(v => usedV.add(v));
    const h = hexes[c.hex];
    ports.push({ edge: e.id, type: portTypes[i], vertices: e.v.slice(), x: h.x + (c.mx - h.x) * 1.75, y: h.y + (c.my - h.y) * 1.75 });
  }

  return {
    mapId, mapName: def.name,
    hexes: hexes.map(({ id, q, r, res, num, x, y, vertices, edges }) => ({ id, q, r, res, num, x, y, vertices, edges })),
    vertices, edges, ports, sea, bankEach: def.bankEach,
  };
}

module.exports = { MAPS, RES, generateBoard, shuffle, rint };
