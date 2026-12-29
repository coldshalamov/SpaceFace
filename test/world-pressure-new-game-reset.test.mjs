import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimTestHost } from '../src/testing/simTestHost.js';
import { CAL_DAY_S, calendarDay } from '../src/data/worldCalendar.js';
import {
  GATE_AUDIT, GATE_AUDITS, SLOW_GRAY, WORLD_BOOK_DAYS, auditEdgeKey, bookIndexFor, gateTransitClosed,
} from '../src/data/worldPressure.js';
import { worldPressure } from '../src/systems/worldPressure.js';

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('New Game reopens welded gates and resets Bloom and Slow Gray before world entry', async t => {
  const host = await createSimTestHost({ seed: 19 });
  t.after(() => host.dispose());
  const { state, registry } = host;
  const pressure = registry.get('worldPressure');
  const { a, b, book } = GATE_AUDITS[0];
  state.mode = 'flight';
  state.run.kind = 'adventure';

  // A wreck with salvage left feeds the tide. Let the daily clock do the welding and index drops.
  state.aftermathWrecks = { bySector: { [a]: [{ markerId: 'wreck-1', salvagePool: { cmdty_ore_iron: 2 } }] } };
  const days = book * WORLD_BOOK_DAYS + Math.ceil(1 / GATE_AUDIT.weldProgressPerDay);
  for (let day = 1; day <= days; day++) {
    state.simTime = day * CAL_DAY_S;
    pressure.update(0.5, state);
  }
  assert.equal(gateTransitClosed(state, a, b), true);
  assert.ok(state.worldPressure.tide[a] > 0);
  assert.ok(state.worldPressure.slowGray.index < SLOW_GRAY.startIndex);
  assert.ok(state.worldPressure.lastDay > 0);

  // The public New Game route on the retained registry.
  await bootNewGame(host, 20, 'world-pressure-new-game-reset');
  assert.equal(state.simTime, 0);
  const fresh = state.worldPressure;
  assert.deepEqual(fresh.gates, {});
  assert.equal(gateTransitClosed(state, a, b), false);
  assert.deepEqual(fresh.tide, {});
  assert.equal(fresh.slowGray.index, SLOW_GRAY.startIndex);
  assert.equal(fresh.lastBook, bookIndexFor(0));
  assert.equal(fresh.lastDay, calendarDay(0));
  pressure.update(0.5, state);
  assert.deepEqual(fresh.tide, {}, 'the first tick must not advance the tide by a day');
});

// K5: one regional clock across long absences (unit harness on the real system).

function makePressureBus() {
  const emitted = [];
  return {
    emitted,
    emit(event, payload) { emitted.push({ event, payload }); },
    on() { return () => {}; },
    off() {},
  };
}

function makePressureState() {
  return {
    simTime: 0, tick: 0,
    world: { currentSectorId: 'sector_helios_prime', discovery: {} },
    entities: new Map(), entityList: [],
    aftermathWrecks: { bySector: { sector_helios_prime: [{ markerId: 'k5-wreck', salvagePool: { cmdty_ore_iron: 2 } }] } },
    understory: { tidePushback: {} },
  };
}

function makePressure(state, bus) {
  const sys = Object.create(worldPressure);
  sys.init({ state, bus, helpers: { spawnEntity: () => null } });
  sys.newGame();
  return sys;
}

function runPressureDay(sys, state, day) {
  state.simTime = day * CAL_DAY_S;
  sys.update(0.5, state);
}

function runPressureThrough(sys, state, toDay) {
  for (let day = 1; day <= toDay; day++) runPressureDay(sys, state, day);
}

const FIRST_AUDIT_KEY = auditEdgeKey(GATE_AUDITS[0].a, GATE_AUDITS[0].b);
const SECOND_AUDIT_KEY = auditEdgeKey(GATE_AUDITS[1].a, GATE_AUDITS[1].b);

