// P05 — one contact solve computes its magnitude and reads its participants once.
//
// The pre-fix capture path recomputed, per collider event of a (possibly compound) pair:
// the receipt normal's length (normalize + closing + causal = up to 3 hypot/divide rounds),
// each participant's live body mass (body.mass() per event), expected velocities and
// kinematics (per event), and its Swarm feel contact. contactMagnitude re-read its context
// fields up to 3x per call (isFinite-then-use). Consolidation must keep every numeric result
// and the receipt order bit-identical — including the double normalization the closing-speed
// formula applies to an already-unit normal — while each immutable participant fact is read
// exactly once per drain and each context field at most once per call.
//
// Expected values below are hand-derived from the pre-fix formulas (written out inline),
// never by calling the code under test for the expected side.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ContactResponse,
  directContactCausalActorId,
  preSolveRadialClosingSpeed,
} from '../src/core/physics/contactResponse.js';
import {
  resolveCollisionFeel,
  traumaFromContact,
} from '../src/core/contactMagnitude.js';

// ── pure seam literals (pre-fix formulas, hand-derived) ──────────────────────

test('closing speed and causal actor keep the pre-fix literals, incl. double normalization', () => {
  assert.equal(preSolveRadialClosingSpeed(30, 0, 0, 0, 1, 0), 30);
  assert.equal(preSolveRadialClosingSpeed(0, 0, 30, 0, 1, 0), 0, 'separating pair closes at 0');
  assert.equal(preSolveRadialClosingSpeed(30, 40, 0, 0, 3, 4),
    (30 - 0) * (3 / 5) + (40 - 0) * (4 / 5));
  // The axis is normalized inside the fn even when the caller passes a unit vector:
  // 0.6/0.8 must be divided by hypot(0.6, 0.8) a second time, exactly as before.
  assert.equal(preSolveRadialClosingSpeed(30, 0, 0, 0, 0.6, 0.8),
    (30 - 0) * (0.6 / Math.hypot(0.6, 0.8)) + (0 - 0) * (0.8 / Math.hypot(0.6, 0.8)));
  assert.equal(preSolveRadialClosingSpeed(30, 0, 0, 0, 0, 0), 0, 'degenerate axis: no closing');
  assert.equal(preSolveRadialClosingSpeed(30, 0, 0, 0, 1e-9, 0), 0, 'zero-length axis guard');

  assert.equal(directContactCausalActorId(1, 2, 50, 0, 0, 0, 1, 0), 1);
  assert.equal(directContactCausalActorId(1, 2, 0, 0, -50, 0, 1, 0), 2,
    'the participant moving against the normal owns the impact');
  assert.equal(directContactCausalActorId(1, 2, 10, 0, 10, 0, 1, 0), null, 'tie carries no actor');
  assert.equal(directContactCausalActorId(1, 2, -5, 0, 5, 0, 1, 0), null, 'separating carries no actor');
  assert.equal(directContactCausalActorId(1, 2, 0, 80, 0, -40, 1, 0), null, 'tangential carries no actor');
  assert.equal(directContactCausalActorId(1, 2, 50, 0, 0, 0, 0, 0), null, 'degenerate normal');
  // Same double-normalization pin on the causal side.
  assert.equal(directContactCausalActorId(1, 2, 30, 0, 0, 0, 0.6, 0.8), 1);
});

// ── contactMagnitude: literals + single reads ────────────────────────────────

function countingCtx(values) {
  const counts = {};
  const ctx = {};
  for (const [key, value] of Object.entries(values)) {
    counts[key] = 0;
    Object.defineProperty(ctx, key, {
      enumerable: true,
      get() { counts[key] += 1; return value; },
    });
  }
  return { ctx, counts };
}

