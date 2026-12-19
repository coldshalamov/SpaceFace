import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCrisisRecord, stepIndustrialCrisis, projectIndustrialCrisis,
  corridorBlockers, normalizeCrisisRecord,
} from '../src/features/industrialDisasters/causality.js';
import { SITE, sitePoint, getScenario } from '../src/features/industrialDisasters/scenarios.js';

// R066 equivalence pins, hand-derived from scenario geometry (never from observed output alone):
// corridor lane end local x=83, lane start -70, lane halfWidth 9; blockerA local (-18,-5,r10),
// blockerB local (22,5,r10); crews local (-65,0,r5) and (-81,0,r5).
// First obstruction for a crew (blockers sorted by x, first with pos.x+radius >= crew.x):
//   blockerA wins for both crews: stoppingX = (anchor-18) - 10 - 5 - 3 = anchor.x-36.
//   A last-winner mutant would pick blockerB: stoppingX = (anchor+22) - 18 = anchor.x+4.
const AX = SITE.anchor.x, AZ = SITE.anchor.z;
const body = (lx, lz, radius = 10, vx = 0, vz = 0) => ({
  alive: true, pos: sitePoint({ x: lx, z: lz }), vel: { x: vx, z: vz }, radius,
});
const drive = (role, x, speed = 8) => ({ type: 'drive', role, goal: { x, z: AZ }, speed, maxForce: 100 });
const stage1Intents = [drive('crewA', AX - 36), drive('crewB', AX - 36)];
const laneEndIntents = [drive('crewA', AX + 83), drive('crewB', AX + 83)];

function corridorFixture() {
  return {
    blockerA: body(-18, -5, 10), blockerB: body(22, 5, 10),
    crewA: body(-65, 0, 5), crewB: body(-81, 0, 5), cargoA: body(-58, 30, 7),
  };
}

test('corridor: populate, shrink, empty, recycle, re-enter — first blocker wins, one build per step', () => {
  const map = corridorFixture();
  const counts = {};
  const bodies = new Proxy(map, {
    get(t, k, r) { if (typeof k === 'string') counts[k] = (counts[k] || 0) + 1; return Reflect.get(t, k, r); },
  });
  const rec = createCrisisRecord('corridor');
  const out1 = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies, links: {} });
  const got = { ...counts };
  assert.deepEqual(out1.intents, stage1Intents);
  assert.deepEqual(out1.events, []);
  // One corridorBlockers build per step: blockerA is read by the alive-scan (1), the shared
  // build (1), the rescue body loop (1) and the lastMotion loop (1) = 4. blockerB skips the
  // alive-scan (scan stops at blockerA) = 3. The old double build gave 5 and 4.
  assert.equal(got.blockerA, 4);
  assert.equal(got.blockerB, 3);

  // Shrink: blockerB removed. Winner unchanged; only its cleared event fires.
  delete map.blockerB;
  const out2 = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies: map, links: {} });
  assert.deepEqual(out2.intents, stage1Intents);
  assert.deepEqual(out2.events.map((e) => [e.id, e.kind, e.role]),
    [['cleared:blockerB', 'success', 'blockerB']]);

  // Empty: both gone. Cleared events already flagged stay silent; corridor-clear fires.
  // No obstruction: crews drive to lane end (anchor+83).
  delete map.blockerA;
  const out3 = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies: map, links: {} });
  assert.deepEqual(out3.intents, laneEndIntents);
  assert.deepEqual(out3.events.map((e) => e.id), ['cleared:blockerA', 'corridor-clear']);

  // Recycle: blockerA respawns as a NEW body object at local x=50 (same role).
  // stoppingX = (anchor+50) - 10 - 5 - 3 = anchor.x+32. A stale-table mutant keeps anchor-36.
  map.blockerA = body(50, -5, 10);
  const out4 = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies: map, links: {} });
  assert.deepEqual(out4.intents, [drive('crewA', AX + 32), drive('crewB', AX + 32)]);
  assert.deepEqual(out4.events, []);

  // Retained stage-1 result is untouched by every later step.
  assert.deepEqual(out1.intents, stage1Intents);
  assert.deepEqual(out1.events, []);

  // Re-enter: a fresh record over the original fixture reproduces stage 1 exactly.
  const fresh = createCrisisRecord('corridor');
  const again = stepIndustrialCrisis(fresh, { dt: 1 / 60, bodies: corridorFixture(), links: {} });
  assert.deepEqual(again.intents, stage1Intents);
  assert.deepEqual(again.events, []);
});

test('corridor: cleared events fire in lane order when both blockers start absent', () => {
  const rec = createCrisisRecord('corridor');
  const out = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies: { crewA: body(-65, 0, 5) }, links: {} });
  assert.deepEqual(out.events.map((e) => e.id),
    ['cleared:blockerA', 'cleared:blockerB', 'corridor-clear']);
  assert.deepEqual(out.intents, [drive('crewA', AX + 83)]);
});

