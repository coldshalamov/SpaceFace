// S12: revealed-membership memoization within one live pulse, held in a
// per-pulse struct threaded synchronously through the pulse stack
// (synchronous scanner dispatch + _scanSignals chain; fresh struct minted
// at manual/direct entries). It lives only on that stack and is GC'd on
// return, so there is no cross-pulse or cross-sector association to drop.
//
// Before-counts census (derived, per scanner pulse):
//   wrecks lane rebuilt 5x inside scanReveal.js (_scanWrecks list,
//   _emitCapabilityVerdicts map, nearbyCapabilityPart map, liveTugs list,
//   revealedBeyondPulse list) + scanner appendNonCollidingScanTargets 1x
//   (+1 per yard-tug wreck via liveTugs inside _scanWrecks);
//   shipLike lane rebuilt 2x (_scan, revealedBeyondPulse).
// After: each lane built once per pulse (scanPulseMembershipBuilds delta
// == 2 per live pulse). Reward guards were already cold (durable lossId /
// sector:tier / entityStable keys) and are pinned here end-to-end.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  buildStepSpatialQuery,
  hasActiveSpatialHash,
  hasStepSpatialQuery,
  syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { lossLedger } from '../src/systems/lossLedger.js';
import {
  scanReveal, discoveryPlaceCandidates, scanPulseMembershipBuilds, scanPulseMembershipBuildsByLane,
} from '../src/systems/scanReveal.js';
import { scanner } from '../src/systems/scanner.js';

function bootLive(sectorId = 'sector_ceres_belt', systems = [scanner, scanReveal]) {
  const sim = createSimulation({ seed: 4701, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = state.input.actions || {};
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { id: sectorId, pois: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const events = { results: [], grants: [], investigated: [] };
  bus.on('signal:scanResults', (batch) => events.results.push(batch));
  bus.on('economy:grantCredits', (p) => events.grants.push(p));
  bus.on('scan:wreckInvestigated', (p) => events.investigated.push(p));
  return { sim, state, bus, player, events };
}

function pulseLive(t) {
  t.state.input.actions.scanPulse = true;
  t.sim.runTicks(2);
}

function spawnWreck(t, x, data = {}) {
  return t.sim.spawn({
    type: 'wreck', team: 2, pos: { x, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 }, ...data },
  });
}

test('(i) one live pulse builds revealed membership once per lane; next pulse rebuilds', () => {
  const t = bootLive();
  const wreck = spawnWreck(t, 300);
  const ship = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 500, z: 0 }, radius: 10, mass: 0, collides: false, data: {} });

  const before = scanPulseMembershipBuilds();
  pulseLive(t);
  assert.equal(scanPulseMembershipBuilds() - before, 2,
    'wrecks + shipLike each built once inside the live pulse (was 5 + 2 rebuilds)');
  assert.equal(wreck.data.scanRevealed.quality, 'deep');
  assert.equal(wreck.data.scanRevealed.rangeWu, 300);
  assert.ok(ship.data.scanRevealed, 'ship revealed in the same pulse');
  assert.equal(ship.data.scanRevealed.quality, 'full');
  assert.equal(t.events.grants.filter((g) => g.reason === 'survey_cartography').length, 0,
    'generic wreck pays nothing');

  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  const before2 = scanPulseMembershipBuilds();
  pulseLive(t);
  assert.equal(scanPulseMembershipBuilds() - before2, 2,
    'memo does not survive pulse end: the second pulse builds again');
  assert.equal(wreck.data.scanRevealed.quality, 'deep');
  assert.equal(wreck.data.scanRevealed.rangeWu, 300);
  assert.equal(t.events.grants.filter((g) => g.reason === 'survey_cartography').length, 0);
});

