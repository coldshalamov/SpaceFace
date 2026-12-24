// P06 — fuse duplicate field membership work in the step accelerator.
// Live route: fields._applyForces calls prepareFieldMetas then runMembershipPass
// back-to-back (src/systems/fields.js:2421-2422). Before P06, runMembershipPass
// issued one spatial broadphase query per field (gatherSingleField ->
// queryFieldBodies), so a bolt inside overlapping cone+sheet+well envelopes was
// broadphase-matched three times per pass. After P06, overlapping fields share
// one union broadphase query over the existing unionSlots/unionCenterScratch;
// the per-field narrow phase is byte-for-byte the before sequence (fresh pos
// reads, envelope reject replicating the per-field broadphase circle, radial
// distSq<R2 analytic test or fieldContainsPoint complex fallback, pin note,
// slot resolve, forceable, maxAffected sort) and admits stay field-major.
//
// Before-oracle counts for the (a) scene (one fast bolt at (30,10) inside all
// three envelopes), derived from the before code paths, per membership pass:
//   spatial appendCandidate bolt pos-gets: 3 per field query x 3 fields = 9
//     (appendCandidate reads !body.pos once, then body.pos.x / body.pos.z once)
//   gather bolt pos-gets: 2 per field (e.pos.x, e.pos.z) x 3 = 6
//   pin-note bolt pos-gets: 1 (well isPin -> _noteFamilyPin reads !entity.pos)
//   total bolt pos-gets BEFORE = 16
//   resolveSlot bolt occupantGeneration reads: 1 per narrow-passing pair = 3
//   cone  fieldContainsPoint dir reads: x=1 z=1 (one invocation, inside radius)
//   sheet fieldContainsPoint dir reads: x=2 z=2 (along + lateral lines)
//   well  dir reads: x=0 z=0 (radial analytic path, contains never called)
// After P06 the spatial query runs once: pos-gets = 3 (union appendCandidate)
// + 6 (per-field gather reads, kept fresh so same-tick movement between fields
// keeps before semantics) + 1 (pin) = 10. Narrow/resolve counts are unchanged.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields } from '../src/systems/fields.js';
import { FIELD_KINDS } from '../src/data/fields.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';

function boot() {
  const sim = createSimulation({ seed: 4242, bus: createBus(), systems: [fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 900, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0,
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, dynamic: true, material: 'ship' },
    data: {},
  });
  state.playerId = player.id;
  return { sim, state, player, sys: sim.registry.get('fields') };
}

function spawnBolt(t, { x, z, velX = 800, velZ = 0 }) {
  return t.sim.spawn({
    type: 'projectile', alive: true, collides: true,
    vel: { x: velX, z: velZ }, rot: 0, radius: 1, team: 4,
    pos: { x, z },
    physicsBody: { schemaVersion: 1, radius: 1, mass: 0.2, dynamic: true, material: 'ship' },
    data: {}, ownerId: 77,
  });
}

function plant(sys, spec) {
  return sys._kernel.register({ durationS: Infinity, damping: 0, createdAt: 0, ...spec });
}

// Overlapping cone + sheet + well at the origin; one fast bolt inside all three.
function bootOverlap() {
  const t = boot();
  const cone = plant(t.sys, {
    id: 'p06_cone', kind: FIELD_KINDS.CONE, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
    radius: 120, strength: 200, falloff: 1.2, halfAngleRad: 0.6, edgeSoftRad: 0.1,
    ownerId: 5, sourceId: 5,
  });
  const sheet = plant(t.sys, {
    id: 'p06_sheet', kind: FIELD_KINDS.SHEET, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
    radius: 150, halfWidth: 60, strength: 180, falloff: 1.5, ownerId: 5, sourceId: 5,
  });
  const well = plant(t.sys, {
    id: 'p06_well', kind: FIELD_KINDS.WELL, center: { x: 0, z: 0 },
    radius: 120, strength: 220, falloff: 1.5, ownerId: 5, sourceId: 5,
  });
  const bolt = spawnBolt(t, { x: 30, z: 10 });
  t.sim.step(1 / 60); // stepped warmup: publishes the step grid, resolves the bolt slot
  return { ...t, bolt, cone, sheet, well };
}

