// Randomness from Web Crypto, which works in both Node (18+) and Cloudflare Workers.
const pool = new Uint32Array(256);
let pos = pool.length;
function next32() {
  if (pos >= pool.length) { globalThis.crypto.getRandomValues(pool); pos = 0; }
  return pool[pos++];
}
function rint(n) {
  if (n <= 0) return 0;
  const max = Math.floor(0x100000000 / n) * n;
  let x;
  do { x = next32(); } while (x >= max);
  return x % n;
}
function randomId(bytes = 10) {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, x => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[x & 63]).join('');
}
function roomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => A[rint(A.length)]).join('');
}
module.exports = { rint, randomId, roomCode };
