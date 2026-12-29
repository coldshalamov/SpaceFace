import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { missions } from '../src/systems/missions.js';
import { world as worldSystem } from '../src/systems/world.js';
import { RESIDENCY_TIER } from '../src/data/sectorCoordinates.js';
import { upsertRecord } from '../src/world/worldRecords.js';

const SECTOR = 'sector_helios_prime';
const STATION = 'station_helios';

function boot() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.meta.seed = 4242;
  state.settings.gameplay.tutorialHints = false;
  const bus = createBus();
  const helpers = { hash32, mulberry32 };
  const world = Object.create(worldSystem);
  const missionSystem = Object.create(missions);
  const registry = { get: (name) => name === 'world' ? world : null };
  const ctx = { state, bus, helpers, registry };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 4, mass: 12,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  world.init(ctx);
  missionSystem.init(ctx);
  world.enterSector(SECTOR);
  return { state, bus, helpers, world, missionSystem };
}

function accept(h, type = 'bounty_hunt', params = {}) {
  const offer = {
    id: `offer_retirement_${h.state.missions.nextId}`,
    type, stationId: STATION, factionId: 'faction_mts',
    destStationId: STATION, destSectorId: SECTOR,
    title: 'Clear the recovery lane', summary: 'Help the station crew.',
    reward_cr: 900, collateral_cr: 0, riskTier: 1, distance: 1000,
    duration_s: 600, params: { targetStrength: 1, ...params },
    source: 'careerContract',
  };
  h.state.missions.boards[STATION] = { refreshEpoch: 0, slots: [offer] };
  h.bus.emit('ui:acceptMission', { missionId: offer.id });
  const m = h.state.missions.active.find((row) => row.sourceOfferId === offer.id);
  assert.ok(m, 'the board contract was accepted');
  assert.ok(m.targetEntityIds.length, 'the accepted contract spawned its targets');
  return m;
}

function captureOnExit(h, m) {
  const targets = m.targetEntityIds.map((id) => h.state.entities.get(id));
  h.world._setSectorTier(SECTOR, RESIDENCY_TIER.RECORD_ONLY);
  h.state.world.currentSectorId = 'sector_ceres_belt';
  for (const target of targets) {
    assert.ok(h.state.world.records.byId[target.data.worldRecordId], 'sector demotion recorded the target');
  }
  return targets;
}

function reenter(h) {
  h.world.enterSector(SECTOR);
  return h.state.entityList.filter((e) => e && e.alive);
}

for (const settlement of ['abandon', 'expire', 'fail', 'complete']) {
  test(`${settlement} retires a recorded bounty target before sector re-entry`, () => {
    const h = boot();
    const m = accept(h);
    const [target] = captureOnExit(h, m);
    if (settlement === 'abandon') h.bus.emit('ui:abandonMission', { missionId: m.id });
    else if (settlement === 'expire') h.missionSystem._expireMission(m, 0);
    else if (settlement === 'fail') h.missionSystem._failMission(m, 0, 'target_lost');
    else h.missionSystem._completeMission(m, 0);
    const live = reenter(h);
    assert.equal(live.filter((e) => e.data?.missionTag === m.id).length, 0,
      'the settled contract must not respawn an orphan target');
    assert.equal(live.filter((e) => e.data?.worldRecordId === target.data.worldRecordId).length, 0,
      'the swept target stays gone');
    assert.equal(h.state.world.records.byId[target.data.worldRecordId].alive, false);
  });
}

test('abandon retires a record-only target when its runtime target list is absent', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  h.helpers.removeEntity(target.id, { immediate: true, reason: 'sector_residency' });
  m.targetEntityIds = [];
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.equal(reenter(h).filter((e) => e.data?.missionTag === m.id).length, 0,
    'an offscreen record must retire even without a live target id');
});

test('settlement preserves a recorded target still claimed by another active contract', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const other = { ...m, id: 'second_active_contract', targetEntityIds: [target.id], params: {} };
  h.state.missions.active.push(other);
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.equal(target.alive, true, 'the other contract keeps its target');
  assert.equal(h.state.world.records.byId[target.data.worldRecordId].alive, true,
    'the other contract keeps the durable target too');
  assert.equal(reenter(h).filter((e) => e.data?.worldRecordId === target.data.worldRecordId).length, 1);
});

