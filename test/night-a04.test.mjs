// NIGHT-2 A04 (SIM-12): share duplicate reads within ONE steering decision.
//
// Enumeration (live route: brain._think -> steer.js primitives + helm resolve):
// - steer.js chooseDirection re-read the caller's danger/interest maps in every
//   pass (min loop: danger[i] twice on improvement; scoring loop: cut read +
//   score re-read; fallback: danger[safest] per iteration; interest[best] for
//   the gate and again for ic; danger[best] again for out.danger).
// - steer.js favorOpenShoulder read danger[seat] twice when the seat was hot.
// - helm.js resolvePilotHelm re-read row.owner at every branch (up to 6 reads
//   on the fire/squad path) although the row snapshot cannot change mid-call:
//   every predicate between the reads receives (state, entity) only, never the
//   cast or the row (engagementAuthority, counterplay/ownership,
//   capitalBossOrders, tumbleStatus, driveAuthority all audited).
// - writeSweptCircleDanger computes each projection once per call (swept
//   per-slot t, or the nested writeDanger when overlapping, plus one TTC) and
//   is called once per hazard per brain decision; brain already shares its
//   candidate buffer (rec.hz/hzBodies), surface gaps and interest/danger maps
//   across the avoidance, choice and governor passes. The remaining duplicate
//   sqrt(d2) (brain surface[k] vs the c<=0 branch) and governor ox/oz reads
//   live in brain.js, outside this packet's writable files - reported, not
//   touched; sharing them would need a steer.js API change brain must adopt.
//
// Failing-before evidence: the getter/Proxy count tests below. Before the fix
// chooseDirection reads danger 52x / interest 20x on the tie shape (84x danger
// on the fallback shape), favorOpenShoulder reads danger 3x on a hot seat, and
// resolvePilotHelm reads row.owner 6x on the fire path (2x on the job path).
// After: 34/19, 50/19, 2, 1 and 1. Every heading, danger, interest and TTC
// value below is pinned bit-exact (Object.is) to the pre-fix math: the sharing
// caches values already read this call and changes no arithmetic or order.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTEXT_SLOTS, clearMap, favorOpenShoulder, writeDanger, writeSweptCircleDanger,
  chooseDirection,
} from '../src/ai/core/steer.js';
import { resolvePilotHelm } from '../src/ai/core/helm.js';

const SLOT_ANGLE = (Math.PI * 2) / CONTEXT_SLOTS;

function countingArray(values) {
  const target = [...values];
  const counter = { reads: 0 };
  const arr = new Proxy(target, {
    get(t, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) counter.reads++;
      return Reflect.get(t, prop, receiver);
    },
  });
  return { arr, counter };
}

// ---- (a) read counts: exact after, failing before ---------------------------

test('chooseDirection tie shape: danger read once per pass, interest[best] shared', () => {
  const danger = countingArray(new Array(CONTEXT_SLOTS).fill(0.5));
  const interestValues = new Array(CONTEXT_SLOTS).fill(0);
  interestValues[3] = 1;
  interestValues[7] = 1; // exact score tie with slot 3: strict > keeps slot 3
  const interest = countingArray(interestValues);
  const out = { x: 0, z: 0, danger: -1, interest: -1 };
  chooseDirection(interest.arr, danger.arr, out);
  // Before: danger 52 (17 min + 32 scoring + 2 neighbours + out), interest 20.
  assert.equal(danger.counter.reads, 34, 'danger reads: 16 min + 16 scoring + 2 neighbours');
  assert.equal(interest.counter.reads, 19, 'interest reads: 16 scoring + best + 2 neighbours');
  assert.ok(Object.is(out.x, Math.cos(3 * SLOT_ANGLE)), 'tie keeps the first slot exactly');
  assert.ok(Object.is(out.z, Math.sin(3 * SLOT_ANGLE)));
  assert.equal(out.danger, 0.5);
  assert.equal(out.interest, 1);
});

