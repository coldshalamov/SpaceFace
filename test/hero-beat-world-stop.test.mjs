import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { HERO_BEAT_EVENT, heroBeat } from '../src/systems/heroBeat.js';

test('the authoritative simulation emits the beat and keeps its fixed steps', (t) => {
  const sim = createSimulation({ seed: 5150, systems: [heroBeat] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.ui.screenStack = [];
  const player = sim.spawn({ type: 'ship', alive: true, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 12, team: 0 });
  state.playerId = player.id;

  sim.stepWithResult(SIM_DT);
  const before = state.simTime;
  const beats = [];
  sim.bus.on(HERO_BEAT_EVENT, (beat) => beats.push(beat.cause));
  sim.bus.emit('combat:throwKillHeavy', { pos: { x: 40, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 200 });
  assert.deepEqual(beats, ['throwKillHeavy']);
  assert.equal(sim.stepWithResult(SIM_DT), 'gameplay');
  assert.equal(state.simTime, before + SIM_DT);
});