test('(ii) save midway through the tiers, reload, finish scanning: one-time reward pays once', () => {
  const sectorId = 'sector_helios_prime';
  const systems = [scanner, scanReveal, lossLedger];
  const makeLossAndWreck = (t) => {
    t.state.simTime = 100;
    t.bus.emit('automation:assetLost', { kind: 'trader', id: 's12-midway', value: 10, sectorId });
    const lossId = t.state.lossLedger.entries[0].lossId;
    assert.ok(lossId, 'ledger recorded the loss');
    const wreck = t.sim.spawn({
      type: 'wreck', team: 0, alive: true, pos: { x: 1500, z: 0 }, radius: 8,
      hull: 10, hullMax: 10, flags: { persistent: true },
      data: { scanLabel: 'Wreck Debris', salvagePool: { cmdty_scrap_metal: 3 } },
    });
    assert.equal(wreck.data.provenance?.lossId, lossId, 'spawn bound the wreck to the loss');
    return { lossId, wreck };
  };

  // Midway: a contact-tier pulse (1500 u) reveals but cannot pay.
  const t1 = bootLive(sectorId, systems);
  const first = makeLossAndWreck(t1);
  pulseLive(t1);
  assert.equal(first.wreck.data.scanRevealed.quality, 'contact');
  assert.equal(t1.events.grants.length, 0, 'nothing paid midway');
  const savedScanner = t1.sim.registry.get('scanner').serialize();
  assert.deepEqual(savedScanner.wreckSurvey, { investigated: {}, milestones: {} },
    'midway save carries no paid receipt yet');

  // Reload into a fresh sim through the owners' own deserialize paths.
  const t2 = bootLive(sectorId, systems);
  const second = makeLossAndWreck(t2);
  assert.equal(second.lossId, first.lossId, 'same seed/clock mints the same loss');
  t2.sim.registry.get('scanner').deserialize(savedScanner);

  // Finish scanning at deep range: exactly one cartography payment.
  t2.player.pos.x = second.wreck.pos.x - 100;
  pulseLive(t2);
  assert.equal(second.wreck.data.scanRevealed.quality, 'deep');
  const paid = t2.events.grants.filter((g) => g.reason === 'survey_cartography');
  assert.equal(paid.length, 1);
  assert.equal(paid[0].amount, 150);
  assert.equal(paid[0].lossId, first.lossId);
  assert.equal(t2.events.investigated.length, 1);
  assert.equal(t2.events.investigated[0].paid, 150);

  t2.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulseLive(t2);
  assert.equal(t2.events.grants.filter((g) => g.reason === 'survey_cartography').length, 1,
    're-scan after reload never double-pays');
  assert.equal(t2.events.investigated.length, 1);
});

test('(iv) distance tiers and signal order parity literals', () => {
  const t = bootLive();
  const trail = { trailId: 's12-parity' };
  const nearWreck = spawnWreck(t, 200, trail);
  const farWreck = spawnWreck(t, 700, trail);
  const contactWreck = spawnWreck(t, 1500, trail);
  const midShip = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { defId: 'ship_wasp', shipClass: 'fighter', weapons: [{ defId: 'wpn_pulse_laser_s', facing: 'front' }] },
  });
  const farShip = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 2300, z: 0 }, radius: 10, mass: 0, collides: false, data: {} });

  pulseLive(t);

  assert.equal(nearWreck.data.scanRevealed.quality, 'deep');
  assert.equal(nearWreck.data.scanRevealed.rangeWu, 200);
  assert.equal(farWreck.data.scanRevealed.quality, 'identified');
  assert.equal(farWreck.data.scanRevealed.rangeWu, 700);
  assert.equal(contactWreck.data.scanRevealed.quality, 'contact');
  assert.equal(contactWreck.data.scanRevealed.rangeWu, 1500);
  assert.equal(midShip.data.scanRevealed.quality, 'full');
  assert.equal(midShip.data.scanRevealed.rangeWu, 400);
  assert.equal(farShip.data.scanRevealed, undefined, 'past class radius (2200) nothing reveals');

  // Salvage priority (80) outranks ship (60); inside a kind, distance ascends.
  const entityRecords = Object.keys(t.state.signalInvestigation.records)
    .filter((id) => id.startsWith('signal:entity:'));
  assert.deepEqual(entityRecords, [
    `signal:entity:${nearWreck.id}`,
    `signal:entity:${farWreck.id}`,
    `signal:entity:${contactWreck.id}`,
    `signal:entity:${midShip.id}`,
  ]);
});

