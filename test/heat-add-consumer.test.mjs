/**
 * Heist plants name the physical theft; heat is the one writer that turns it into WANTED.
 * Before this consumer existed the four plants shouted into a bus with no listener, so a clean
 * hull could steal Vane's own ship and not one hunter noticed.
 *
 * Payload shape is exactly what the plants send: { delta: TUNING.heat, reason }.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createRunState } from '../src/core/runState.js';
import { heat, wantedTierFor, WANTED_TIER } from '../src/systems/heat.js';
import { J13_BORROWED_TUNING } from '../src/systems/plants/jobBorrowedAccordingToYou.js';
import { J13_STRING_TUNING } from '../src/systems/plants/heistWholeString.js';
import { J13_WARSHIP_TUNING } from '../src/systems/plants/heistWarshipPourPlate.js';
import { J13_VANES_HULL_TUNING } from '../src/systems/plants/heistVanesOwnHull.js';

function makeBus() {
  const handlers = {};
  return {
    on(name, fn) {
      (handlers[name] || (handlers[name] = [])).push(fn);
    },
    emit(name, payload) {
      for (const fn of handlers[name] || []) fn(payload);
    },
  };
}

function boot() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const entities = new Map([[1, player]]);
  const state = {
    playerId: 1,
    simTime: 12,
    player: { heat: 0 },
    entities,
    entityList: [...entities.values()],
    factions: {},
  };
  const bus = makeBus();
  const sys = Object.create(heat);
  sys.init({ state, bus });
  return { state, bus, sys };
}

function record(bus, name) {
  const packets = [];
  bus.on(name, (p) => packets.push(p));
  return packets;
}

// The real seal mechanism crucible-run-seal.test.mjs uses: isRunSealed reads state.run.kind/phase.
function enterRun(state, phase = 'active') {
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = phase;
}

test('a whole-string heist raises WANTED heat and announces it', () => {
  const { state, bus } = boot();
  const changes = record(bus, 'heat:changed');
  bus.emit('heat:add', { delta: 0.2, reason: 'whole_string_heist' });
  assert.equal(state.player.heat, 0.2);
  assert.equal(changes.length, 1, 'one raise, one heat:changed');
  assert.equal(changes[0].reason, 'whole_string_heist');
  assert.ok(changes[0].level >= 1, 'the add crossed the WANTED threshold');
  assert.equal(changes[0].wanted, true);
});

test('heat:add ignores zero, negative, torn and missing deltas', () => {
  const { state, bus } = boot();
  bus.emit('heat:add', { delta: 0, reason: 'noop' });
  bus.emit('heat:add', { delta: -3, reason: 'refund' });
  bus.emit('heat:add', { delta: NaN, reason: 'torn' });
  bus.emit('heat:add', { delta: Infinity, reason: 'torn' });
  bus.emit('heat:add', { reason: 'no delta' });
  bus.emit('heat:add', undefined);
  assert.equal(state.player.heat, 0);
});

test('a bigger heist is hotter, and even the biggest leaves the next crime something to add', () => {
  let last = 0;
  for (const { heat: delta } of [J13_BORROWED_TUNING, J13_STRING_TUNING, J13_WARSHIP_TUNING, J13_VANES_HULL_TUNING]) {
    const { state, bus } = boot();
    bus.emit('heat:add', { delta, reason: 'heist' });
    const first = state.player.heat;
    assert.ok(first > last, `${first} after ${last}`);
    assert.notEqual(wantedTierFor(first), WANTED_TIER.NONE);
    assert.notEqual(wantedTierFor(first), WANTED_TIER.IMPOUND);
    bus.emit('heat:add', { delta: J13_BORROWED_TUNING.heat, reason: 'line_cut_theft' });
    assert.ok(state.player.heat < 1);
    assert.ok(Math.abs(state.player.heat - first - J13_BORROWED_TUNING.heat) < 1e-9, 'the second theft counts in full');
    last = first;
  }
});

test('heat:add clamps at 1 after two oversized adds', () => {
  const { state, bus } = boot();
  bus.emit('heat:add', { delta: 3, reason: 'vanes_hull_stolen' });
  assert.equal(state.player.heat, 1);
  bus.emit('heat:add', { delta: 3, reason: 'vanes_hull_stolen' });
  assert.equal(state.player.heat, 1);
});

test('a sealed run ignores heat:add, and the campaign accrues again after it', () => {
  const { state, bus } = boot();
  enterRun(state);
  bus.emit('heat:add', { delta: 0.2, reason: 'whole_string_heist' });
  assert.equal(state.player.heat, 0, 'a run cannot import WANTED');
  state.run.phase = 'ended';
  bus.emit('heat:add', { delta: 0.2, reason: 'whole_string_heist' });
  assert.equal(state.player.heat, 0.2, 'the campaign still accrues heat after the run');
});
