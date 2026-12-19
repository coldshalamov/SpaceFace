// R067: per-decision lookup tables in rigWorkshop/jobs.js must keep the exact
// first-match winners, order, notifications and payouts of the linear scans
// they replace, while visiting fewer candidates. Tables live only inside one
// update/recordLoss/commitDelivery/accept call: capture, release, the physics
// lost-parts sweep and same-id respawns between calls must be re-read live.
//
// Hand derivations (needle def: pickup offset (670,-240), destination (300,480),
// pay 180 per full-integrity original; clearPatch rings 180/360, 12 steps):
// - update tie fixture rigs A:[11,12] B:[11,13]: old find+includes examines
//   11->1 (A first hit), 12->2 (A second hit), 13->2+2 (A exhaust, B second
//   hit) = 7. One build pass yields 2+2 = 4.
// - deliver with same rigs and 3 accepted: old update finds 7 + old release
//   includes (11:1+1, 12:2+2, 13:2+2 = 10) = 17. New: update build 4 +
//   release build 4 = 8; validation/commit reuse the post-release map.
// - Large blocker radius 30 at the needle pickup point: clear radius is
//   145+30+10=185, every ring-180 candidate sits 180 away (blocked), ring-360
//   step 0 (1030,-240) is first clear. Destination (300,480) stays clear.
// - A collides:undefined rock radius 5 at the pickup point is eligible
//   (clearPatch excludes only collides===false): desired blocked (0<=160),
//   ring-180 step 0 at distance 180>160 clear -> (850,-240). This row is why
//   the collidables lane (collides===true membership) cannot replace the walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkshopJobs } from '../src/features/rigWorkshop/jobs.js';

const OWNER = 'owner1';
function fakeState() {
  return { entities: new Map(), entityList: [], simTime: 100, tick: 7, playerId: 999, world: { currentSectorId: 'sector_test' } };
}
function cargoEntity(state, { id, jobId = 'needle', token, x = 0, z = 0, hull = 100, hullMax = 100 }) {
  const e = { id, type: 'payload', alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, angVel: 0, radius: 6, mass: 10,
    hull, hullMax, collides: true, ownerId: 999, occupantGeneration: 1,
    data: { rigWorkshopOwner: OWNER, rigWorkshopJob: jobId, rigWorkshopRole: 'cargo', playerOwned: true,
      rigWorkshopCargo: { jobId, token, ownerId: OWNER, delivered: false } } };
  state.entities.set(id, e); state.entityList.push(e); return e;
}
function record(id, token, over = {}) {
  return { id, token, collectedByRig: null, travelled: 0, paid: false, lost: false, ...over };
}
function jobWith(records, over = {}) {
  return { id: 'needle', settled: false, stage: 'delivery', sectorId: 'sector_test',
    pickup: { x: 0, z: 0 }, destination: { x: 1000, z: 1000 }, receiverId: 77,
    cargoIds: records.map(r => r.id), cargo: records, delivered: [], paid: 0, signatureAwarded: false, ...over };
}
function workshop(over = {}) {
  return { ownerId: OWNER, bench: { pos: { x: 0, z: 0 }, sectorId: 'sector_test' },
    rigs: [{ id: 'rigA', cargoIds: [], modified: false }, { id: 'rigB', cargoIds: [], modified: false }],
    jobs: {}, activeJobId: null, stock: 8, receipts: [], signatureDone: false, ...over };
}
function fakePhysics(state, { secured = () => false, onRelease = null } = {}) {
  const releases = [];
  return { releases,
    isCargoSecured: (w, rigId, cargoId) => secured(w, rigId, cargoId),
    releaseCargo: (w, rigId, cargoId) => { releases.push([rigId, cargoId]); onRelease?.(w, rigId, cargoId); return { ok: true }; },
    markBodyChanged: () => {},
    spawnBody: spec => {
      const id = spec.id ?? (state.nextFakeId = (state.nextFakeId || 500) + 1);
      const e = { ...spec, id, alive: true, occupantGeneration: 1 };
      state.entities.set(id, e); state.entityList.push(e); return e;
    },
    removeBody: () => {} };
}
function harness(state, physics) {
  const events = [], feedbacks = [];
  const bus = { emit: (name, payload) => events.push([name, payload]) };
  const jobs = createWorkshopJobs({ state, bus, physics, feedback: (k, t) => feedbacks.push([k, t]) });
  return { jobs, events, feedbacks };
}
function countedIds(arr, counter) {
  return new Proxy(arr, { get(t, k) {
    if (k === Symbol.iterator) return function* () { for (const v of t) { counter.yields++; yield v; } };
    return Reflect.get(t, k);
  } });
}
function countedList(arr, counter) {
  return new Proxy(arr, { get(t, k) {
    if (k === Symbol.iterator) { counter.passes++; return function* () { for (const v of t) { counter.yields++; yield v; } }; }
    if (k === 'filter') { counter.passes++; return (...a) => Array.prototype.filter.call(t, ...a); }
    return Reflect.get(t, k);
  } });
}
function replaceEntity(state, id, make) {
  const old = state.entities.get(id);
  if (old) { state.entityList.splice(state.entityList.indexOf(old), 1); state.entities.delete(id); }
  return make();
}