test('(v) published-grid pulse retains off-grid service POI once and dedups the indexed wreck', () => {
  const t = bootLive('sector_test_signals');
  const { state } = t;
  const wreck = spawnWreck(t, 400);
  const servicePoi = t.sim.spawn({
    type: 'fx', team: 2, pos: { x: 5000, z: 0 }, radius: 10, mass: 0, collides: false,
    data: {
      poi: true, poiId: 'poi_service_q07', poiType: 'wreck', hidden: true,
      wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 2 },
    },
  });
  const poiEntry = {
    id: servicePoi.id, poiId: 'poi_service_q07', type: 'wreck',
    pos: { ...servicePoi.pos }, hidden: true,
  };
  state.world.activeSector.pois.push(poiEntry);
  const farContact = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 4000, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });

  buildStepSpatialQuery(state);
  assert.equal(hasStepSpatialQuery(state), true, 'step grid published');
  assert.equal(hasActiveSpatialHash(state.spatialHash), false,
    'legacy spatial hash inactive, so only the published grid gates retention');

  farContact.pos.x = 5200;
  syncStepSpatialQuery(state, SIM_DT);
  servicePoi.pos = { x: 600, z: 0 };
  poiEntry.pos = { x: 600, z: 0 };

  const rosterBefore = state.entityList.map((entity) => entity.id);
  const completed = [];
  t.bus.on('scan:completed', (payload) => completed.push(payload));
  const buildsBefore = scanPulseMembershipBuildsByLane();
  const totalBefore = scanPulseMembershipBuilds();
  state.input.actions.scanPulse = true;
  t.sim.registry.get('scanner').update(SIM_DT, state);

  assert.equal(completed.length, 1);
  assert.equal(completed[0].found.wrecks, 2,
    'indexed wreck once (grid + supplemental deduped) plus off-grid service POI once');
  assert.equal(wreck.data.scanned, true);
  assert.equal(servicePoi.data.scanned, true, 'off-grid service POI retained by the pulse');
  assert.ok(servicePoi.data.pingedUntil > state.simTime);
  assert.equal(t.events.results.length, 1);
  const signalIds = t.events.results[0].signals.map((signal) => signal.id);
  assert.equal(signalIds.filter((id) => id === `signal:entity:${wreck.id}`).length, 1);
  assert.equal(signalIds.filter((id) => id === 'signal:poi:poi_service_q07').length, 1);
  assert.deepEqual(state.entityList.map((entity) => entity.id), rosterBefore,
    'borrowed roster untouched by supplemental appends');

  // Full grid-route pulse incl. the scanner append: the append reads the
  // pulse struct's wrecks lane (built once, by the append) and scanReveal
  // reuses that same struct during synchronous dispatch — wrecks delta == 1
  // across both sites, ships delta == 1, total delta == 2. The counters
  // count every physical lane build through wreckRowsFor/shipRowsFor,
  // struct or fallback, so this pin is real: an append or _scan minting
  // its own struct instead of threading this pulse's would put the
  // wrecks delta at 2 and fail. (Only an append bypassing those helpers
  // entirely would stay invisible to the counters.)
  const buildsAfter = scanPulseMembershipBuildsByLane();
  assert.equal(buildsAfter.wrecks - buildsBefore.wrecks, 1,
    'grid pulse incl append builds the wrecks lane once across append + scanReveal');
  assert.equal(buildsAfter.ships - buildsBefore.ships, 1);
  assert.equal(scanPulseMembershipBuilds() - totalBefore, 2,
    'total memo builds for the full grid pulse (wrecks 1 + ships 1)');

  // Second pulse after cooldown: each pulse mints a fresh struct (the
  // first pulse's returned with its stack), so the wrecks lane rebuilds
  // exactly once again (never stale-zero, never 2).
  state.simTime += 8.1;
  syncStepSpatialQuery(state, SIM_DT);
  const buildsBefore2 = scanPulseMembershipBuildsByLane();
  const totalBefore2 = scanPulseMembershipBuilds();
  state.input.actions.scanPulse = true;
  t.sim.registry.get('scanner').update(SIM_DT, state);
  assert.equal(completed.length, 2);
  assert.equal(completed[1].found.wrecks, 2,
    'second grid pulse recounts the indexed wreck plus the off-grid service POI');
  const buildsAfter2 = scanPulseMembershipBuildsByLane();
  assert.equal(buildsAfter2.wrecks - buildsBefore2.wrecks, 1,
    'second grid pulse rebuilds the wrecks lane once incl append');
  assert.equal(buildsAfter2.ships - buildsBefore2.ships, 1);
  assert.equal(scanPulseMembershipBuilds() - totalBefore2, 2);
  assert.deepEqual(state.entityList.map((entity) => entity.id), rosterBefore,
    'borrowed roster still untouched after the second pulse');
});

