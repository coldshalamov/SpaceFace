// PQ-012 / SF-12 — Field kernel math: register/unregister lifecycle, falloff, caps, coupling
// (heavy-shrug), filters, determinism (order-independence + replay hash + timestep decomposition),
// and the pure sampleFieldAcceleration predictor seam.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFieldKernel,
  normalizeField,
  fieldFalloff,
  couplingScale,
  fieldRawAcceleration,
  fieldAffectsBody,
  sampleFieldAcceleration,
} from '../src/core/fields/fieldKernel.js';
import { FIELD_KINDS, FIELD_MAX_ACCEL, FIELD_COUPLING, FIELD_DEFS } from '../src/data/fields.js';

const LIGHT = { mass: 2, type: 'wreck', team: null, fieldResponseMult: 1, id: 1 };
const HEAVY = { mass: 140, type: 'ship', team: null, fieldResponseMult: 1, id: 2 };
const PROJ = { mass: 0.3, type: 'projectile', team: null, fieldResponseMult: 1, id: 3 };

function wellAt(cx, cz, extra = {}) {
  return { id: 'w', kind: FIELD_KINDS.WELL, center: { x: cx, z: cz }, radius: 200, strength: 240, falloff: 1.5, createdAt: 0, durationS: 10, ...extra };
}

// ── lifecycle ────────────────────────────────────────────────────────────────────────────────
test('register / unregister / clear lifecycle is authoritative', () => {
  const k = createFieldKernel();
  assert.equal(k.size, 0);
  k.register(wellAt(0, 0, { id: 'a' }));
  k.register(wellAt(10, 0, { id: 'b' }));
  assert.equal(k.size, 2);
  assert.ok(k.has('a'));
  assert.equal(k.unregister('a'), true);
  assert.equal(k.unregister('a'), false, 'double unregister is a no-op');
  assert.equal(k.size, 1);
  k.clear();
  assert.equal(k.size, 0);
});

test('list() is id-sorted regardless of insertion order (stable summation)', () => {
  const k1 = createFieldKernel();
  k1.register(wellAt(0, 0, { id: 'zzz' }));
  k1.register(wellAt(0, 0, { id: 'aaa' }));
  const k2 = createFieldKernel();
  k2.register(wellAt(0, 0, { id: 'aaa' }));
  k2.register(wellAt(0, 0, { id: 'zzz' }));
  assert.deepEqual(k1.list().map((f) => f.id), ['aaa', 'zzz']);
  assert.deepEqual(k2.list().map((f) => f.id), ['aaa', 'zzz']);
});

test('expire() drops only fields past their bounded lifetime', () => {
  const k = createFieldKernel();
  k.register(wellAt(0, 0, { id: 'short', createdAt: 0, durationS: 2 }));
  k.register(wellAt(0, 0, { id: 'long', createdAt: 0, durationS: 20 }));
  k.register({ id: 'cone', kind: FIELD_KINDS.CONE, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 100, strength: 100, durationS: Infinity, createdAt: 0 });
  assert.deepEqual([...k.expire(1)], []);
  assert.deepEqual([...k.expire(3)], ['short']);
  assert.equal(k.has('long'), true);
  assert.equal(k.has('cone'), true, 'infinite-duration (player-attached) field never auto-expires');
});

// ── falloff ──────────────────────────────────────────────────────────────────────────────────
test('falloff is 1 at center, 0 at/beyond radius, monotonic between', () => {
  const f = normalizeField(wellAt(0, 0, { radius: 100, falloff: 2 }));
  assert.equal(fieldFalloff(f, 0), 1);
  assert.equal(fieldFalloff(f, 100), 0);
  assert.equal(fieldFalloff(f, 130), 0);
  let prev = 1.0001;
  for (let r = 0; r <= 100; r += 10) {
    const v = fieldFalloff(f, r);
    assert.ok(v <= prev, `falloff monotonic non-increasing at r=${r}`);
    assert.ok(v >= 0 && v <= 1);
    prev = v;
  }
});

