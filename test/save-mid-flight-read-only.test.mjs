import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignHost } from './helpers/campaignStore.mjs';
import { assertSaveCaptureDetached } from '../src/save/saveSystem.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { ensureCombatant } from '../src/combat/runtime.js';
import { addEnvironmentHeat } from '../src/systems/environmentMaterials.js';
import { captureEntitySelection } from '../src/ui/sim/stableSelection.js';
import { promoteAsteroidFieldRock } from '../src/world/asteroidField.js';
import { findResourceBodyForEntity } from '../src/world/resourceBodyRecords.js';
import { MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR, RECORD_KIND, recordsForSector, serializeRecordsBag } from '../src/world/worldRecords.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { NEST_VISIT, nestPosition } from '../src/data/nestVisit.js';
import { BOLUS_SECTOR_ID, BOLUS_RIB_STATE } from '../src/data/theBolus.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { admitVessel } from '../src/shipjack/model.js';

function fillConvoyLedger(world, sectorId) {
  const { helpers } = world;
  // Job assignment pins a record immediately. Only new ambient hulls
  // compete for the remaining slots. Existing workers must keep their jobs.
  let last;
  for (let i = 0; i <= MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR; i++) {
    const hull = helpers.spawnEntity({
      type: 'ship', pos: { x: 1200 + i * 40, z: 300 }, radius: 6, mass: 20, hull: 60, hullMax: 60,
      data: { trafficRole: 'hauler' },
    });
    world._stampHomeSector(hull, sectorId);
    const recordId = world._assignDurableRecordId(hull, sectorId, RECORD_KIND.CONVOY, 'traffic:hauler');
    last = { hull, recordId };
  }
  return last;
}

function residentState(state) {
  const index = state.entityIndex;
  return structuredClone({
    residents: state.world.residentSectors, records: state.world.records, resources: state.world.resourceBodies,
    jobs: state.npcJobs, rng: state.rng.getState(), tow: state.player.tether, lines: state.combat.attachments.byId,
    ids: [...state.entities.keys()], version: index.version, lanes: index.laneVersions,
    holders: Array.from(index.byWorldRecordId, ([id, entity]) => [id, entity.id]),
    counts: index.byWorldRecordIdCount,
  });
}

function towBody({ state, registry }, body) {
  registry.get('physics').update(1 / 60, state);
  const { kernel } = registry.get('combat');
  const line = kernel.attachments.create({ defId: 'tether_standard', ownerId: state.playerId, targetId: body.id });
  assert.ok(line.ok, line.reason);
  registry.get('tetherGameplay').update(1 / 60, state);
  assert.equal(state.player.tether.targetId, body.id);
  return kernel;
}

