import test from 'node:test';
import assert from 'node:assert/strict';
import { body, drive } from '../src/features/tare/bodies.js';
import { buildWellBreakage, wellStrike, stepWellBreakage } from '../src/features/tare/wellBreakage.js';

const DT = 1 / 60;
const seeded = (s = 7) => () => (s = s * 16807 % 2147483647) / 2147483647;

function fake(seed = 7) {
  const state = { rng: seeded(seed), simTime: 0, entities: new Map(), nextEntityId: 1 };
  const site = { state, lines: [], bursts: [], well: {}, held: () => false, damage() {} };
  const pilot = site.pilot = body(site, 'pilot', 0, 0, 1899, 3.1, { hull: 20, maxHull: 20 });
  const head = body(site, 'head', 0, 0, 640, 8, { hook: true, thrown: true });
  site.heads = [head];
  buildWellBreakage(site);
  return { site, pilot, head };
}

function step(site, frames) {
  let most = 0;
  for (let i = 0; i < frames; i++) {
    site.state.simTime += DT;
    stepWellBreakage(site, DT);
    most = Math.max(most, site.well.breakage.pieces.length);
  }
  return most;
}

test('the pilot reaches a front at 12.5 m and misses one at 13.5 m', () => {
  const { site, pilot } = fake();
  const w = site.well.breakage;
  const made = (x, z) => w.add({ make: 'front', x, y: 0, z, half: [0.1, 3, 0.1], occupant: { safe: true } });
  const near = made(600, 600), far = made(600, 900);
  const left = near.left;
  pilot.pos.set(600.1 + 12.5, 0, 600);
  drive(pilot, -20, 0);
  wellStrike(site, pilot);
  assert.ok(near.failing || near.at !== null || near.left < left, 'front inside 13 m was missed');
  const untouched = far.left;
  pilot.pos.set(600.1 + 13.5, 0, 900);
  drive(pilot, -20, 0);
  wellStrike(site, pilot);
  assert.ok(!far.failing && far.at === null && far.left === untouched, 'front beyond 13 m was hit');
});

test('a thrown head hits a gallery front, then the step breaks it and frees its occupant', () => {
  const { site, pilot, head } = fake();
  const fronts = site.well.fronts;
  assert.equal(fronts.length, 200);
  assert.ok(fronts.every(f => f.occupant && f.occupant.safe));
  const t = fronts.find(f => Math.abs(f.y) <= f.hy) || fronts.reduce((a, b) => Math.abs(a.y) <= Math.abs(b.y) ? a : b);
  head.pos.set(t.x + t.hx + 2, 0, t.z);
  drive(head, -90, 0);
  const left = t.left;
  wellStrike(site, head);
  assert.ok(t.failing || t.at !== null || t.left < left, 'the head did not reach the front');
  const most = step(site, 75);
  assert.ok(site.well.freed >= 8 && site.well.freed <= 12, String(site.well.freed));
  assert.ok(t.at !== null, 'the front stood after the step');
  assert.ok(t.occupant.out != null, 'the occupant was not let out');
  const freed = fronts.filter(f => f.occupant.out != null).length;
  assert.equal(site.well.freed, freed);
  assert.ok(site.well.freed > 0 && site.well.freed <= 200);
  assert.ok(fronts.every(f => (f.occupant.out != null) === (f.at !== null)));
  assert.ok(most > 0 && most <= 160);
  assert.equal(pilot.hull, 20);
});

test('all two hundred people are freed once and the wreck stops at the cap', () => {
  const { site, pilot } = fake();
  const fronts = site.well.fronts;
  const w = site.well.breakage;
  for (const f of fronts) w.hurt(f, 1e9, { x: f.x, y: f.y, z: f.z }, { x: 0, y: 0, z: 0 });
  const most = step(site, 180);
  assert.equal(site.well.freed, 200);
  assert.ok(fronts.every(f => f.at !== null && f.occupant.out != null && f.occupant.safe));
  assert.equal(most, 160);
  step(site, 60);
  assert.equal(site.well.freed, 200);
  assert.equal(pilot.hull, 20);
});

test('the pot hangs from its own leg and the exposed hot channel answers a falling tub', () => {
  for (const id of [15, 35]) {
    const { site } = fake();
    const { breakage, mounts } = site.well;
    const foot = mounts.get('leg/' + id);
    breakage.hurt(foot, 4000, foot, { x: -2, y: 0, z: -7 });
    const tub = body(site, 'tub', 0, 300, 25, 2.8, { thrown: true });
    tub.pos.y = -31;
    drive(tub, 0, -44);
    wellStrike(site, tub);
    step(site, 80);
    assert.ok(site.well.openGrate && site.well.tilt);
    assert.equal(!!site.craneDown, id === 15);
  }
});