test('a failed escort wing survives two residency cycles as an unpinned ordinary ship', () => {
  const h = boot();
  const m = accept(h, 'escort', { convoySize: 2, ambushSize: 0 });
  const targets = captureOnExit(h, m);
  const wing = targets.find((e) => e.data.escortee === true);
  assert.ok(wing, 'the convoy has a surviving wing hauler');
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.equal(wing.alive, true);
  assert.equal(wing.data.missionTag, null);
  let rec = h.state.world.records.byId[wing.data.worldRecordId];
  assert.equal(rec.alive, true);
  assert.equal(rec.missionTag, null, 'the survivor record must lose the settled contract');
  assert.equal(rec.kind, 'npc');
  assert.equal(wing.data.missionPinned, false);
  assert.equal(wing.flags.missionPinned, false);
  h.world._setSectorTier(SECTOR, RESIDENCY_TIER.RECORD_ONLY);
  let restored = reenter(h).find((e) => e.data?.worldRecordId === rec.recordId);
  assert.ok(restored, 'the surviving hauler returns as lane life');
  assert.equal(restored.data.missionTag ?? null, null);
  assert.equal(restored.data.missionPinned === true || restored.flags?.missionPinned === true, false);
  h.world._setSectorTier(SECTOR, RESIDENCY_TIER.RECORD_ONLY);
  rec = h.state.world.records.byId[rec.recordId];
  restored = reenter(h).find((e) => e.data?.worldRecordId === rec.recordId);
  assert.ok(restored, 'the released hauler survives a second capture');
  assert.equal(restored.data.missionTag ?? null, null);
});

test('a fleeing bounty target keeps its life and loses its durable contract claim', () => {
  const h = boot();
  const m = accept(h);
  const target = h.state.entities.get(m.targetEntityIds[0]);
  target.data.ai.fsm = 'flee';
  captureOnExit(h, m);
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  const rec = h.state.world.records.byId[target.data.worldRecordId];
  assert.equal(target.alive, true);
  assert.equal(rec.alive, true, 'the handed-off target must not be retired as destroyed');
  assert.equal(rec.missionTag, null, 'the fleeing actor loses its durable contract claim');
  assert.equal(rec.kind, 'npc');
  assert.equal(target.flags.missionPinned, false);
  h.world._setSectorTier(SECTOR, RESIDENCY_TIER.RECORD_ONLY);
  const restored = reenter(h).find((e) => e.data?.worldRecordId === rec.recordId);
  assert.ok(restored);
  assert.equal(restored.data.missionTag ?? null, null);
  assert.equal(restored.data.missionPinned === true || restored.flags?.missionPinned === true, false);
});

test('an explicit released-actor upsert clears both spellings of a prior contract claim', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const prior = h.state.world.records.byId[target.data.worldRecordId];
  const rec = upsertRecord(h.state.world.records, {
    ...prior, kind: 'npc', missionId: null, missionTag: null,
  });
  assert.equal(rec.missionId, null, 'explicit release clears the latched mission id');
  assert.equal(rec.missionTag, null, 'explicit release clears the legacy mission tag');
  assert.equal(rec.alive, true);
});

test('record-only cleanup also works without an initialized world system', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  h.helpers.removeEntity(target.id, { immediate: true, reason: 'sector_residency' });
  m.targetEntityIds = [];
  h.missionSystem.registry = null;
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  const rec = h.state.world.records.byId[target.data.worldRecordId];
  assert.equal(rec.alive, false);
  assert.equal(rec.outcome, 'destroyed');
});

// M3: two jobs referencing one actor, with an unrelated civilian on a recycled entity id.
// Far means the target body is gone and only its durable record sleeps (eviction), not the
// mission-pinned body the demotion leaves resident above.

function spawnCivilian(h) {
  return h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x: 5000, z: 5000 },
    hull: 80, hullMax: 80, radius: 4, mass: 10,
    homeSectorId: 'sector_ceres_belt',
  });
}

function evictFarBody(h, target) {
  h.helpers.removeEntity(target.id, { immediate: true, reason: 'sector_residency' });
}

