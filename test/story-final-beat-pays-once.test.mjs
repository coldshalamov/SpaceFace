import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';

test('the legacy final chapter pays, advances and requests a story autosave once across mission ticks', () => {
  const state = createGameState(47), bus = createBus();
  const ctx = { state, bus, helpers: {}, registry: new Map() };
  state.mode = 'flight';
  state.player.credits = 110000;
  state.factions.faction_scn = { rep: 55 };
  const jobs = Object.create(missions);
  const saves = Object.create(save);
  const autosaves = [], advances = [];
  saves.requestAutosave = reason => autosaves.push(reason);
  Object.create(economy).init(ctx);
  jobs.init(ctx);
  saves.init(ctx);
  jobs.deserialize({
    story: { beatIndex: 7, branch: 'patrol', flags: { beat_6_done: true }, chainProgress: 0 },
  });
  bus.on('story:beatAdvanced', event => advances.push(event));
  for (let tick = 1; tick <= 120; tick++) {
    state.tick = tick;
    state.simTime = tick / 60;
    jobs.update(1 / 60, state);
  }
  assert.equal(state.player.credits, 115000);
  assert.equal(state.story.flags.beat_7_done, true);
  assert.equal(state.story.flags.endgame, true);
  assert.deepEqual(advances, [{ fromIndex: 7, toIndex: 7, branch: 'patrol' }]);
  assert.deepEqual(autosaves.filter(reason => reason === 'story'), ['story']);
});