test('update: tied rigs keep the first winner with one build pass, and removal plus same-id respawn re-read live', () => {
  const state = fakeState();
  const counter = { yields: 0 };
  const securedKeys = new Set(['rigA:11', 'rigB:11', 'rigA:12', 'rigB:13']);
  const physics = fakePhysics(state, { secured: (w, r, c) => securedKeys.has(`${r}:${c}`) });
  const { jobs } = harness(state, physics);
  cargoEntity(state, { id: 11, token: 'T1' }); cargoEntity(state, { id: 12, token: 'T2' }); cargoEntity(state, { id: 13, token: 'T3' });
  const recs = [record(11, 'T1'), record(12, 'T2'), record(13, 'T3')];
  const w = workshop({ jobs: { needle: jobWith(recs) } });
  w.rigs[0].cargoIds = countedIds([11, 12], counter);
  w.rigs[1].cargoIds = countedIds([11, 13], counter);
  jobs.update(w);
  assert.equal(counter.yields, 4); // old scans: 7 examinations (see header)
  assert.deepEqual(recs.map(r => r.collectedByRig), ['rigA', 'rigA', 'rigB']);
  // Release 11 from rigA between calls: a table retained across calls would
  // still name rigA; the live winner is now rigB.
  w.rigs[0].cargoIds = [12];
  jobs.update(w);
  assert.equal(recs[0].collectedByRig, 'rigB');
  // Same-id respawn with a fresh entity object: rig keys are ids, the entity
  // is fetched live, so rigB still wins and records the new position.
  replaceEntity(state, 11, () => cargoEntity(state, { id: 11, token: 'T1', x: 50, z: 50 }));
  jobs.update(w);
  assert.equal(recs[0].collectedByRig, 'rigB');
  assert.deepEqual(recs[0].lastSecuredPos, { x: 50, z: 50, rigId: 'rigB', time: 100, speed: 0 });
  // Wrong-token respawn is not the original: secured pos clears, collector kept.
  replaceEntity(state, 11, () => cargoEntity(state, { id: 11, token: 'TX' }));
  jobs.update(w);
  assert.equal(recs[0].lastSecuredPos, null);
  assert.equal(recs[0].collectedByRig, 'rigB');
});

test('update: held travel accumulates the exact step and paid records stay untouched', () => {
  const state = fakeState();
  const physics = fakePhysics(state, { secured: () => true });
  const { jobs } = harness(state, physics);
  const e = cargoEntity(state, { id: 21, token: 'T1' });
  const rec = record(21, 'T1');
  const paidRec = record(21, 'T1', { paid: true, travelled: 77, collectedByRig: 'rigB' });
  const w = workshop({ jobs: { needle: jobWith([rec, paidRec]) } });
  w.rigs[0].cargoIds = [21];
  jobs.update(w);
  assert.equal(rec.travelled, 0);
  e.pos = { x: 3, z: 0 }; state.simTime = 100.05;
  jobs.update(w);
  // Step 3 is within the plausible bound max(6, ...) -> travelled += 3 exactly.
  assert.equal(rec.travelled, 3);
  assert.equal(rec.collectedByRig, 'rigA');
  assert.equal(rec.modified, false);
  assert.equal(paidRec.travelled, 77);
  assert.equal(paidRec.collectedByRig, 'rigB');
});