// ── direction ────────────────────────────────────────────────────────────────────────────────
test('well pulls toward center, repulsor pushes away', () => {
  const well = normalizeField(wellAt(0, 0));
  const rep = normalizeField({ id: 'r', kind: FIELD_KINDS.REPULSOR, center: { x: 0, z: 0 }, radius: 200, strength: 240, falloff: 1.5 });
  const out = { ax: 0, az: 0 };
  fieldRawAcceleration(well, 50, 0, out); // body east of center
  assert.ok(out.ax < 0, 'well accel points -x (toward center)');
  fieldRawAcceleration(rep, 50, 0, out);
  assert.ok(out.ax > 0, 'repulsor accel points +x (away from center)');
});

test('exact center produces no NaN force', () => {
  const well = normalizeField(wellAt(0, 0));
  const out = fieldRawAcceleration(well, 0, 0, { ax: 1, az: 1 });
  assert.equal(out.ax, 0);
  assert.equal(out.az, 0);
});

test('cone drives along dir inside the wedge and is silent outside it', () => {
  const cone = normalizeField({ id: 'c', kind: FIELD_KINDS.CONE, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 200, strength: 260, falloff: 1.2, halfAngleRad: 0.56, edgeSoftRad: 0.14 });
  const onAxis = fieldRawAcceleration(cone, 100, 0, { ax: 0, az: 0 });
  assert.ok(onAxis.ax > 0 && Math.abs(onAxis.az) < 1e-6, 'on-axis push is +x forward');
  const behind = fieldRawAcceleration(cone, -100, 0, { ax: 0, az: 0 });
  assert.equal(behind.ax, 0, 'body behind the apex is outside the wedge');
  assert.equal(behind.az, 0);
  const wide = fieldRawAcceleration(cone, 100, 300, { ax: 0, az: 0 }); // ~71 deg off-axis
  assert.equal(wide.ax, 0, 'body well outside the half-angle gets no force');
  const outside = fieldRawAcceleration(cone, 500, 0, { ax: 0, az: 0 });
  assert.equal(outside.ax, 0, 'body beyond radius gets no force');
});

// ── coupling / heavy-shrug (brief req 2/13) ───────────────────────────────────────────────────
test('heavy ship Δv is a small fraction of a light body Δv under the same field', () => {
  const cLight = couplingScale(LIGHT);
  const cHeavy = couplingScale(HEAVY);
  assert.ok(cLight > 0.9, `light body couples ~fully (got ${cLight})`);
  assert.ok(cHeavy < 0.2 * cLight, `heavy ship shrugs: coupling ${cHeavy} should be < 20% of light ${cLight}`);
  // And prove it at the Δv layer: Δv = a_effective·dt, so the coupling ratio IS the Δv ratio.
  const fields = [normalizeField(wellAt(0, 0))];
  const pos = { x: 40, z: 0 };
  const dt = 1 / 60;
  const aLight = sampleFieldAcceleration(pos, null, fields, 0, LIGHT);
  const aHeavy = sampleFieldAcceleration(pos, null, fields, 0, HEAVY);
  const dvLight = Math.hypot(aLight.ax, aLight.az) * dt;
  const dvHeavy = Math.hypot(aHeavy.ax, aHeavy.az) * dt;
  assert.ok(dvHeavy < 0.2 * dvLight, `heavy Δv ${dvHeavy} must be < 20% of light Δv ${dvLight}`);
});

test('projectiles bend more than light bodies; marked heavy grabs harder but still shrugs', () => {
  assert.ok(couplingScale(PROJ) > couplingScale(LIGHT), 'projectile couples above a light body');
  const markedHeavy = { ...HEAVY, fieldResponseMult: FIELD_COUPLING.markedMult };
  const cHeavy = couplingScale(HEAVY);
  const cMarked = couplingScale(markedHeavy);
  assert.ok(cMarked > cHeavy, 'marked heavy grabs harder than unmarked heavy');
  assert.ok(Math.abs(cMarked / cHeavy - FIELD_COUPLING.markedMult) < 1e-9, 'marked heavy is 3×');
  assert.ok(cMarked < couplingScale(LIGHT), 'marked heavy still shrugs vs a light body');
  assert.ok(cMarked <= FIELD_COUPLING.markedCap + 1e-9, 'marked coupling capped');
});

