import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { mining } from '../src/systems/mining.js';
import { save } from '../src/save/saveSystem.js';
import { missions as missionsProto } from '../src/systems/missions.js';
import { ensureActivityClassified, entityNeedsPhysics } from '../src/world/activityRuntime.js';
import { DEFAULT_GRACE_S, PRESENTATION_TIER, SIM_TIER } from '../src/world/activityClassification.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { entityIsDurableCandidate } from '../src/world/worldRecords.js';
import { campaignStore } from './helpers/campaignStore.mjs';

const SECTOR = 'sector_helios_prime';
const AWAY_SECTOR = 'sector_tethys_junction';
const OWNER = 'campaign47aSkim';
const makeSim = () => createSimulation({ seed: 47, systems: [world, mining], updateOrder: [] });
function installSkimWrecks(sim) {
  const state = sim.state;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  state.meta.seed = 47;
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
    radius: 8, mass: 100, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  missionsProto._spawnContract47aSkimWrecks.call({ state, helpers: sim.helpers }, { id: '47-A' });
  return state.entityList.filter(e => e?.data?.contract47aSkim === true && e.alive !== false);
}
function saveOwner(sim) {
  return Object.assign(Object.create(save), { state: sim.state, helpers: sim.helpers,
    registry: sim.registry, bus: sim.bus });
}
function moveAwayAndProveDormant(sim, wrecks) {
  const { state } = sim;
  const player = state.entities.get(state.playerId);
  const worldOwner = sim.registry.get('world');

  const near = ensureActivityClassified(state);
  for (const wreck of wrecks) {
    // The Skim lands ahead of the pilot, on the glass, so its wrecks start exact (seen) or near.
    assert.ok([SIM_TIER.S0_EXACT, SIM_TIER.S1_NEAR].includes(wreck.activity?.simTier),
      'the live encounter starts in exact or near simulation: ' + wreck.activity?.simTier);
    assert.ok(entityNeedsPhysics(wreck), 'the encounter wrecks begin physics-admitted near the player');
    assert.ok(near.physicsStatics.includes(wreck) || near.physicsDynamics.includes(wreck));
  }

  player.pos = { ...sectorGlobalOrigin(AWAY_SECTOR) };
  player.vel = { x: 0, z: 0 };
  worldOwner._demoteSectorToRecordOnly(SECTOR);
  state.world.currentSectorId = AWAY_SECTOR;
  worldOwner.enterSector(AWAY_SECTOR);

  state.tick += 1;
  state.simTime += 1 / 60;
  const grace = ensureActivityClassified(state);
  // The grace holds the live tier the wreck had (exact when it lay on the glass ahead of the pilot).
  assert.ok(wrecks.every(wreck => [SIM_TIER.S0_EXACT, SIM_TIER.S1_NEAR].includes(wreck.activity?.simTier)
    && Number.isFinite(wreck.activity?.graceUntilT)),
    'the first away classification honors the authored demotion grace');
  const graceUntil = Math.max(...wrecks.map(wreck => wreck.activity?.graceUntilT || state.simTime + DEFAULT_GRACE_S));

  state.tick += 1;
  state.simTime = graceUntil + 1 / 60;
  const dormant = ensureActivityClassified(state);
  for (const wreck of wrecks) {
    assert.equal(state.entities.get(wreck.id), wreck, 'persistent props stay registered off-sector');
    assert.equal(wreck.alive, true, 'off-sector residency does not retire the mission prop');
    assert.equal(wreck.activity?.simTier, SIM_TIER.S3_DORMANT);
    assert.equal(wreck.activity?.presentationTier, PRESENTATION_TIER.R3_UNLOADED);
    assert.equal(wreck.activity?.pinnedExact, false);
    assert.equal(entityNeedsPhysics(wreck), false);
    assert.equal(wreck._physicsPartition, 0);
    assert.equal(dormant.physicsStatics.includes(wreck) || dormant.physicsDynamics.includes(wreck), false,
      'dormant props leave both runtime physics admission lists');
    assert.equal(wreck.data.salvagePool?.cmdty_alloys, 1, 'dormancy preserves the optional salvage');
    assert.equal(wreck.data.salvageTimeLeft, 60, 'idle time off-sector does not consume mining time');
  }
  state.input.fireGroup = 0;
  state.tick += 720;
  state.simTime += 12;
  sim.registry.get('mining').update(12, state);
  assert.ok(wrecks.every(wreck => wreck.data.salvageTimeLeft === 60
    && wreck.data.salvagePool?.cmdty_alloys === 1),
    'an idle 12-second production mining update does not consume the beam-only salvage timer');
  return worldOwner;
}

