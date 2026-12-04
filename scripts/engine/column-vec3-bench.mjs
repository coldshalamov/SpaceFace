// ColumnVec3 vs SimVector3: 1e7 mixed reads/writes/addScaledVector over 3,000 entities.
// Usage: node scripts/engine/column-vec3-bench.mjs
import { SimVector3 } from '../../src/core/entity.js';
import { TransformTable } from '../../src/core/transformTable.js';

const N = 3000, OPS = 1e7;

function makeSim() {
  return Array.from({ length: N }, (_, i) => ({ pos: new SimVector3(i, i * 2, i * 3), vel: new SimVector3(1, 0.5, -0.25) }));
}
function makeCol() {
  const t = new TransformTable({ capacity: N });
  return Array.from({ length: N }, (_, i) => {
    const s = t.allocSlot(i + 1);
    const e = { pos: t.vec('pos', s), vel: t.vec('vel', s) };
    e.pos.set(i, i * 2, i * 3); e.vel.set(1, 0.5, -0.25);
    return e;
  });
}
function run(ents, ops) {
  let acc = 0, idx = 0;
  for (let k = 0; k < ops; k++) {
    const e = ents[idx]; idx = idx + 1 === N ? 0 : idx + 1;
    switch (k & 3) {
      case 0: e.pos.addScaledVector(e.vel, 0.016); break;
      case 1: acc += e.pos.x + e.vel.y; break;
      case 2: e.vel.x = e.vel.x * 0.999; e.vel.z = -e.vel.z; break;
      default: acc += e.pos.distanceToSquared(e.vel); break;
    }
  }
  return acc;
}
function bench(label, make) {
  const ents = make();
  run(ents, 3e6); run(ents, 3e6); // warmup
  const times = [];
  for (let rep = 0; rep < 3; rep++) {
    const t0 = process.hrtime.bigint();
    const sink = run(ents, OPS);
    const ns = Number(process.hrtime.bigint() - t0) / OPS;
    times.push(ns);
    console.log(`${label} run${rep + 1}: ${ns.toFixed(2)} ns/op (sink ${sink > 0 ? 'ok' : 'x'})`);
  }
  return Math.min(...times);
}
// Each type runs in its own process so run() sees one shape (a shared process makes the
// call sites polymorphic and penalises whichever type ran second).
const which = process.argv[2];
if (which === 'sim') bench('SimVector3', makeSim);
else if (which === 'col') bench('ColumnVec3', makeCol);
else {
  const { execFileSync } = await import('node:child_process');
  const best = {};
  for (const w of ['sim', 'col']) {
    const out = execFileSync(process.execPath, [process.argv[1], w], { encoding: 'utf8' });
    process.stdout.write(out);
    best[w] = Math.min(...[...out.matchAll(/: ([0-9.]+) ns/g)].map((m) => +m[1]));
  }
  console.log('ratio Column/Sim = ' + (best.col / best.sim).toFixed(2) + 'x (target <= 1.30x)');
}