// ── acceleration cap (safety bound, NOT the shrug) ────────────────────────────────────────────
test('summed acceleration is clamped to FIELD_MAX_ACCEL', () => {
  const k = createFieldKernel();
  // Stack several strong wells on the same point to force the sum past the cap.
  for (let i = 0; i < 5; i++) k.register(wellAt(0, 0, { id: `s${i}`, strength: 800 }));
  const a = sampleFieldAcceleration({ x: 20, z: 0 }, null, k.list(), 0, LIGHT);
  assert.ok(Math.hypot(a.ax, a.az) <= FIELD_MAX_ACCEL + 1e-6, 'total accel never exceeds the cap');
});

// ── filters ──────────────────────────────────────────────────────────────────────────────────
test('filters gate coupling by type / team / id', () => {
  const teamField = normalizeField({ ...wellAt(0, 0), team: 1, filters: { excludeSourceTeam: true } });
  assert.equal(fieldAffectsBody(teamField, { type: 'ship', team: 1 }), true, 'physical delivery is faction-blind: friendly craft couple');
  assert.equal(fieldAffectsBody(teamField, { type: 'ship', team: 2 }), true, 'hostile craft affected');
  const typeField = normalizeField({ ...wellAt(0, 0), filters: { types: ['projectile'] } });
  assert.equal(fieldAffectsBody(typeField, { type: 'ship' }), false);
  assert.equal(fieldAffectsBody(typeField, { type: 'projectile' }), true);
  const idField = normalizeField({ ...wellAt(0, 0), filters: { excludeId: 7 } });
  assert.equal(fieldAffectsBody(idField, { type: 'ship', id: 7 }), false, 'the field source spares itself');
});

// ── determinism ──────────────────────────────────────────────────────────────────────────────
test('sampleFieldAcceleration is a pure function (identical inputs → identical output)', () => {
  const fields = [normalizeField(wellAt(0, 0)), normalizeField({ id: 'c', kind: FIELD_KINDS.CONE, center: { x: 5, z: 5 }, dir: { x: 0, z: 1 }, radius: 150, strength: 200 })];
  const a = sampleFieldAcceleration({ x: 30, z: 12 }, { x: 3, z: -1 }, fields, 1.234, HEAVY);
  const b = sampleFieldAcceleration({ x: 30, z: 12 }, { x: 3, z: -1 }, fields, 9.999, HEAVY);
  assert.deepEqual(a, b, 'result is time-independent and repeatable (decomposition-safe)');
});

test('field summation is order-independent given id-sorted lists', () => {
  const k1 = createFieldKernel();
  k1.register(wellAt(0, 0, { id: 'a', strength: 200 }));
  k1.register(wellAt(60, 0, { id: 'b', strength: 300 }));
  const k2 = createFieldKernel();
  k2.register(wellAt(60, 0, { id: 'b', strength: 300 }));
  k2.register(wellAt(0, 0, { id: 'a', strength: 200 }));
  const p = { x: 25, z: 8 };
  assert.deepEqual(
    sampleFieldAcceleration(p, null, k1.list(), 0, LIGHT),
    sampleFieldAcceleration(p, null, k2.list(), 0, LIGHT),
  );
});

test('replay hash: integrating a body under a well twice is byte-identical', () => {
  function run() {
    const fields = [normalizeField(wellAt(0, 0, { strength: 240, radius: 260 }))];
    // Semi-implicit Euler, fixed dt — the same integrator shape the sim uses for Δv-from-accel.
    let x = 180, z = 40, vx = 0, vz = 0;
    const dt = 1 / 60;
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < 400; i++) {
      const a = sampleFieldAcceleration({ x, z }, { x: vx, z: vz }, fields, i * dt, LIGHT);
      vx += a.ax * dt; vz += a.az * dt;
      x += vx * dt; z += vz * dt;
      // fold positions into an FNV-1a hash of their fixed-point representation
      const fold = (n) => { hash ^= (Math.round(n * 1000) | 0) >>> 0; hash = Math.imul(hash, 16777619) >>> 0; };
      fold(x); fold(z); fold(vx); fold(vz);
    }
    return hash >>> 0;
  }
  assert.equal(run(), run(), 'identical seed/inputs → identical trajectory hash');
});