test('traumaFromContact keeps the curve literals and reads each context field at most once', () => {
  const curve = (speed) => 0.35 * Math.sqrt(Math.min(1, speed / 150));
  assert.equal(traumaFromContact(800, { mode: 'flight', feelDeltaV: 40 }), curve(40));
  assert.equal(traumaFromContact(140, { mode: 'flight', feelDeltaV: 7 }), 0, 'below the 8 WU/s floor');
  assert.equal(traumaFromContact(800, { mode: 'flight', feelDeltaV: 40, playerContact: true }), 0);
  assert.equal(traumaFromContact(800, { mode: 'paused', feelDeltaV: 40 }), 0);
  assert.equal(traumaFromContact(800, { mode: 'flight', feelDeltaV: 40, motionReduce: true }), 0);
  assert.equal(traumaFromContact(460, { mode: 'flight' }), curve(460 / 20),
    'dp/20 fallback when no speed field is present');

  const { ctx, counts } = countingCtx({
    mode: 'flight', feelDeltaV: 40, preSolveClosingSpeed: 99, deltaV: 98,
    playerDeltaV: 97, playerContact: false, motionReduce: false, photoMode: false,
  });
  assert.equal(traumaFromContact(800, ctx), curve(40));
  assert.equal(counts.feelDeltaV, 1, 'feelDeltaV read once (pre-fix: isFinite + use = 2)');
  assert.equal(counts.playerContact, 1);
  assert.ok(counts.preSolveClosingSpeed <= 1 && counts.deltaV <= 1 && counts.playerDeltaV <= 1,
    `unused candidates read at most once: ${JSON.stringify(counts)}`);

  const fallback = countingCtx({
    mode: 'flight', feelDeltaV: NaN, preSolveClosingSpeed: 0, deltaV: 23,
    playerDeltaV: 97, playerContact: false, motionReduce: false, photoMode: false,
  });
  assert.equal(traumaFromContact(800, fallback.ctx), curve(23));
  assert.equal(fallback.counts.deltaV, 1, 'deltaV read once (pre-fix: up to 3)');
});

test('resolveCollisionFeel keeps its literals and reads feelDeltaV once', () => {
  const curve = (speed) => 0.35 * Math.sqrt(Math.min(1, speed / 150));
  assert.deepEqual(
    { ...resolveCollisionFeel({ dp: 800 }, { mode: 'flight', feelDeltaV: 40 }) },
    { id: 'impact.knock', deltaV: 40, trauma: curve(40) },
  );
  assert.equal(resolveCollisionFeel({ dp: 800 }, { mode: 'flight', feelDeltaV: 7 }), null);
  assert.equal(resolveCollisionFeel(null, { mode: 'flight', feelDeltaV: 40 }), null);
  assert.equal(resolveCollisionFeel({ dp: 800 }, { mode: 'flight', feelDeltaV: 40, motionReduce: true }), null);

  const { ctx, counts } = countingCtx({
    mode: 'flight', feelDeltaV: 40, deltaV: 99, playerContact: false,
    motionReduce: false, photoMode: false,
  });
  assert.equal(resolveCollisionFeel({ dp: 800 }, ctx).trauma, curve(40));
  assert.equal(counts.feelDeltaV, 1, 'feelDeltaV read once (pre-fix: isFinite + >0 + use = 3)');
});

// ── captureContactImpacts harness (real ContactResponse, fake owner queue) ──

function makeRec({
  id, type = 'rock', mass = 1, dyn = true, vx = 0, vz = 0,
  kinX = 0, kinZ = 0, mountX = 0, mountZ = 0, tumbling = false, isPlayer = false,
} = {}) {
  const counts = { mass: 0, vx: 0, vz: 0 };
  const expected = {};
  Object.defineProperties(expected, {
    vx: { enumerable: true, get() { counts.vx += 1; return vx; } },
    vz: { enumerable: true, get() { counts.vz += 1; return vz; } },
  });
  return {
    entity: { id, type, isPlayer, occupantGeneration: 1 },
    spec: { dynamic: dyn, mass },
    body: { mass() { counts.mass += 1; return mass; } },
    expected,
    _tumbling: tumbling,
    _impulseStampTick: undefined,
    mount: { x: mountX, z: mountZ },
    _kin: { kinX, kinZ },
    counts,
  };
}