test('saving under tow projects hot rocks, an unstamped wreck and a refused convoy until eviction', async t => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 3 });
  const { state, registry } = host;
  const world = registry.get('world');
  const sectorId = state.world.currentSectorId;
  const tub = state.entityList.find(e => e.data?.oneOffId === 'oneoff_cracker_loose_ore_tub');
  world.relocatePlayerInSector({ x: tub.pos.x - 45, z: tub.pos.z, heading: 0 });
  const kernel = towBody(host, tub);
  const refused = fillConvoyLedger(world, sectorId);
  assert.equal(state.entityIndex.byWorldRecordId.get(refused.recordId), refused.hull);
  const field = state.world.asteroidField;
  const isStarter = e => e.data?.authoredBoulderId === 'ladder_f_helios_starter_4_4';
  const rock = state.entityList.find(isStarter) || promoteAsteroidFieldRock(
    state, field.rocks.find(isStarter).id, registry.get('world').helpers, 'mine');
  const dormant = field.rocks.find(e => e.alive && e.data.fieldId === 'f_helios_starter' && !isStarter(e));
  assert.ok(addEnvironmentHeat(state, rock, 15));
  assert.ok(addEnvironmentHeat(state, dormant, 7));

  // The first save also needs to name this wreck for navigation and combat.
  const tender = state.entityList.find(e => e.data?.uniqueWreckId === 'wreck_choir_tender');
  assert.equal(tender.data.worldRecordId, undefined);
  host.bus.emit('ui:setCourse', {
    pos: { x: tender.pos.x, z: tender.pos.z }, targetEntityId: tender.id,
    stable: captureEntitySelection(tender), label: tender.data.name,
  });
  const runtime = ensureCombatant(state, tender, kernel.catalog);
  const burn = kernel.statuses.schedule(tender, runtime,
    { id: 'status_burning', stacks: 1, durationTicks: 240 }, { attackerId: state.playerId });
  assert.ok(burn.ok, burn.reason);
  const before = structuredClone(state.entityList);
  const rows = structuredClone(field.rocks);
  const residents = residentState(state);
  const link = rock.data.resourceBodyId;
  const slot = dormant.data.asteroidSlotId;

  const envelope = registry.get('save').serialize('quick');
  assertSaveCaptureDetached(state, envelope.data);
  assert.equal(JSON.stringify(world.serialize().records), JSON.stringify(envelope.data.world.records));
  assert.deepEqual(residentState(state), residents);
  assert.ok(!envelope.data.world.records.byId[refused.recordId]);
  assert.ok(Object.keys(envelope.data.npcJobs.byId).length > 0);
  assert.equal(recordsForSector(envelope.data.world.records, sectorId)
    .filter(r => r.kind === RECORD_KIND.CONVOY && r.alive).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  // The ledger has no room for it, but the pilot can see it: it rides along as passing traffic.
  const passing = envelope.data.entities.persistent.filter(e => e.id === refused.hull.id);
  assert.equal(passing.length, 1);
  assert.notEqual(passing[0].flags?.persistent, true);
  assert.equal(refused.hull.data.worldRecordId, refused.recordId);
  assert.equal(state.entityList.length, before.length);
  for (const [i, entity] of state.entityList.entries()) {
    assert.deepEqual(structuredClone(entity), before[i], `changed ${entity.type} #${entity.id}`);
  }
  assert.deepEqual(structuredClone(field.rocks), rows);
  const wreck = envelope.data.entities.persistent.find(e => e.data?.uniqueWreckId === 'wreck_choir_tender');
  assert.ok(envelope.data.world.records.byId[wreck.data.worldRecordId]);
  assert.equal(wreck.stableEntityKey, `world:${wreck.data.worldRecordId}`);
  assert.equal(envelope.data.nav.waypoint.targetWorldRecordId, wreck.data.worldRecordId);
  assert.equal(envelope.data.nav.autopilot.targetWorldRecordId, wreck.data.worldRecordId);
  const savedCombat = envelope.data.combat.entities.find(e => e.entityRef.saveId === String(wreck.id));
  assert.ok(savedCombat.pendingStatuses.some(s => s.id === 'status_burning'));
  const saved = envelope.data.world.resourceBodies;
  assert.equal(findResourceBodyForEntity(saved, rock).materialCondition.heat, 15);
  assert.equal(findResourceBodyForEntity(saved, dormant).materialCondition.heat, 7);
  world._demoteSectorToRecordOnly(sectorId);
  assert.equal(state.world.records.byId[refused.recordId], undefined);
  assert.equal(state.entityIndex.byWorldRecordId.has(refused.recordId), false);
  assert.equal(tender.data.worldRecordId, wreck.data.worldRecordId);
  const committed = recordsForSector(serializeRecordsBag(state.world.records), sectorId);
  const projected = recordsForSector(envelope.data.world.records, sectorId);
  // First observations retain the operation that created them on disk.
  assert.deepEqual(committed.map(row => row.durableReason === 'evict' && !residents.records.byId[row.recordId]
    ? { ...row, durableReason: 'serialize' } : row), projected);
  for (const body of [rock, dormant]) {
    const record = findResourceBodyForEntity(saved, body);
    assert.deepEqual(state.world.resourceBodies.byId[record.recordId], record);
  }
  assert.equal((await host.reload(envelope)).ok, true);
  const restored = state.entityList.find(isStarter);
  assert.equal(restored.data.resourceBodyId, link);
  assert.equal(restored.data.materialCondition.heat, 15);
  const shelf = state.world.asteroidField.rocks.find(e =>
    e.data.fieldId === 'f_helios_starter' && e.data.asteroidSlotId === slot);
  assert.equal(shelf.data.materialCondition.heat, 7);
});

// The director and the wing ledger run less frequently than physics. Capture in
// that gap, after a lane command, with the same flight run unsaved as the control.
function flightState(state, body, rewards) {
  const index = state.entityIndex, dir = state.encounterDirector;
  const ids = rows => Array.from(rows, e => e.id);
  return structuredClone({
    tick: state.tick, rng: state.rng.getState(), credits: state.player.credits, rewards,
    tow: state.player.tether, lines: state.combat.attachments.byId,
    entityIds: [...state.entities.keys()], list: ids(state.entityList),
    indexVersion: index.version, lanes: index.laneVersions,
    byType: Array.from(index.byType, ([type, members]) => [type, ids(members)]),
    physics: ids(index.physicsBodies), active: dir.activeMembership,
    encounters: Object.values(dir.live).map(l => [l.id, l.phase, l.ids, l.vars]),
    nest: dir.nestVisit, receipts: dir.receipts, stats: dir.stats,
    vessel: state.player.shipjack?.vesselsById?.[body.data.vesselId],
    flags: state.world.alienEcology.sectorFlags,
    body: [body.id, body.alive, body.hull, body.pos.x, body.pos.z, body.vel.x, body.vel.z],
  });
}

