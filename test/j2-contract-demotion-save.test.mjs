// J2 — a contract across eviction and route changes (plans/first-hour/ADVENTURE_WORLD.md).
// Smallest fixture combination, by fact:
// - sfq-b080-mission-record-retirement: take work, force the real demotion
//   (_setSectorTier -> _demoteSectorToRecordOnly) of the origin sector before
//   leaving, settle through the mission owner (_completeMission / abandon bus).
// - mission-local-course-continue: chart an independent local course (FIX,
//   autopilot armed) while work is tracked; it must survive the save crossing.
// - first-trade-decant-custody: the sibling first-trade contract (sealed
//   remaining 8, +760 cr on delivery) as the seal/control witness, and the
//   real public save (campaignStore + saveAsync/load) crossing the boundary.
// One integrated boot is needed because payment requires the economy owner and
// the public save requires the save owner; the three source fixtures each omit
// at least one of world/economy/save. Demotion is forced before the real
// sector entry: entering the neighbour first strips the pinned target before
// the durable capture, leaving no record (probe-verified route difference).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { world as worldSystem } from '../src/systems/world.js';
import { missions } from '../src/systems/missions.js';
import { economy } from '../src/systems/economy.js';
import { save } from '../src/save/saveSystem.js';
import { buildFirstTradeOffer } from '../src/data/economyContractTemplates.js';
import { RESIDENCY_TIER } from '../src/data/sectorCoordinates.js';
import { campaignStore } from './helpers/campaignStore.mjs';

const FIX = { x: -15187.322021484375, z: 7062.294677734375 };
const CELL = 'cmdty_fuel_cells';
const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';

