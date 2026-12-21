// R292 pins for the Charon supply filter replacement in charonSalvageSupply.js:
// worldRecordId uniqueness via the indexed byWorldRecordIdCount/worldRecordCandidates
// fast path (exact entityList filter fallback otherwise) and the pod-id memo keyed
// on payload/pickup/shipLike lane versions. Every pin drives the real producers
// (reconcileCharonSupply, stepCharonSupply, charonSupplyPickupReceipt,
// ownsFiniteCharonSupplyManifest) on the production save fixture and requires
// identical observable outcomes with the index ready and forced unready.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  charonSupplyFacts,
  charonSupplyPickupReceipt,
  ownsFiniteCharonSupplyManifest,
  reconcileCharonSupply,
  stepCharonSupply,
} from '../src/world/charonSalvageSupply.js';
import { entityIndexLaneVersion } from '../src/world/livingWorldViews.js';
import { charonSupplySaveFixture } from './fixtures/charon-salvage-supply-save.mjs';

const POD_LANES = ['payloads', 'pickups', 'shipLike'];
const finiteManifest = (e, n) => ({
  finiteSource: 'charon_colony_supply',
  manifestId: `charon_colony_supply:${e.data.worldRecordId}`,
  freighterKey: e.data.worldRecordId,
  lotId: 'charon_colony_air_pod',
  totalQty: n,
  totalValue: 0,
  lines: n ? [{ commodityId: 'cmdty_consumer_goods', qty: n }] : [],
});
const haulerOf = f => f.state.entityList.find(
  e => e.alive && e.data?.activityActorSlotId === 'charon_colony_hauler');
function readyUp(f) {
  for (let i = 0; i < 30 && f.state.entityIndex?.ready !== true; i++) f.runtime.step(1 / 60);
  assert.equal(f.state.entityIndex?.ready, true, 'production entity index ready');
}
function setReady(f, on) { f.state.entityIndex.ready = on; }
function countListFilters(f, fn) {
  const list = f.state.entityList, orig = list.filter;
  let scans = 0;
  list.filter = function (...args) { scans++; return orig.apply(this, args); };
  try { fn(); } finally { delete list.filter; }
  return scans;
}

test('R292 ownsFinite uniqueness identical index-ready vs fallback, zero scans ready, incl duplicate and recycled carrier', () => {
  const outcomes = [];
  for (const readyMode of [true, false]) {
    const f = charonSupplySaveFixture();
    try {
      readyUp(f);
      const h = haulerOf(f);
      assert.ok(h, 'original hauler admitted');
      h.data.cargoManifest = finiteManifest(h, 0);
      setReady(f, readyMode);
      const seen = [];
      const scans = countListFilters(f, () => seen.push(ownsFiniteCharonSupplyManifest(f.state, h, true)));
      seen.push(`scans:${scans}`);
      const dup = f.runtime.spawn({ type: 'ship', data: structuredClone(h.data) });
      seen.push(ownsFiniteCharonSupplyManifest(f.state, h, true));
      seen.push(ownsFiniteCharonSupplyManifest(f.state, dup, true));
      // Recycled id with a stale index: hand-remove the duplicate from canon
      // (list+map) without touching index counts; the holder must be unique again.
      f.state.entities.delete(dup.id);
      f.state.entityList.splice(f.state.entityList.indexOf(dup), 1);
      seen.push(ownsFiniteCharonSupplyManifest(f.state, h, true));
      outcomes.push(seen);
    } finally { f.close(); }
  }
  assert.deepEqual(outcomes[0], [true, 'scans:0', false, false, true]);
  assert.deepEqual(outcomes[1], [true, 'scans:1', false, false, true]);
});

test('R292 reconcile dead-carrier accounting identical index-ready vs fallback; duplicate holder suppresses', () => {
  const outcomes = [];
  for (const readyMode of [true, false]) for (const duplicate of [false, true]) {
    const f = charonSupplySaveFixture();
    try {
      readyUp(f);
      const b = f.state.traffic.charonSalvageSupply, h = haulerOf(f);
      assert.equal(charonSupplyFacts(f.state).haulerId, h.id, 'bound original hauler life');
      f.source().alive = false;
      b.pods[0].loose = 0;
      b.pods[0].aboard = 6;
      b.phase = 'collect';
      h.hull = 0;
      if (duplicate) f.runtime.spawn({ type: 'ship', data: structuredClone(h.data) });
      setReady(f, readyMode);
      reconcileCharonSupply(f.owner);
      const facts = charonSupplyFacts(f.state);
      outcomes.push([readyMode, duplicate, facts.aboard, facts.lost, b.phase]);
    } finally { f.close(); }
  }
  assert.deepEqual(outcomes, [
    [true, false, 0, 6, 'lost'],
    [true, true, 6, 0, 'collect'],
    [false, false, 0, 6, 'lost'],
    [false, true, 6, 0, 'collect'],
  ]);
});

