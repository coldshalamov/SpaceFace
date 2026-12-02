import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { physicalObstacleBody, physicalObstacleRadius } from '../src/core/physicalObstacleQuery.js';
import { computeAutopilotGuidance, resolveAutopilotTarget } from '../src/systems/flightV3.js';
import { createCoffeeHatch } from '../src/systems/plants/coffeeHatch.js';
import { createPl199TheJug, jugPointFor } from '../src/systems/plants/pl199TheJug.js';

test('the Ceres course sees loose and other pilots’ payloads while ignoring its own carried jug', () => {
  const station = { id: 2, type: 'station', alive: true, pos: { x: 0, z: 0 }, data: { stationId: 'station_tethys' } };
  const pilot = { id: 1, type: 'ship', radius: 14, alive: true, hull: 30, hullMax: 100,
    occupantGeneration: 4, pos: jugPointFor(station, 0), vel: { x: 0, z: 0 } };
  const gate = { id: 164, type: 'station', radius: 32, alive: true, pos: { x: -2388, z: 1592 }, data: { isGate: true } };
  const state = {
    mode: 'flight', simTime: 21, playerId: pilot.id,
    entities: new Map([[pilot.id, pilot], [station.id, station], [gate.id, gate]]),
    entityIndex: { stations: [station, gate] }, entityList: [pilot, gate],
  };
  const bus = createBus();
  const owner = createPl199TheJug();
  owner.init({ state, bus, helpers: {
    spawnEntity(spec) {
      const body = { ...spec, id: 725, alive: true, collides: true, occupantGeneration: 9 };
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
    removeEntity(id) { state.entities.delete(id); },
  } });
  try {
    owner.update(1 / 60, state);
    const jug = state.entities.get(725);
    assert.ok(jug?.data.plantsPl199Jug);
    // Bounded seed 73311 trace at 34.98 s: the player has a clear line toward the gate.
    pilot.pos = { x: -189.546, z: 1551.01 };
    pilot.vel = { x: -134.536, z: 140.872 };
    owner.update(1 / 60, state);
    assert.deepEqual(jug.pos, { x: pilot.pos.x + 12, z: pilot.pos.z + 6 });
    assert.equal(physicalObstacleRadius(jug), 3, 'carry does not disable native collision');

    const guidance = (ship = pilot) => {
      const autopilot = { targetEntityId: gate.id, _avoidanceSide: -1 };
      const target = resolveAutopilotTarget(state, autopilot);
      const distance = Math.hypot(gate.pos.x - ship.pos.x, gate.pos.z - ship.pos.z);
      return computeAutopilotGuidance(state, ship, target, distance, 72, autopilot);
    };
    assert.equal(guidance().avoiding, false, 'the carried jug cannot continuously deflect its own pilot');
    state.entityList = [gate, jug];
    assert.equal(guidance({ ...pilot, id: 99 }).avoiding, true, 'another pilot still sees the physical jug');

    pilot.occupantGeneration++;
    assert.equal(guidance().avoiding, true, 'the old binding does not apply to a new pilot life');
    owner.update(1 / 60, state);
    assert.equal(guidance().avoiding, false);

    bus.emit('sector:exit');
    assert.equal(state.entities.has(jug.id), false);
    assert.equal(guidance().avoiding, true, 'a detached row remaining in the broad phase is no longer ignored');
  } finally { owner.destroy(); }
});

test('the coffee hatch mug leaves only its carrier’s navigation envelope until tossed', () => {
  const pilot = { id: 1, type: 'ship', alive: true, occupantGeneration: 4, pos: { x: 0, z: 0 } };
  const station = { id: 2, type: 'station', alive: true, pos: { x: 50, z: 0 }, data: { stationId: 'station_helios' } };
  const state = {
    mode: 'flight', simTime: 21, playerId: pilot.id, world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map([[pilot.id, pilot], [station.id, station]]), entityIndex: { stations: [station] },
  };
  const bus = createBus();
  const owner = createCoffeeHatch();
  let nextId = 725;
  owner.init({ state, bus, helpers: {
    spawnEntity(spec) {
      const body = { ...spec, id: nextId++, alive: true, collides: true, occupantGeneration: 9 };
      state.entities.set(body.id, body);
      return body;
    },
    removeEntity(id) { state.entities.delete(id); },
  } });
  try {
    bus.emit('dock:range', { stationId: 'station_helios', inRange: true, shipId: pilot.id });
    const mug = state.entities.get(725);
    assert.equal(mug.data.storyPropKind, 'plants_clip_mug');
    assert.equal(physicalObstacleRadius(mug), 3);
    assert.equal(physicalObstacleBody(mug, [], 0, pilot), null, 'ignore the mug as soon as docking awards it');
    assert.equal(physicalObstacleBody(mug, [], 0, { ...pilot, id: 99 }), mug);

    pilot.pos = { x: -189.546, z: 1551.01 };
    owner.update(1 / 60, state);
    assert.deepEqual(mug.pos, { x: pilot.pos.x + 12, z: pilot.pos.z + 6 });
    assert.equal(physicalObstacleBody(mug, [], 0, pilot), null);

    bus.emit('physics:impact', { aId: mug.id, bId: station.id, impulse: 100 });
    assert.equal(state.entities.has(mug.id), false);
    assert.equal(physicalObstacleBody(mug, [], 0, pilot), mug, 'a stale broad-phase row has lost its binding');
  } finally { owner.destroy(); }
});