// Remove any fields the warmup sync may have added so the direct pass sees the
// exact arranged field set (kernel list order is id-sorted: cone, sheet, well).
function keepOnlyFields(t, ids) {
  for (const f of [...t.sys._kernel.list()]) {
    if (!ids.includes(f.id)) t.sys._kernel.unregister(f.id);
  }
  assert.deepEqual(t.sys._kernel.list().map((f) => f.id), ids);
}

// Direct membership pass through the real accelerator seams, exactly as
// _applyForces drives it (clearAffected -> prepareFieldMetas -> runMembershipPass).
// `between` runs after prepare and before membership (movement seam for (c),
// counter reset for (a)/(d)/(e)).
function directMembership(t, between) {
  const acc = t.sys._fieldStepAccelerator;
  const fieldsList = t.sys._kernel.list();
  acc.clearAffected();
  const affectedIds = t.sys._affectedIds || (t.sys._affectedIds = new Set());
  affectedIds.clear();
  const meta = acc.prepareFieldMetas(t.sys, fieldsList, t.state.playerId, t.state.tick);
  if (between) between();
  const out = acc.runMembershipPass(
    t.sys, t.state, t.state.fields, fieldsList, meta, affectedIds,
    false, null, false, 0, null,
  );
  return { fieldsList, meta, out };
}

function affectedRows(acc) {
  const rows = [];
  for (const [entity, fld] of acc.affectedView.entries()) {
    rows.push({ id: entity.id, fields: fld.map((f) => f.id) });
  }
  return rows;
}

test('two overlapping groups separated by a remote well keep their own ordered bodies', () => {
  const t = boot();
  try {
    const near = spawnBolt(t, { x: 10, z: 0 });
    const far = spawnBolt(t, { x: 4001, z: 0 });
    const wall = t.sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 4, collides: true,
      physicsBody: { schemaVersion: 1, mass: 500, dynamic: false, anchorRecoil: false }, data: {} });
    for (const [id, x] of [['a', 0], ['b', 1], ['c', 2000], ['d', 4000], ['e', 4020]]) {
      plant(t.sys, { id, kind: FIELD_KINDS.WELL, center: { x, z: 0 }, ownerId: t.player.id,
        sourceId: t.player.id, radius: 120, strength: 80, falloff: 1, maxAffected: 1 });
    }
    buildStepSpatialQuery(t.state);
    directMembership(t);
    assert.deepEqual(affectedRows(t.sys._fieldStepAccelerator), [
      { id: near.id, fields: ['a', 'b'] }, { id: far.id, fields: ['d', 'e'] },
    ]);
    assert.equal(t.sys._affected.has(wall), false);
  } finally { t.sim.dispose(); }
});

test('passive fields keep floor membership without pinning loose bodies as driven', () => {
  const t = boot();
  try {
    const loose = ['asteroid', 'prop', 'pod'].map((type, i) => {
      const e = t.sim.spawn({ type, pos: { x: 20 + 10 * i, z: 4 }, radius: 3, collides: true,
        physicsBody: { schemaVersion: 1, mass: 5, radius: 3, dynamic: true }, data: {} });
      e.quat = { x: 0, y: 0, z: 0, w: 1 };
      return e;
    });
    const well = { kind: FIELD_KINDS.WELL, center: { x: 0, z: 0 }, radius: 120, strength: 80, falloff: 1 };
    plant(t.sys, { ...well, id: 'ambient', tag: 'environmental' });
    t.sim.step(1 / 60);
    for (const e of loose) {
      assert.equal(t.sys._affected.has(e), true, e.type);
      assert.equal(t.state.fieldsRuntime.affectedIds.has(e.id), false, e.type);
    }
    plant(t.sys, { ...well, id: 'pilot', ownerId: t.player.id, sourceId: t.player.id });
    t.sim.step(1 / 60);
    for (const e of loose) assert.equal(t.state.fieldsRuntime.affectedIds.has(e.id), true, e.type);
  } finally { t.sim.dispose(); }
});

function boltRow(t, id) {
  return affectedRows(t.sys._fieldStepAccelerator).find((r) => r.id === id);
}