test('recordLoss: settled jobs are not scanned, first unpaid record per open job wins, every open job is considered', () => {
  const state = fakeState();
  const physics = fakePhysics(state);
  const { jobs, feedbacks } = harness(state, physics);
  const dead = cargoEntity(state, { id: 50, token: 'T1' }); dead.alive = false; dead.hull = 0;
  function countedRecord(id, token, counter, over = {}) {
    const r = record(id, token, over); let paid = !!over.paid, lost = !!over.lost;
    Object.defineProperties(r, {
      id: { enumerable: true, get() { counter.idReads++; return id; } },
      paid: { enumerable: true, get() { return paid; }, set(v) { paid = v; } },
      lost: { enumerable: true, get() { return lost; }, set(v) { lost = v; } } });
    return r;
  }
  const settledCounter = { idReads: 0 };
  const settledRec = countedRecord(50, 'T1', settledCounter);
  const cA = { idReads: 0 };
  const paidRec = countedRecord(50, 'T1', cA, { paid: true });
  const firstRec = countedRecord(50, 'T1', cA);
  const dupRec = countedRecord(50, 'T1', cA);
  const otherRec = countedRecord(50, 'T1', { idReads: 0 });
  const w = workshop({ jobs: {
    done: jobWith([settledRec], { id: 'needle', settled: true }),
    open1: jobWith([paidRec, firstRec, dupRec], { id: 'needle' }),
    open2: jobWith([otherRec], { id: 'needle' }) } });
  // jobWith read each id once building cargoIds; count only recordLoss itself.
  settledCounter.idReads = 0; cA.idReads = 0;
  jobs.recordLoss(w, { id: 50 });
  assert.equal(settledCounter.idReads, 0); // settled scan skipped entirely
  assert.equal(settledRec.lost, false);
  assert.equal(firstRec.lost, true);
  assert.equal(dupRec.lost, false); // first-match only, duplicate untouched
  assert.equal(paidRec.lost, false);
  assert.equal(otherRec.lost, true); // second open job with same id also processed
  assert.equal(feedbacks.filter(([k]) => k === 'warning').length, 2);
});

test('recordLoss: a living original is not marked lost', () => {
  const state = fakeState();
  const physics = fakePhysics(state);
  const { jobs, feedbacks } = harness(state, physics);
  cargoEntity(state, { id: 51, token: 'T1' });
  const rec = record(51, 'T1');
  const w = workshop({ jobs: { needle: jobWith([rec]) } });
  jobs.recordLoss(w, { id: 51 });
  assert.equal(rec.lost, false);
  assert.equal(feedbacks.length, 0);
});

function acceptScenario(rows) {
  const state = fakeState();
  const counter = { passes: 0, yields: 0 };
  for (const r of rows) { state.entities.set(r.id, r); state.entityList.push(r); }
  state.entityList = countedList(state.entityList, counter);
  const physics = fakePhysics(state);
  const { jobs } = harness(state, physics);
  const w = workshop();
  const res = jobs.accept(w, 'needle');
  return { res, counter, state, w };
}

test('accept: one enumeration serves the limit count and both clear patches, pockets hand-derived', () => {
  const big = { id: 801, type: 'asteroid', alive: true, collides: true, pos: { x: 670, z: -240 }, radius: 30, data: {} };
  const a = acceptScenario([big]);
  assert.equal(a.res.ok, true, a.res.reason);
  assert.deepEqual(a.res.job.pickup, { x: 1030, z: -240 }); // ring-180 all blocked at range 185, ring-360 step 0 clear
  assert.deepEqual(a.res.job.destination, { x: 300, z: 480 });
  assert.equal(a.counter.passes, 1); // was 3 full enumerations: bodies + 2 collider filters
  assert.equal(a.counter.yields, 1);
});

