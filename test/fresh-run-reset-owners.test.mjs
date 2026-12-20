import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { FRESH_RUN_SYSTEMS, resetFreshRunSystems } from '../src/core/runReset.js';
import { resetRunState } from '../src/core/newGameBoot.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { PRODUCTION_INIT_ORDER } from '../src/sim/schedule.js';
import { CHOIR_BELL_HEAD } from '../src/data/factions/choir.js';
import { FLAVOR_PACKS } from '../src/data/flavor/index.generated.js';
import { addEnvironmentHeat } from '../src/systems/environmentMaterials.js';
import { zonesForSector, VESTA_DERELICT_SALVAGE_SOURCE } from '../src/data/sectorZones.js';
import { lawSecurity as lawSecurityProto } from '../src/systems/lawSecurity.js';
import { npcJobsRuntime as npcJobsRuntimeProto } from '../src/systems/npcJobsRuntime.js';
import { salvage as salvageProto } from '../src/systems/salvage.js';
import { bountyHunt as bountyHuntProto } from '../src/systems/bountyHunt.js';
import { QUARRY_TUNING } from '../src/data/bountyHunters.js';

function bootOwner(proto, seed) {
  const state = createGameState(seed);
  const bus = createBus();
  const system = Object.assign({}, proto);
  const helpers = {};
  system.init({ state, bus, helpers, registry: { get() { return null; } } });
  return { state, system };
}

function resetOnly(name, system) {
  resetFreshRunSystems({
    get(requested) {
      return requested === name ? system : null;
    },
  });
}

test('fresh-run order clears law and durable identity owners before rematerialization', () => {
  const lawIndex = FRESH_RUN_SYSTEMS.indexOf('lawSecurity');
  const jobsIndex = FRESH_RUN_SYSTEMS.indexOf('npcJobsRuntime');
  const salvageIndex = FRESH_RUN_SYSTEMS.indexOf('salvage');
  const worldIndex = FRESH_RUN_SYSTEMS.indexOf('world');
  const trafficIndex = FRESH_RUN_SYSTEMS.indexOf('traffic');
  const spawnBudgetIndex = FRESH_RUN_SYSTEMS.indexOf('spawnBudget');
  const travelLanesIndex = FRESH_RUN_SYSTEMS.indexOf('travelLanes');
  const terrainAnchorsIndex = FRESH_RUN_SYSTEMS.indexOf('terrainAnchors');
  const worldPressureIndex = FRESH_RUN_SYSTEMS.indexOf('worldPressure');

  assert.ok(lawIndex >= 0, 'lawSecurity participates in canonical New Game reset');
  assert.ok(jobsIndex >= 0, 'npcJobsRuntime participates in canonical New Game reset');
  assert.ok(salvageIndex >= 0, 'salvage participates in canonical New Game reset');
  assert.ok(spawnBudgetIndex >= 0, 'spawnBudget participates in canonical New Game reset');
  assert.ok(travelLanesIndex >= 0, 'travelLanes participates in canonical New Game reset');
  assert.ok(terrainAnchorsIndex >= 0, 'terrainAnchors participates in canonical New Game reset');
  assert.ok(worldPressureIndex >= 0, 'worldPressure participates in canonical New Game reset');
  assert.ok(lawIndex < jobsIndex, 'law releases old NPC-job response claims before jobs are cleared');
  assert.ok(jobsIndex < worldIndex, 'virtual jobs clear before world rematerialization');
  assert.ok(salvageIndex < worldIndex, 'durable salvage clears before world rematerialization');
  assert.ok(spawnBudgetIndex < worldIndex, 'spawnBudget clears before world rematerialization');
  assert.ok(travelLanesIndex < worldIndex, 'travelLanes clears before world rematerialization');
  assert.ok(terrainAnchorsIndex < worldIndex, 'terrainAnchors clears before world rematerialization');
  assert.ok(worldPressureIndex < worldIndex, 'worldPressure clears before world rematerialization');
  assert.ok(jobsIndex < trafficIndex, 'virtual jobs clear before traffic rematerialization');
});

