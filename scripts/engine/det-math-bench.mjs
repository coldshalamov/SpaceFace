// ns/call of detMath vs Math for sin, cos, atan2, hypot (and a few more).
// Usage: node scripts/engine/det-math-bench.mjs
// Each variant gets its own freshly compiled loop so call sites stay monomorphic (as they are in the sim).
import { detMath } from '../../src/core/detMath.js';

const N = 1 << 16;
const xs = new Float64Array(N);
const ys = new Float64Array(N);
let s = 12345;
for (let i = 0; i < N; i++) {
  s = (Math.imul(s, 1103515245) + 12345) >>> 0; xs[i] = (s / 4294967296) * 20 - 10;
  s = (Math.imul(s, 1103515245) + 12345) >>> 0; ys[i] = (s / 4294967296) * 20 - 10;
}
const bodies = {
  sin: 'a += M.sin(xs[i]);',
  cos: 'a += M.cos(xs[i]);',
  atan2: 'a += M.atan2(ys[i], xs[i]);',
  hypot: 'a += M.hypot(xs[i], ys[i]);',
  hypot3: 'a += M.hypot(xs[i], ys[i], xs[(i + 1) & 65535]);',
  exp: 'a += M.exp(xs[i]);',
  log: 'a += M.log(xs[i] + 11);',
  pow: 'a += M.pow(xs[i] + 11, ys[i] * 0.1);',
};
function build(body, M, named) {
  if (named) body = body.replace(/M.(w+)/g, '$1');
  const pre = named ? 'const { sin, cos, atan2, hypot, exp, log, pow } = M;' : '';
  // eslint-disable-next-line no-new-func
  return new Function('M', 'xs', 'ys', 'N', `${pre} return function loop() { let a = 0; for (let i = 0; i < N; i++) { ${body} } return a; };`)(M, xs, ys, N);
}
function time(fn) {
  for (let i = 0; i < 80; i++) fn();
  let best = Infinity;
  for (let r = 0; r < 25; r++) {
    const t = process.hrtime.bigint();
    for (let i = 0; i < 10; i++) fn();
    best = Math.min(best, Number(process.hrtime.bigint() - t) / (10 * N));
  }
  return best;
}
for (const [name, body] of Object.entries(bodies)) {
  const a = time(build(body, Math));
  const b = time(build(body, detMath));
  const c = time(build(body, detMath, true));
  console.log(`${name.padEnd(7)} Math ${a.toFixed(1)} ns  detMath.fn ${b.toFixed(1)} ns (x${(b / a).toFixed(2)})  named import ${c.toFixed(1)} ns (x${(c / a).toFixed(2)})`);
}