test('K5: book and gate boundaries fire once on the exact day tick', t => {
  const bus = makePressureBus();
  const state = makePressureState();
  const sys = makePressure(state, bus);
  t.after(() => sys.destroy());
  const grayEvents = () => bus.emitted.filter(e => e.event === 'worldPressure:slowGray').map(e => e.payload);

  runPressureThrough(sys, state, 4);
  assert.equal(state.worldPressure.slowGray.index, SLOW_GRAY.startIndex, 'book 0 holds through day 4');
  assert.equal(state.worldPressure.slowGray.lastBookIndex, 0, 'book 0 seeded, not fallen');
  assert.deepEqual(state.worldPressure.gates, {}, 'no filing before book 3');

  runPressureDay(sys, state, 5); // exact book-1 tick: simTime 3000
  assert.equal(state.worldPressure.slowGray.index, 61, 'book 1 falls once at day 5');
  assert.deepEqual(grayEvents(), [{ book: 1, index: 61, at: 3000 }]);
  runPressureDay(sys, state, 5);
  assert.equal(state.worldPressure.slowGray.index, 61, 'repeating the boundary tick does not fall again');
  assert.equal(grayEvents().length, 1);

  for (let day = 6; day <= 14; day++) runPressureDay(sys, state, day);
  assert.equal(state.worldPressure.slowGray.index, 58, 'book 2 by day 14');
  assert.deepEqual(state.worldPressure.gates, {}, 'still no filing on day 14 (book 2)');

  runPressureDay(sys, state, 15); // exact book-3 tick: Kepler audit files
  let rec = state.worldPressure.gates[FIRST_AUDIT_KEY];
  assert.ok(rec, 'B3 audit files at day 15');
  assert.equal(rec.status, 'welding');
  assert.equal(rec.weld, GATE_AUDIT.weldProgressPerDay, 'one weld step on the filing tick');
  assert.equal(rec.announcedAt, 9000);

  runPressureDay(sys, state, 16);
  assert.equal(state.worldPressure.gates[FIRST_AUDIT_KEY].weld, 0.68, 'second weld step');
  runPressureDay(sys, state, 17); // 0.68 + 0.34 >= 1: seals on this tick
  rec = state.worldPressure.gates[FIRST_AUDIT_KEY];
  assert.equal(rec.status, 'closed');
  assert.equal(rec.weld, 1);
  assert.equal(rec.closedAt, 10200);
  assert.equal(gateTransitClosed(state, GATE_AUDITS[0].a, GATE_AUDITS[0].b), true);
  runPressureDay(sys, state, 18);
  assert.equal(state.worldPressure.gateEvents.filter(e => e.event === 'closed').length, 1,
    'the seal fires once, not per tick after');
  assert.equal(state.worldPressure.slowGray.index, 55, 'book 3 index holds inside the book');
});

test('K5: loading into the same day interval does not repeat the daily step', t => {
  const bus = makePressureBus();
  const state = makePressureState();
  const sys = makePressure(state, bus);
  t.after(() => sys.destroy());
  runPressureThrough(sys, state, 5);
  assert.equal(state.worldPressure.slowGray.index, 61);
  const tideAtSave = state.worldPressure.tide['sector_helios_prime'];
  assert.ok(tideAtSave > 0);
  const saved = JSON.parse(JSON.stringify(sys.serialize()));

  const restored = makePressureState();
  restored.simTime = 5 * CAL_DAY_S;
  const bus2 = makePressureBus();
  const sys2 = Object.create(worldPressure);
  sys2.init({ state: restored, bus: bus2, helpers: { spawnEntity: () => null } });
  t.after(() => sys2.destroy());
  sys2.deserialize(saved);
  assert.equal(restored.worldPressure.lastDay, 5, 'the day clock restores whole');
  assert.equal(restored.worldPressure.slowGray.index, 61);
  sys2.update(0.5, restored); // same interval, first tick after load
  assert.equal(restored.worldPressure.slowGray.index, 61, 'no second book fall after load');
  assert.equal(restored.worldPressure.tide['sector_helios_prime'], tideAtSave, 'no second tide step after load');
  assert.equal(bus2.emitted.length, 0, 'no phantom catch-up events on the restored tick');
  runPressureDay(sys2, restored, 6); // the next real day still steps exactly once
  assert.notEqual(restored.worldPressure.tide['sector_helios_prime'], tideAtSave);
  assert.equal(restored.worldPressure.slowGray.index, 61, 'day 6 is still book 1');
});

