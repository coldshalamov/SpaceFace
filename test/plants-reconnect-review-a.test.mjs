// Regressions for scripted moments that became reachable and then misbehaved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createPl363FamilyRate, FAMILY_TUNING, PLANTS_FARMED_EVENT } from '../src/systems/plants/pl363FamilyRate.js';
import { createPl367LingeringLift, liftPositions, deadStationSpec, LINGERING_LIFT_TUNING, PL_367_RIDE_EVENT } from '../src/systems/plants/mercies/pl367LingeringLift.js';
import { createChalkSeat, seatsFor, marketRingRadiusFor, CHALK_SEAT_TUNING, PL_287_SAT_EVENT } from '../src/systems/plants/chalkSeat.js';
import { pl32MailbagChutes, PL32_TUNING } from '../src/systems/plants/pl32MailbagChutes.js';
import { pl87Copycat, PL87_TRIED_EVENT } from '../src/systems/plants/pl87Copycat.js';
import { pl14DoNotTilt, PL14_TUNING } from '../src/systems/plants/pl14DoNotTilt.js';
import { pl17OldRacer, PL17_TUNING } from '../src/systems/plants/pl17OldRacer.js';
import { pl21Lamplighter, PL21_TUNING } from '../src/systems/plants/pl21Lamplighter.js';
import { pl33FuneralTow, PL33_TUNING } from '../src/systems/plants/pl33FuneralTow.js';
import { pl38TugOfWar, PL38_TUNING } from '../src/systems/plants/pl38TugOfWar.js';
import { ruthsKnockPlant, RUTHS_TUNING, PLANTS_RUTHS_KNOCK_EVENT } from '../src/systems/plants/ruthsKnock.js';
import { carryBodies } from './helpers/plantPhysics.mjs';

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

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
    for (let t = 0; t < seconds; t += step) { state.simTime += step; carryBodies(state, step); state.tick += 15; plant.update(step, state); }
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
  startOver(plant, h);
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
  const kid = h.state.entities.get(pl87Copycat._kidId);
  assert.ok(kid, 'the kid is on his way in from out of sight');
  kid.pos = { x: 100, z: 0 };
  h.run(1);
  assert.equal(tried.length, 1);
  const stranger = { id: pl87Copycat._kidId ?? 100, alive: true, pos: { x: 0, z: 0 }, data: {} };
  startOver(pl87Copycat, h);
  h.state.entities.set(stranger.id, stranger);
  h.state.world.currentSectorId = 'sector_vesta_forge';
  h.run(1);
  assert.equal(stranger.data.landedSlingshot, undefined);
  pl87Copycat.destroy();
});

for (const [label, plant, sectorId, at, marker] of [
  ['PL-14', pl14DoNotTilt, PL14_TUNING.homeSectorId, PL14_TUNING.homePos, 'pl14DoNotTilt'],
  ['PL-17', pl17OldRacer, 'sector_tethys_junction', PL17_TUNING.laneStart, 'pl17OldRacer'],
  ['PL-21', pl21Lamplighter, 'sector_helios_prime', PL21_TUNING.anchor, 'pl21Lamplighter'],
  ['PL-33', pl33FuneralTow, 'sector_pallas_drift', PL33_TUNING.anchor, 'pl33FuneralTow'],
  ['PL-38', pl38TugOfWar, 'sector_io_reach', PL38_TUNING.anchor, 'pl38Crate'],
]) {
  test(`${label}: after a load it lets go of the old ids`, () => {
    const h = boot(plant, sectorId, at);
    h.run(1);
    const body = () => [...h.state.entities.values()].find(e => e.data?.[marker]);
    const oldId = body()?.id;
    assert.ok(oldId != null, 'spawned');
    startOver(plant, h);
    const stranger = { id: oldId, type: 'station', alive: true, pos: { x: at.x + 5, z: at.z + 5 }, vel: { x: 0, z: 0 }, data: {} };
    h.state.entities.set(oldId, stranger);
    h.run(3);
    assert.deepEqual(stranger.pos, { x: at.x + 5, z: at.z + 5 });
    assert.deepEqual(stranger.vel, { x: 0, z: 0 });
    assert.ok(body() && body().id !== oldId, 'a fresh body spawns after the load');
    plant.destroy();
  });
}

test('PL-168: slinging something that is not a wreck judges no wreck', () => {
  const h = boot(ruthsKnockPlant, RUTHS_TUNING.sectorId, { x: 0, z: 0 });
  const garden = { id: RUTHS_TUNING.stationId, type: 'station', alive: true, pos: { x: 0, z: 0 }, data: { stationId: RUTHS_TUNING.stationId } };
  const wreck = { id: 50, type: 'wreck', alive: true, pos: { x: 40, z: 0 }, data: {} };
  const rock = { id: 51, type: 'asteroid', alive: true, pos: { x: 30, z: 0 }, data: {} };
  for (const e of [garden, wreck, rock]) { h.state.entities.set(e.id, e); h.state.entityList.push(e); }
  const said = h.count(PLANTS_RUTHS_KNOCK_EVENT);
  h.bus.emit('massline:throw', { payloadId: 51 });
  assert.equal(said.length, 0);
  h.bus.emit('massline:throw', { payloadId: 50 });
  assert.equal(said.length, 1);
  ruthsKnockPlant.destroy();
});

test('PL-14: a delivered pod pays once, loading does not seed another', () => {
  const h = boot(pl14DoNotTilt, PL14_TUNING.homeSectorId, PL14_TUNING.homePos);
  const paid = h.count('economy:grantCredits');
  h.run(1);
  const pod = h.state.entities.get(pl14DoNotTilt._podId);
  h.state.world.currentSectorId = 'sector_phoebe_echo';
  h.player.pos.x = pod.pos.x; h.player.pos.z = pod.pos.z;
  h.run(1);
  assert.equal(paid.length, 1);
  startOver(pl14DoNotTilt, h);
  h.state.world.currentSectorId = PL14_TUNING.homeSectorId;
  h.run(1);
  assert.equal(pl14DoNotTilt._podId, null);
  h.state.story = { flags: {} }; // New Game starts the story over
  startOver(pl14DoNotTilt, h);
  h.run(1);
  assert.ok(pl14DoNotTilt._podId != null, 'another game gets its pod');
  pl14DoNotTilt.destroy();
});
