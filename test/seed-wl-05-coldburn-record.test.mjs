// SEED-WL-05 — a settled Coldburn Rey race leaves a persistent cited record on the wire:
// winner named, sabotage named, one line per race no matter how the emit repeats.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createMarketNews } from '../src/ui/marketNews.js';

function rig() {
  const state = { meta: { seed: 4242 }, simTime: 4, world: { currentSectorId: 'sector_helios_prime' }, ui: {} };
  const bus = createBus();
  createMarketNews({ state, bus, helpers: {} });
  return { state, bus };
}

test('a player win is a cited record naming the winner', () => {
  const { state, bus } = rig();
  bus.emit('coldburnRey:raceSettled', { missionId: 'm1', winner: 'player', sabotaged: false, t: 4 });
  assert.equal(state.ui.marketNews.log.length, 1);
  const row = state.ui.marketNews.log[0];
  assert.match(row.text, /You beat Coldburn Rey/);
  assert.ok(!/sabotaged/.test(row.text), 'a clean run names no sabotage');
  assert.equal(row.eventId, 'coldburn_race:m1');
  assert.equal(row.kind, 'coldburn_race');
  assert.equal(row.source, 'coldburnRey:raceSettled');
  assert.ok(row.sourceRef, 'the line is cited');
});

test('a rey win names Rey as the winner', () => {
  const { state, bus } = rig();
  bus.emit('coldburnRey:raceSettled', { missionId: 'm2', winner: 'rey', sabotaged: false, t: 4 });
  assert.equal(state.ui.marketNews.log.length, 1);
  assert.match(state.ui.marketNews.log[0].text, /Coldburn Rey beat you/);
});

test('a sabotaged void names the sabotage and no winner', () => {
  const { state, bus } = rig();
  bus.emit('coldburnRey:raceSettled', { missionId: 'm3', winner: 'void', sabotaged: true, t: 4 });
  assert.equal(state.ui.marketNews.log.length, 1);
  const text = state.ui.marketNews.log[0].text;
  assert.match(text, /no winner/);
  assert.match(text, /sabotaged/);
});

test('a duplicate settle for the same race never prints twice', () => {
  const { state, bus } = rig();
  const payload = { missionId: 'm4', winner: 'player', sabotaged: false, t: 4 };
  bus.emit('coldburnRey:raceSettled', payload);
  bus.emit('coldburnRey:raceSettled', payload);
  bus.emit('coldburnRey:raceSettled', { ...payload, t: 99 });
  assert.equal(state.ui.marketNews.log.length, 1, 'deduplicated by eventId');
  // A different race is a different record.
  bus.emit('coldburnRey:raceSettled', { missionId: 'm5', winner: 'rey', sabotaged: false, t: 100 });
  assert.equal(state.ui.marketNews.log.length, 2);
});