function makeCaptureHarness(recs) {
  const owner = {
    tick: 41,
    fixedDt: 0.05,
    records: new Map(recs.map((rec) => [rec.entity.id, rec])),
    _colliderOwners: new Map(),
    _kinCalls: [],
    _kinOf(rec, column) {
      owner._kinCalls.push(`${rec.entity.id}:${column}`);
      return rec._kin[column];
    },
    _impactMergeRows: new Map(),
    _impactByBPool: [],
    _impactReceipts: [],
    _contactPointScratch: { x: NaN, z: NaN, solved: false },
    _frameOrigin: { x: 0, z: 0 },
    _globalScratch: { x: 0, z: 0 },
    world: {},
    _eventQueue: null,
  };
  // Two handles per record: a compound body reports one force event per primitive pair.
  for (const rec of recs) {
    for (const suffix of ['a', 'b']) {
      const handle = rec.entity.id + suffix;
      owner._colliderOwners.set(handle, { rec, collider: { handle } });
    }
  }
  const event = (first, second, force, dir) => ({
    collider1: () => first,
    collider2: () => second,
    totalForceMagnitude: () => force,
    maxForceDirection: () => dir,
  });
  const capture = (events) => {
    owner._eventQueue = {
      drainContactForceEvents(receive) { for (const e of events) receive(e); },
    };
    return new ContactResponse(owner).captureContactImpacts();
  };
  return { owner, event, capture };
}

const approxReceipt = (r) => ({
  aId: r.aId, bId: r.bId, tick: r.tick, impulse: r.impulse,
  normal: r.normal, preSolveClosingSpeed: r.preSolveClosingSpeed,
  causalActorId: r.causalActorId, pos: r.pos,
});

test('compound pair: one merged receipt, hand-derived numerics, participant facts read once', () => {
  const a = makeRec({ id: 1, mass: 2, vx: 30, kinX: 0, kinZ: 0, mountX: 0, mountZ: 0 });
  const b = makeRec({ id: 2, mass: 3, vx: 0, kinX: 10, kinZ: 0, mountX: 20, mountZ: 0 });
  const { owner, event, capture } = makeCaptureHarness([a, b]);

  // cap = min(2*40, 3*40) = 80. raw impulses: 50, 100->80, 20. Merged: min(50+80, 80) = 80,
  // then min(80+20, 80) = 80. Strongest closing face is 30 along (1,0) (events 1 and 3);
  // event 2 closes at 0 and must not replace normal/causal.
  const receipts = capture([
    event('1a', '2a', 1000, { x: 1, y: 0, z: 0 }),
    event('2b', '1b', 2000, { x: 0, y: 0, z: -1 }),
    event('1b', '2a', 400, { x: -1, y: 0, z: 0 }),
  ]);

  assert.equal(receipts.length, 1, 'compound primitives merge into one receipt');
  assert.deepEqual(approxReceipt(receipts[0]), {
    aId: 1, bId: 2, tick: 42, impulse: 80,
    normal: { x: 1, z: 0 }, preSolveClosingSpeed: 30, causalActorId: 1,
    pos: { x: 10, z: 0 },
  });

  // The consolidation itself: pre-fix these were 3 (mass, vx) and 6 (kinOf) per participant.
  assert.equal(a.counts.mass, 1, 'body.mass() read once per drain, not per collider event');
  assert.equal(b.counts.mass, 1);
  assert.equal(a.counts.vx, 1, 'expected velocity read once per drain');
  assert.equal(a.counts.vz, 1);
  assert.equal(b.counts.vx, 1);
  assert.equal(owner._kinCalls.filter((c) => c.startsWith('1:')).length, 2,
    'kinematics read once per participant (kinX + kinZ)');
  assert.equal(owner._kinCalls.filter((c) => c.startsWith('2:')).length, 2);
});