function bootSim() {
  const storage = new Map();
  globalThis.localStorage = {
    get length() { return storage.size; },
    key: i => [...storage.keys()][i] ?? null,
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  };
  const sim = createSimulation({ seed: 4242, systems: [worldSystem, missions, economy, save] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.playerId = sim.spawn({
    type: 'ship', team: 0, isPlayer: true, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 9, mass: 18,
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' },
  }).id;
  Object.assign(state.player.cargo, { capVolume: 100, capMass: 100 });
  state.player.credits = 20000;
  return {
    sim, state, bus,
    world: sim.registry.get('world'),
    jobs: sim.registry.get('missions'),
    saver: sim.registry.get('save'),
    close() { sim.dispose(); delete globalThis.localStorage; },
  };
}

const recOf = (state, recId) => {
  const r = state.world.records?.byId?.[recId];
  return r ? { alive: r.alive, outcome: r.outcome, missionTag: r.missionTag, missionId: r.missionId, kind: r.kind } : null;
};
const liveBodiesOf = (state, recId) =>
  state.entityList.filter(e => e && e.alive && e.data?.worldRecordId === recId);
const receiptOf = (state, missionId) =>
  (state.missions.receipts || []).filter(r => r.missionId === missionId)
    .map(r => [r.outcome, r.reason, r.rewardCr, r.collateralRefundCr, r.collateralLostCr, r.repDelta]);

function finalSnapshot(h, { mainId, siblingId, recId }) {
  const sibling = h.state.missions.active.find(x => x.id === siblingId);
  return {
    credits: h.state.player.credits,
    cargoCells: h.state.player.cargo.items[CELL] ?? 0,
    activeIds: h.state.missions.active.map(x => x.id),
    mainReceipts: receiptOf(h.state, mainId),
    siblingReceipts: receiptOf(h.state, siblingId),
    siblingSealed: sibling ? sibling.params.sealedRemaining : null,
    rec: recOf(h.state, recId),
    liveTargetBodies: liveBodiesOf(h.state, recId).length,
    waypoint: h.state.nav.waypoint && { kind: h.state.nav.waypoint.kind, label: h.state.nav.waypoint.label, pos: h.state.nav.waypoint.pos },
    autopilot: { active: h.state.nav.autopilot?.active, target: h.state.nav.autopilot?.target },
    tracked: h.state.ui.trackedMissionId,
    playerIsPlayer: !!h.state.entities.get(h.state.playerId)?.isPlayer,
  };
}

// Shared prefix: sibling seal + main bounty taken in Helios, independent course
// charted, Helios forced to real record-only demotion, sector left for Ceres.
// With crossSave, exactly one real public save/load crosses that boundary.
async function prefix(t, { crossSave }) {
  const h = bootSim();
  const { state, bus, world, jobs, saver } = h;
  world.enterSector(HELIOS);
  const tradeOffer = buildFirstTradeOffer(4242);
  state.missions.boards[tradeOffer.stationId] = { slots: [tradeOffer] };
  assert.equal(jobs.acceptMission(tradeOffer.id), true, 'sibling first-trade accepted');
  const sibling = state.missions.active.find(x => x.sourceOfferId === tradeOffer.id);
  assert.equal(sibling.params.sealedRemaining, 8, 'sibling seal starts at 8');

  const offer = {
    id: 'offer_j2_main', type: 'bounty_hunt', stationId: 'station_helios', factionId: 'faction_mts',
    destStationId: 'station_helios', destSectorId: HELIOS,
    title: 'Clear the recovery lane', summary: 'Help.', reward_cr: 900, collateral_cr: 150,
    riskTier: 1, distance: 1000, duration_s: 600, params: { targetStrength: 1 }, source: 'careerContract',
  };
  state.missions.boards['station_helios'] = { refreshEpoch: 0, slots: [offer] };
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const main = state.missions.active.find(x => x.sourceOfferId === offer.id);
  assert.ok(main, 'main bounty accepted');
  assert.equal(state.player.credits, 19850, 'accept charges the 150 cr collateral exactly once');
  const target = state.entities.get(main.targetEntityIds[0]);
  const recId = target.data.worldRecordId;
  assert.ok(recId, 'main target carries a durable record id');

  // The pilot's own course, charted while the main job is tracked.
  world._onSetCourse({ pos: FIX, label: 'Remembered survey fix', autopilot: true });
  assert.equal(state.nav.waypoint.kind, 'local');

  // Force the real record-only demotion of the origin sector, then leave it.
  world._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY);
  assert.equal(state.world.residentSectors[HELIOS].tier, 'RECORD_ONLY');
  assert.deepEqual(recOf(state, recId),
    { alive: true, outcome: 'active', missionTag: main.id, missionId: main.id, kind: 'mission_target' },
    'demotion captures the target as a sleeping record, not a death');
  world.enterSector(CERES);
  assert.equal(state.world.currentSectorId, CERES);
  assert.equal(state.world.residentSectors[HELIOS].tier, 'RECORD_ONLY');

  if (crossSave) {
    saver.helpers.saveFileStore = (await campaignStore(t)).store;
    assert.equal(await saver.saveAsync('quick'), true, 'one real public save');
    assert.equal(await saver.load('latest'), true, 'the save crosses the joined boundary');
    // Verbatim durable values on the far side of the crossing, still away.
    assert.equal(state.world.currentSectorId, CERES);
    assert.equal(state.player.credits, 19850);
    assert.equal(state.entities.get(state.playerId)?.isPlayer, true, 'the same ship answers to the player');
    assert.deepEqual(state.missions.active.map(x => x.id).sort(), [main.id, sibling.id].sort(),
      'exactly one owner per job after Continue');
    assert.deepEqual(state.missions.active.find(x => x.id === main.id).targetEntityIds, [],
      'runtime target ids do not survive the crossing (durable record carries the claim)');
    assert.equal(state.missions.active.find(x => x.id === sibling.id).params.sealedRemaining, 8,
      'sibling seal unchanged across the crossing');
    assert.equal(state.player.cargo.items[CELL], 8, 'sibling sealed cargo unchanged');
    assert.deepEqual(recOf(state, recId),
      { alive: true, outcome: 'active', missionTag: main.id, missionId: main.id, kind: 'mission_target' },
      'the sleeping record itself crosses the save unchanged');
    assert.equal(state.nav.waypoint.kind, 'local', 'independent course survives the crossing');
    assert.deepEqual(state.nav.waypoint.pos, FIX);
    assert.equal(state.nav.autopilot.active, true);
    assert.deepEqual(state.nav.autopilot.target, FIX);
    assert.equal(state.ui.trackedMissionId, sibling.id, 'restore re-tracks the sibling (verbatim)');
  }
  return { h, main, sibling, recId };
}

function deliverSibling(h) {
  h.state.world.currentSectorId = 'sector_tethys_junction';
  h.state.ui.dockedStationId = 'station_tethys';
  h.bus.emit('dock:docked', { stationId: 'station_tethys' });
}

for (const arm of ['settle', 'abandon']) {
  test(`J2 ${arm}: demotion + one public save preserves owner, payment/penalty, sibling seals and final ship control`, async (t) => {
    const ids = {};
    const run = async (crossSave) => {
      const { h, main, sibling, recId } = await prefix(t, { crossSave });
      ids.mainId = main.id; ids.siblingId = sibling.id; ids.recId = recId;
      const { state, bus, world, jobs } = h;
      try {
        if (arm === 'settle') {
          world.enterSector(HELIOS);
          const bodies = liveBodiesOf(state, recId);
          assert.equal(bodies.length, 1, 'the sleeping target rematerializes exactly once on revisit');
          assert.equal(bodies[0].data?.missionTag, main.id, 'the returned body carries the one job owner');
          const idx = state.missions.active.findIndex(x => x.id === main.id);
          jobs._completeMission(state.missions.active[idx], idx);
          assert.equal(state.player.credits, 20900, 'exactly one payment: +900 reward, +150 collateral refund');
          assert.deepEqual(receiptOf(state, main.id), [['completed', null, 900, 150, 0, 7]]);
          assert.equal(bodies[0].alive, false, 'settlement retires the returned body');
          assert.deepEqual(recOf(state, recId),
            { alive: false, outcome: 'destroyed', missionTag: main.id, missionId: main.id, kind: 'mission_target' });
        } else {
          // Abandon before return, still in Ceres.
          bus.emit('ui:abandonMission', { missionId: main.id });
          assert.equal(state.player.credits, 19850, 'no payment on abandon; collateral already charged stays charged');
          assert.deepEqual(receiptOf(state, main.id), [['failed', 'abandoned', 0, 0, 150, -5]],
            'the legitimate penalty is the forfeited 150 cr collateral plus the -5 rep receipt');
          assert.deepEqual(recOf(state, recId),
            { alive: false, outcome: 'destroyed', missionTag: main.id, missionId: main.id, kind: 'mission_target' },
            'abandonment retires the sleeping record');
          assert.equal(liveBodiesOf(state, recId).length, 0,
            'no live carrier of the retired record survives abandonment');
          assert.equal(state.missions.active.some(x => x.id === main.id), false);
          world.enterSector(HELIOS);
          assert.equal(liveBodiesOf(state, recId).length, 0, 'the retired actor never rematerializes');
          assert.deepEqual(recOf(state, recId),
            { alive: false, outcome: 'destroyed', missionTag: main.id, missionId: main.id, kind: 'mission_target' },
            'revisit does not rewrite the settled record');
        }
        assert.equal(state.missions.active.find(x => x.id === sibling.id)?.params.sealedRemaining, 8,
          'sibling seal unchanged by the main settlement');
        assert.equal(state.player.cargo.items[CELL], 8, 'sibling cargo unchanged by the main settlement');
        assert.equal(state.nav.waypoint.kind, 'local', 'settlement does not steal the pilot course');
        assert.deepEqual(state.nav.waypoint.pos, FIX);
        assert.equal(state.nav.autopilot.active, true);
        assert.deepEqual(state.nav.autopilot.target, FIX);
        // Next-action behavior: the sibling still delivers exactly once.
        deliverSibling(h);
        assert.equal(state.player.cargo.items[CELL] ?? 0, 0);
        assert.deepEqual(receiptOf(state, sibling.id), [['completed', null, 760, 0, 0, 3]]);
        return finalSnapshot(h, ids);
      } finally { h.close(); }
    };
    const control = await run(false);
    const crossed = await run(true);
    assert.deepEqual(crossed, control,
      'final control over the ship after the save crossing is identical to uninterrupted control');
  });
}
