import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { world } from '../src/systems/world.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { runBootstrapScene } from '../src/core/newGameBoot.js';
import { spawnPointIsClear } from '../src/systems/spawnClearance.js';
import { onboarding } from '../src/systems/onboarding.js';
import { sweepingLineOps, PLANTS_SWEEP_DONE_EVENT } from '../src/systems/plants/sweepingLine.js';
import { createBus } from '../src/core/eventBus.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';
import { spawnJettisonedCargoPod } from '../src/systems/lootShards.js';
import { wantedKindText, wantedDockedHead } from '../src/ui/wantedReason.js';

test('a straight departure clears the Helios ring and the first throw points away from traffic', t => {
  const sim = createAuthoritativeRuntime({ seed: 73311, systems: [world] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'loading';
  const pilot = sim.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
  state.playerId = pilot.id;
  const owner = sim.getSystem('world');
  owner.enterSector('sector_helios_prime', { opening: true });
  const station = state.entityList.find(e => e.type === 'station' && e.data?.stationId === 'station_helios');
  const sideways = pos => Math.cos(pilot.rot) * (pos.z - pilot.pos.z) - Math.sin(pilot.rot) * (pos.x - pilot.pos.x);
  assert.ok(Math.abs(sideways(station.pos)) > station.data.dockRadius + pilot.radius);
  assert.equal(Math.hypot(pilot.vel.x, pilot.vel.z), 0);
  for (const draw of [0.01, 0.49, 0.51, 0.99]) {
    const lesson = Object.assign(Object.create(onboarding), {
      state: { playerId: pilot.id, entities: state.entities, entityList: state.entityList, rng: () => draw },
      helpers: { spawnEntity: spec => sim.spawn(spec) },
    });
    const { rock, derelict } = lesson._createRescueCast({ active: true, ids: {} });
    for (const body of [rock, derelict]) {
      assert.ok(sideways(body.pos) * sideways(station.pos) < 0);
      assert.ok(Math.abs(sideways(body.pos)) > body.radius + pilot.radius);
    }
    assert.ok(Math.abs(Math.hypot(rock.pos.x - pilot.pos.x, rock.pos.z - pilot.pos.z) - 75) < 0.01);
  }
});

test('traffic reserves the real pilot position during sector entry, before the first solve', async t => {
  const sim = createAuthoritativeRuntime({ seed: 73311, systems: [world] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'loading';
  const owner = sim.getSystem('world');
  let entry;
  bus.on('sector:enter', ({ entryPoint }) => {
    const player = state.entities.get(state.playerId);
    // The courier's observed offset from the authored berth overlapped the hull by 19 WU.
    entry = { x: player.pos.x, z: player.pos.z, focus: entryPoint,
      clear: spawnPointIsClear(state, { x: 1396, z: -508, radius: 18, includeDormantFieldRocks: false }) };
  });
  await runBootstrapScene(state, owner.helpers, bus, { get: name => sim.getSystem(name) });
  const pilot = state.entities.get(state.playerId);
  assert.equal(entry.x, 1400);
  assert.equal(entry.z, -520);
  assert.equal(entry.clear, false);
  assert.deepEqual([entry.focus.x, entry.focus.z], [pilot.pos.x, pilot.pos.z]);
  assert.equal(pilot.rot, Math.PI / 2);
  const traffic = { x: pilot.pos.x + 120, z: pilot.pos.z + 150, radius: 12, includeDormantFieldRocks: false };
  assert.equal(spawnPointIsClear(state, { ...traffic, vel: { x: -100, z: 0 } }), false,
    'a courier crossing the first burn cannot claim the seat even if it misses a stationary pilot');
  assert.equal(spawnPointIsClear(state, { ...traffic, vel: { x: 100, z: 0 } }), true);
});

test('a working tug leaves the new pilot clean and a witnessed player seizure names the cargo once', async t => {
  const sim = createAuthoritativeRuntime({ seed: 47, systems: [world, lawSecurity, heat] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'loading';
  const owner = sim.getSystem('world');
  await runBootstrapScene(state, owner.helpers, bus, { get: name => sim.getSystem(name) });
  state.mode = 'flight';
  const pilot = state.entities.get(state.playerId);
  const tug = sim.spawn({ type: 'ship', team: 2, factionId: 'faction_scn', radius: 10, hull: 120,
    pos: { x: pilot.pos.x + 60, z: pilot.pos.z }, data: { ai: { role: 'patrol' }, worldRecordId: 'berth_patrol' } });
  const pod = spawnJettisonedCargoPod(state, {
    commodityId: 'cmdty_ore_iron', amount: 4, unitMass: 0.5, ownerId: tug.id,
    ownerName: 'Helios Tug', radius: 4, pos: { x: pilot.pos.x + 22, z: pilot.pos.z }, vel: { x: 0, z: 0 },
  }, owner.helpers);
  bus.emit('tether:latched', { sourceId: tug.id, targetId: pod.id });
  bus.emit('pickup:collected', { collectorId: tug.id, pickupId: pod.id, acceptedAmount: 4 });
  assert.equal(state.player.heat || 0, 0);
  bus.emit('tether:latched', { sourceId: pilot.id, targetId: pod.id });
  const charge = state.player.heat;
  assert.ok(charge > 0);
  bus.emit('pickup:collected', { collectorId: pilot.id, pickupId: pod.id, acceptedAmount: 4 });
  assert.equal(state.player.heat, charge);
  const restored = structuredClone(state.player.heatLastIncident);
  assert.equal(wantedDockedHead(wantedKindText(null, { heatLastIncident: restored })), 'Wanted for stealing Iron Ore');
});

test('a spill beside the Helios corridor dispatches a tug from the same side with a clear berth', () => {
  const bus = createBus();
  const seat = SECTOR_BY_ID.get('sector_helios_prime').openingSeat;
  const pilot = { id: 1, pos: { ...seat }, radius: 14, alive: true, type: 'ship' };
  // The old east offset put the tug 5 WU across the pilot's centre line, 74 ahead.
  const spill = { x: seat.x - 135, z: seat.z + 74 };
  const hauler = { id: 2, pos: spill, radius: 18, alive: true, type: 'ship' };
  const pod = { id: 3, pos: { x: spill.x + 12, z: spill.z }, alive: true, type: 'payload' };
  const parked = { id: 4, pos: { x: spill.x - 140, z: spill.z }, radius: 14, alive: true, type: 'ship' };
  const entities = new Map([pilot, hauler, pod, parked].map(e => [e.id, e]));
  const state = { world: { currentSectorId: 'sector_helios_prime' }, playerId: 1, mode: 'flight',
    entities, simTime: 2, rng() { assert.fail('berthing a tug must not advance the world stream'); } };
  let tug, done;
  const host = Object.assign(Object.create(sweepingLineOps), { state, bus, helpers: {
    spawnEntity(spec) {
      tug = { ...spec, id: 5, alive: true };
      entities.set(tug.id, tug);
      return tug;
    },
    removeEntity(id) { entities.delete(id); },
  } });
  host._initSweepingLine();
  bus.on(PLANTS_SWEEP_DONE_EVENT, receipt => { done = receipt; });
  bus.emit('freight:cargoSpilled', { entityId: hauler.id, podCount: 1, podIds: [pod.id] });
  assert.ok(tug.pos.x < spill.x, 'the entire approach stays on the station side');
  assert.ok(Math.hypot(tug.pos.x - parked.pos.x, tug.pos.z - parked.pos.z) > parked.radius + tug.radius);
  assert.equal(tug.data.tetherable, true);
  host._stepSweepingLine(state);
  assert.equal(done, undefined, 'a parked pod does not pop the tug out of existence on arrival');
  assert.equal(tug.data.intent.moveZ, 1);
  tug.pos.x = spill.x - 70;
  tug.pos.z = spill.z;
  host._stepSweepingLine(state);
  assert.equal(done.piled, 1, 'the one-pod freight receipt cannot wait for a second pod');
  assert.equal(entities.has(tug.id), false);
  // Seed 73311. The east berth itself cleared the pilot, but the wedge's
  // working turn pushed the ship off its seat before the pilot gave input.
  hauler.pos = { x: seat.x - 204, z: seat.z - 29 };
  bus.emit('freight:cargoSpilled', { entityId: hauler.id, podCount: 1, podIds: [pod.id] });
  assert.ok(tug.pos.x < hauler.pos.x);
});