test('accept: collides-undefined and inert rows follow the exact predicate, shuffled roster keeps pockets', () => {
  const undef = { id: 802, type: 'rock', alive: true, collides: undefined, pos: { x: 670, z: -240 }, radius: 5, data: {} };
  const u = acceptScenario([undef]);
  assert.equal(u.res.ok, true, u.res.reason);
  assert.deepEqual(u.res.job.pickup, { x: 850, z: -240 });
  assert.deepEqual(u.res.job.destination, { x: 300, z: 480 });

  const inert = [
    { id: 803, type: 'asteroid', alive: true, collides: false, pos: { x: 670, z: -240 }, radius: 50, data: {} },
    { id: 804, type: 'projectile', alive: true, collides: true, pos: { x: 670, z: -240 }, radius: 50, data: {} },
    { id: 805, type: 'asteroid', alive: false, collides: true, pos: { x: 670, z: -240 }, radius: 50, data: {} }];
  const i = acceptScenario(inert);
  assert.equal(i.res.ok, true, i.res.reason);
  assert.deepEqual(i.res.job.pickup, { x: 670, z: -240 }); // none of the three may block
  assert.deepEqual(i.res.job.destination, { x: 300, z: 480 });
  assert.equal(i.counter.passes, 1);
  assert.equal(i.counter.yields, 3);

  const rows = [
    { id: 811, type: 'asteroid', alive: true, collides: true, pos: { x: 670, z: -240 }, radius: 30, data: {} },
    { id: 812, type: 'rock', alive: true, collides: true, pos: { x: 5000, z: 5000 }, radius: 5, data: {} },
    { id: 813, type: 'rock', alive: true, collides: true, pos: { x: -5000, z: 0 }, radius: 5, data: {} }];
  const ordered = acceptScenario(rows);
  const reversed = acceptScenario([...rows].reverse());
  assert.deepEqual(reversed.res.job.pickup, ordered.res.job.pickup);
  assert.deepEqual(reversed.res.job.destination, ordered.res.job.destination);
});

test('accept: dead workshop rows still count toward the body limit and nothing spawns', () => {
  const rows = Array.from({ length: 17 }, (_, n) => ({
    id: 820 + n, type: 'payload', alive: false, collides: true, pos: { x: 5000 + n, z: 5000 }, radius: 5,
    data: { rigWorkshopOwner: OWNER, rigWorkshopJob: 'needle' } }));
  const { res, counter, state } = acceptScenario(rows);
  // 17 + 5 + def.count(3) = 25 > maxBodies(24); dead rows count, as before.
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'Workshop body limit reached.');
  assert.equal(counter.passes, 1);
  assert.equal(counter.yields, 17);
  assert.equal(state.entities.size, 17); // limit returned before any spawn
});

function deliveryFixture({ onRelease = null, recordsOver = null } = {}) {
  const state = fakeState();
  cargoEntity(state, { id: 77, jobId: 'receiver', token: 'R', x: 1065, z: 1000 });
  const player = { id: 999, type: 'ship', alive: true, pos: { x: 970, z: 1000 }, vel: { x: 0, z: 0 }, angVel: 0, radius: 8, hull: 100, hullMax: 100, data: {} };
  state.entities.set(999, player); state.entityList.push(player);
  cargoEntity(state, { id: 11, token: 'T1', x: 990, z: 1000 });
  cargoEntity(state, { id: 12, token: 'T2', x: 1000, z: 1010 });
  cargoEntity(state, { id: 13, token: 'T3', x: 1010, z: 990 });
  const recs = [record(11, 'T1', { collectedByRig: 'rigA', travelled: 200 }),
    record(12, 'T2', { collectedByRig: 'rigA', travelled: 200 }),
    record(13, 'T3', { collectedByRig: 'rigB', travelled: 200 })];
  if (recordsOver) recordsOver(recs);
  const counter = { yields: 0 };
  const w = workshop({ jobs: { needle: jobWith(recs) }, activeJobId: 'needle' });
  state.rigWorkshop = w;
  w.rigs[0].cargoIds = countedIds([11, 12], counter);
  w.rigs[1].cargoIds = countedIds([11, 13], counter);
  const securedKeys = new Set(['rigA:11', 'rigB:11', 'rigA:12', 'rigB:13']);
  const physics = fakePhysics(state, { secured: (ww, r, c) => securedKeys.has(`${r}:${c}`), onRelease });
  const h = harness(state, physics);
  return { state, w, recs, counter, physics, ...h };
}

