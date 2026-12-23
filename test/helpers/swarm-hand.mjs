import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { runXpForLevel } from '../../src/core/runState.js';
import { runSession } from '../../src/systems/runSession.js';

export function firstBreak(t, { level = 2, credits = 0 } = {}) {
  const seed = 422, state = createGameState(seed), bus = createBus();
  const session = Object.create(runSession);
  session.init({ state, bus });
  t.after(() => session.destroy());
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
  function go(nextPhase) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'round', tick: 0 });
    assert.equal(state.run.phase, nextPhase);
  }
  go('arena_intro');
  go('wave_intro');
  go('active');
  state.run.wave = 1;
  bus.emit('run:awardRequested', { xp: runXpForLevel(level), credits, reason: 'kill' });
  assert.equal(state.run.pilot.offer, null);
  go('cleanup');
  go('draft');
  // Keep the opening deal, then exercise a later break with the whole bank available.
  state.run.wave = 2;
  session._handLimit = state.run.pilot.banked;
  return { state, bus };
}