test('canonical New Game clears a prior law incident attacker identity', () => {
  const { state, system } = bootOwner(lawSecurityProto, 101);
  state.lawSecurity.incidents = {
    'station_helios:old-attacker': {
      attackerId: 1,
      targetId: 44,
      status: 'responding',
    },
  };
  state.player.lawfulInspection = { active: { patrolEntityId: 1 } };

  resetOnly('lawSecurity', system);

  assert.deepEqual(state.lawSecurity.incidents, {});
  assert.equal(state.player.lawfulInspection, undefined);
});

test('canonical New Game clears virtual NPC jobs before a same-worldRecordId actor can adopt them', () => {
  const { state, system } = bootOwner(npcJobsRuntimeProto, 102);
  state.npcJobs.byId['job:wr_reused'] = {
    worldRecordId: 'wr_reused',
    entityId: null,
    kind: 'hauler',
    job: {
      id: 'job:wr_reused',
      route: [{ id: 'old-route', pos: { x: 12, z: 34 } }],
      payload: { commodityId: 'cmdty_old_payload', qty: 9 },
      binding: { stationId: 'station_old' },
    },
  };

  resetOnly('npcJobsRuntime', system);

  // revision is an intentional membership dirty counter (_invalidateJobIds bumps it during
  // newGame); pin the cleared collections, not the bag's exact key set.
  assert.deepEqual(state.npcJobs.byId, {});
  assert.deepEqual(state.npcJobs.siteCouriers, {});
  assert.deepEqual(state.npcJobs.lots, {});
  assert.ok(Number.isInteger(state.npcJobs.revision) && state.npcJobs.revision >= 0);
});

test('canonical New Game clears the durable Vesta extraction ledger', () => {
  const { state, system } = bootOwner(salvageProto, 103);
  const sourceKey = VESTA_DERELICT_SALVAGE_SOURCE.sourceKey;
  const stale = system._sourceRecord(sourceKey, true);
  stale.remainingPool = {};
  stale.claimId = null;
  stale.extractedBy = 'old-salvor';
  stale.extracted = true;
  state.salvage.sortPockets = [{ id: 'old-sort-pocket', phase: 'held' }];

  resetOnly('salvage', system);

  // The salvage owner's canonical default also clears physical sorting-pocket ownership.
  // Keep the exact empty-state assertion rather than accepting a stale pocket across New Game.
  assert.deepEqual(state.salvage, { points: [], plannedSectorId: null, sortPockets: [], sources: {} });
  const fresh = system._sourceRecord(sourceKey, true);
  assert.equal(fresh.extracted, false);
  assert.equal(system._claimSource({ sourceKey, claimantId: 'fresh-salvor' }).ok, true);
  assert.equal(system._takeSource({ sourceKey, claimantId: 'fresh-salvor' }).ok, true);
});

test('canonical New Game resets the retained bounty schedule and outcome ledger without re-init', () => {
  const { state, system } = bootOwner(bountyHuntProto, 4242);
  const subscriptions = system._subs.slice();
  state.bountyHunt = { schemaVersion: 1, outcomes: { old: { paid: true } },
    stageSerial: 19, nextStageAt: 900, activeStaged: { contractId: 'old', stagedAt: 700 } };
  system._huntersQuiet = { membership: 12 };
  system._hunterWakeSeq = 88;
  resetOnly('bountyHunt', system);
  assert.deepEqual(state.bountyHunt, { schemaVersion: 1, outcomes: {}, stageSerial: 0,
    nextStageAt: null, activeStaged: null });
  assert.deepEqual(system._subs, subscriptions);
  assert.equal(system._huntersQuiet, null);
  assert.equal(system._hunterWakeSeq, 0);
  state.mode = 'flight'; state.simTime = 0;
  system.update(1 / 60, state);
  assert.equal(state.bountyHunt.nextStageAt, QUARRY_TUNING.firstStageDelayS);
});

