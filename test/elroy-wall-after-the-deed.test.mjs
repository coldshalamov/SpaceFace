import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { story as storyProto } from '../src/systems/story.js';
import { GRAFFITI } from '../src/data/narrative.js';

function storyHarness() {
  const state = createGameState(4242);
  const bus = createBus();
  const sys = Object.assign({}, storyProto);
  sys.state = state;
  sys.bus = bus;
  sys.helpers = { voice: { say: () => true } };
  sys.registry = { get: () => null };
  const lines = [];
  bus.on('graffiti:show', (p) => lines.push(p));
  return { state, sys, lines };
}

test('Book 2 waits for Elroy and keeps the custody wall free of the medicine line', () => {
  const { state, sys, lines } = storyHarness();
  sys._onBeatAdvanced({ fromIndex: 1, toIndex: 2 });
  // Allow both former delayed lines to come due before resolving the writ.
  state.simTime += 7;
  sys._pumpScheduled();
  assert.equal(lines.length, 0);

  state.story.flags.elroy_outcome = 'custody';
  sys._onElroyResolved({ entityId: 9, outcome: 'custody' });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THIRD_TAG_MEANS_SURVIVOR && g.where === 'airlock'));
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  assert.ok(!lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE));
});

test('force leaves the medicine line at the airlock and the missed tag on the bulkhead', () => {
  const { state, sys, lines } = storyHarness();
  state.story.flags.elroy_outcome = 'force';
  sys._onElroyResolved({ entityId: 9, outcome: 'force' });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE && g.where === 'airlock'));
  assert.ok(lines.some((g) => g.line === GRAFFITI.ELROY_THIRD_TAG && g.where === 'bulkhead'));
});

test('Book 3 keeps the medicine backstop for saves without an Elroy outcome', () => {
  const { sys, lines } = storyHarness();
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE && g.where === 'airlock'));
});