async function captureAfterCommand(host, command) {
  const save = host.registry.get('save'), tasks = [], starts = [];
  host.bus.on('save:started', event => starts.push(event));
  save._scheduleAutosaveWork = callback => tasks.push(callback);
  // Queue inside the real command drain. The snapshot must already exist
  // when the command-only turn returns, without running a timer.
  host.bus.on('ui:setCourse', () => save.requestAutosave('interval'));
  await host.send(0, command);
  const capture = save._activeAutosaveJob?.capture;
  assert.equal(capture?.snapshotBoundary.tick, host.state.tick);
  assert.deepEqual(starts, [{ slot: 'auto', reason: 'interval', autosave: true }]);
  assert.equal(tasks.length, 1, 'only dispatch is deferred');
  assertSaveCaptureDetached(host.state, capture.data);
  return capture.data;
}

const flights = {
  nest: {
    sector: NEST_VISIT.sectorId,
    prepare({ registry, state }) {
      const result = registry.get('encounterDirector').requestAuthoredEncounter({
        shapeId: 'the_nest', encounterId: NEST_VISIT.encounterId, sectorId: this.sector,
        anchor: nestPosition(), data: { authoredNestVisit: true }, force: true,
      });
      assert.ok(result.ok, result.reason);
      const live = state.encounterDirector.live[result.encounterId];
      const carrier = state.entities.get(live.data.nest.carrierId);
      // Between death and the director's next settlement the save owes a pending outcome.
      registry.get('world').helpers.removeEntity(carrier.id);
      return carrier;
    },
    check(data) {
      assert.equal(data.encounterDirector.nestVisit.snapshot.pendingCarrierOutcome, 'carrier_down');
    },
  },
  kiln: {
    sector: 'sector_vesta_forge',
    prepare({ registry, state }) {
      const zone = zonesForSector(this.sector).find(z => z.id === 'zone_vesta_forge');
      const result = registry.get('encounterDirector').requestAuthoredEncounter({
        shapeId: 'the_runaway_kiln', encounterId: 'save:kiln', sectorId: this.sector,
        anchor: registry.get('world')._toGlobal(zone.center, this.sector), force: true,
      });
      assert.ok(result.ok, result.reason);
      const body = state.entities.get(state.encounterDirector.live[result.encounterId].vars.crucibleId);
      registry.get('world').relocatePlayerInSector({ x: body.pos.x, z: body.pos.z + 150, heading: 0 });
      towBody({ state, registry }, body);
      return body;
    },
    check(data, body, state) {
      const row = data.encounterDirector.stats.openRunawayKiln;
      assert.equal(row.capturedAt, state.simTime);
      assert.equal(row.hull, body.hull);
      assert.equal(state.player.tether.targetId, body.id);
      assert.ok(Math.hypot(row.vel.x, row.vel.z) > 12);
      assert.equal(Object.hasOwn(state.encounterDirector.stats, 'openRunawayKiln'), false);
    },
  },
  shipjack: {
    sector: 'sector_helios_prime',
    prepare({ registry, state }) {
      const slot = state.player.ownedShips.push({ defId: 'ship_wasp', fittings: [] }) - 1;
      assert.ok(registry.get('automation').assignFleet(slot));
      registry.get('wingmen')._spawnWingmen();
      const wing = state.entities.get(state.automation.fleet[0]._liveId);
      const vessel = admitVessel(state, wing, { playerOwned: true, origin: 'wing' });
      assert.ok(vessel);
      assert.ok(registry.get('ships').linkVesselToOwned({ index: slot, vesselId: vessel.vesselId }));
      wing.hull -= 5;
      return wing;
    },
    check(data, wing) {
      assert.equal(data.player.shipjack.vesselsById[wing.data.vesselId].parkedBody.hull, wing.hull);
    },
  },
  rib: {
    sector: BOLUS_SECTOR_ID,
    prepare({ registry, state }) {
      const rib = state.entityList.find(e => e.data?.bolus?.key === 'bolus_rib');
      queuePhysicsImpulse(rib, { x: 1400, y: 0, z: 600 });
      registry.get('physics').update(1 / 60, state);
      return rib;
    },
    check(data, rib, state) {
      const row = data.world.alienEcology.sectorFlags[BOLUS_RIB_STATE];
      assert.equal(row.source, 'native');
      assert.equal(row.vx, rib.vel.x);
      assert.notEqual(row.vx, state.world.alienEcology.sectorFlags[BOLUS_RIB_STATE]?.vx);
    },
  },
};

