import assert from 'node:assert/strict';
import test from 'node:test';
import { traffic } from '../src/systems/traffic.js';

const SECTOR = 'sector_hook_test';
const STATION_ID = 'station_hook_test';

function ship(id, key, role, data = {}) {
  return { id, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { worldRecordId: key, trafficRole: role, ...data } };
}

function harness({ ships, worldHooks = [], claimHooks = [] }) {
  const station = { id: 1, type: 'station', alive: true, pos: { x: 0, z: 0 }, data: { stationId: STATION_ID } };
  const roots = worldHooks.map((hook, index) => ({ id: 90 + index, type: 'fx', alive: true,
    pos: { x: 0, z: 0 }, data: { worldRecordId: `${hook.siteId}/root` } }));
  const entities = [station, ...roots, ...ships];
  const state = {
    simTime: 0, meta: { seed: 1 }, world: { currentSectorId: SECTOR },
    entities: new Map(entities.map((entity) => [entity.id, entity])), entityList: entities,
    traffic: { freighters: ships.map((entity) => ({ id: entity.id, role: entity.data.trafficRole,
      targetId: station.id, waitT: 0 })), appliedArrivalIds: [], appliedLossIds: [], rngSeed: 1 },
  };
  const system = Object.create(traffic);
  system.state = state;
  system._sectorStations = () => [station];
  system._registry = { get: (name) => (name === 'asteroidSites'
    ? { worldSiteTrafficHooks: () => worldHooks }
    : name === 'claims' ? { travelInfrastructureHooks: () => claimHooks } : null) };
  return { state, system };
}

const recFor = (state, entity) => state.traffic.freighters.find((rec) => rec.id === entity.id);
const worldHook = (id, eligibleRoles = ['hauler']) => ({ id, siteId: `site_${id}`, stationId: STATION_ID, eligibleRoles, label: id });
const claimHook = (id, eligibleRoles = ['hauler']) => ({ id, stationId: STATION_ID, slingPos: { x: 10, z: 20 }, eligibleRoles, label: id });

test('stable key order wins and one carrier is never assigned twice across jobs', () => {
  const z = ship(22, 'traffic:z', 'hauler');
  const a = ship(20, 'traffic:a', 'hauler');
  const m = ship(21, 'traffic:m', 'courier');
  const { state, system } = harness({ ships: [z, m, a],
    worldHooks: [worldHook('hook_first'), worldHook('hook_second')],
    claimHooks: [claimHook('claim_after', ['hauler', 'courier'])] });

  assert.equal(system._applyWorldSiteTrafficHooks(SECTOR), 2);
  assert.equal(recFor(state, a).worldSiteRoute.hookId, 'hook_first',
    'lowest stable key takes the first job regardless of freighter list order');
  assert.equal(recFor(state, z).worldSiteRoute.hookId, 'hook_second',
    'second job takes the next carrier, never the same one twice');
  assert.equal(recFor(state, m).worldSiteRoute, undefined);
  assert.equal(system._applyWorldSiteTrafficHooks(SECTOR), 0, 're-running stays idempotent');

  assert.equal(system._applyClaimTravelHooks(SECTOR), 1);
  assert.equal(recFor(state, m).claimTravelRoute.hookId, 'claim_after',
    'claim pass sees live world tags and cannot steal an assigned carrier');
  assert.equal(recFor(state, a).claimTravelRoute, undefined);
  assert.equal(recFor(state, z).claimTravelRoute, undefined);
});

test('job and authored-activity carriers are excluded', () => {
  const job = ship(20, 'traffic:a', 'hauler', { jobId: 'job:shift' });
  const slot = ship(21, 'traffic:b', 'hauler', { activityActorSlotId: 'slot:pocket' });
  const authored = ship(22, 'traffic:c', 'hauler', { authoredActivityCast: true });
  const clean = ship(23, 'traffic:d', 'hauler');
  const { state, system } = harness({ ships: [authored, clean, job, slot],
    worldHooks: [worldHook('hook_excluded')], claimHooks: [claimHook('claim_excluded')] });

  assert.equal(system._applyWorldSiteTrafficHooks(SECTOR), 1);
  assert.equal(recFor(state, clean).worldSiteRoute.hookId, 'hook_excluded',
    'only the unowned carrier is eligible');
  for (const entity of [job, slot, authored]) {
    assert.equal(entity.data.worldSiteTrafficHookId, undefined);
    assert.equal(recFor(state, entity).worldSiteRoute, undefined);
  }
  assert.equal(system._applyClaimTravelHooks(SECTOR), 0,
    'exclusions and the live world tag leave no carrier for the claim pass');
});

test('rematerialized carrier with the durable tag wins over a lower-key clean carrier', () => {
  const clean = ship(20, 'traffic:a', 'hauler');
  const remat = ship(21, 'traffic:z', 'hauler', { worldSiteTrafficHookId: 'hook_remat' });
  const world = harness({ ships: [clean, remat], worldHooks: [worldHook('hook_remat')] });
  assert.equal(world.system._applyWorldSiteTrafficHooks(SECTOR), 1);
  assert.equal(recFor(world.state, remat).worldSiteRoute.hookId, 'hook_remat',
    'transient record rebuilt, durable tag rebinds the same hull');
  assert.equal(recFor(world.state, clean).worldSiteRoute, undefined);

  const cleanClaim = ship(30, 'traffic:a', 'hauler');
  const rematClaim = ship(31, 'traffic:z', 'hauler', { claimTravelTrafficHookId: 'claim_remat' });
  const claim = harness({ ships: [cleanClaim, rematClaim], claimHooks: [claimHook('claim_remat')] });
  assert.equal(claim.system._applyClaimTravelHooks(SECTOR), 1);
  assert.equal(recFor(claim.state, rematClaim).claimTravelRoute.hookId, 'claim_remat');
  assert.equal(recFor(claim.state, cleanClaim).claimTravelRoute, undefined);
});

test('a working carrier is not claimed while Continue has its job id stripped', () => {
  // npcJobs restores the job ledger, then re-links data.jobId after these hooks have run.
  const working = ship(20, 'traffic:a', 'hauler');
  const idle = ship(21, 'traffic:b', 'hauler');
  const { state, system } = harness({ ships: [working, idle],
    worldHooks: [worldHook('hook_restore')], claimHooks: [claimHook('claim_restore')] });
  state.npcJobs = { byId: { 'job:traffic:a': { entityId: null, worldRecordId: 'traffic:a' } } };

  assert.equal(system._applyWorldSiteTrafficHooks(SECTOR), 1);
  assert.equal(recFor(state, idle).worldSiteRoute.hookId, 'hook_restore');
  assert.equal(system._applyClaimTravelHooks(SECTOR), 0, 'the only free carrier is already taken');
  assert.equal(working.data.worldSiteTrafficHookId, undefined);
  assert.equal(working.data.claimTravelTrafficHookId, undefined);
});