function stepScenario(readyMode) {
  const f = charonSupplySaveFixture();
  try {
    readyUp(f);
    const b = f.state.traffic.charonSalvageSupply, h = haulerOf(f), p = f.source();
    const rec = f.state.traffic.freighters.find(x => x.id === h.id);
    f.owner.helpers.npcJobs.release(h.data.jobId);
    h.data.itinerary = { kind: 'charon_colony_supply', sourceId: 'charon_colony_air_pod' };
    b.haulerReady = b.salvorReady = true;
    b.phase = 'collect';
    f.owner._setTrafficManifest(h, rec, finiteManifest(h, 0));
    // Open-water staging far from the colony collider: steer aim is then the
    // unconstrained approach bearing, and rot points exactly away from the pod.
    p.pos = { x: p.pos.x + 3000, z: p.pos.z + 3000 };
    h.pos = { x: p.pos.x + 500, z: p.pos.z };
    h.vel = { x: 0, z: 0 };
    h.rot = Math.atan2(p.pos.z - h.pos.z, p.pos.x - h.pos.x) + Math.PI;
    setReady(f, readyMode);
    const steer = () => {
      assert.equal(stepCharonSupply(f.owner, h, rec), true);
      return h.data.intent?.aimAngle !== h.rot;
    };
    const flags = [steer()];
    // Late-spawned duplicate pod with the same supply id: pod() must stop
    // resolving uniquely, so the hauler holds instead of steering.
    const laneBefore = entityIndexLaneVersion(f.state, POD_LANES);
    const dup = f.runtime.spawn({
      type: 'payload',
      pos: { x: p.pos.x + 10, z: p.pos.z },
      data: structuredClone(p.data),
    });
    const laneAfter = entityIndexLaneVersion(f.state, POD_LANES);
    assert.equal(stepCharonSupply(f.owner, h, rec), true);
    flags.push(h.data.intent?.charonSupplyOwned === true && h.data.intent.moveX === 0
      && h.data.intent.brake === true && h.data.intent.aimAngle === h.rot);
    dup.alive = false;
    flags.push(steer());
    return { flags, laneDelta: readyMode ? laneAfter - laneBefore : null };
  } finally { f.close(); }
}

test('R292 step collect steering identical index-ready vs fallback; pod memo invalidates on lane bump / late spawn', () => {
  const ready = stepScenario(true), fallback = stepScenario(false);
  assert.deepEqual(ready.flags, [true, true, true]);
  assert.deepEqual(fallback.flags, ready.flags);
  assert.ok(ready.laneDelta > 0, `payloads/pickups/shipLike lane version bumped on duplicate spawn (${ready.laneDelta})`);
});

function receiptScenario(readyMode) {
  const f = charonSupplySaveFixture();
  try {
    readyUp(f);
    const p = f.source();
    setReady(f, readyMode);
    const receipt = (amount, acceptedAmount) => ({
      pickupId: p.id, collectorId: f.state.playerId, amount, acceptedAmount,
      richLotSource: p.data.richLotSource,
    });
    const seen = [];
    seen.push(charonSupplyPickupReceipt(f.owner, receipt(6, 2)));
    p.data.amount = 4; // mirror the remainder writePickupRemainder lands on a real partial scoop
    seen.push(charonSupplyFacts(f.state).player, charonSupplyFacts(f.state).loose);
    const dup = f.runtime.spawn({
      type: 'payload',
      pos: { x: p.pos.x + 10, z: p.pos.z },
      data: structuredClone(p.data),
    });
    seen.push(charonSupplyPickupReceipt(f.owner, receipt(4, 2)));
    seen.push(charonSupplyFacts(f.state).player, charonSupplyFacts(f.state).loose);
    dup.alive = false;
    seen.push(charonSupplyPickupReceipt(f.owner, receipt(4, 2)));
    seen.push(charonSupplyFacts(f.state).player, charonSupplyFacts(f.state).loose);
    return seen;
  } finally { f.close(); }
}

test('R292 pickup receipt pod uniqueness identical index-ready vs fallback, incl late-spawn duplicate', () => {
  const ready = receiptScenario(true), fallback = receiptScenario(false);
  assert.deepEqual(ready, [true, 2, 4, false, 2, 4, true, 4, 2]);
  assert.deepEqual(fallback, ready);
});