test('chooseDirection fallback shape: safest danger cached across the scan', () => {
  const danger = countingArray(new Array(CONTEXT_SLOTS).fill(0.5));
  const interest = countingArray(new Array(CONTEXT_SLOTS).fill(0));
  const out = { x: 0, z: 0, danger: -1, interest: -1 };
  chooseDirection(interest.arr, danger.arr, out);
  // Before: danger 84 (17 + 32 + 30 scan + 2 gate + 2 neighbours + out).
  assert.equal(danger.counter.reads, 50, 'danger reads: 16 min + 16 scoring + 16 safest + 2 neighbours');
  assert.equal(interest.counter.reads, 19, 'interest reads: 16 scoring + best + 2 neighbours');
  assert.ok(Object.is(out.x, 1), 'all-zero interest falls back to slot 0 exactly');
  assert.ok(Object.is(out.z, 0));
  assert.equal(out.danger, 0.5);
  assert.equal(out.interest, 0);
});

test('favorOpenShoulder: hot seat danger read once, flip unchanged', () => {
  for (const [opp, flips] of [[0.1, true], [0.4, false]]) {
    const values = new Array(CONTEXT_SLOTS).fill(0);
    values[0] = 0.5;
    values[CONTEXT_SLOTS / 2] = opp;
    const danger = countingArray(values);
    const rec = { dodgeX: 1, dodgeZ: 0 };
    favorOpenShoulder(rec, danger.arr);
    assert.equal(danger.counter.reads, 2, `seat + opposite only (opp=${opp})`);
    assert.equal(rec.dodgeX, flips ? -1 : 1);
    // Flip path: rec.dodgeZ = -rec.dodgeZ on the fixture's +0 yields -0
    // (unary minus on +0 is -0 in IEEE754) in before-code and current alike;
    // no flip leaves +0. Pin the sign-of-zero bits exactly, do not loosen.
    assert.ok(Object.is(rec.dodgeZ, flips ? -0 : 0),
      `dodgeZ sign-of-zero exact (flips=${flips})`);
  }
});

// ---- (b) trial shapes: exact heading / danger / TTC -------------------------

test('dynamic vs fixed hazard at identical geometry: TTC 0.625 vs Infinity', () => {
  const dynamic = new Float32Array(CONTEXT_SLOTS);
  const tDynamic = writeSweptCircleDanger(dynamic, 100, 0, 10000, 20, 10, 128, 0);
  assert.ok(Object.is(tDynamic, 0.625), `dynamic TTC exact, got ${tDynamic}`);
  assert.ok(dynamic.every((v) => v === 0), 'beyond the swept limit: no danger written');
  const fixed = new Float32Array(CONTEXT_SLOTS);
  const tFixed = writeSweptCircleDanger(fixed, 100, 0, 10000, 20, 10, 0, 0);
  assert.equal(tFixed, Infinity, 'zero relative velocity never collides');
  assert.ok(fixed.every((v) => v === 0));
  // Equal-TTC tie: identical dynamic hazards return bit-identical times, so a
  // strict-< minimum keeps the first (brain's ttc fold, unchanged here).
  const twin = new Float32Array(CONTEXT_SLOTS);
  assert.ok(Object.is(writeSweptCircleDanger(twin, 100, 0, 10000, 20, 10, 128, 0), tDynamic));
});

test('overlapping zero-distance hazard: centre hit writes no direction, TTC Infinity', () => {
  const centre = new Float32Array(CONTEXT_SLOTS);
  const tCentre = writeSweptCircleDanger(centre, 0, 0, 0, 20, 100, 50, 0);
  assert.equal(tCentre, Infinity, 'b=0 at the exact centre: no closing time');
  assert.ok(centre.every((v) => v === 0), 'ox/d = 0/1 writes danger nowhere');
  const overlap = new Float32Array(CONTEXT_SLOTS);
  const tOverlap = writeSweptCircleDanger(overlap, 10, 0, 100, 20, 100, 50, 0);
  assert.ok(Object.is(tOverlap, 0), 'already inside the disc: TTC clamps to 0');
  assert.ok(Object.is(overlap[0], 1), 'full danger on the exact bearing');
  assert.ok(Object.is(overlap[CONTEXT_SLOTS / 2], 0), 'nothing astern');
});