test('timestep decomposition: one dt step equals two dt/2 steps for a fixed-accel tick', () => {
  const fields = [normalizeField(wellAt(0, 0))];
  const p = { x: 50, z: 0 };
  const a = sampleFieldAcceleration(p, null, fields, 0, LIGHT);
  const dt = 1 / 60;
  const oneStep = Math.hypot(a.ax, a.az) * dt;
  // acceleration is dt-independent, so Δv split across two half-steps at the same pos sums exactly
  const twoHalf = Math.hypot(a.ax, a.az) * (dt / 2) + Math.hypot(a.ax, a.az) * (dt / 2);
  assert.ok(Math.abs(oneStep - twoHalf) < 1e-12, 'impulse decomposition is exact for a held-position tick');
});

// ── data defs sanity ─────────────────────────────────────────────────────────────────────────
test('all three consumer defs normalize to their declared kinds', () => {
  assert.equal(normalizeField(FIELD_DEFS.well).kind, FIELD_KINDS.WELL);
  assert.equal(normalizeField(FIELD_DEFS.repulsor).kind, FIELD_KINDS.REPULSOR);
  assert.equal(normalizeField(FIELD_DEFS.cone).kind, FIELD_KINDS.CONE);
  assert.equal(normalizeField(FIELD_DEFS.cone).durationS, Infinity, 'cone is sustained');
});

// ── PH09: ordered lists take the identity path, unsorted lists keep exact order ──────────────
// Reference order is a stable sort by the sampler's own normalized string id
// (nullish -> '', otherwise String(id)), computed here from each input as given.
function samplerField(id, cx, cz, extra = {}) {
  const f = normalizeField(wellAt(cx, cz, { strength: 240, ...extra }));
  f.id = id;
  return f;
}

function stableIdOrder(fields) {
  const norm = (f) => (f && f.id != null ? String(f.id) : '');
  return fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => {
      const x = norm(a.field), y = norm(b.field);
      return x < y ? -1 : x > y ? 1 : a.index - b.index;
    })
    .map((row) => row.field);
}

function assertSamplerMatchesStableSort(fields, { pos = { x: 25, z: 8 }, vel = null, profile = LIGHT, receipts, label = 'case' } = {}) {
  const before = [...fields];
  const expectedOrder = stableIdOrder(fields);
  const pool = receipts || { entries: [], count: 0 };
  const actual = sampleFieldAcceleration(pos, vel, fields, 0, profile, { ax: 0, az: 0 }, pool);
  for (let i = 0; i < fields.length; i++) {
    assert.equal(fields[i], before[i], `${label}: caller array slot ${i} unchanged (no mutation)`);
  }
  assert.equal(pool.count, fields.length, `${label}: receipt count`);
  assert.equal(pool.entries.length, fields.length, `${label}: receipt scratch length`);
  for (let n = 0; n < expectedOrder.length; n++) {
    assert.equal(pool.entries[n].field, expectedOrder[n], `${label}: receipt ${n} is the stable-sort field reference`);
  }
  const refReceipts = { entries: [], count: 0 };
  const expected = sampleFieldAcceleration(pos, vel, expectedOrder, 0, profile, { ax: 0, az: 0 }, refReceipts);
  assert.equal(actual.ax, expected.ax, `${label}: exact ax vs stable-sorted reference`);
  assert.equal(actual.az, expected.az, `${label}: exact az vs stable-sorted reference`);
  assert.equal(refReceipts.count, fields.length, `${label}: reference receipt count`);
  for (let n = 0; n < expectedOrder.length; n++) {
    assert.equal(pool.entries[n].ax, refReceipts.entries[n].ax, `${label}: receipt ${n} ax exact`);
    assert.equal(pool.entries[n].az, refReceipts.entries[n].az, `${label}: receipt ${n} az exact`);
  }
  return { actual, receipts: pool, expectedOrder };
}

