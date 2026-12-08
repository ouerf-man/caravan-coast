// Caravan Coast artwork: everything is drawn as SVG so it stays crisp on every screen.
'use strict';
const ART = (() => {
  const HEX = r => [[0.866, -0.5], [0.866, 0.5], [0, 1], [-0.866, 0.5], [-0.866, -0.5], [0, -1]].map(([x, y]) => `${(x * r).toFixed(2)},${(y * r).toFixed(2)}`).join(' ');
  const rnd = (seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647))(7);

  // ---- tile art pieces (drawn in a -50..50 box, hex radius 50) ----
  const tree = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="13" rx="9" ry="2.6" fill="#163d1f" opacity=".35"/>
    <rect x="-1.6" y="6" width="3.2" height="7" rx="1" fill="#5b3a1e"/>
    <path d="M0-14 L9 0 H4 L11 8 H-11 L-4 0 H-9Z" fill="#1f5a2e"/>
    <path d="M0-14 L9 0 H4 L11 8 H0Z" fill="#2c7038"/>
    <path d="M0-14 L-3-9 L0-10 L2-8Z" fill="#4c9a52" opacity=".7"/></g>`;
  const bricks = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="9" rx="14" ry="3" fill="#6d2d14" opacity=".35"/>
    ${[[-12, 2], [-4, 2], [4, 2], [-8, -4], [0, -4], [-4, -10]].map(([bx, by]) => `<rect x="${bx}" y="${by}" width="8" height="5.4" rx="1" fill="#b4532c" stroke="#7a3216" stroke-width="1"/><rect x="${bx + 1}" y="${by + .8}" width="6" height="1.4" fill="#e28a5f" opacity=".7"/>`).join('')}</g>`;
  const pit = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse rx="12" ry="5" fill="#8c3e1d"/><ellipse rx="9" ry="3.4" cy="-.6" fill="#a24a24"/><path d="M-7 0q7 3 14 0" stroke="#6f2c12" fill="none" stroke-width="1.2"/></g>`;
  const goat = (x, y, s = 1, flip = false) => `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">
    <ellipse cx="0" cy="8" rx="9" ry="2" fill="#3d5a22" opacity=".3"/>
    <path d="M-6 3v5M-2 3v5M3 3v5M6 3v5" stroke="#4a3b2c" stroke-width="1.5" stroke-linecap="round"/>
    <ellipse cx="0" cy="0" rx="9" ry="5.5" fill="#f6f0e2" stroke="#7c6a55" stroke-width="1"/>
    <path d="M-4-4q2-2 4 0q2-2 4 0" stroke="#d9cfbb" fill="none" stroke-width="1"/>
    <ellipse cx="9.5" cy="-4" rx="3.6" ry="3" fill="#efe6d2" stroke="#7c6a55" stroke-width="1"/>
    <path d="M8-6.5q-1-4 2-5M10.5-6.5q1-3.5 3.5-4" stroke="#5b4a38" fill="none" stroke-width="1.2" stroke-linecap="round"/>
    <circle cx="10.6" cy="-4.4" r=".7" fill="#2b2118"/><path d="M12.5-2.3l1 2" stroke="#7c6a55" stroke-width="1"/></g>`;
  const tuft = (x, y) => `<path d="M${x - 3} ${y}l1.5-4l1.5 4l1.5-5l1.5 5" stroke="#5f8f37" fill="none" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  const palm = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="2" cy="16" rx="9" ry="2.4" fill="#8a5a12" opacity=".35"/>
    <path d="M0 16 Q-2 4 2-8" stroke="#7a4b1c" stroke-width="3.2" fill="none" stroke-linecap="round"/>
    <path d="M-1 12h3M-1.5 8h3M-1 4h3M0 0h3M1-4h3" stroke="#5a3512" stroke-width=".9"/>
    <path d="M2-8 Q-8-14 -14-6 Q-7-10 2-8Z M2-8 Q12-15 17-6 Q9-10 2-8Z M2-8 Q-4-18 -1-21 Q1-14 2-8Z M2-8 Q8-19 12-17 Q5-13 2-8Z M2-8 Q-10-6 -12 2 Q-6-6 2-8Z M2-8 Q13-6 15 2 Q9-5 2-8Z" fill="#3c8a3a" stroke="#2b6a2b" stroke-width=".6"/>
    <circle cx="0" cy="-5" r="1.7" fill="#9b4a14"/><circle cx="3" cy="-4.4" r="1.7" fill="#b05a1a"/><circle cx="1.5" cy="-2.6" r="1.7" fill="#8c3f10"/></g>`;
  const saltMound = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="6" rx="12" ry="2.5" fill="#8fa3b3" opacity=".4"/>
    <path d="M-12 6 L-2-9 L2-7 L12 6Z" fill="#ffffff" stroke="#9fb3c3" stroke-width="1"/>
    <path d="M2-7 L12 6 H3Z" fill="#dbe5ec"/></g>`;
  const crystal = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0-6 L4-2 L3 4 L-3 4 L-4-2Z" fill="#f2f7fb" stroke="#8aa2b6" stroke-width=".9"/><path d="M0-6 L4-2 L3 4 L0 2Z" fill="#cad8e3"/></g>`;
  const dune = (y, c, w = 1) => `<path d="M-50 ${y} Q-25 ${y - 10 * w} 0 ${y} T50 ${y}" stroke="${c}" stroke-width="2" fill="none"/>`;
  const rock = (x, y) => `<path d="M${x - 5} ${y + 2} q1-6 6-5 q5 1 4 5z" fill="#b99a64" stroke="#8f7445" stroke-width=".8"/>`;

  const crack = () => { let s = ''; for (let i = 0; i < 9; i++) { const x = rnd() * 80 - 40, y = rnd() * 80 - 40; s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} l${(rnd() * 10 - 5).toFixed(1)} ${(rnd() * 10 - 5).toFixed(1)} l${(rnd() * 10 - 5).toFixed(1)} ${(rnd() * 10 - 5).toFixed(1)}" stroke="#ffffff" stroke-width="1" fill="none" opacity=".8"/>`; } return s; };

  const TILES = {
    cedar: { g: ['#5c9e55', '#2f6a36'], art: tree(-22, -24, .9) + tree(0, -33, .8) + tree(22, -24, .95) + tree(-31, 4, .8) + tree(31, 4, .8) + tree(-17, 30, .85) + tree(17, 30, .9) },
    clay: { g: ['#e08c5d', '#a8502b'], art: bricks(-18, -22, .9) + bricks(19, -24, .8) + pit(-24, 22, .9) + pit(22, 26, .8) + '<path d="M-40 4q10-3 18 0M24 6q8-3 16 0" stroke="#8e3d1a" stroke-width="1.4" fill="none" opacity=".6"/>' },
    wool: { g: ['#c2df86', '#85b456'], art: tuft(-34, -6) + tuft(30, -4) + tuft(-8, -36) + tuft(10, 36) + tuft(-30, 30) + goat(-18, -22, .95) + goat(19, -26, .85, true) + goat(-22, 26, .85, true) + goat(22, 25, .9) },
    dates: { g: ['#f6cf6c', '#d49230'], art: palm(-22, -28, .85) + palm(22, -30, .8) + palm(-30, 12, .75) + palm(30, 12, .78) + palm(0, 26, .7) },
    salt: { g: ['#f4f7fa', '#bcc9d4'], art: crack() + saltMound(-20, -22, .95) + saltMound(18, -26, .8) + crystal(-30, 16) + crystal(28, 18, 1.2) + crystal(-10, 32, .9) + crystal(12, 34) },
    dunes: { g: ['#f5e2ad', '#d6b06a'], art: dune(-30, '#c9a35e') + dune(-12, '#d8b977', .7) + dune(26, '#c9a35e') + dune(40, '#d8b977', .6) + rock(-20, 6) + rock(22, 12) },
  };

  function defs() {
    let d = `<defs>
      <pattern id="waves" width="40" height="22" patternUnits="userSpaceOnUse"><path d="M0 11 q5-5 10 0 t10 0" stroke="#ffffff" stroke-opacity=".10" stroke-width="2" fill="none"/><path d="M20 22 q5-5 10 0 t10 0" stroke="#ffffff" stroke-opacity=".07" stroke-width="2" fill="none"/></pattern>
      <radialGradient id="tokenG" cx=".4" cy=".35"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#eadcbc"/></radialGradient>
      <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#1b1208" flood-opacity=".55"/></filter>
      <!-- trails: a straight vertical or horizontal line has a zero-width box, so a percentage filter region would hide it -->
      <filter id="softline" filterUnits="userSpaceOnUse" x="-4000" y="-4000" width="8000" height="8000"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#1b1208" flood-opacity=".55"/></filter>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <clipPath id="hexclip"><polygon points="${HEX(48)}"/></clipPath>`;
    for (const [k, t] of Object.entries(TILES)) {
      d += `<radialGradient id="g-${k}" cx=".45" cy=".35" r=".75"><stop offset="0" stop-color="${t.g[0]}"/><stop offset="1" stop-color="${t.g[1]}"/></radialGradient>
        <symbol id="t-${k}" viewBox="-50 -50 100 100" overflow="visible"><g clip-path="url(#hexclip)"><polygon points="${HEX(50)}" fill="url(#g-${k})"/>${t.art}
        <polygon points="${HEX(46)}" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width="2.5"/></g>
        <polygon points="${HEX(48)}" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="1.5"/></symbol>`;
    }
    return d + '</defs>';
  }

  // ---- small icons (24x24) ----
  const ICON = {
    cedar: '<path d="M12 2l6 9h-3l5 7H4l5-7H6z" fill="#2c7038"/><path d="M12 2l6 9h-3l5 7h-8z" fill="#3f8a46"/><rect x="10.6" y="18" width="2.8" height="4" rx=".8" fill="#6b4423"/>',
    clay: '<rect x="2" y="13" width="9" height="6" rx="1" fill="#b4532c" stroke="#7a3216"/><rect x="12" y="13" width="9" height="6" rx="1" fill="#c7623a" stroke="#7a3216"/><rect x="7" y="6" width="9" height="6" rx="1" fill="#d06f45" stroke="#7a3216"/>',
    wool: '<ellipse cx="10" cy="14" rx="7.5" ry="5" fill="#f6f0e2" stroke="#7c6a55"/><ellipse cx="18" cy="10" rx="3.4" ry="3" fill="#efe6d2" stroke="#7c6a55"/><path d="M17 7.5q-1-3.5 1.5-4.5M19.5 7.5q1-3 3-3.5" stroke="#5b4a38" fill="none" stroke-width="1.3" stroke-linecap="round"/><path d="M6 18.5v3M10 18.5v3M14 18.5v3" stroke="#4a3b2c" stroke-width="1.5" stroke-linecap="round"/>',
    dates: '<path d="M11 22q-1-8 1.5-13" stroke="#7a4b1c" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M12.5 9Q5 4 1 10q6-3 11.5-1zM12.5 9q7-5 10.5 1q-5-3-10.5-1zM12.5 9Q9 2 11 1q1 4 1.5 8z" fill="#3c8a3a"/><circle cx="11" cy="11.5" r="1.8" fill="#9b4a14"/><circle cx="14" cy="12" r="1.8" fill="#b05a1a"/><circle cx="12.5" cy="14.2" r="1.8" fill="#8c3f10"/>',
    salt: '<path d="M2 20L10 6l3 2l9 12z" fill="#fff" stroke="#8aa2b6"/><path d="M13 8l9 12h-7z" fill="#d3dee7"/><path d="M5 20l2-4 2 4" fill="#e9f0f5" stroke="#8aa2b6" stroke-width=".8"/>',
    dunes: '<path d="M1 17q6-7 11-2t11-1v7H1z" fill="#d8b977"/><path d="M1 21q7-6 12-2t10-1" stroke="#b8924e" fill="none"/>',
    any: '<circle cx="12" cy="12" r="9" fill="#f3e3b8" stroke="#8b6a33"/><path d="M8 10h8l-2-2M16 14H8l2 2" stroke="#6b4c1e" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    guard: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11c-4.5-2-8-6-8-11V5z" fill="#3b6fb6" stroke="#1f3f6e" stroke-width="1.2"/><path d="M12 5v14M7 10h10" stroke="#f3e3b8" stroke-width="2"/>',
    route: '<path d="M4 21Q9 14 7 9t6-6" stroke="#c49a52" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M4 21Q9 14 7 9t6-6" stroke="#fff3d6" stroke-width="1.2" stroke-dasharray="2 2" fill="none"/><path d="M15 13l6 0M18 10v6" stroke="#2f8a3a" stroke-width="2.4" stroke-linecap="round"/>',
    harvest: '<path d="M4 11h16l-2 9H6z" fill="#b5772d" stroke="#6b4316"/><path d="M4 11h16" stroke="#6b4316" stroke-width="2"/><circle cx="9" cy="8" r="2.6" fill="#e0a63a"/><circle cx="13" cy="7" r="2.6" fill="#8bc34a"/><circle cx="16.5" cy="8.5" r="2.4" fill="#c0392b"/>',
    decree: '<rect x="5" y="3" width="13" height="17" rx="2" fill="#f3e3b8" stroke="#8b6a33"/><path d="M8 7h7M8 10h7M8 13h4" stroke="#8b6a33" stroke-width="1.3"/><circle cx="16" cy="18" r="3.4" fill="#c0392b" stroke="#7a1f16"/>',
    monument: '<path d="M4 20h16M6 20V10M10 20V10M14 20V10M18 20V10M3 10h18L12 4z" stroke="#6b5b45" stroke-width="1.8" fill="#efe3c6" stroke-linejoin="round"/>',
    trail: '<path d="M3 20L21 4" stroke="#1d1d1d" stroke-width="6" stroke-linecap="round"/><path d="M3 20L21 4" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>',
    village: '<path d="M4 21V12h16v9z" fill="currentColor" stroke="#1d1d1d" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 12a4 4 0 0 1 8 0" fill="currentColor" stroke="#1d1d1d" stroke-width="1.4"/><path d="M10.5 21v-4a1.5 1.5 0 0 1 3 0v4" fill="#1d1d1d"/>',
    kasbah: '<path d="M2 21V9h4V6h-1V4h2v1h1V4h2v2H9v3h6V6h-1V4h2v1h1V4h2v2h-1v3h4v12z" fill="currentColor" stroke="#1d1d1d" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 21v-4a2 2 0 0 1 4 0v4" fill="#1d1d1d"/>',
    scroll: '<path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7" fill="#f3e3b8" stroke="#8b6a33" stroke-width="1.3"/><path d="M6 4a2 2 0 0 0-2 2v2h4V6a2 2 0 0 0-2-2zM7 20a2 2 0 0 0 2-2v-1H5v1a2 2 0 0 0 2 2" fill="#d9c28c" stroke="#8b6a33" stroke-width="1.3"/><path d="M10 9h6M10 12h6M10 15h4" stroke="#8b6a33" stroke-width="1.2"/>',
    trade: '<path d="M4 8h14l-3-3M20 16H6l3 3" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    dice: '<rect x="3" y="3" width="18" height="18" rx="4" fill="#fff8ea" stroke="#2a1a05" stroke-width="1.4"/><circle cx="8" cy="8" r="1.7"/><circle cx="16" cy="16" r="1.7"/><circle cx="12" cy="12" r="1.7"/>',
    chat: '<path d="M4 5h16v10H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    log: '<path d="M5 6h14M5 12h14M5 18h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    cards: '<rect x="4" y="5" width="11" height="15" rx="2" fill="#f3e3b8" stroke="#2a1a05" stroke-width="1.2" transform="rotate(-10 9 12)"/><rect x="9" y="4" width="11" height="15" rx="2" fill="#fff8ea" stroke="#2a1a05" stroke-width="1.2"/>',
    star: '<path d="M12 2l3 6.5 7 .8-5.2 4.8 1.5 7L12 17.6 5.7 21l1.5-7L2 9.3l7-.8z" fill="#f2c14e" stroke="#9a6b12" stroke-width="1"/>',
    caravan: '<path d="M3 17c2-1 2-5 4-6s3 1 4 0 1-4 3-4 2 3 3 4 3 0 4 2v4" stroke="#6b4316" stroke-width="1.6" fill="#d9a35a"/><path d="M5 17v4M9 17v4M15 17v4M19 17v4" stroke="#6b4316" stroke-width="1.6"/>',
    sound: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8q3 4 0 8M18.5 5.5q5 6.5 0 13" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    menu: '<circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/>',
    zoomin: '<circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15 15l5 5M7 10h6M10 7v6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    zoomout: '<circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15 15l5 5M7 10h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
    corsair: '<path d="M3 15h18l-3 5H6z" fill="#3a2a22"/><path d="M12 3v12" stroke="#2a1a12" stroke-width="1.6"/><path d="M12 4l7 9h-7z" fill="#c0392b"/><path d="M12 6l-6 7h6z" fill="#e8dcc0"/>',
  };
  const icon = (k, size = 22, extra = '') => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" ${extra} aria-hidden="true">${ICON[k] || ''}</svg>`;

  // ---- pieces on the board (centered on 0,0) ----
  const village = c => `<g filter="url(#soft)"><path d="M-10 9V-2h20V9z" fill="${c}" stroke="#1b1b1b" stroke-width="2" stroke-linejoin="round"/>
    <path d="M-5-2a5 5 0 0 1 10 0" fill="${c}" stroke="#1b1b1b" stroke-width="2"/><path d="M-10-2h20v3h-20z" fill="#fff" opacity=".25"/>
    <path d="M-2.4 9V4.5a2.4 2.4 0 0 1 4.8 0V9" fill="#1b1b1b"/></g>`;
  const kasbah = c => `<g filter="url(#soft)"><path d="M-15 11V-1h5v-5h-1.6v-3h3v1.5h1.5v-1.5h3v3H-6v5h12v-5h-1.6v-3h3v1.5h1.5v-1.5h3v3H10v5h5v12z" fill="${c}" stroke="#1b1b1b" stroke-width="2" stroke-linejoin="round"/>
    <path d="M-15-1h30v3h-30z" fill="#fff" opacity=".25"/><path d="M-3 11V5.5a3 3 0 0 1 6 0V11" fill="#1b1b1b"/><rect x="-11" y="2" width="2.4" height="3" fill="#1b1b1b"/><rect x="8.6" y="2" width="2.4" height="3" fill="#1b1b1b"/></g>`;
  const corsair = () => `<g filter="url(#soft)"><ellipse cx="0" cy="12" rx="17" ry="4" fill="#000" opacity=".25"/>
    <path d="M-16 4h32l-6 9h-20z" fill="#3a2a22" stroke="#140c08" stroke-width="1.5"/><path d="M-13 7h26" stroke="#6b4c36" stroke-width="1.2"/>
    <path d="M0-18v22" stroke="#1b120c" stroke-width="2"/><path d="M1-17l12 17H1z" fill="#c0392b" stroke="#6e1a12" stroke-width="1"/><path d="M-1-13l-10 15H-1z" fill="#efe2c4" stroke="#8b7a5a" stroke-width="1"/>
    <path d="M0-18l5 2-5 2z" fill="#1b120c"/></g>`;

  // ---- map thumbnail from ASCII art ----
  function mapThumb(art, size = 88) {
    const cells = [];
    let par = null;
    art.forEach((line, r) => { for (let c = 0; c < line.length; c++) if (line[c] === '.' || line[c] === 'D') { if (par === null) par = ((c - r) % 2 + 2) % 2; cells.push({ x: (c / 2) * 1.732, y: r * 1.5, d: line[c] === 'D' }); } });
    const xs = cells.map(c => c.x), ys = cells.map(c => c.y);
    const minX = Math.min(...xs) - 1, maxX = Math.max(...xs) + 1, minY = Math.min(...ys) - 1.1, maxY = Math.max(...ys) + 1.1;
    const cols = ['#4f8f4a', '#c8693f', '#a8cf6a', '#e3b04b', '#d9dee3'];
    return `<svg viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" width="${size}" height="${size}" aria-hidden="true">${cells.map((c, i) => `<polygon transform="translate(${c.x} ${c.y})" points="${HEX(0.93)}" fill="${c.d ? '#ead39c' : cols[(i * 7 + 3) % 5]}"/>`).join('')}</svg>`;
  }

  return { defs, icon, village, kasbah, corsair, HEX, mapThumb, ICON };
})();