test('off-axis hazard (3-4-5): exact danger value, exact heading slot', () => {
  const map = new Float32Array(CONTEXT_SLOTS);
  const t = writeSweptCircleDanger(map, 3, 4, 25, 10, 50, 0, 0);
  assert.equal(t, Infinity);
  const cosLimit = Math.cos(1.45);
  assert.ok(Object.is(map[0], Math.fround((0.6 - cosLimit) / (1 - cosLimit))),
    'slot 0 danger is the hand-derived cone value');
  assert.ok(Object.is(map[CONTEXT_SLOTS / 2], 0), 'opposite slot untouched');
  const interest = new Float32Array(CONTEXT_SLOTS);
  interest[5] = 1;
  const danger = new Float32Array(CONTEXT_SLOTS);
  const out = { x: 0, z: 0, danger: -1, interest: -1 };
  chooseDirection(interest, danger, out);
  assert.ok(Object.is(out.x, Math.cos(5 * SLOT_ANGLE)), 'off-axis heading is slot 5 exactly');
  assert.ok(Object.is(out.z, Math.sin(5 * SLOT_ANGLE)));
  assert.equal(out.danger, 0);
  assert.equal(out.interest, 1);
});

test('nested steering: swept overlap equals the direct nested writeDanger', () => {
  const viaSweep = new Float32Array(CONTEXT_SLOTS);
  writeSweptCircleDanger(viaSweep, 3, 4, 25, 10, 50, 0, 0, 1);
  const direct = new Float32Array(CONTEXT_SLOTS);
  writeDanger(direct, 3 / 5, 4 / 5, 1, 1.45);
  assert.deepEqual([...viaSweep], [...direct]);
});

// ---- (c) buffer lifetime: sequential decisions stay independent -------------

test('sequential decisions reuse maps and out without retaining aliases', () => {
  const interest = new Float32Array(CONTEXT_SLOTS);
  const danger = new Float32Array(CONTEXT_SLOTS);
  const out = { x: 0, z: 0, danger: -1, interest: -1 }; // brain reuses this.choice
  interest[3] = 1;
  chooseDirection(interest, danger, out);
  const ax = out.x; const az = out.z;
  assert.ok(Object.is(ax, Math.cos(3 * SLOT_ANGLE)));
  clearMap(interest); clearMap(danger);
  interest[9] = 1;
  chooseDirection(interest, danger, out);
  assert.ok(Object.is(out.x, Math.cos(9 * SLOT_ANGLE)), 'second decision correct on its own input');
  assert.ok(Object.is(out.z, Math.sin(9 * SLOT_ANGLE)));
  assert.ok(Object.is(ax, Math.cos(3 * SLOT_ANGLE)), 'first decision scalars unchanged by the second');
  assert.ok(Object.is(az, Math.sin(3 * SLOT_ANGLE)));
});

// ---- helm: row.owner read once per decision ---------------------------------

function helmFixture(ownerValue) {
  const backing = { owner: ownerValue, reads: 0 };
  const row = {};
  Object.defineProperty(row, 'owner', {
    configurable: true, enumerable: true,
    get() { backing.reads++; return backing.owner; },
  });
  const entity = { id: 7, alive: true, data: {} };
  const state = { tick: 7, playerId: 999, entities: new Map([[7, entity]]) };
  const cast = { world: state, tick: 7, rowFor: () => row };
  return { backing, row, entity, state, cast };
}

test('resolvePilotHelm fire path: owner read once, result exact, no retained alias', () => {
  const f = helmFixture('squad');
  const first = resolvePilotHelm(f.cast, f.entity, f.state, 'fire');
  // Before: 6 owner reads (grip x2, dead, fire-owner x2, returned owner).
  assert.equal(f.backing.reads, 1, 'row.owner shared across the whole decision');
  assert.deepEqual(first, { ok: true, helm: 'ai', owner: 'squad' });
  f.backing.owner = 'grip';
  f.backing.reads = 0;
  const second = resolvePilotHelm(f.cast, f.entity, f.state, 'fire');
  assert.equal(f.backing.reads, 1);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'helm_transferred');
  assert.deepEqual(first, { ok: true, helm: 'ai', owner: 'squad' },
    'first result is a fresh object, untouched by the second decision');
});

test('resolvePilotHelm job and grip paths: owner read once, transfers exact', () => {
  const job = helmFixture('squad');
  const jobResult = resolvePilotHelm(job.cast, job.entity, job.state, 'job');
  // Before: 2 reads (traffic check, then job check).
  assert.equal(job.backing.reads, 1);
  assert.equal(jobResult.ok, false);
  assert.equal(jobResult.reason, 'helm_transferred');
  const grip = helmFixture('grip');
  const gripResult = resolvePilotHelm(grip.cast, grip.entity, grip.state, 'squad');
  assert.equal(grip.backing.reads, 1);
  assert.equal(gripResult.ok, false);
  assert.equal(gripResult.reason, 'helm_transferred');
});