test('Skim salvage stays one-owner across dormant sector travel and Continue', () => {
  const sim = makeSim();
  try {
    const { state } = sim;
    const wrecks = installSkimWrecks(sim);
    assert.equal(wrecks.length, 3);
    assert.ok(wrecks.every(e => e.flags?.persistent === true));
    assert.ok(wrecks.every(e => e.data.persistenceOwner === OWNER));
    assert.ok(wrecks.every(e => entityIsDurableCandidate(e, state.playerId) === false),
      'mission-owned wrecks do not also enter generic worldRecords');

    const positions = new Map(wrecks.map(e => [e.data.scanLabel, { x: e.pos.x, z: e.pos.z }]));
    const worldOwner = moveAwayAndProveDormant(sim, wrecks);
    assert.equal(state.entityList.filter(e => e?.data?.contract47aSkim === true && e.alive !== false).length, 3,
      'the three dormant mission-owned props remain live while away');

    // Save while away. Exact global positions and original home-sector ownership must survive.
    const savedWorld = worldOwner.serialize();
    assert.equal(savedWorld.currentSectorId, AWAY_SECTOR);
    const savedWreckRecords = Object.values(savedWorld.records.byId).filter(r => r?.kind === 'wreck');
    assert.ok(wrecks.every(wreck => !savedWreckRecords.some(record => record.pos.x === wreck.pos.x
      && record.pos.z === wreck.pos.z)),
      'the save has no generic shell record for a Skim wreck that could outrank its saved pool');
    const entitySave = saveOwner(sim)._serializeEntities();
    const saved = entitySave.persistent.filter(e => e.data?.contract47aSkim === true);
    assert.equal(saved.length, 3);
    assert.ok(saved.every(e => e.data.salvagePool?.cmdty_alloys === 1));
    assert.ok(saved.every(e => e.data.salvageTimeLeft === 60));

    const continuation = makeSim();
    try {
      const nextWorld = continuation.registry.get('world');
      nextWorld.deserialize(savedWorld);
      const awayOrigin = sectorGlobalOrigin(AWAY_SECTOR);
      const nextPlayer = continuation.spawn({ type: 'ship', isPlayer: true, pos: { ...awayOrigin }, hull: 100 });
      continuation.state.playerId = nextPlayer.id;
      nextWorld.enterSector(continuation.state.world.currentSectorId, { restoreDurableRecords: true, sliceNeighbors: true });
      assert.equal(continuation.state.entityList.filter(e => e?.data?.contract47aSkim === true).length, 0,
        'sector materialization has no world-record shell to shadow the saved salvage');
      const remap = new Map();
      saveOwner(continuation)._spawnPersistentEntities(saved, remap);
      const restored = continuation.state.entityList.filter(e => e?.data?.contract47aSkim === true && e.alive !== false);
      assert.equal(restored.length, 3);
      assert.ok(restored.every(e => e.flags?.persistent === true));
      assert.ok(restored.every(e => e.data.persistenceOwner === OWNER));
      assert.ok(restored.every(e => e.data.salvagePool?.cmdty_alloys === 1));
      assert.ok(restored.every(e => e.data.salvageTimeLeft === 60));
      assert.ok(restored.every(e => e.data.worldRecordId == null), 'no generic record carrier shadows the exact saved entity');
      assert.ok(restored.every(e => e.data.scanLabel?.endsWith('— WRECK')));
      assert.ok(restored.every(e => e.homeSectorId === SECTOR && e.data.homeSectorId === SECTOR));
      assert.ok(restored.every(e => e.pos.x === positions.get(e.data.scanLabel).x
        && e.pos.z === positions.get(e.data.scanLabel).z),
        'Continue while in Tethys preserves each wreck at its original global coordinates');

      nextWorld._demoteSectorToRecordOnly(AWAY_SECTOR);
      continuation.state.world.currentSectorId = SECTOR;
      nextPlayer.pos = { x: 0, z: 0 };
      nextWorld.enterSector(SECTOR);
      assert.equal(continuation.state.entityList.filter(e => e?.data?.contract47aSkim === true && e.alive !== false).length, 3,
        'returning after Continue reuses the same loaded wrecks, rather than rematerializing duplicates');

      const mine = continuation.registry.get('mining');
      const events = { yields: [], completed: [] };
      continuation.bus.on('mining:yield', payload => events.yields.push(payload));
      continuation.bus.on('salvage:completed', payload => events.completed.push(payload));
      const harvested = restored[0];
      mine._drainWreck(nextPlayer, harvested, 18, 3);
      assert.equal(harvested.alive, true);
      assert.equal(harvested.data.salvagePool.cmdty_alloys, 1);
      assert.equal(harvested.data._carry, 0.5);
      assert.equal(harvested.data.salvageTimeLeft, 57);
      assert.equal(events.yields.length, 0, 'the first half-beam tick banks fractional alloy, not a premature pickup');

      mine._drainWreck(nextPlayer, harvested, 18, 3);
      assert.equal(harvested.alive, false, 'the production mining owner retires an emptied Skim wreck');
      assert.equal(harvested.data._salvaged, true);
      assert.equal(harvested.data.salvagePool.cmdty_alloys, 0);
      assert.equal(harvested.data.salvageTimeLeft, 54);
      assert.equal(events.yields.length, 1);
      assert.deepEqual({ commodityId: events.yields[0].commodityId, qty: events.yields[0].qty },
        { commodityId: 'cmdty_alloys', qty: 1 });
      assert.equal(events.completed.length, 1);

      const afterHarvestWorld = nextWorld.serialize();
      const harvestedPos = harvested.pos;
      assert.ok(!Object.values(afterHarvestWorld.records.byId).some(record => record.kind === 'wreck'
        && record.pos.x === harvestedPos.x && record.pos.z === harvestedPos.z),
        'a harvested mission wreck cannot leave a durable alive world-record twin');
      const afterHarvestEntities = saveOwner(continuation)._serializeEntities();
      assert.equal(afterHarvestEntities.persistent.filter(e => e.data?.contract47aSkim === true).length, 2,
        'Continue keeps the other two pools but cannot restore the harvested one');
      assert.equal(missionsProto._resolveContract47aSkim.call({}, { params: { skimResolved: true } }, 'lane'), false,
        'a latched Skim cannot mint replacement wrecks after the salvage was harvested');
    } finally { continuation.dispose(); }
  } finally { sim.dispose(); }
});