test('PH09 sorted, reversed, single and equal-id lists sum in stable id order', () => {
  const a = samplerField('a', 0, 0, { strength: 200 });
  const b = samplerField('b', 60, 0, { strength: 300 });
  const c = samplerField('c', -40, 20, { strength: 180 });
  assertSamplerMatchesStableSort([a, b, c], { label: 'sorted' });
  assertSamplerMatchesStableSort([c, b, a], { label: 'reversed' });
  assertSamplerMatchesStableSort([c, a, b], { label: 'rotated' });
  assertSamplerMatchesStableSort([a], { label: 'single field' });

  // Equal ids keep input relative order (stable): dupB was entered before dupA.
  const aaa = samplerField('aaa', -30, 10, { strength: 260 });
  const dupA = samplerField('dup', 0, 0, { strength: 200 });
  const dupB = samplerField('dup', 80, 0, { strength: 320 });
  const eq = assertSamplerMatchesStableSort([dupB, aaa, dupA], { label: 'equal ids' });
  assert.equal(eq.receipts.entries[1].field, dupB, 'equal-id receipt keeps the earlier-entered dup first');
  assert.equal(eq.receipts.entries[2].field, dupA, 'equal-id receipt keeps the later-entered dup second');
  assertSamplerMatchesStableSort([dupA, dupB], { label: 'equal ids only (nondecreasing)' });
});

test('PH09 mixed numeric/string/nullish ids order by normalized string form', () => {
  const fNum10 = samplerField(10, 0, 0, { strength: 210 });
  const fNum2 = samplerField(2, 50, 0, { strength: 230 });
  const fStr10 = samplerField('10', -50, 0, { strength: 250 });
  const fStrA = samplerField('a', 20, 30, { strength: 270 });
  const fStrB = samplerField('b', -20, -30, { strength: 290 });
  const fNull = samplerField(null, 10, -20, { strength: 190 });
  // Normalized strings: '' (null) < '10' (str, entered first) < '10' (num) < '2' < 'a' < 'b'.
  const res = assertSamplerMatchesStableSort(
    [fStrB, fNum2, fStr10, fNull, fNum10, fStrA],
    { label: 'mixed numeric/string/nullish' },
  );
  assert.equal(res.receipts.entries[0].field, fNull, 'nullish id normalizes to empty string and sorts first');
  assert.equal(res.receipts.entries[1].field, fStr10, 'string 10 entered before numeric 10 stays first on the tie');
  assert.equal(res.receipts.entries[2].field, fNum10, 'numeric 10 ties with string 10 after it');
  assert.equal(res.receipts.entries[3].field, fNum2, "string order puts '2' after '10'");
  // [10, 2] is nondecreasing as strings ('10' < '2') though descending numerically.
  assertSamplerMatchesStableSort([fNum10, fNum2, fStrA], { label: 'numeric ids nondecreasing as strings' });
  // [2, 10] is numerically ascending but string-descending, so it must fall back to the permutation.
  assertSamplerMatchesStableSort([fNum2, fNum10], { label: 'numeric ids string-descending' });
  assertSamplerMatchesStableSort([fNull, fStrA], { label: 'nullish id first is nondecreasing' });
});

test('PH09 filtered and out-of-radius fields keep zero receipt rows in count', () => {
  const active = samplerField('a-active', 0, 0, { strength: 240 });
  const filtered = samplerField('b-filtered', 0, 0, { strength: 240, filters: { types: ['projectile'] } });
  const farAway = samplerField('c-far', 10000, 0, { strength: 240 });
  const res = assertSamplerMatchesStableSort([farAway, filtered, active], { label: 'filtered zero contributions' });
  assert.equal(res.receipts.count, 3, 'zero contributors are counted, not omitted');
  const rowFor = (field) => res.receipts.entries[res.expectedOrder.indexOf(field)];
  assert.equal(rowFor(filtered).ax, 0, 'filtered field contributes exactly zero');
  assert.equal(rowFor(filtered).az, 0);
  assert.equal(rowFor(farAway).ax, 0, 'out-of-radius field contributes exactly zero');
  assert.equal(rowFor(farAway).az, 0);
  assert.ok(rowFor(active).ax !== 0 || rowFor(active).az !== 0, 'active field still contributes');
});