test('K5: a long absence applies each missed day and book once, matching the stepped control', t => {
  const controlBus = makePressureBus();
  const controlState = makePressureState();
  const control = makePressure(controlState, controlBus);
  t.after(() => control.destroy());
  runPressureThrough(control, controlState, 20);
  const expectedTide = controlState.worldPressure.tide['sector_helios_prime'];

  const bus = makePressureBus();
  const state = makePressureState();
  const sys = makePressure(state, bus);
  t.after(() => sys.destroy());
  state.simTime = 20 * CAL_DAY_S; // one update after a 20-day absence, book 4
  sys.update(0.5, state);
  const own = state.worldPressure;
  assert.equal(own.lastDay, 20);
  assert.equal(own.slowGray.index, 52,
    'Slow Gray at day 20 / book 4 is 64 - 4*3 = 52 (one fall per book slot), got ' + own.slowGray.index);
  assert.equal(own.slowGray.lastBookIndex, 4);
  assert.deepEqual(
    bus.emitted.filter(e => e.event === 'worldPressure:slowGray').map(e => [e.payload.book, e.payload.index]),
    [[1, 61], [2, 58], [3, 55], [4, 52]],
    'each missed book falls exactly once, in order');
  const first = own.gates[FIRST_AUDIT_KEY];
  assert.equal(first?.status, 'closed', 'B3 Kepler audit sealed during the absence (filed day 15, welds days 15-17)');
  assert.equal(first?.weld, 1);
  const second = own.gates[SECOND_AUDIT_KEY];
  assert.equal(second?.status, 'welding', 'B4 audit filed at day 20');
  assert.equal(second?.weld, GATE_AUDIT.weldProgressPerDay, 'B4 has taken exactly its filing-day weld step');
  assert.deepEqual(own.gateEvents.map(e => e.event + ':' + e.key), [
    'announced:' + FIRST_AUDIT_KEY,
    'closed:' + FIRST_AUDIT_KEY,
    'announced:' + SECOND_AUDIT_KEY,
  ]);
  assert.equal(own.tide['sector_helios_prime'], expectedTide,
    'twenty daily tide steps land where the stepped control lands');
});

test('K5: a second New Game with the same seed restores the same gate schedule', async t => {
  const host = await createSimTestHost({ seed: 19 });
  t.after(() => host.dispose());
  const { state, registry } = host;
  const pressure = registry.get('worldPressure');
  state.mode = 'flight';
  state.run.kind = 'adventure';
  const stepTo = (day) => { state.simTime = day * CAL_DAY_S; pressure.update(0.5, state); };
  const { a, b } = GATE_AUDITS[0];

  for (let day = 1; day <= 17; day++) stepTo(day);
  assert.equal(gateTransitClosed(state, a, b), true, 'first campaign seals Kepler at day 17');

  await bootNewGame(host, 19, 'k5-same-seed-second-game');
  assert.equal(state.simTime, 0);
  assert.deepEqual(state.worldPressure.gates, {}, 'prior closures cleared by New Game');
  assert.equal(state.worldPressure.slowGray.index, SLOW_GRAY.startIndex);
  assert.equal(gateTransitClosed(state, a, b), false);

  for (let day = 1; day <= 14; day++) stepTo(day);
  assert.deepEqual(state.worldPressure.gates, {}, 'no filing before book 3 in the second campaign');
  assert.equal(state.worldPressure.slowGray.index, 58, 'book 2 index in the second campaign');
  stepTo(15);
  assert.equal(state.worldPressure.gates[FIRST_AUDIT_KEY]?.status, 'welding', 'B3 files again at day 15');
  assert.equal(state.worldPressure.gates[FIRST_AUDIT_KEY]?.weld, GATE_AUDIT.weldProgressPerDay);
  stepTo(16);
  stepTo(17);
  const rec = state.worldPressure.gates[FIRST_AUDIT_KEY];
  assert.equal(rec?.status, 'closed', 'B3 seals again on the same tick (day 17)');
  assert.equal(rec?.closedAt, 10200);
  assert.deepEqual(state.worldPressure.gateEvents.map(e => e.event), ['announced', 'closed'],
    'the second campaign journal holds only its own filing and seal');
});