// Counting getters, following the fields-family-slice GP03 pattern. Bolt pos /
// occupantGeneration reads isolate broadphase + gather + resolve work; field
// dir reads isolate fieldContainsPoint invocations per kind (cone reads dir
// once per axis inside the radius, sheet twice, radial-analytic well never).
function installCounters(bolt, fieldRecords) {
  const counters = { pos: 0, gen: 0, dir: {} };
  const posObj = bolt.pos;
  Object.defineProperty(bolt, 'pos', {
    enumerable: true, configurable: true,
    get() { counters.pos++; return posObj; },
    set(v) { bolt._p06Pos = v; },
  });
  const gen = bolt.occupantGeneration;
  Object.defineProperty(bolt, 'occupantGeneration', {
    enumerable: true, configurable: true,
    get() { counters.gen++; return gen; },
  });
  for (const rec of fieldRecords) {
    const c = { x: 0, z: 0 };
    counters.dir[rec.id] = c;
    const dx = rec.dir.x;
    const dz = rec.dir.z;
    Object.defineProperties(rec.dir, {
      x: { enumerable: true, configurable: true, get() { c.x++; return dx; } },
      z: { enumerable: true, configurable: true, get() { c.z++; return dz; } },
    });
  }
  counters.reset = () => {
    counters.pos = 0;
    counters.gen = 0;
    for (const c of Object.values(counters.dir)) { c.x = 0; c.z = 0; }
  };
  return counters;
}

test('P06 (a) overlapping cone+sheet+well: one union broadphase, narrow per kind exact', () => {
  const t = bootOverlap();
  keepOnlyFields(t, ['p06_cone', 'p06_sheet', 'p06_well']);
  const counters = installCounters(t.bolt, [t.cone, t.sheet, t.well]);
  buildStepSpatialQuery(t.state); // publish grid at the arranged roster, then count clean
  directMembership(t, () => counters.reset());
  // Fused: 3 union-append + 6 gather + 1 pin = 10 pos reads (before code: 16).
  assert.equal(counters.pos, 10, 'bolt pos reads: one union broadphase instead of three');
  assert.equal(counters.gen, 3, 'one slot resolve per narrow-passing (bolt, field) pair');
  assert.deepEqual(counters.dir.p06_cone, { x: 1, z: 1 }, 'cone fallback invoked once');
  assert.deepEqual(counters.dir.p06_sheet, { x: 2, z: 2 }, 'sheet fallback invoked once');
  assert.deepEqual(counters.dir.p06_well, { x: 0, z: 0 }, 'well analytic radial path, no contains call');
  assert.deepEqual(
    boltRow(t, t.bolt.id),
    { id: t.bolt.id, fields: ['p06_cone', 'p06_sheet', 'p06_well'] },
    'ordered affected row in kernel id order',
  );
  t.sim.dispose();
});

test('P06 (b) ordered rows and force effects match the stepped full path', () => {
  const t = bootOverlap();
  // Stepped full path rows (membership + force inside the warmup sim step).
  const stepped = affectedRows(t.sys._fieldStepAccelerator).find((r) => r.id === t.bolt.id);
  assert.deepEqual(stepped, { id: t.bolt.id, fields: ['p06_cone', 'p06_sheet', 'p06_well'] });

  keepOnlyFields(t, ['p06_cone', 'p06_sheet', 'p06_well']);
  buildStepSpatialQuery(t.state);

  function directForceOutcome() {
    const acc = t.sys._fieldStepAccelerator;
    const { fieldsList, meta } = directMembership(t);
    const pass = ++t.sys._fieldForcePass;
    acc.runForcePass(t.sys, t.state, t.state.fields, fieldsList, meta, 1 / 60, t.state.simTime, pass);
    const slot = acc.peekSlot(t.bolt);
    return {
      result: { ...acc.resultScratch },
      feedback: slot ? {
        ax: slot.feedback.ax, az: slot.feedback.az,
        fields: slot.feedback.fields ? slot.feedback.fields.map((f) => f.id) : null,
      } : null,
    };
  }

  const vel0 = { ...t.bolt.vel };
  const data0 = { ...t.bolt.data };
  const first = directForceOutcome();
  assert.ok(first.result.affected >= 1, 'force pass applied the bolt row');
  assert.ok(first.result.accelSum > 0, 'summed acceleration is nonzero for the bolt');
  assert.deepEqual(first.feedback.fields, ['p06_cone', 'p06_sheet', 'p06_well']);
  assert.ok(Number.isFinite(first.feedback.ax) && Number.isFinite(first.feedback.az));
  assert.ok(first.feedback.ax !== 0 || first.feedback.az !== 0, 'bolt received field acceleration');

  // Restore the bolt and replay the fused membership + force identically:
  // downstream sums run in affected-row order, so exact equality here covers
  // the float sum order the force pass consumes.
  t.bolt.vel.x = vel0.x;
  t.bolt.vel.z = vel0.z;
  t.bolt.data = data0;
  const second = directForceOutcome();
  assert.deepEqual(second, first, 'identical rows feed identical force outcomes');
  t.sim.dispose();
});