test('corridor rescue: tied blocker x — first in sorted order wins (radius 10, not 20)', () => {
  // Both blockers at local x=0 tie on sort key; stable sort keeps lane order A then B.
  // A: stoppingX = anchor+0-10-5-3 = anchor-18. B (r20) would give anchor-28.
  const rec = createCrisisRecord('corridor');
  const bodies = {
    blockerA: body(0, 0, 10), blockerB: body(0, 0, 20),
    crewA: body(-65, 0, 5), crewB: body(-81, 0, 5),
  };
  const out = stepIndustrialCrisis(rec, { dt: 1 / 60, bodies, links: {} });
  assert.deepEqual(out.intents, [drive('crewA', AX - 18), drive('crewB', AX - 18)]);
});

test('corridorBlockers: strict lane bounds, x sort, empty, retained result unchanged', () => {
  const sc = getScenario('corridor');
  // blockerA at local x=-78 = lane.start(-70)-8: strict > excludes it.
  const edge = corridorBlockers(sc, { blockerA: body(-78, 0, 10), blockerB: body(22, 5, 10) });
  assert.deepEqual(edge.map((b) => b.role), ['blockerB']);
  // Sorted by pos.x regardless of lane order.
  const sorted = corridorBlockers(sc, { blockerA: body(30, 0, 10), blockerB: body(-10, 0, 10) });
  assert.deepEqual(sorted.map((b) => b.role), ['blockerB', 'blockerA']);
  assert.deepEqual(corridorBlockers(sc, {}), []);
  // Retained: mutating the world and re-calling must not disturb the earlier array.
  const world = { blockerA: body(-18, -5, 10), blockerB: body(22, 5, 10) };
  const first = corridorBlockers(sc, world);
  const snapshot = first.map((b) => [b.role, b.body.pos.x]);
  world.blockerA = body(60, -5, 10);
  delete world.blockerB;
  const second = corridorBlockers(sc, world);
  assert.deepEqual(first.map((b) => [b.role, b.body.pos.x]), snapshot);
  assert.deepEqual(second.map((b) => b.role), ['blockerA']);
  assert.notEqual(second, first);
});

test('missing roles: duplicates and unknown roles count once as missing; caller array untouched', () => {
  const rec = createCrisisRecord('drift');
  const missingRoles = ['crewA', 'crewA', 'bogusRole'];
  const out = stepIndustrialCrisis(rec, { dt: 0.1, bodies: {}, links: { missingRoles } });
  // Not an early return (missing non-empty even though every named role has no def/body):
  assert.equal(rec.elapsed, 0.1);
  assert.deepEqual(out.events.map((e) => [e.id, e.role]), [['destroyed:crewA', 'crewA']]);
  assert.equal(rec.status.crewA, 'lost');
  assert.equal(rec.status.crewB, 'at-risk');
  assert.deepEqual(missingRoles, ['crewA', 'crewA', 'bogusRole']);
});

test('missing roles: tombstone row alone marks the loss and blocks the early return', () => {
  const rec = createCrisisRecord('drift');
  rec.physical = { rows: { crewB: { tombstone: true } } };
  const out = stepIndustrialCrisis(rec, { dt: 0.1, bodies: {}, links: { missingRoles: [] } });
  assert.equal(rec.elapsed, 0.1);
  assert.deepEqual(out.events.map((e) => e.id), ['destroyed:crewB']);
  assert.deepEqual(rec.physical, { rows: { crewB: { tombstone: true } } });
});

test('missing roles: no bodies alive and nothing missing is still the early return', () => {
  const rec = createCrisisRecord('drift');
  const out = stepIndustrialCrisis(rec, { dt: 0.1, bodies: {}, links: {} });
  assert.equal(rec.elapsed, 0);
  assert.deepEqual(out.events, []);
  assert.deepEqual(out.intents, []);
});

