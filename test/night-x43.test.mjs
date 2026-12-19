// X43 — shockwave sweep bounded candidate gather (bombs._tickSweeps).
// Before: _sweepCandidates enumerated every loose body in the sector from the
// typed buckets, and _tickSweeps sorted that whole list per live front per
// tick (up to 4 fronts x ~26 ticks while a front lives), scanning every
// candidate through resolveSweepPass each time. After: when the core prelude
// has published the step grid for this tick (ordinary flight), the candidate
// list is the union of the live fronts' maxRadius discs gathered through the
// spatial owner (queryStepCandidates, FOOTPRINT reach), re-ordered to the
// sector scan's baseline (bucket rank, then entityListPosition) so the
// per-sweep stable distance sorts keep the same tie behaviour. A body can
// only be passed while dist <= frontRadius + bodyRadius <= maxRadius +
// bodyRadius, so the bounded set is pass-identical, not approximate.
// Without a published grid the sector scan stands unchanged (fixture drives
// that skip the prelude, e.g. bombScenario tick()).
//
// Before-oracle counts for the (a) scene (16 far rocks), per _tickSweeps call
// in fallback mode: pushSweepBody reads every far rock's pos once, then each
// of the 2 per-sweep sorts reads pos twice per comparison — thousands of far
// pos reads over the front's life. After, in bounded mode: far rocks sit in
// unbinned cells outside every front disc, so the gather never touches them
// (asserted <= one read per far body, covering any owner exception-row touch;
// the fallback run asserts the counter is live by exceeding that bound by
// orders of magnitude).
//
// (b) is the equivalence oracle: the same arranged fronts run once through
// the published grid and once through the sector-scan fallback, and the pass
// receipts (bomb, target, level, deltaV) must be identical — contact order,
// tie order, grades and counts all preserved. (c) pins mutation mid-sweep:
// a body killed between ticks drops out, a body spawned between ticks joins
// on the next tick's gather (the grid owner's appended-spawn supplement is
// the same live tail the bucket lanes append at spawn), in both modes.

import assert from 'node:assert/strict';
import test from 'node:test';

import { bombScenario } from './helpers/bombScenario.mjs';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';

const DT = 1 / 60;
const DEF = { id: 'bomb_concussion', radius: 130, impulse: 1800 };

function installPosCounter(entity, counter) {
  const posObj = entity.pos;
  Object.defineProperty(entity, 'pos', {
    enumerable: true, configurable: true,
    get() { counter.reads++; return posObj; },
    set(v) { entity._x43Pos = v; },
  });
}

function runTicks(t, n = 40) {
  for (let i = 0; i < n; i++) t.system._tickSweeps(DT, t.state);
}

function receipts(passes) {
  return passes.map((p) => [p.bombId, p.targetId, p.level, p.deltaV]);
}

// Two overlapping fronts over a near field with two designed ties, plus far
// loose matter no front can reach. publish=true runs the bounded gather
// through the step grid exactly as the flight prelude publishes it.
function arrange(publish) {
  const t = bombScenario();
  const passes = [];
  t.bus.on('combat:shockwavePass', (p) => passes.push(p));
  const rock = (x, z, extra = {}) => t.spawn({ type: 'asteroid', mass: 16, radius: 8, pos: { x, z }, ...extra });
  const nearA = rock(20, 0);            // dist 20 from front 9001, tie with nearB
  const nearB = rock(-20, 0);           // same dist, spawned after nearA
  const wreck30 = t.spawn({ type: 'wreck', mass: 16, radius: 8, pos: { x: 0, z: -30 }, data: { kind: 'wreck' } });
  const rock30 = rock(30, 0);           // dist 30 tie with wreck30, spawned after it:
                                        // bucket rank (asteroid before wreck) must win
  const near60 = rock(60, 0);
  const far = [];
  for (let i = 0; i < 16; i++) far.push(rock(2000 + i * 211, 3000 + i * 57));
  t.system._spawnSweep({ id: 9001, data: { ownerId: t.player.id } }, DEF, { x: 0, z: 0 }, t.state);
  t.system._spawnSweep({ id: 9002, data: { ownerId: t.player.id } }, DEF, { x: 10, z: 0 }, t.state);
  assert.equal(t.system._sweeps.length, 2, 'two live fronts arranged');
  if (publish) buildStepSpatialQuery(t.state); // publish at the arranged roster, as preStep does
  const farCounter = { reads: 0 };
  for (const e of far) installPosCounter(e, farCounter);
  const nearCounter = { reads: 0 };
  installPosCounter(nearA, nearCounter);
  let rngDraws = 0;
  const origRng = t.state.rng;
  t.state.rng = () => { rngDraws++; return origRng(); };
  return { t, passes, nearA, nearB, wreck30, rock30, near60, far, farCounter, nearCounter, rngDraws: () => rngDraws };
}