test('F5 seals the first committed step after the command batch, before a delayed worker write', async t => {
  const { h, save, workers } = await campaignHost(t, { seed: 71 });
  const { state, registry, bus } = h;
  const world = registry.get('world');
  world.enterSector(flights.kiln.sector);
  await h.step(2);
  // Kiln bodies have encounter-local identities. Their transient line is deliberately
  // released on reload. Exercise the delayed writer with a persistent tow instead.
  const pilot = state.entities.get(state.playerId);
  const body = world.helpers.spawnEntity({
    type: 'wreck', pos: { x: pilot.pos.x + 60, z: pilot.pos.z }, radius: 6, mass: 20,
    hull: 60, hullMax: 60, flags: { persistent: true }, data: { masslineTetherable: true },
  });
  towBody(h, body);
  const inventory = state.player.moduleInventory;
  inventory.push({ instanceId: 'm1', defId: 'module_shield_booster_s' });
  const gate = Promise.withResolvers();
  const write = save._writeSnapshot;
  let sealed;
  save._writeSnapshot = async function (descriptor, data, options) {
    sealed = JSON.stringify(data);
    await gate.promise;
    return write.call(this, descriptor, data, options);
  };
  const completed = [];
  bus.on('save:completed', event => completed.push(event));
  const tick = state.tick;
  await h.send(3,
    { kind: 'busEmit', emit: 'game:save', payload: { slot: 'quick' } },
    { kind: 'busEmit', emit: 'ui:setCourse',
      payload: { pos: { x: body.pos.x, z: body.pos.z }, label: 'Intercept' } });
  const writing = save._activePacedSave.promise;
  assert.equal(state.tick, tick + 3);
  const accepted = JSON.parse(sealed);
  assert.equal(accepted.entities.tick, tick + 1);
  assert.equal(accepted.nav.waypoint.label, 'Intercept');
  assert.equal(accepted.player.tether.targetId, body.id);
  const savedLine = accepted.combat.attachments.byId[accepted.player.tether.attachmentId];
  assert.equal(savedLine.ownerRef.kind, 'player');
  assert.deepEqual(savedLine.targetRef, { kind: 'persistent', saveId: String(body.id) });
  inventory.at(-1).defId = 'module_targeting_computer';
  inventory.push({ instanceId: 'm2', defId: 'module_targeting_computer' });
  body.hull -= 7;
  const attachments = registry.get('combat').kernel.attachments;
  const line = attachments.listForEntity(state.playerId, true).find(row => row.targetId === body.id);
  assert.ok(attachments.breakAttachment(line, 'endpoint_lost', state.playerId).ok);
  registry.get('tetherGameplay').update(1 / 60, state);
  world.enterSector('sector_helios_prime');
  assert.notEqual(state.world.currentSectorId, accepted.world.currentSectorId);
  assert.notEqual(state.player.tether?.targetId, body.id);
  assert.equal(completed.length, 0);
  gate.resolve();
  assert.equal(await writing, true);
  const stored = JSON.parse(await save.exportSlotAsync('quick'));
  assert.equal(JSON.stringify(stored.data) === sealed, true, 'all accepted bytes survive the delayed post');
  assert.equal(completed.length, 1);
  assert.equal(workers.length, 1);
});

async function runFlight(flight, autosave) {
  const host = await bootSimHost({ seed: 71 });
  try {
    const { state, registry, bus } = host;
    await host.enterFlight({ steps: 1 });
    const world = registry.get('world');
    if (state.world.currentSectorId !== flight.sector) world.enterSector(flight.sector);
    if (flight.sector === BOLUS_SECTOR_ID) {
      world.relocatePlayerInSector({ ...world._toGlobal({ x: -20, z: -300 }, flight.sector), heading: 0 });
    }
    await host.step(2);
    const rewards = [];
    for (const name of ['economy:grantCredits', 'faction:repDelta', 'encounter:resolved']) {
      bus.on(name, event => rewards.push([name, event]));
    }
    const body = await flight.prepare(host);
    const command = { kind: 'busEmit', emit: 'ui:setCourse',
      payload: { pos: { x: body.pos.x, z: body.pos.z }, label: 'Intercept' } };
    if (autosave) flight.check(await captureAfterCommand(host, command), body, state);
    else await host.send(0, command);
    const capture = flightState(state, body, rewards);
    await host.step(1);
    assert.equal(state.tick, capture.tick + 1);
    const next = flightState(state, body, rewards);
    await host.step(8);
    return { capture, next, future: flightState(state, body, rewards) };
  } finally {
    host.dispose();
  }
}

for (const [name, flight] of Object.entries(flights)) {
  test(`post-command autosave leaves ${name} identical to an unsaved flight at capture and next tick`, async () => {
    const control = await runFlight(flight, false);
    const saved = await runFlight(flight, true);
    assert.deepEqual(saved.capture, control.capture);
    assert.deepEqual(saved.next, control.next);
    assert.deepEqual(saved.future, control.future);
  });
}