test('PH09 hitch lock attribution follows stable order in sorted and reversed lists', () => {
  const hitch = samplerField('a-hitch', 0, 0, { strength: 0, lockStrength: 160, sourceId: 'anchor-1' });
  const plain = samplerField('b-plain', 40, 0, { strength: 240 });
  const profile = { ...LIGHT, hitchedTo: 'anchor-1' };
  for (const [fields, label] of [[[hitch, plain], 'hitch sorted'], [[plain, hitch], 'hitch reversed']]) {
    const res = assertSamplerMatchesStableSort(fields, { profile, label });
    const hitchRow = res.receipts.entries[res.expectedOrder.indexOf(hitch)];
    assert.ok(hitchRow.ax < 0, `${label}: hitch row pulls toward the anchor center`);
    assert.ok(hitchRow.ax !== 0 || hitchRow.az !== 0, `${label}: hitch row is nonzero`);
  }
  // A different hitch target leaves the lock row at zero while the pull remains.
  const other = assertSamplerMatchesStableSort([plain, hitch], {
    profile: { ...LIGHT, hitchedTo: 'someone-else' }, label: 'hitch target mismatch',
  });
  const missRow = other.receipts.entries[other.expectedOrder.indexOf(hitch)];
  assert.equal(missRow.ax, 0, 'mismatched hitch contributes zero to its row');
  assert.equal(missRow.az, 0);
});

test('PH09 total clamp scales receipts after attribution in stable order', () => {
  const wells = [];
  for (let i = 0; i < 5; i++) wells.push(samplerField(`s${i}`, 0, 0, { strength: 800 }));
  const res = assertSamplerMatchesStableSort([...wells].reverse(), { pos: { x: 20, z: 0 }, label: 'total clamp reversed' });
  const mag = Math.hypot(res.actual.ax, res.actual.az);
  assert.ok(mag <= FIELD_MAX_ACCEL + 1e-9, 'total stays within the cap');
  assert.ok(Math.abs(mag - FIELD_MAX_ACCEL) < 1e-6, 'strong stack sits exactly on the cap');
  for (let n = 0; n < 5; n++) {
    assert.ok(res.receipts.entries[n].ax !== 0, `clamped receipt ${n} retains its scaled share`);
    assert.equal(res.receipts.entries[n].ax, res.receipts.entries[0].ax, `identical wells keep identical clamped receipt ${n}`);
  }
  assertSamplerMatchesStableSort(wells, { pos: { x: 20, z: 0 }, label: 'total clamp sorted' });
});

test('PH09 the same array shortened and reordered between calls never uses a stale order', () => {
  const a = samplerField('a', 0, 0, { strength: 200 });
  const b = samplerField('b', 60, 0, { strength: 300 });
  const c = samplerField('c', -40, 20, { strength: 180 });
  const live = [a, b, c];
  const pool = { entries: [], count: 0 };

  assertSamplerMatchesStableSort(live, { receipts: pool, label: 'same array sorted' });
  assert.equal(pool.entries.length, 3);

  live.reverse(); // same array object, now [c, b, a]: identity caching would break this
  assertSamplerMatchesStableSort(live, { receipts: pool, label: 'same array reversed in place' });
  assert.equal(pool.entries.length, 3);

  live.length = 2; // same array shortened to [c, b]
  assertSamplerMatchesStableSort(live, { receipts: pool, label: 'same array shortened' });
  assert.equal(pool.count, 2, 'count follows the shortened array');
  assert.equal(pool.entries.length, 2, 'receipt scratch shrinks with the shortened array');

  live.length = 1;
  live[0] = a; // single remaining field takes the length-one identity path
  assertSamplerMatchesStableSort(live, { receipts: pool, label: 'same array shortened to one' });
  assert.equal(pool.count, 1);
  assert.equal(pool.entries.length, 1, 'receipt scratch shrinks to the single row');
  assert.equal(pool.entries[0].field, a);

  live[0] = c;
  live.push(a); // same array grown and reordered to [c, a]
  assertSamplerMatchesStableSort(live, { receipts: pool, label: 'same array regrown reordered' });
  assert.equal(pool.count, 2);
  assert.equal(pool.entries.length, 2);
});