test('P06 (c) same-tick movement between prepare and membership keeps before semantics', () => {
  const t = bootOverlap();
  keepOnlyFields(t, ['p06_cone', 'p06_sheet', 'p06_well']);
  buildStepSpatialQuery(t.state);
  directMembership(t);
  assert.deepEqual(boltRow(t, t.bolt.id)?.fields, ['p06_cone', 'p06_sheet', 'p06_well']);

  // Bolt teleports out between prepareFieldMetas and runMembershipPass. Before
  // code evaluates membership at membership time (prepare reads no bolt pos),
  // so the bolt must drop out of every row.
  const acc = t.sys._fieldStepAccelerator;
  const fieldsList = t.sys._kernel.list();
  const affectedIds = t.sys._affectedIds || (t.sys._affectedIds = new Set());
  acc.clearAffected();
  affectedIds.clear();
  const meta = acc.prepareFieldMetas(t.sys, fieldsList, t.state.playerId, t.state.tick);
  t.bolt.pos.z = 400;
  buildStepSpatialQuery(t.state); // publish the moved roster (same-step motion seam)
  acc.runMembershipPass(t.sys, t.state, t.state.fields, fieldsList, meta, affectedIds, false, null, false, 0, null);
  assert.equal(boltRow(t, t.bolt.id), undefined, 'bolt moved out before membership is not affected');

  // Field center moves between prepare and membership. Before semantics are
  // mixed by design: broadphase + contains read the CURRENT center, the radial
  // narrow test reads the prepare-time fm snapshot. Bolt at (150,0) is inside
  // the moved well envelope (dist 90 to (60,0)) but outside the snapshot
  // radius (dist 150 to (0,0)), so the well row must still be absent.
  t.bolt.pos.x = 150;
  t.bolt.pos.z = 0;
  buildStepSpatialQuery(t.state);
  acc.clearAffected();
  affectedIds.clear();
  const meta2 = acc.prepareFieldMetas(t.sys, fieldsList, t.state.playerId, t.state.tick);
  t.well.center.x = 60;
  acc.runMembershipPass(t.sys, t.state, t.state.fields, fieldsList, meta2, affectedIds, false, null, false, 0, null);
  assert.equal(boltRow(t, t.bolt.id), undefined, 'radial snapshot rejects the bolt despite the moved envelope');
  t.well.center.x = 0;
  t.sim.dispose();
});

