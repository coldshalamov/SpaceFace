// Regressions for scripted moments that became reachable and then misbehaved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createPl363FamilyRate, FAMILY_TUNING, PLANTS_FARMED_EVENT } from '../src/systems/plants/pl363FamilyRate.js';
import { createPl367LingeringLift, liftPositions, deadStationSpec, LINGERING_LIFT_TUNING, PL_367_RIDE_EVENT } from '../src/systems/plants/mercies/pl367LingeringLift.js';
import { createChalkSeat, seatsFor, marketRingRadiusFor, CHALK_SEAT_TUNING, PL_287_SAT_EVENT } from '../src/systems/plants/chalkSeat.js';
import { pl32MailbagChutes, PL32_TUNING } from '../src/systems/plants/pl32MailbagChutes.js';
import { pl87Copycat, PL87_TRIED_EVENT } from '../src/systems/plants/pl87Copycat.js';

function boot(plant, sectorId, at) {
  const bus = createBus();
  const seen = new Map();
  const count = (name) => {
    if (!seen.has(name)) { seen.set(name, []); bus.on(name, (p) => seen.get(name).push(p)); }
    return seen.get(name);
  };
  let nextId = 100;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: at.x, z: at.z }, vel: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } };
  const state = {
    mode: 'flight', simTime: 30, tick: 0, playerId: 1, player: { activeShipIndex: 0 }, story: { flags: {} },
    world: { currentSectorId: sectorId }, entities: new Map([[1, player]]), entityList: [player],
  };
  const helpers = {
    spawnEntity(spec) {
      const e = { ...spec, id: nextId++, alive: true };
      state.entities.set(e.id, e); state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e.id !== id);
    },
  };
  plant.init({ state, bus, helpers });
  const run = (seconds, step = 0.25) => {
    for (let t = 0; t < seconds; t += step) { state.simTime += step; state.tick += 15; plant.update(step, state); }
  };
  return { bus, state, player, helpers, count, run };
}

test('PL-363: selling a parked hull is not changing hulls, and a lockout does not follow into another game', () => {
  const plant = createPl363FamilyRate();
  const h = boot(plant, 'sector_helios_prime', { x: 0, z: 0 });
  h.state.player.activeShipIndex = 1;
  for (const id of ['a', 'b', 'c']) h.bus.emit('dock:range', { stationId: id, shipId: 1, inRange: true });
  h.run(FAMILY_TUNING.laneTenureS + 1, 1);
  const farmed = h.count(PLANTS_FARMED_EVENT);
  h.state.player.activeShipIndex = 0; // ships.sellShip closes the gap below the flown hull
  h.run(2);
  assert.equal(farmed.length, 0);
  h.bus.emit('ship:berthSwitching', { fromId: 1 });
  assert.equal(farmed.length, 1, 'a real berth swap still counts');
  h.bus.emit('save:loaded', {});
  assert.equal(plant._farmedUntil, -Infinity);
  plant.destroy();
});

test('PL-367: the car can be boarded clear of the dead station, and an abandoned ride comes back', () => {
  const plant = createPl367LingeringLift();
  const { dock, station } = liftPositions();
  const widestHullWu = 28;
  assert.ok(Math.hypot(dock.x - station.x, dock.z - station.z) > deadStationSpec(station).radius + widestHullWu);
  const h = boot(plant, LINGERING_LIFT_TUNING.sectorId, dock);
  const rides = h.count(PL_367_RIDE_EVENT);
  h.run(2);
  assert.equal(rides.length, 1);
  h.player.vel.x = 60; h.player.pos.x = dock.x + 600; // burn off part way up
  h.run(1);
  const car = [...h.state.entities.values()].find((e) => e.data?.plantsPl367Car);
  assert.deepEqual({ x: car.pos.x, z: car.pos.z }, dock);
  h.player.vel.x = 0; h.player.pos.x = dock.x; h.player.pos.z = dock.z;
  h.run(1);
  assert.equal(rides.length, 2, 'the lift still serves');
  plant.destroy();
});

test('PL-287: staying parked on the chalked seat is one offence, not one every five seconds', () => {
  const plant = createChalkSeat();
  const h = boot(plant, CHALK_SEAT_TUNING.sectorId, { x: 0, z: 0 });
  const station = { id: CHALK_SEAT_TUNING.stationId, type: 'station', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { stationId: CHALK_SEAT_TUNING.stationId } };
  h.state.entities.set(station.id, station); h.state.entityList.push(station);
  const seat = seatsFor(station.pos, CHALK_SEAT_TUNING, marketRingRadiusFor(station))[CHALK_SEAT_TUNING.reservedIndex];
  h.player.pos.x = seat.x; h.player.pos.z = seat.z;
  const sat = h.count(PL_287_SAT_EVENT);
  h.run(60);
  assert.equal(sat.length, 1);
  h.player.vel.x = 20; h.run(1); h.player.vel.x = 0; h.run(10);
  assert.equal(sat.length, 2, 'getting up and sitting back down is said again');
  plant.destroy();
});

test('PL-32: hopping out and back does not stack more mailbags on the loose ones', () => {
  const h = boot(pl32MailbagChutes, 'sector_io_reach', PL32_TUNING.chutePos);
  h.run(40, 1);
  const bags = () => [...h.state.entities.values()].filter((e) => e.data?.pl32Mailbag).length;
  assert.equal(bags(), PL32_TUNING.maxLooseBags);
  h.bus.emit('sector:exit', { sectorId: 'sector_io_reach', continuous: true });
  h.run(40, 1);
  assert.equal(bags(), PL32_TUNING.maxLooseBags);
  pl32MailbagChutes.destroy();
});

test('PL-87: a new or loaded game does not inherit the kid', () => {
  const h = boot(pl87Copycat, 'sector_ceres_belt', { x: 0, z: 0 });
  const tried = h.count(PL87_TRIED_EVENT);
  h.bus.emit('entity:killed', { id: 99, killerId: 1, cause: 'massline_whip' });
  h.run(1);
  assert.equal(tried.length, 1);
  h.bus.emit('save:loaded', {});
  const stranger = { id: pl87Copycat._kidId ?? 100, alive: true, pos: { x: 0, z: 0 }, data: {} };
  h.state.entities.set(stranger.id, stranger);
  h.state.world.currentSectorId = 'sector_vesta_forge';
  h.run(1);
  assert.equal(stranger.data.landedSlingshot, undefined);
  pl87Copycat.destroy();
});