test('deliver: tied rigs both release, payout and notifications unchanged, eight candidate visits', () => {
  const f = deliveryFixture();
  const res = f.jobs.deliver(f.w, 'needle');
  assert.equal(res.ok, true, res.reason);
  assert.equal(f.counter.yields, 8); // update build 4 + release build 4; old total 17 (see header)
  assert.deepEqual(f.physics.releases, [['rigA', 11], ['rigB', 11], ['rigA', 12], ['rigB', 13]]);
  assert.equal(res.amount, 540); // 3 x 180 at full integrity
  assert.deepEqual(f.recs.map(r => r.paid), [true, true, true]);
  assert.deepEqual(f.w.jobs.needle.delivered, [11, 12, 13]);
  assert.equal(f.w.receipts.length, 1);
  assert.equal(f.w.receipts[0].amount, 540);
  assert.equal(f.w.receipts[0].id, 'owner1:needle:receipt:3');
  assert.deepEqual(f.events.map(([n]) => n), ['economy:grantCredits', 'rigWorkshop:delivered', 'ui:setCourse']);
  assert.equal(f.feedbacks[0][0], 'delivery');
  assert.equal(f.state.entities.get(11).ownerId, 77);
  assert.equal(f.state.entities.get(11).data.rigWorkshopCargo.delivered, true);
  assert.equal(f.state.entities.get(11).data.playerOwned, false);
  assert.equal(f.jobs.deliver(f.w, 'needle').ok, false); // settled receipt cannot pay twice
});

test('deliver: a record replaced during release still fails validation and pays nothing', () => {
  let replaced = false;
  const f = deliveryFixture({ onRelease: (w) => {
    if (!replaced) { replaced = true; const j = w.jobs.needle; j.cargo[0] = { ...j.cargo[0] }; }
  } });
  const res = f.jobs.deliver(f.w, 'needle');
  assert.equal(res.ok, false);
  assert.match(res.reason, /handover changed/);
  assert.equal(f.w.jobs.needle.paid, 0);
  assert.equal(f.w.jobs.needle.cargo.every(r => !r.paid), true);
  assert.equal(f.events.filter(([n]) => n === 'economy:grantCredits').length, 0);
  assert.deepEqual(f.physics.releases, [['rigA', 11], ['rigB', 11], ['rigA', 12], ['rigB', 13]]);
});

test('deliver: duplicate records for one id pay only the first-match original', () => {
  const f = deliveryFixture({ recordsOver: (recs) => { recs[1] = record(11, 'T_OTHER', { collectedByRig: 'rigA', travelled: 200 }); } });
  const res = f.jobs.deliver(f.w, 'needle');
  assert.equal(res.ok, true, res.reason);
  assert.equal(f.recs[0].paid, true);
  assert.equal(f.recs[1].paid, false);
  assert.equal(f.recs[2].paid, true);
  assert.equal(res.amount, 360);
  assert.deepEqual(f.w.jobs.needle.delivered, [11, 13]);
});

test('deliver: rejected quote releases nothing and records the reason', () => {
  const f = deliveryFixture({ recordsOver: (recs) => { for (const r of recs) { r.travelled = 0; r.collectedByRig = null; } } });
  f.physics.isCargoSecured = () => false;
  const res = f.jobs.deliver(f.w, 'needle');
  assert.equal(res.ok, false);
  assert.equal(f.physics.releases.length, 0);
  assert.equal(f.w.jobs.needle.lastReject, 'A rig must carry it out of the field.');
  assert.equal(f.recs.every(r => !r.paid), true);
});