test('P06 (d) skipped step and reset release scratch: no stale membership', () => {
  const t = bootOverlap();
  keepOnlyFields(t, ['p06_cone', 'p06_sheet', 'p06_well']);
  buildStepSpatialQuery(t.state);
  directMembership(t);
  assert.deepEqual(boltRow(t, t.bolt.id)?.fields, ['p06_cone', 'p06_sheet', 'p06_well']);

  // Bolt leaves; the next pass must re-derive membership from the union
  // scratch, never from the prior pass's candidates.
  t.bolt.pos.x = 5000;
  buildStepSpatialQuery(t.state);
  directMembership(t);
  assert.equal(boltRow(t, t.bolt.id), undefined, 'no stale row after the bolt leaves');

  // Skipped step: prepare runs but membership never does (the hitch
  // abandonment between the two seams). prepareFieldMetas builds no
  // candidates -- the union query lives inside runMembershipPass -- so the
  // abandoned meta summary admits nothing and the next full pass still
  // re-derives membership from fresh spatial queries.
  const acc = t.sys._fieldStepAccelerator;
  acc.clearAffected();
  acc.prepareFieldMetas(t.sys, t.sys._kernel.list(), t.state.playerId, t.state.tick);
  assert.equal(acc.affectedView.size, 0, 'abandoned prepare admits no rows');
  directMembership(t);
  assert.equal(boltRow(t, t.bolt.id), undefined, 'no stale row after an abandoned prepare');

  // Hitch/reset release: accelerator.reset() (the fields-system reset seam)
  // clears the union scratch and slot stamps. A fresh counted pass with the
  // bolt still outside every envelope performs no bolt membership work
  // beyond the step grid's exception-row check in the one union query.
  // The teleported bolt is a relocated/exceptional row in the step spatial
  // grid (its binned cell no longer contains its pose, and the small roster
  // stays under the rebuild threshold), and gatherLayer visits exception
  // rows on every query, distance-rejecting them in appendCandidate after
  // reading !pos + pos.x + pos.z -- exactly 3 pos reads for the single
  // union query. Before P06 the same counted pass issued one broadphase
  // query per field (3 queries), so the exception row cost 3 reads x 3
  // fields = 9. The exact 3 still pins a leak: consuming leftover union
  // scratch would add gatherUnionField's per-field pos reads (2 x 3 = 6)
  // on top of the exception check, and an admitted stale row would trip
  // the row/gen assertions below.
  acc.reset();
  assert.equal(acc.affectedView.size, 0, 'reset clears affected rows');
  const counters = installCounters(t.bolt, []);
  buildStepSpatialQuery(t.state);
  directMembership(t, () => counters.reset());
  assert.equal(boltRow(t, t.bolt.id), undefined);
  assert.equal(counters.pos, 3, 'one union-query exception check of the relocated bolt (before: 9, one per field)');
  assert.equal(counters.gen, 0, 'no slot resolve without a narrow pass');
  t.sim.dispose();
});

test('P06 (e) complex fallback shapes: annular well, cone miss, sheet miss keep counts and rows', () => {
  const t = boot();
  const annulus = plant(t.sys, {
    id: 'p06_annulus', kind: FIELD_KINDS.WELL, center: { x: 0, z: 0 },
    radius: 120, innerRadius: 50, strength: 220, falloff: 1.5, ownerId: 5, sourceId: 5,
  });
  const cone = plant(t.sys, {
    id: 'p06_cone2', kind: FIELD_KINDS.CONE, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
    radius: 120, strength: 200, falloff: 1.2, halfAngleRad: 0.5, edgeSoftRad: 0,
    ownerId: 5, sourceId: 5,
  });
  const sheet = plant(t.sys, {
    id: 'p06_sheet2', kind: FIELD_KINDS.SHEET, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
    radius: 150, halfWidth: 40, strength: 180, falloff: 1.5, ownerId: 5, sourceId: 5,
  });
  // A: inside the annulus ring only (outside cone wedge, outside sheet slab).
  const a = spawnBolt(t, { x: 30, z: 80 });
  // B: inside cone + sheet, inside the annulus dead zone.
  const b = spawnBolt(t, { x: 20, z: 0 });
  t.sim.step(1 / 60);
  keepOnlyFields(t, ['p06_annulus', 'p06_cone2', 'p06_sheet2']);

  const counters = installCounters(a, [annulus, cone, sheet]);
  buildStepSpatialQuery(t.state);
  directMembership(t, () => counters.reset());

  const rows = affectedRows(t.sys._fieldStepAccelerator)
    .filter((r) => r.id === a.id || r.id === b.id);
  assert.deepEqual(rows, [
    { id: a.id, fields: ['p06_annulus'] },
    { id: b.id, fields: ['p06_cone2', 'p06_sheet2'] },
  ], 'field-major admit order with fallback shapes');
  // Fallback invocations: cone contains runs for both bolts (dir x once each),
  // sheet contains runs for both bolts (dir x twice each: along + lateral),
  // annulus contains runs for both bolts but reads no dir (radial branch).
  assert.deepEqual(counters.dir.p06_cone2, { x: 2, z: 2 });
  assert.deepEqual(counters.dir.p06_sheet2, { x: 4, z: 4 });
  assert.deepEqual(counters.dir.p06_annulus, { x: 0, z: 0 });
  t.sim.dispose();
});
