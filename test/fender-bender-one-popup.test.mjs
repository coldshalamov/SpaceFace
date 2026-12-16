// One bump gives one popup: the surviving PL-02 plant owns the reaction, and the old
// traffic-mixin copy (which added a second alarm/bark path) is gone.

import test from 'node:test';
import assert from 'node:assert/strict';

import { traffic } from '../src/systems/traffic.js';
import {
  PL02_ALARM_EVENT,
  pl02FenderBender,
} from '../src/systems/plants/pl02FenderBender.js';

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of [...(handlers.get(event) || [])]) fn(payload);
    },
    events,
  };
}

function makeState() {
  const station = {
    id: 'station_helios', type: 'station', alive: true, pos: { x: 0, z: 0 },
    data: { stationId: 'station_helios' },
  };
  const player = {
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: 10, z: 0 }, vel: { x: 40, z: 0 },
  };
  const victim = {
    id: 2, type: 'ship', team: 2, alive: true,
    pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 },
    data: { name: 'Parked Skiff' },
  };
  return {
    mode: 'flight',
    playerId: 1,
    simTime: 200,
    entities: new Map([[1, player], [2, victim], [3, station]]),
    entityList: [player, victim, station],
  };
}

test('the traffic mixin copies are gone', () => {
  assert.equal(typeof traffic._reactFenderBenderPlant, 'undefined');
  assert.equal(typeof traffic._initFenderBenderPlant, 'undefined');
  assert.equal(typeof traffic._initApplausePlantListeners, 'undefined');
});

test('one bump produces exactly one popup from the surviving plant', () => {
  const state = makeState();
  const bus = makeBus();
  const plant = Object.create(pl02FenderBender);
  plant.init({ state, bus });
  plant.update(1 / 60, state);

  bus.emit('physics:impact', {
    aId: state.playerId,
    bId: 2,
    preSolveClosingSpeed: 30,
    pos: { x: 40, z: 0 },
  });

  const popups = bus.events.filter((e) => e.event === 'comms:popup');
  const alarms = bus.events.filter((e) => e.event === PL02_ALARM_EVENT);
  assert.equal(alarms.length, 1, 'the plant sees the bump once');
  assert.equal(popups.length, 1, 'one bump, one popup');
  assert.match(popups[0].payload.text, /paint/i);
});
