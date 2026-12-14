import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { story } from '../src/systems/story.js';

test('ambient radio holds a due line through combat and plays it once when the channel clears', () => {
  const state = createGameState(47), bus = createBus();
  state.mode = 'flight';
  state.playerId = 1;
  state.onboarding = { active: false, finished: true };
  const radio = Object.create(story);
  radio.init({ state, bus, helpers: {}, registry: new Map() });
  bus.emit('game:started', { newGamePlus: null });
  const due = state.story.ambientNextAtS;
  assert.ok(due > 1);
  // Let the scheduled opening transmissions play before the fight.
  state.tick = Math.ceil(due * 60) - 60;
  state.simTime = state.tick / 60;
  radio.update(1 / 60, state);
  const ambient = [];
  bus.on('comms:popup', line => {
    if (line.category === 'ambient') ambient.push(line);
  });
  // Fire one second before the first naturally scheduled ambient line.
  bus.emit('combat:fire', {
    ownerId: state.playerId, ownerGeneration: 1, tick: state.tick,
    weaponId: 'wpn_pulse_laser_s', hardpointIdx: 0,
    origin: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, volleyLayers: 0,
  });
  const clearAt = state.story.narrativeCalmUntilS;
  assert.equal(clearAt, state.simTime + 8);
  function step() {
    state.simTime = ++state.tick / 60;
    radio.update(1 / 60, state);
  }
  while ((state.tick + 1) / 60 < clearAt) step();
  assert.equal(ambient.length, 0);
  assert.equal(state.story.ambientNextAtS, due, 'the due transmission stayed queued');
  step();
  assert.equal(ambient.length, 1);
  step();
  assert.equal(ambient.length, 1);
});