test('swapped participant order yields the identical canonical receipt', () => {
  const run = (first, second, dir) => {
    const a = makeRec({ id: 1, mass: 2, vx: 30, kinX: 0, kinZ: 0, mountX: 0, mountZ: 0 });
    const b = makeRec({ id: 2, mass: 3, vx: 0, kinX: 10, kinZ: 0, mountX: 20, mountZ: 0 });
    const { event, capture } = makeCaptureHarness([a, b]);
    return capture([event(first, second, 1000, dir)]);
  };
  const straight = run('1a', '2a', { x: 1, y: 0, z: 0 });
  const swapped = run('2a', '1a', { x: -1, y: 0, z: 0 });
  assert.equal(straight.length, 1);
  // Identical a->b receipt in every field but one zero sign bit, and the bit is
  // the PRE-FIX bit too: before-snapshot normalizePlanarDirection (its lines
  // 242-246) maps direction (-1, +0) to {x: -1/1, z: +0/1} = (-1, +0), then the
  // a->b flip at its lines 1103-1106 negates both components for publication
  // ({x: 1, z: -(+0)} = {x: 1, z: -0}); the frozen file keeps those exact ops
  // (normalizePlanarDirection, then the flip, then `receipt.normal = normal`).
  // assert/strict deepEqual uses Object.is semantics, so -0 !== +0 here: pin
  // each side's own bit rather than loosening the comparison.
  assert.deepEqual(approxReceipt(straight[0]), {
    aId: 1, bId: 2, tick: 42, impulse: 50,
    normal: { x: 1, z: 0 }, preSolveClosingSpeed: 30, causalActorId: 1,
    pos: { x: 10, z: 0 },
  });
  assert.deepEqual(approxReceipt(swapped[0]), {
    aId: 1, bId: 2, tick: 42, impulse: 50,
    normal: { x: 1, z: -0 }, preSolveClosingSpeed: 30, causalActorId: 1,
    pos: { x: 10, z: 0 },
  });
  assert.ok(Object.is(straight[0].normal.z, 0), 'unflipped zero component is +0');
  assert.ok(Object.is(swapped[0].normal.z, -0), 'flipped zero component keeps the before-code -0 bit');
});

test('per-participant caps stay distinct: the lighter hull bound binds, mass by mass', () => {
  const a = makeRec({ id: 1, mass: 10, vx: 30, kinX: 0, kinZ: 0 });
  const b = makeRec({ id: 2, mass: 1, vx: 0, kinX: 10, kinZ: 0 });
  const { event, capture } = makeCaptureHarness([a, b]);
  const [receipt] = capture([event('1a', '2a', 1000, { x: 1, y: 0, z: 0 })]);
  // raw = 50; cap = min(10*40, 1*40) = 40 (B's bound) — not a shared impulse.
  assert.equal(receipt.impulse, 40);
});

test('capture keeps the double normalization of the receipt normal', () => {
  const a = makeRec({ id: 1, mass: 2, vx: 30, vz: 40, kinX: 0, kinZ: 0 });
  const b = makeRec({ id: 2, mass: 3, vx: 0, vz: 0, kinX: 10, kinZ: 10 });
  const { event, capture } = makeCaptureHarness([a, b]);
  const [receipt] = capture([event('1a', '2a', 1000, { x: 3, y: 0, z: 4 })]);
  // normalizePlanarDirection: (3/5, 4/5); closing divides by hypot(0.6, 0.8) again.
  const expected = (30 - 0) * (0.6 / Math.hypot(0.6, 0.8))
    + (40 - 0) * (0.8 / Math.hypot(0.6, 0.8));
  assert.equal(receipt.preSolveClosingSpeed, expected);
  assert.equal(receipt.normal.x, 0.6);
  assert.equal(receipt.normal.z, 0.8);
  assert.equal(receipt.causalActorId, 1);
});

test('zero impact and static pairs produce no receipt and read no participant facts', () => {
  const a = makeRec({ id: 1, mass: 2, vx: 30 });
  const b = makeRec({ id: 2, mass: 3, dyn: false, vx: 99, kinX: 10 });
  const { event, capture } = makeCaptureHarness([a, b]);
  assert.deepEqual(capture([event('1a', '2a', 0, { x: 1, y: 0, z: 0 })]), [],
    'zero force is not a contact');
  assert.equal(a.counts.mass, 0, 'the zero guard precedes any mass read');
  assert.equal(b.counts.vx, 0, 'a static body never has its expected velocity read');

  const s1 = makeRec({ id: 1, mass: 2, dyn: false });
  const s2 = makeRec({ id: 2, mass: 3, dyn: false, kinX: 10 });
  const statics = makeCaptureHarness([s1, s2]);
  assert.deepEqual(statics.capture([statics.event('1a', '2a', 1000, { x: 1, y: 0, z: 0 })]), [],
    'cap stays Infinity for two static bodies: no receipt');
  assert.equal(s1.counts.mass, 0);
  assert.equal(s2.counts.mass, 0);

  // Degenerate solver direction falls back to (1, 0) exactly as before.
  const d1 = makeRec({ id: 1, mass: 2, vx: 30 });
  const d2 = makeRec({ id: 2, mass: 3, kinX: 10 });
  const degen = makeCaptureHarness([d1, d2]);
  const [receipt] = degen.capture([degen.event('1a', '2a', 1000, { x: 0, y: 0, z: 0 })]);
  assert.deepEqual(receipt.normal, { x: 1, z: 0 });
  assert.equal(receipt.preSolveClosingSpeed, 30);
  assert.equal(receipt.causalActorId, 1);
});

