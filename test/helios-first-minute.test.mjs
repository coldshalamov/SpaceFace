// The first minute at Helios belongs to the pilot: the Slipway stays shut, other people's news waits,
// and a word of praise is only said for something the pilot did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstMinuteQuiet } from '../src/onboarding/openingQuiet.js';
import { createPl178SlingshotHour, PL_178_HOUR_EVENT } from '../src/systems/plants/pl178SlingshotHour.js';
import { createStuntCallout } from '../src/ui/stuntCallout.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { traffic } from '../src/systems/traffic.js';

const opening = { active: true, finished: false, beatDoneAt: {}, currentBeat: 0 };

function harbour(simTime, onboarding) {
  const station = { id: 'helios', type: 'station', alive: true, pos: { x: 1280, z: -420 }, rot: 0, radius: 42,
    data: { stationId: 'station_helios', dockRadius: 90, corridorBearingDeg: 161.8 } };
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 1400, z: -520 }, vel: { x: 0, z: 0 }, mass: 40 };
  const entities = new Map([['helios', station], [1, player]]);
  const state = { mode: 'flight', simTime, tick: 0, playerId: 1, entities, entityList: [station, player], input: {},
    meta: { seed: 3 }, world: { currentSectorId: 'sector_helios_prime' }, onboarding, ui: {} };
  const seen = [];
  const bus = { on: () => () => {}, emit: (type) => seen.push(type) };
  const spawned = [];
  const hour = createPl178SlingshotHour();
  hour.init({ state, bus, helpers: { spawnEntity: (e) => { spawned.push(e); return { ...e, id: `pod${spawned.length}` }; }, removeEntity() {} } });
  return { hour, state, seen, spawned };
}

test('the Slipway stays shut over a new pilot and opens for one who knows the harbour', () => {
  const fresh = harbour(0, opening);
  for (let i = 0; i < 30; i++) { fresh.hour.update(1 / 60, fresh.state); fresh.state.simTime += 1 / 60; }
  assert.deepEqual([fresh.seen.includes(PL_178_HOUR_EVENT), fresh.spawned.length], [false, 0]);
  const later = harbour(241, null);
  later.hour.update(1 / 60, later.state);
  assert.deepEqual([later.seen.includes(PL_178_HOUR_EVENT), later.spawned.length], [true, 1]);
});

test('news waits out the first minute, before the lesson has begun as well', () => {
  const at = (simTime, extra) => ({ mode: 'flight', simTime, ui: {}, settings: {}, ...extra });
  assert.equal(firstMinuteQuiet(at(0)), true);
  assert.equal(firstMinuteQuiet({ mode: 'loading', simTime: 0 }), true);
  assert.equal(firstMinuteQuiet(at(61)), false);
  assert.equal(firstMinuteQuiet(at(5, { run: { kind: 'survival' } })), false);
  const news = { text: 'TRAGEDY AT HELIOS: RELIEF FREIGHTER LOST', kind: 'info' };
  assert.equal(admitReceipt({ ...news, state: at(0) }).reason, 'opening-quiet');
  assert.notEqual(admitReceipt({ ...news, kind: 'error', state: at(0) }).reason, 'opening-quiet');
});

test('a wreck against a new ship on its seat is not called CRUSHED', () => {
  const handlers = {};
  const node = () => ({ style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {}, appendChild(c) { return c; }, removeChild() {}, children: [] });
  const doc = { head: node(), body: node(), documentElement: node(), getElementById: () => null, createElement: node };
  const heard = [];
  const bus = { on: (t, f) => { (handlers[t] ??= []).push(f); return () => {}; },
    emit: (t, p) => { if (t === 'callout:firstBeat') heard.push(p.text); (handlers[t] || []).forEach((f) => f(p)); } };
  const state = { mode: 'flight', playerId: 1, simTime: 4, ui: { screenStack: [] }, settings: { video: { motionReduce: true } }, onboarding: opening,
    entities: new Map() };
  const callout = createStuntCallout({ state, bus, doc });
  bus.emit('entity:killed', { id: 5, killerId: 1, styleCause: 'collision' });
  assert.deepEqual(heard, []);
  callout.destroy();
});

test('the yard tug does not start a tow over a pilot still on the opening seat', () => {
  const dispatch = (simTime, onboarding, openingSeat) => {
    let looked = false;
    const state = { mode: 'flight', simTime, onboarding, world: { currentSectorId: 's', sectors: { s: { openingSeat } } } };
    traffic._dispatchYardTugs.call({ state, helpers: { npcJobs: { assign() {} } }, _ensureState() {},
      _sectorStations() { looked = true; return []; } }, 's');
    return looked;
  };
  const seat = { x: 1400, z: -520 };
  assert.equal(dispatch(0, opening, seat), false);
  assert.equal(dispatch(300, opening, seat), false, 'a slow learner is not rammed either');
  assert.equal(dispatch(61, null, seat), true, 'the yard works again after it');
  assert.equal(dispatch(0, opening, undefined), true, 'other ports are untouched');
});
