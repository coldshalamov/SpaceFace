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

test('two unrelated earned picks get a shared route to Meteor Shower or Pile Driver', () => {
  // Stealth never deals in Swarm any more, so the shared route is Guns + Ramming bridging
  // through Powers (a partner to both): Meteor Shower needs Guns + Powers, Pile Driver
  // needs Ramming + Powers. Seed 1 deals exactly that pair of unrelated picks.
  const { cards, take, state } = draft(1);
  take(0);
  take(2);
  assert.equal(state.run.pilot.points.gunner, 1);
  assert.equal(state.run.pilot.points.juggernaut, 1);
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
    // Preset the pilot one Rigger point short. With every ranked card capped at 3, Long Reel
    // alone no longer carries Rigger to four on the seeded hands (it stops at rank 3), so the
    // crossing pick is dealt here as Quick Latch; the pick and the next deal stay on the live
    // route through the bus.
    state.run.pilot = {
      points: { gunner: 4, rigger: 3 },
      nodes: [
        'gunner_plus_shot', 'gunner_plus_shot', 'gunner_plus_shot', 'gunner_pierce',
        'rigger_long_reel_rank', 'rigger_long_reel_rank', 'rigger_long_reel_rank',
      ],
      banked: 3,
      offer: { cards: ['rigger_quick_latch'], rerolls: 0 },
    };
    take(0);
    assert.equal(state.run.pilot.points.gunner, 4);
    assert.equal(state.run.pilot.points.rigger, 4);
    assert.equal(new Set(cards()).size, 3);
    assert.equal(cards()[1], 'evolution_orbital_saw');
    take(pick);
    assert.equal(state.run.pilot.nodes.includes('evolution_orbital_saw'), pick === 1);
    assert.notEqual(cards()[1], 'evolution_orbital_saw', 'declining restores the ordinary partner slot');
  }
});