test('multiple contacts: receipts sort by pair, magnitudes stay per-contact, facts read once', () => {
  const a = makeRec({ id: 1, mass: 2, vx: 30, kinX: 0, kinZ: 0, mountX: 0, mountZ: 0 });
  const b = makeRec({ id: 2, mass: 3, vx: 0, kinX: 10, kinZ: 0, mountX: 20, mountZ: 0 });
  const c = makeRec({ id: 3, mass: 1, vx: 0, kinX: -10, kinZ: 0, mountX: -20, mountZ: 0 });
  const { event, capture } = makeCaptureHarness([a, b, c]);

  // Fed C-pair first on purpose: output order is the canonical sort, not drain order.
  // Pair (1,3): nAB = (-10, 0), normal (-1, 0), closing (30)*(-1) -> 0, no causal actor,
  // cap = min(2*40, 1*40) = 40, raw 50 -> impulse 40.
  const receipts = capture([
    event('1a', '3a', 1000, { x: -1, y: 0, z: 0 }),
    event('1a', '2a', 1000, { x: 1, y: 0, z: 0 }),
  ]);

  assert.deepEqual(receipts.map((r) => [r.aId, r.bId]), [[1, 2], [1, 3]]);
  assert.equal(receipts[0].preSolveClosingSpeed, 30);
  assert.equal(receipts[0].causalActorId, 1);
  assert.equal(receipts[0].impulse, 50);
  assert.equal(receipts[1].preSolveClosingSpeed, 0,
    'the second contact keeps its own magnitude — no cross-contact cache');
  assert.equal(receipts[1].causalActorId, null);
  assert.deepEqual(receipts[1].normal, { x: -1, z: 0 });
  assert.equal(receipts[1].impulse, 40);
  assert.equal(a.counts.vx, 1, 'shared participant facts read once across both contacts');
  assert.equal(a.counts.mass, 1);
});

test('swarm raised bound and player exclusion keep per-participant caps distinct', () => {
  // A: non-player ship (Swarm feel contact: impactMinClosing 30, raised bound 160).
  // B: tumbling rock partner. Closing 50 >= 30, so A's cap is raised: 2*160 = 320.
  // B (rock, legacy rule): tumbleContact true -> 3*160 = 480. Raw 500 -> impulse 320.
  const a = makeRec({ id: 1, type: 'ship', mass: 2, vx: 50, kinX: 0, kinZ: 0 });
  const b = makeRec({ id: 2, type: 'rock', mass: 3, vx: 0, kinX: 10, kinZ: 0, tumbling: true });
  const raised = makeCaptureHarness([a, b]);
  const [raisedReceipt] = raised.capture([raised.event('1a', '2a', 10000, { x: 1, y: 0, z: 0 })]);
  assert.equal(raisedReceipt.impulse, 320);
  assert.equal(raisedReceipt.preSolveClosingSpeed, 50);
  assert.equal(raisedReceipt.causalActorId, 1);

  // Same hit with B as the tumbling player ship: B keeps the plain 40 bound
  // (3*40 = 120 binds), and the player receipt channels are published at zero.
  const pa = makeRec({ id: 1, type: 'ship', mass: 2, vx: 50, kinX: 0, kinZ: 0 });
  const pb = makeRec({ id: 2, type: 'ship', mass: 3, vx: 0, kinX: 10, kinZ: 0, tumbling: true, isPlayer: true });
  const player = makeCaptureHarness([pa, pb]);
  const [playerReceipt] = player.capture([player.event('1a', '2a', 10000, { x: 1, y: 0, z: 0 })]);
  assert.equal(playerReceipt.impulse, 120);
  assert.equal(playerReceipt.appliedPlayerDeltaV, 0);
  assert.equal(playerReceipt.solverPlayerHeadingRad, 0);
  assert.equal(playerReceipt.appliedPlayerCourseRad, 0);
});