test('M3-A: abandoning job A with its far-evicted target preserves job B and the civilian on the recycled id', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  const other = { ...m, id: 'second_active_contract', targetEntityIds: [target.id], params: {} };
  h.state.missions.active.push(other);
  evictFarBody(h, target);
  const civilian = spawnCivilian(h);
  assert.equal(civilian.id, target.id, 'setup: the civilian occupies the recycled entity id');
  assert.notEqual(civilian.occupantGeneration, target.occupantGeneration,
    'setup: the recycled id is a new occupant, not the target');
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.ok(h.state.missions.active.some((x) => x.id === other.id), 'M3-A: job B stays active');
  assert.equal(civilian.alive, true, 'M3-A: the recycled civilian survives job A settlement');
  assert.equal(h.state.entities.get(civilian.id), civilian,
    'M3-A: the recycled id still maps to the civilian, not a swept body');
  assert.equal(civilian.data?.missionTag ?? null, null, 'M3-A: civilian carries no mission tag');
  assert.equal(civilian.data?.missionId ?? null, null, 'M3-A: civilian carries no mission id');
  const rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-A: job B record must not be destroyed by job A abandonment');
  assert.equal(rec.outcome, 'active', 'M3-A: no destroyed outcome while job B still claims the actor');
  assert.equal(String(rec.missionTag || rec.missionId), String(m.id),
    'M3-A: the durable mission pin survives for the remaining claim');
  const live = reenter(h);
  assert.equal(live.filter((e) => e.data?.worldRecordId === recId).length, 1,
    'M3-A: the shared target rematerializes exactly once for job B on return');
  assert.equal(civilian.alive, true, 'M3-A: civilian still lives after sector re-entry');
  assert.equal(h.state.entities.get(civilian.id), civilian, 'M3-A: civilian still owns the recycled id');
  assert.equal(civilian.data?.missionTag ?? null, null, 'M3-A: civilian was not adopted on re-entry');
  assert.equal(h.state.missions.active.some((x) => (x.targetEntityIds || []).includes(civilian.id)), false,
    'M3-A: no remaining job targets the civilian');
  h.bus.emit('ui:abandonMission', { missionId: other.id });
  assert.equal(live.find(e => e.data?.worldRecordId === recId).alive, false, 'last claimant retires the original');
  assert.equal(h.state.world.records.byId[recId].alive, false);
  assert.equal(civilian.alive, true, 'numeric id reuse must not grant custody to either job');
});

test('M3-A: a job holding only the durable record reference survives job A far abandonment and the recycled civilian', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  const other = { ...m, id: 'second_active_contract', targetEntityIds: [], params: { targetRecordId: recId } };
  h.state.missions.active.push(other);
  evictFarBody(h, target);
  const civilian = spawnCivilian(h);
  assert.equal(civilian.id, target.id, 'setup: the civilian occupies the recycled entity id');
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.ok(h.state.missions.active.some((x) => x.id === other.id), 'M3-A(params): job B stays active');
  assert.equal(civilian.alive, true,
    'M3-A(params): the recycled civilian must not be swept by the departed job numeric id');
  const rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-A(params): the durably referenced record must survive job A');
  assert.equal(rec.outcome, 'active', 'M3-A(params): no destroyed outcome while job B references the record');
  const live = reenter(h);
  assert.equal(live.filter((e) => e.data?.worldRecordId === recId).length, 1,
    'M3-A(params): the shared target rematerializes exactly once on return');
  assert.equal(civilian.alive, true, 'M3-A(params): civilian still lives after sector re-entry');
  assert.equal(civilian.data?.missionTag ?? null, null, 'M3-A(params): civilian was not adopted on re-entry');
  const returned = live.find(e => e.data?.worldRecordId === recId);
  h.bus.emit('ui:abandonMission', { missionId: other.id });
  assert.equal(returned.alive, false, 'the final record-only claimant sweeps the rematerialized actor');
  assert.equal(h.state.world.records.byId[recId].alive, false, 'the original pin retires on final settlement');
  assert.equal(civilian.alive, true, 'the recycled civilian still belongs to neither contract');
});