test('retained production owners discard the previous campaign before the opening sector', t => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  t.after(() => runtime.dispose());
  const { state } = runtime;
  const registry = { get: id => runtime.getSystem(id) };
  const sectorId = 'sector_helios_prime';
  const zoneId = zonesForSector(sectorId)[0].id;
  const stationId = 'station_helios';
  state.world.currentSectorId = sectorId;
  state.mode = 'flight';
  state.run.kind = 'adventure';

  const pilot = runtime.spawn({ type: 'ship', team: 0, isPlayer: true });
  state.playerId = pilot.id;

  // Each row leaves a real receipt or pending operation on the retained instance.
  const cases = [
    ['mail', owner => {
      owner._witness('dock:docked', { stationId });
      owner.update(1, state);
      owner.update(0.5, state);
      assert.ok(state.mail.delivered.length && state.mail.events.length);
    }, owner => {
      assert.deepEqual(state.mail.delivered, []);
      assert.deepEqual(state.mail.events, []);
      assert.equal(owner._accumS, 0);
    }],
    ['worldClock', owner => {
      state.simTime = 0;
      owner.update(1, state);
      assert.ok(state.calendar.emitted.some(key => key.startsWith('festival:')));
      assert.ok(owner._heliosWatchId);
    }, owner => {
      assert.deepEqual(state.calendar.emitted, []);
      assert.equal(owner._heliosWatchId, null);
    }],
    ['recoveryEncounter', owner => {
      const wreck = { id: 'old-wreck', sectorId, pos: { x: 10, z: 10 } };
      owner._hailForRope(wreck, wreck, { pos: { x: 0, z: 0 } });
      assert.ok(owner._ropeHailed.has(wreck.id));
      owner._complete(wreck, 'rescue', {});
      assert.ok(state.recoveryEncounters.outcomes['old-wreck']);
    }, owner => {
      assert.deepEqual(state.recoveryEncounters.records, {});
      assert.deepEqual(state.recoveryEncounters.outcomes, {});
      assert.deepEqual(state.recoveryEncounters.receipts, []);
      assert.equal(state.recoveryEncounters.activeId, null);
      assert.equal(owner._ropeHailed.size, 0);
    }],
    ['pirateParley', owner => {
      owner._bribed({ squadId: 'toll', factionId: 'faction_reach', said: [], bribeUnits: 2 });
      assert.equal(state.pirateParley.crews.faction_reach.paid, 1);
    }, () => assert.deepEqual(state.pirateParley, { crews: {}, squads: {} })],
    ['pirateDisengage', owner => {
      runtime.spawn({ type: 'ship', team: 1, hull: 20, hullMax: 100,
        data: { ai: { archetype: 'pirate', squadId: 'toll' } } });
      owner.update(1, state);
      state.simTime += 2;
      owner.update(1, state);
      assert.equal(state.pirateDisengage.squads.toll.disengaged, true);
    }, () => assert.deepEqual(state.pirateDisengage, { baselines: {}, squads: {} })],
    ['stationServices', owner => {
      state.ui.docked = true;
      state.ui.dockedStationId = stationId;
      assert.ok(owner.enqueuePlayerJob({ stationId, type: 'repair', units: 10, meta: { cost: 9 } }));
      state.ui.docked = false;
      state.ui.dockedStationId = null;
    }, () => {
      assert.equal(state.stationServices.player, null);
      assert.equal(state.stationServices.seq, 0);
    }],
    ['stationContacts', owner => {
      owner._noteDeed({ sectorId, encounterId: 'convoy', outcome: 'defended' });
      assert.ok(state.stationLife.deeds[sectorId]);
      assert.ok(state.stationLife.rescueNotices[sectorId]);
    }, () => assert.deepEqual(state.stationLife, { traffic: [], rescueNotices: {}, deeds: {} })],
    ['ambushSignatures', owner => {
      state.encounterDirector.pending = [{ sectorId, zoneId, encounterId: 'trap', kind: 'ambush_snare' }];
      owner.update(1, state);
      owner._onScanPulse({ pos: state.ambushSignatures.tells['ambushTell:trap'].pos });
      assert.equal(state.ambushSignatures.lastScan.encounterId, 'trap');
    }, () => {
      assert.deepEqual(state.ambushSignatures.tells, {});
      assert.equal(state.ambushSignatures.lastScan, null);
    }],
    ['pirateRumor', owner => {
      owner._onEncounterResolved({ sectorId, zoneId, shape: 'named_hunter', outcome: 'defeated' });
      assert.ok(Object.values(state.pirateRumor.zones)[0].routeFeedbackUntil > state.simTime);
    }, () => assert.deepEqual(state.pirateRumor.zones, {})],
    ['v2FlavorRuntime', owner => {
      owner.helpers = { ...owner.helpers, voice: { say: () => true } };
      owner._presentLandmark(FLAVOR_PACKS.landmark_lore.entries[0], {});
      assert.equal(state.v2Flavor.presentedReceipts.length, 1);
    }, () => {
      assert.deepEqual(state.v2Flavor.presentedReceipts, []);
      assert.deepEqual(state.v2Flavor.roamingByEncounter, {});
    }],
    ['environmentMaterials', () => {
      const rock = runtime.spawn({ type: 'asteroid', data: { material: 'crystal' } });
      addEnvironmentHeat(state, rock, 60);
      assert.equal(state.materialReactions[0].id, rock.id);
    }, () => {
      assert.deepEqual(state.materialReactions, []);
      assert.deepEqual(state.materialBlasts, []);
    }],
    ['choirResonance', owner => {
      state.world.currentSectorId = 'sector_vesta_forge';
      const held = runtime.spawn({ type: 'asteroid', vel: { x: 100, z: 0 } });
      const holder = runtime.spawn({ type: 'ship', data: { lineHeadId: CHOIR_BELL_HEAD.id } });
      holder.tether = { active: true, targetId: held.id };
      owner.update(1 / 60, state);
      const shrine = state.entityList.find(e => e.data?.choirShrine);
      shrine.alive = false;
      owner._onKilled({ id: shrine.id, factionId: shrine.factionId });
      assert.ok(state.choir.sites.down[shrine.data.choirSiteId] > state.simTime);
      assert.ok(Object.keys(state.choir.sites.relics).length);
      assert.ok(owner._siteScanAt > state.simTime && owner._pulseAt.size && owner._bellSpoke.size);
      assert.equal(owner._ringAt.get(holder.id), state.simTime);
      state.world.currentSectorId = sectorId;
    }, owner => {
      assert.deepEqual(state.choir.sites, { down: {}, relics: {} });
      assert.equal(owner._siteSector, null);
      assert.equal(owner._siteScanAt, 0);
      assert.equal(owner._pulseAt.size, 0);
      assert.equal(owner._ringAt.size, 0);
      assert.equal(owner._bellSpoke.size, 0);
    }],
    ['archiveRedaction', owner => {
      runtime.spawn({ type: 'ship', team: 1, factionId: 'faction_archive', data: { censorFrigate: true } });
      state.story.quillLedger = { schema: 1, folios: [
        { id: 'folio_1', kind: 'manifest', grade: 2, impression: 1, status: 'held', copiedAt: 0 },
      ] };
      owner.update(1 / 60, state);
      assert.ok(state.archive.desk.nextBuyAt > state.simTime);
      assert.ok(state.archive.errands.nextPostAt > state.simTime);
      assert.ok(owner._pulseAt.size && owner._pulseBody.size && owner._deskHinted);
      state.archive.expungedUntil = state.simTime + 30;
      owner._tickMarks(state);
      assert.ok(owner._expungedWas);
    }, owner => {
      assert.equal(state.archive.desk.nextBuyAt, 0);
      assert.equal(state.archive.errands.nextPostAt, -1);
      assert.deepEqual(state.archive.errands.open, []);
      assert.deepEqual(state.archive.copiedLogs, []);
      assert.deepEqual(state.archive.marks, []);
      assert.equal(owner._pulseAt.size, 0);
      assert.equal(owner._pulseBody.size, 0);
      assert.equal(owner._deskHinted, false);
      assert.equal(owner._expungedWas, false);
    }],
    ['pitbornCull', owner => {
      runtime.spawn({ type: 'ship', hull: 200, hullMax: 200, data: { yardmaster: true } });
      owner.update(1 / 60, state);
      owner._fileClaim(state, { x: 800, z: 900, financed: true });
      owner._fileSuspicion(state, 'theft', 10);
      assert.ok(state.pitborn.nextClaimPostAt > state.simTime && state.pitborn.nextQuotaAt > state.simTime);
      assert.ok(state.pitborn.claims.length && state.pitborn.suspicion && owner._yardHull.size);
    }, owner => {
      assert.equal(state.pitborn.nextClaimPostAt, 0);
      assert.equal(state.pitborn.nextQuotaAt, 0);
      assert.deepEqual(state.pitborn.claims, []);
      assert.equal(state.pitborn.suspicion, 0);
      assert.equal(state.pitborn.blacklistedUntil, 0);
      assert.equal(state.pitborn.debt, null);
      assert.equal(owner._yardHull.size, 0);
    }],
    ['vergeCourt', owner => {
      const patrol = runtime.spawn({ type: 'ship', team: 1, factionId: 'faction_verge' });
      assert.ok(owner._orderScan(state, state.verge, patrol, 'border', true));
      owner._recordViolation(state, patrol, pilot, 'HOLD');
      assert.equal(state.verge.scans.lastAt, state.simTime);
      assert.ok(state.verge.violations.length);
    }, () => {
      assert.equal(state.verge.scans.lastAt, -1e9);
      assert.equal(state.verge.scans.pendingPatrol, null);
      assert.equal(state.verge.scans.total, 0);
      assert.deepEqual(state.verge.violations, []);
      assert.equal(state.verge.court, null);
    }],
    ['vaelLiens', owner => {
      owner.update(1 / 60, state);
      const anchor = owner._clampLien(state, pilot, null);
      owner._paidOnce(state.vael, 'debtor:old');
      assert.ok(state.vael.visits[sectorId].nextPatrolAt > state.simTime);
      assert.ok(state.vael.liens[anchor.id] && owner._lienHolders.has(pilot));
      assert.equal(owner._scanCache.player, pilot);
    }, owner => {
      assert.deepEqual(state.vael.visits, {});
      assert.deepEqual(state.vael.liens, {});
      assert.deepEqual(state.vael.paid, {});
      assert.equal(owner._lienHolderSet(state).size, 0);
      assert.equal(owner._scanCache, null);
      assert.equal(owner._restoredFromSave, false);
    }],
    ['bandRadio', owner => {
      owner.deserialize({ channelId: 'the_margin', ghost: { spent: { toll: { atS: 895, sectorId } } } });
      owner.update(1 / 60, state);
      assert.equal(state.bandRadio.channelId, 'the_margin');
      assert.ok(state.bandRadio.ghost.spent.toll);
      assert.ok(owner._nextGhostScanAtS > state.simTime);
    }, owner => {
      assert.equal(state.bandRadio.channelId, null);
      assert.deepEqual(state.bandRadio.ghost.spent, {});
      assert.equal(owner._nextGhostScanAtS, 0);
      assert.deepEqual(owner._ghostDwell, {});
      assert.equal(owner._ghostHint, null);
    }],
  ];

  for (const [id, prepare] of cases) {
    state.simTime = 900;
    const owner = registry.get(id);
    assert.ok(owner, id);
    prepare(owner);
  }
  resetRunState(state, { seed: 4243 });
  const reset = new Set();
  assert.equal(resetFreshRunSystems(registry, { afterEach(id) { reset.add(id); } }), true);
  for (const id of PRODUCTION_INIT_ORDER) {
    if (typeof registry.get(id)?.newGame !== 'function' || id === 'ships' || id === 'aftermathWrecks') continue;
    assert.ok(reset.has(id), `${id} was left out of the retained runtime reset`);
  }
  for (const [id, , check] of cases) check(registry.get(id));
});
