import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runXpForLevel } from '../src/core/runState.js';
import { getPilotCard, isPilotCardEligible } from '../src/data/pilotTree.js';
import { runSession } from '../src/systems/runSession.js';
import { mulberry32FromContinuation } from '../src/core/rng.js';

function draft(seed) {
  const state = createGameState(seed);
  const bus = createBus();
  runSession.init({ state, bus });
  const go = nextPhase => {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: 0 });
    assert.equal(state.run.phase, nextPhase);
  };
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  go('arena_intro');
  go('wave_intro');
  go('active');
  bus.emit('run:awardRequested', { xp: runXpForLevel(14), credits: 900, reason: 'kill' });
  go('cleanup');
  go('draft');
  const cards = () => state.run.pilot.offer.cards;
  function take(index) {
    const id = cards()[index];
    assert.ok(isPilotCardEligible(getPilotCard(id), state.run.pilot, 'swarm'), id);
    bus.emit('run:pilotCardRequested', { index });
    assert.equal(state.run.pilot.nodes.at(-1), id);
    if (!state.run.pilot.offer) {
      go('wave_intro');
      go('active');
      go('cleanup');
      go('draft');
    }
  }
  return { state, bus, cards, take };
}

test('two unrelated earned picks get a shared route to Black Hole or Meteor Shower', () => {
  const { cards, take, state } = draft(1);
  take(0);
  take(2);
  assert.equal(state.run.pilot.points.gunner, 1);
  assert.equal(state.run.pilot.points.ghost, 1);
  assert.equal(new Set(cards()).size, 3);
  assert.equal(getPilotCard(cards()[2]).branch, 'conjurer');
  for (const id of cards()) assert.ok(isPilotCardEligible(getPilotCard(id), state.run.pilot, 'swarm'));
  const before = state.rng.getState();
  take(0);
  const ordinary = runSession._drawPilotCards({ ...state, rng: mulberry32FromContinuation(before) }, state.run);
  assert.deepEqual(cards(), ordinary, 'the alternate hand uses ordinary weights, even if the same branch wins');
});

test('four Gunner and four Rigger points put Orbital Saw in the next partner slot', () => {
  for (const pick of [0, 1]) {
    const { state, cards, take } = draft(8);
    for (const index of [0, 0, 0, 1, 0, 0, 1, 0]) take(index);
    assert.equal(state.run.pilot.points.gunner, 4);
    assert.equal(state.run.pilot.points.rigger, 4);
    assert.equal(new Set(cards()).size, 3);
    assert.equal(cards()[1], 'evolution_orbital_saw');
    take(pick);
    assert.equal(state.run.pilot.nodes.includes('evolution_orbital_saw'), pick === 1);
    assert.notEqual(cards()[1], 'evolution_orbital_saw', 'declining restores the ordinary partner slot');
  }
});