test('X43 (a) published grid: far bodies untouched, ties and order kept, zero RNG', () => {
  const s = arrange(true);
  try {
    runTicks(s.t);
    assert.equal(s.t.system._sweeps.length, 0, 'both fronts spent themselves');
    assert.ok(s.nearCounter.reads > 0, 'counter live: near bodies were read');
    assert.ok(s.farCounter.reads <= s.far.length,
      `far pos reads bounded (${s.farCounter.reads} for ${s.far.length} far bodies over the fronts' lives)`);
    assert.equal(s.rngDraws(), 0, 'the sweep law draws no RNG');

    const farIds = new Set(s.far.map((e) => e.id));
    assert.ok(!s.passes.some((p) => farIds.has(p.targetId)), 'no far body was passed');
    assert.ok(!s.passes.some((p) => p.targetId === s.t.player.id), 'craft are never passed');

    // Every near body answered exactly once per front, nearest first.
    for (const bombId of [9001, 9002]) {
      const rows = s.passes.filter((p) => p.bombId === bombId);
      const ids = rows.map((p) => p.targetId);
      assert.equal(new Set(ids).size, ids.length, `front ${bombId}: no body passed twice`);
      assert.deepEqual(new Set(ids), new Set([s.nearA.id, s.nearB.id, s.wreck30.id, s.rock30.id, s.near60.id]),
        `front ${bombId}: every near body answered`);
      assert.ok(rows.every((p) => p.level === 'tumble'), `front ${bombId}: grades preserved`);
    }
    // Front 9001 (origin): dist-20 tie keeps spawn order, dist-30 tie keeps
    // bucket rank (asteroid rock30 before wreck30 despite later spawn).
    const order9001 = s.passes.filter((p) => p.bombId === 9001).map((p) => p.targetId);
    assert.ok(order9001.indexOf(s.nearA.id) < order9001.indexOf(s.nearB.id), 'same-type tie: spawn/list order');
    assert.ok(order9001.indexOf(s.rock30.id) < order9001.indexOf(s.wreck30.id), 'cross-type tie: bucket rank wins');
    assert.ok(order9001.indexOf(s.nearA.id) < order9001.indexOf(s.near60.id), 'nearest first');
  } finally { s.t.close(); }
});

test('X43 (b) bounded receipts are identical to the sector-scan fallback', () => {
  const bounded = arrange(true);
  let boundedReceipts;
  try {
    runTicks(bounded.t);
    boundedReceipts = receipts(bounded.passes);
  } finally { bounded.t.close(); }

  const fallback = arrange(false);
  try {
    runTicks(fallback.t);
    assert.deepEqual(receipts(fallback.passes), boundedReceipts,
      'pass order, levels and deltaV identical through both candidate sources');
    assert.ok(fallback.farCounter.reads > fallback.far.length * 40,
      `fallback counter sensitivity: sector scan read far pos ${fallback.farCounter.reads} times`);
    assert.equal(fallback.rngDraws(), 0, 'fallback sweep draws no RNG either');
  } finally { fallback.t.close(); }
});

test('X43 (c) mutation between sweep ticks: kill drops out, spawn joins, both paths', () => {
  for (const publish of [true, false]) {
    const t = bombScenario();
    try {
      const passes = [];
      t.bus.on('combat:shockwavePass', (p) => passes.push(p));
      const rock = (x) => t.spawn({ type: 'asteroid', mass: 16, radius: 8, pos: { x, z: 0 } });
      const trigger = rock(20);
      const victim = rock(44);
      const survivor = rock(70);
      t.system._spawnSweep({ id: 9001, data: { ownerId: t.player.id } }, DEF, { x: 0, z: 0 }, t.state);
      if (publish) buildStepSpatialQuery(t.state);
      let spawned = null;
      let acted = false;
      t.bus.on('combat:shockwavePass', () => {
        if (acted) return;
        acted = true;
        victim.alive = false; // killed by the first pass, before the front reaches it
        spawned = rock(10);   // spawned behind the live front, joins next tick
      });
      runTicks(t);
      assert.ok(spawned, `publish=${publish}: mutation listener ran`);
      assert.deepEqual(passes.map((p) => p.targetId), [trigger.id, spawned.id, survivor.id],
        `publish=${publish}: victim never passed, spawned body answered next tick, order kept`);
    } finally { t.close(); }
  }
});