test('accepted 47-A Skim wrecks survive the public Save and Continue owner', async (t) => {
  // f736857731 (SAVE-S2): slot writes go through the campaign file store, not
  // localStorage; wire the disk-backed store the other public-save suites use.
  const { store } = await campaignStore(t);
  const sim = createSimulation({ seed: 47, systems: [world, mining, missionsProto, save], updateOrder: [] });
  try {
    const { state, bus, registry } = sim;
    registry.get('save').helpers.saveFileStore = store;
    state.mode = 'flight';
    state.world.currentSectorId = SECTOR;
    const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 8, mass: 100, hull: 100, hullMax: 100,
      data: { defId: 'ship_kestrel', fittings: [], weapons: [] } });
    state.playerId = player.id;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
    // Explicit fixture admission: a live mineable in the accepted contract's actual sector.
    const rock = sim.spawn({ type: 'asteroid', pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, data: { fieldId: 'skim-test-field', asteroidSlotId: 'skim-test-rock', oreHP: 100 } });
    const missions = registry.get('missions');
    const receipts = [];
    bus.on('toast', payload => receipts.push(payload));
    missions._installContract47aColdStart();
    const mission = state.missions.active.find(row => row.storyTag === 'campaign47a:b0:recovery');
    assert.ok(mission);
    // ad61020c66: the resolver returns the towable sample body spawned at the bound rock,
    // while the durable binding still names the fixture rock's field slot.
    const sampleSource = missions._resolveContract47aSampleSource(mission);
    assert.equal(sampleSource?.data?.contract47aSample, true, 'resolver returns the towable 47-A sample body');
    assert.equal(mission.params.sampleSource?.slotId, 'skim-test-rock', 'the bound source rock is the fixture rock in its field');
    assert.deepEqual(mission.params.samplePos, { x: rock.pos.x, z: rock.pos.z });
    // cf4d16c55a: recovery is the physical latch on the towable sample body, and the
    // Skim resolves through the lane/dock variants (no timed _stepContract47aSkim).
    bus.emit('tether:latched', { targetId: sampleSource.id, sourceId: player.id });
    assert.equal(mission.params.sampleRecovered, true);
    assert.equal(missions._resolveContract47aSkim(mission, 'lane'), true);
    const original = state.entityList.filter(e => e.alive !== false && e.data?.contract47aSkim === true);
    assert.equal(original.length, 3);
    assert.match(receipts.find(row => /47-A sample was recovered/.test(row.text))?.text || '',
      /3 wrecks ahead to salvage, 1 alloy each/);
    const signatures = original.map(e => ({ label: e.data.scanLabel, pos: { ...e.pos } }));
    const saveOwner = registry.get('save');
    assert.equal(await saveOwner.saveAsync('quick'), true, 'public Save writes the actual slot');
    assert.equal(await Promise.resolve(saveOwner.load('quick')), true, 'public Continue restores the slot');
    const restored = state.entityList.filter(e => e.alive !== false && e.data?.contract47aSkim === true);
    assert.equal(restored.length, 3);
    for (const signature of signatures) {
      const wreck = restored.find(e => e.data.scanLabel === signature.label);
      assert.ok(wreck);
      assert.deepEqual({ x: wreck.pos.x, z: wreck.pos.z }, { x: signature.pos.x, z: signature.pos.z });
      assert.equal(wreck.data.salvagePool.cmdty_alloys, 1);
    }
    const continued = state.missions.active.find(row => row.id === mission.id);
    assert.equal(continued?.params.skimResolved, true, 'the accepted mission remains latched');
  } finally {
    sim.dispose();
  }
});
