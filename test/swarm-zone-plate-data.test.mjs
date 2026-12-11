import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { KILN_ZONE_BARKS } from '../src/data/barks.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { resetCrucibleMetaForTests, saveCrucibleMeta } from '../src/systems/survivalRecords.js';

test('wave plans carry the opening zone and its recorded stars on the slam', () => {
  resetCrucibleMetaForTests();
  saveCrucibleMeta({ ladder: { arenas: { helios_core: { zones: { 1: { stars: 2 } } } } } });
  const state = createGameState(7);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  state.run.phase = 'active';
  state.run.arenaId = 'helios_core';
  const bus = createBus();
  const slams = [];
  bus.on('swarm:roundSlam', (payload) => slams.push(payload));
  swarmJuice.init({ state, bus, helpers: {} });
  try {
    for (const wave of [1, 2, 11, 21]) {
      state.run.wave = wave;
      const plan = planWave({ seed: 7, arenaId: 'helios_core', wave, ruleset: 'swarm' });
      bus.emit('run:wavePlanned', { wave, plan, tick: 0 });
    }
    assert.deepEqual(slams.map((s) => s.zone), [
      { index: 0, name: 'The Pack', startWave: 1, starsEarned: 0 },
      undefined,
      { index: 1, name: 'The Wing', startWave: 11, starsEarned: 2 },
      { index: 2, name: 'The Anvil', startWave: 21, starsEarned: 0 },
    ]);
    assert.equal(Object.hasOwn(slams[1], 'zone'), false);
  } finally {
    swarmJuice.destroy();
    resetCrucibleMetaForTests();
  }
});

test('Kiln has one chapter line for zones two and three', () => {
  assert.deepEqual(KILN_ZONE_BARKS, {
    1: { speaker: 'Kiln', text: 'Zone two. The Wing flies in formation. Ruin it.' },
    2: { speaker: 'Kiln', text: 'Zone three. The Anvil does not move. Feed it.' },
  });
});