test('M3-B: completing job B after return then abandoning job A retires the shared actor exactly once', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  const other = { ...m, id: 'second_active_contract', targetEntityIds: [target.id], params: {} };
  h.state.missions.active.push(other);
  const promoted = reenter(h);
  assert.equal(promoted.filter((e) => e.data?.worldRecordId === recId).length, 1,
    'setup: the shared target is promoted exactly once on return');
  const otherIndex = h.state.missions.active.findIndex((x) => x.id === other.id);
  h.missionSystem._completeMission(other, otherIndex);
  assert.equal(h.state.missions.active.some((x) => x.id === other.id), false, 'M3-B: job B settled');
  assert.ok(h.state.missions.active.some((x) => x.id === m.id), 'M3-B: job A still active after B completes');
  let rec = h.state.world.records.byId[recId];
  assert.equal(target.alive, true, 'M3-B: the shared actor survives B completion while A still claims it');
  assert.equal(rec.alive, true, 'M3-B: the shared record survives B completion while A still claims it');
  assert.equal(rec.outcome, 'active', 'M3-B: no destroyed outcome yet, job A still owns the claim');
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, false, 'M3-B: the last surviving claim retiring destroys the record');
  assert.equal(rec.outcome, 'destroyed', 'M3-B: the retired record outcome is destroyed');
  const settled = { alive: rec.alive, outcome: rec.outcome, missionId: rec.missionId, missionTag: rec.missionTag, kind: rec.kind };
  assert.equal(h.state.missions.active.length, 0, 'M3-B: no job remains active');
  const live = reenter(h);
  assert.equal(live.filter((e) => e.data?.worldRecordId === recId).length, 0,
    'M3-B: job A abandonment does not resurrect the retired actor');
  rec = h.state.world.records.byId[recId];
  assert.deepEqual(
    { alive: rec.alive, outcome: rec.outcome, missionId: rec.missionId, missionTag: rec.missionTag, kind: rec.kind },
    settled,
    'M3-B: the completion outcome is written exactly once and never re-targeted',
  );
  assert.equal(h.state.missions.active.some((x) => (x.targetEntityIds || []).includes(target.id)), false,
    'M3-B: no settled job re-targets the retired actor id');
});

test('M3-C: record-only eviction sleep is never inferred as a kill', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  evictFarBody(h, target);
  h.bus.flush?.();
  let rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-C: eviction alone leaves the sleeping record alive');
  assert.equal(rec.outcome, 'active', 'M3-C: eviction alone never writes a destroyed outcome');
  const live = reenter(h);
  const rows = live.filter((e) => e.data?.worldRecordId === recId);
  assert.equal(rows.length, 1, 'M3-C: the evicted target rematerializes exactly once on return');
  assert.equal(rows[0].data?.missionTag, m.id, 'M3-C: the rematerialized target re-adopts its job');
  rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-C: promotion keeps the record alive');
  assert.equal(rec.outcome, 'active', 'M3-C: promotion writes no destroyed outcome');
});

test('M3-C: a fleeing target shared with job B is neither released nor destroyed when job A abandons', () => {
  const h = boot();
  const m = accept(h);
  const target = h.state.entities.get(m.targetEntityIds[0]);
  target.data.ai.fsm = 'flee';
  captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  const other = { ...m, id: 'second_active_contract', targetEntityIds: [target.id], params: {} };
  h.state.missions.active.push(other);
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.ok(h.state.missions.active.some((x) => x.id === other.id), 'M3-C(flee): job B stays active');
  assert.equal(target.alive, true, 'M3-C(flee): the fleeing shared target keeps its life');
  assert.equal(target.data.missionTag, m.id, 'M3-C(flee): the fleeing target is not released while B claims it');
  const rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-C(flee): the fleeing shared record is not destroyed');
  assert.equal(rec.outcome, 'active', 'M3-C(flee): no destroyed outcome is inferred from flight');
  assert.equal(String(rec.missionTag || rec.missionId), String(m.id),
    'M3-C(flee): the durable mission pin survives for job B');
});

test('M3-D: abandoning a far campaign 47-A spine job is refused without touching its target', () => {
  const h = boot();
  const m = accept(h);
  const [target] = captureOnExit(h, m);
  const recId = target.data.worldRecordId;
  // Story-spine contracts (storyTag campaign47a:*) refuse abandonment in abandonMission.
  m.storyTag = 'campaign47a:b0:recovery';
  assert.equal(h.missionSystem.abandonMission(m.id), false, 'M3-D: spine abandonment is refused');
  h.bus.emit('ui:abandonMission', { missionId: m.id });
  assert.ok(h.state.missions.active.some((x) => x.id === m.id), 'M3-D: the spine job stays on the log');
  assert.equal(target.alive, true, 'M3-D: the far target body is untouched by the refused abandon');
  const rec = h.state.world.records.byId[recId];
  assert.equal(rec.alive, true, 'M3-D: the spine record stays alive');
  assert.equal(rec.outcome, 'active', 'M3-D: no destroyed outcome from the refused abandon');
  assert.equal(String(rec.missionTag || rec.missionId), String(m.id), 'M3-D: the mission pin is intact');
  const live = reenter(h);
  assert.equal(live.filter((e) => e.data?.worldRecordId === recId).length, 1,
    'M3-D: the spine target still rematerializes exactly once on return');
});