function manualWreck(id, x, generation) {
  return {
    id, type: 'wreck', alive: true, team: 2,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
    occupantGeneration: generation,
    data: { wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 2 } },
  };
}

test('(iii) recycled ids see no phantom discoveries across sector change and restore', () => {
  const state = createGameState(4712);
  state.playerId = 1;
  state.simTime = 40;
  state.tick = 2400;
  state.world = { ...(state.world || {}), currentSectorId: 'sector_s12_a' };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  state.entities.set(1, player);
  state.entityList = [player];
  const bus = createBus();
  const system = Object.create(scanReveal);
  system.init({ state, bus, helpers: {} });
  // Manual emit with no membership struct: _scan mints a fresh one for
  // this synchronous stack only, so nothing carries into the next pulse.
  const pulse = (seq) => bus.emit('scan:pulse', {
    pos: { x: 0, z: 0 }, seq, scannerId: 1, scannerGeneration: 0,
    simTime: state.simTime,
  });
  const entityRows = (rows) => rows.filter((row) => row.id === 'signal:entity:42');

  try {
    // First holder of id 42: deep reveal with a discovery sentence.
    const first = manualWreck(42, 300, 3);
    state.entities.set(42, first);
    state.entityList = [player, first];
    pulse(1);
    assert.equal(first.data.scanRevealed.quality, 'deep');
    assert.equal(first.data.scanRevealed.entityId, 42);

    // Sector change + recycled id: a new object, new generation, no reveal.
    state.world.currentSectorId = 'sector_s12_b';
    bus.emit('sector:enter', { sectorId: 'sector_s12_b' });
    const second = manualWreck(42, 350, 9);
    state.entities.set(42, second);
    state.entityList = [player, second];
    assert.deepEqual(entityRows(discoveryPlaceCandidates(state, { x: 0, z: 0 }, 0, [])), [],
      'no phantom row from the previous sector\'s holder of id 42: the fresh direct call reads only the current holder, which carries no discovery yet');
    pulse(2);
    assert.equal(second.data.scanRevealed.quality, 'deep');
    assert.equal(second.data.scanRevealed.rangeWu, 350);
    assert.equal(first.data.scanRevealed.rangeWu, 300, 'first object untouched by the new pulse');

    // Restore + another recycled holder: no struct survives a pulse, so
    // nothing from `second`'s pulse can serve the new holder.
    const saved = system.serialize();
    const third = manualWreck(42, 900, 11);
    state.entities.set(42, third);
    state.entityList = [player, third];
    system.deserialize(saved);
    assert.deepEqual(entityRows(discoveryPlaceCandidates(state, { x: 0, z: 0 }, 0, [])), [],
      'no row for the holder id 42 has at restore time: it carries no discovery yet');
    pulse(3);
    assert.equal(third.data.scanRevealed.quality, 'identified');
    assert.equal(third.data.scanRevealed.rangeWu, 900);
    assert.equal(second.data.scanRevealed.quality, 'deep', 'second object untouched after restore');
    assert.equal(second.data.scanRevealed.rangeWu, 350);
  } finally {
    system.destroy?.();
    bus.clear();
  }
});

test('a wreck materialized by a pulse listener is revealed immediately without publishing private rows', () => {
  let wreck;
  const materializer = {
    name: 'pulseMaterializer',
    init({ bus }) {
      bus.on('scan:pulse', payload => {
        assert.equal('membership' in payload, false);
        wreck = spawnWreck(t, 250);
      });
    },
  };
  const t = bootLive('sector_ceres_belt', [scanner, materializer, scanReveal]);
  buildStepSpatialQuery(t.state);
  syncStepSpatialQuery(t.state, SIM_DT);
  pulseLive(t);
  assert.equal(wreck.data.scanRevealed.quality, 'deep');
});
