// Plays many all-bot games through the engine to check that rules never deadlock.
const { Game } = require('../server/game');
const { MAPS } = require('../server/board');
const COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#999999'];
let fails = 0, games = 0;
const stats = {};
for (const mapId of Object.keys(MAPS)) {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    // a full table on a map far too small can run out of building spots; the lobby warns about this
    if (n > +MAPS[mapId].players.split('-')[1] + 2) continue;
    for (let rep = 0; rep < 4; rep++) {
      const seats = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Bot' + i, color: COLORS[i], bot: true }));
      const g = new Game(seats, { mapId, vpTarget: 10, friendlyCorsair: rep % 2 === 1, dice: rep % 2 ? 'balanced' : 'random' });
      let t = 0, steps = 0;
      while (g.phase !== 'ended' && steps < 20000) {
        g.players.forEach(p => (p._next = 0));
        g.tick(t += 1000); steps++;
        // sanity: bank + hands constant
      }
      games++;
      const sumBank = Object.values(g.bank).reduce((a, b) => a + b, 0) + g.players.reduce((s, p) => s + Object.values(p.res).reduce((a, b) => a + b, 0), 0);
      const expect = 5 * (g.board.bankEach + Math.max(0, n - 4) * 2);
      if (sumBank !== expect) { console.log('CARD LEAK', mapId, n, sumBank, expect); fails++; }
      if (g.phase !== 'ended') { fails++; console.log('STUCK', mapId, n, g.phase, g.turn?.pending, g.log.slice(-5).map(l => l.msg)); }
      else { stats[mapId + n] = (stats[mapId + n] || 0) + g.turnCount; }
    }
  }
}
console.log(`${games} games, ${fails} failures`);
console.log('avg turns', Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Math.round(v / 4)])));
process.exit(fails ? 1 : 0);
