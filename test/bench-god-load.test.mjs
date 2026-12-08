import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseLoadArgs, rankNodesFor, evaluateGate, createGodLoadHolder, GOD_LOAD, GOD_RANKS,
} from '../scripts/lib/simBenchGodLoad.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('--load and --gate parse; bad input is refused', () => {
  assert.deepEqual(parseLoadArgs({}), { god: false, gateMs: null, ranks: null });
  const god = parseLoadArgs({ load: 'god', gate: '12' });
  assert.equal(god.god, true);
  assert.equal(god.gateMs, 12);
  assert.equal(god.ranks, GOD_RANKS);
  assert.throws(() => parseLoadArgs({ load: 'saint' }), /--load/);
  assert.throws(() => parseLoadArgs({ gate: '12' }), /--load=god/);
  assert.throws(() => parseLoadArgs({ load: 'god', gate: '-1' }), /positive/);
});

test('the god ranks expand to production card ids at the advisor build', () => {
  const nodes = rankNodesFor(GOD_RANKS);
  const count = (id) => nodes.filter((n) => n === id).length;
  assert.equal(count('gunner_plus_shot'), 2);
  assert.equal(count('gunner_bounce'), 3);
  assert.equal(count('gunner_pierce'), 3);
  assert.equal(count('gunner_flame'), 3);
  assert.equal(count('bruiser_knockback'), 3);
  assert.throws(() => rankNodesFor('nonsense:1'), /Unknown rank/);
});

test('the gate fails above the limit and holds at or under it', () => {
  assert.equal(evaluateGate(11.9, 12).ok, true);
  assert.equal(evaluateGate(12, 12).ok, true);
  assert.equal(evaluateGate(12.1, 12).ok, false);
  assert.equal(evaluateGate(NaN, 12).ok, false);
});

test('the holder tops the room up to 30 hulls and holds 400 bolts by firing faster', () => {
  const holder = createGodLoadHolder();
  let hulls = 12; let rofMult = 1; let bolts = 0;
  for (let i = 0; i < 600; i++) {
    // Synthetic model: live bolts scale with the rate of fire; hulls come back as asked.
    bolts = Math.round(8 * rofMult);
    const v = holder.tick({ hulls, bolts, chunks: 10 });
    hulls += v.topUp;
    rofMult = v.rofMult;
  }
  const r = holder.report(10);
  assert.equal(hulls, GOD_LOAD.hulls);
  assert.ok(r.boltsMax <= GOD_LOAD.bolts * 1.1, 'overshoot stays small: ' + r.boltsMax);
  assert.ok(Math.abs(bolts - GOD_LOAD.bolts) <= GOD_LOAD.bolts * 0.1, 'settles near 400: ' + bolts);
  assert.ok(r.rofMultFinal > 1);
});

test('a 120-tick god run exits non-zero over the gate and zero under it', { timeout: 290000 }, () => {
  const run = (gate) => spawnSync(process.execPath, ['scripts/bench-sim-fight.mjs', '--load=god', `--gate=${gate}`,
    '--steps=120', '--warm=30', '--out=.devshots/lock/engine-sim-09/test.json'], { cwd: ROOT, encoding: 'utf8', timeout: 130000 });
  const over = run(0.001);
  assert.equal(over.status, 1, over.stdout + over.stderr);
  assert.match(over.stdout, /EXCEEDS/);
  assert.match(over.stdout, /god load: bolts mean/);
  const under = run(100000);
  assert.equal(under.status, 0, under.stdout + under.stderr);
  assert.match(under.stdout, /holds/);
});