test('heat cooling outside active phase: every own key cools, shrink/empty/recycle/re-enter safe', () => {
  // dt=0.1 cools by 0.1*0.12 = 0.012 per call, floored at 0.
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  const rec = createCrisisRecord('drift');
  rec.phase = 'recovery';
  rec.heat = { machineA: 1, crewA: 0.5, extraRole: 2, zeroRole: 0 };
  const bodies = { crewA: body(0, 7, 5) };
  stepIndustrialCrisis(rec, { dt: 0.1, bodies, links: {} });
  near(rec.heat.machineA, 0.988); near(rec.heat.crewA, 0.488);
  near(rec.heat.extraRole, 1.988); assert.equal(rec.heat.zeroRole, 0);
  assert.deepEqual(Object.keys(rec.heat), ['machineA', 'crewA', 'extraRole', 'zeroRole']);

  // Shrink: a deleted key stays deleted and is not resurrected by the loop.
  delete rec.heat.extraRole;
  stepIndustrialCrisis(rec, { dt: 0.1, bodies, links: {} });
  near(rec.heat.machineA, 0.976); near(rec.heat.crewA, 0.476);
  assert.deepEqual(Object.keys(rec.heat), ['machineA', 'crewA', 'zeroRole']);

  // Empty: no keys, no throw, nothing added.
  rec.heat = {};
  stepIndustrialCrisis(rec, { dt: 0.1, bodies, links: {} });
  assert.deepEqual(rec.heat, {});

  // Recycle + settled phase: cooling still runs (same non-active branch).
  rec.heat = { crewA: 0.5 };
  rec.phase = 'settled';
  stepIndustrialCrisis(rec, { dt: 0.1, bodies, links: {} });
  near(rec.heat.crewA, 0.488);
});

test('normalizeCrisisRecord history: last-40 window first, then filter/map in one pass', () => {
  const base = createCrisisRecord('drift');
  base.elapsed = 100;
  const history = [];
  for (let i = 0; i < 45; i++) {
    history.push({
      id: `e${i}`, text: `t${i}`, kind: i % 2 ? 'warn' : 'bogus',
      role: i % 3 ? 'crewA' : 'bogusRole', at: i * 10,
    });
  }
  history[40] = { id: 'e40', text: 123, kind: 'warn', role: 'crewA', at: 400 }; // invalid inside window
  history[44] = { id: 'e44', text: 't44', kind: 'loss', role: 'crewB', at: 9999 };
  const snapshot = structuredClone(history);
  const n = normalizeCrisisRecord({ ...base, history });
  // Window e5..e44 (40 slots) minus invalid e40 = 39. e4 stays out even though a
  // filter-then-window mutant would pull it in to fill the gap.
  assert.equal(n.history.length, 39);
  assert.deepEqual(n.history[0], { id: 'e5', text: 't5', kind: 'warn', role: 'crewA', at: 50 });
  assert.deepEqual(n.history[1], { id: 'e6', text: 't6', kind: 'info', role: null, at: 60 });
  assert.deepEqual(n.history[n.history.length - 1],
    { id: 'e44', text: 't44', kind: 'loss', role: 'crewB', at: 100 }); // at clamped to elapsed
  assert.deepEqual(history, snapshot); // input untouched
  assert.notEqual(n.history[0], history[5]); // mapped copies, never retained input objects

  const empty = normalizeCrisisRecord({ ...base, history: [] });
  assert.deepEqual(empty.history, []);
  const forty = normalizeCrisisRecord({
    ...base, history: history.slice(0, 40).map((e, i) => ({ ...e, id: `f${i}`, text: `x${i}` })),
  });
  assert.equal(forty.history.length, 40);
  assert.equal(forty.history[0].id, 'f0');
});

test('projectIndustrialCrisis drift course: nearest threatening tank wins, ties keep first', () => {
  // Transport local (-100,-26) vel (10,0) r13; tanks r10.
  // t = -(px*10)/100 with px = transport.x - tank.x; miss 0 on the z=-26 line.
  // tank at 0 -> t=10 -> severity 1-10/30 = 2/3. tank at -60 -> t=4 -> 1-4/30 = 13/15.
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
  const rec = createCrisisRecord('drift');
  const mk = (a, b) => ({
    transport: body(-100, -26, 13, 10, 0), storageA: a, storageB: b,
  });
  const p1 = projectIndustrialCrisis(rec, { bodies: mk(body(0, -26, 10), body(35, -26, 10)) });
  near(p1.severity, 2 / 3); assert.equal(p1.paths[0].blocked, true);

  // StorageB nearer in time (t=4 < t=10) wins over first-listed storageA.
  const p2 = projectIndustrialCrisis(rec, { bodies: mk(body(0, -26, 10), body(-60, -26, 10)) });
  near(p2.severity, 13 / 15); assert.equal(p2.paths[0].blocked, true);

  // Neither threatens (miss distance huge): active-phase default severity stands.
  const p3 = projectIndustrialCrisis(rec, { bodies: mk(body(0, 200, 10), body(35, 210, 10)) });
  assert.equal(p3.severity, 0.35); assert.equal(p3.paths[0].blocked, false);

  // Tie on seconds: shared severity/blocked outcome is the same either way.
  const p4 = projectIndustrialCrisis(rec, { bodies: mk(body(-60, -26, 10), body(-60, -26, 10)) });
  near(p4.severity, 13 / 15); assert.equal(p4.paths[0].blocked, true);

  // Retained first projection unchanged by later calls.
  near(p1.severity, 2 / 3); assert.equal(p1.paths[0].blocked, true);
});
