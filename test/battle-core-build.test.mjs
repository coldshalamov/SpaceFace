// The committed battle core: it must match its sources, load with no imports, and do JavaScript's maths exactly.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { checkHash } from '../scripts/engine/build-battle.mjs';
import { laneBattle, preloadBattleCore, releaseLaneBattle } from '../src/core/battle/battleCore.js';

test('a changed .blood file cannot ship without a rebuild', () => {
  assert.deepEqual(checkHash(), [], 'run node scripts/engine/build-battle.mjs and commit the result');
});

test('one module per realm, a table only when asked for, and none after release', async () => {
  assert.equal(laneBattle(), null);
  const loading = preloadBattleCore();
  assert.equal(preloadBattleCore(), loading);
  const module = await loading;
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const world = laneBattle();
  assert.equal(laneBattle(), world);
  releaseLaneBattle(false); // a late dispose of a retired host
  assert.equal(laneBattle(), world);
  releaseLaneBattle();
  assert.notEqual(laneBattle(), world);
  releaseLaneBattle();
});

const COUNT = 200_000;
const HALF_PI = Math.PI / 2;
const SPECIAL = [0, -0, 1, -1, 0.5, -0.5, NaN, Infinity, -Infinity, 5e-324, -5e-324, 1e-300, 1e-9, -1e-9,
  Math.PI, -Math.PI, HALF_PI, -HALF_PI, Math.PI / 4, 3 * Math.PI / 4, 0.4375, 0.6875, 1.1875, 2.4375, 2 ** 66,
  // Found by an independent sweep: one bit off when the argument reduction refined where V8 does not.
  -48.69467056492983, -7.853978508473607, -34.55746390264081];

function random(seed) {
  const buf = new DataView(new ArrayBuffer(4));
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; buf.setUint32(0, seed); return seed / 4294967296; };
}
const R = random(11);
/** Game-sized numbers, numbers of every size, and the awkward ones. `limit` bounds the magnitude. */
function sample(limit) {
  const pick = R();
  if (pick < 0.02) { const v = SPECIAL[(R() * SPECIAL.length) | 0]; return Math.abs(v) > limit && v !== Infinity && v !== -Infinity ? limit * R() : v; }
  if (pick < 0.4) return (R() - 0.5) * 16;
  if (pick < 0.6) return (R() - 0.5) * 8000;
  // Either side of a multiple of pi/2, where the argument reduction is hardest.
  if (pick < 0.75) return Math.round((R() - 0.5) * 2000) * HALF_PI + (R() - 0.5) * (R() < 0.5 ? 1e-6 : 1e-12);
  // A little off a small multiple, by every size of little: fdlibm takes a shortcut there that must be copied.
  if (pick < 0.85) return (((R() * 80) | 0) - 40) * HALF_PI + (R() - 0.5) * 2 ** -(R() * 40);
  const v = (R() - 0.5) * 2 ** (R() * 120 - 60);
  return Math.abs(v) > limit ? v % limit : v;
}

test('cos, sin, atan2 and hypot match this Node bit for bit', async () => {
  const module = await preloadBattleCore();
  const x = new WebAssembly.Instance(module, {}).exports;
  x.__wasm_call_ctors?.();
  const [a, b, o] = [0, 1, 2].map(() => x.blood_alloc(COUNT * 8, 16) >>> 0);
  assert.ok(a && b && o);
  const view = (at) => new Float64Array(x.memory.buffer, at, COUNT);
  // cos and sin have no huge-argument path: see engine/battle/maths.blood.
  const cases = [
    ['cos', Math.cos, 820_000, (n) => x.mx_cos(a, n, o, n)],
    ['sin', Math.sin, 820_000, (n) => x.mx_sin(a, n, o, n)],
    ['atan2', Math.atan2, Infinity, (n) => x.mx_atan2(a, n, b, n, o, n)],
    ['hypot', Math.hypot, Infinity, (n) => x.mx_hypot(a, n, b, n, o, n)],
  ];
  for (const [name, js, limit, run] of cases) {
    const first = view(a), second = view(b);
    let i = 0;
    for (const p of SPECIAL) for (const q of SPECIAL) {
      if (limit !== Infinity && Number.isFinite(p) && Math.abs(p) > limit) continue;
      first[i] = p; second[i] = q; i++;
    }
    const specials = i;
    for (; i < COUNT; i++) { first[i] = sample(limit); second[i] = R() < 0.02 ? first[i] : sample(limit); }
    run(COUNT);
    const out = view(o);
    let different = 0, example = '';
    for (let k = 0; k < COUNT; k++) {
      const want = js.length > 1 ? js(first[k], second[k]) : js(first[k]);
      if (Object.is(out[k], want)) continue; // any NaN equals any NaN: payloads are not observable in the game
      if (!different++) example = `${name}(${first[k]}, ${second[k]}) = ${out[k]}, JavaScript says ${want}`;
    }
    assert.ok(specials > 500, 'the awkward pairs are all in');
    assert.equal(different, 0, `${different} of ${COUNT} differ; first: ${example}`);
    console.log(`${name}: ${COUNT} cases, 0 different`);
  }
  // Past the limit cos and sin say NaN, never a plausible wrong number.
  view(a).set([1_647_200, -1e22]);
  for (const run of [x.mx_cos, x.mx_sin]) {
    run(a, 2, o, 2);
    assert.deepEqual([...view(o).slice(0, 2)], [NaN, NaN]);
  }
});
