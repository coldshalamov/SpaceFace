import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { save } from '../src/save/saveSystem.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';

test('Dione has no practice offer on a fresh board or a restored old board', () => {
  const sim = createSimulation({ seed: 47, systems: [save, economy, missions] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_dione_lane';
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200,
      data: { defId: 'ship_kestrel', fittings: [] } });
    state.playerId = player.id;
    const owner = sim.registry.get('missions');
    const board = owner.ensureBoard('station_dione');
    const retired = row => row?.type === 'dione_target_practice';
    assert.equal(board.slots.some(retired), false);

    // Model a save made before the range was retired, including its cached board.
    state.story.flags.dioneTargetPractice = { name: 'Range Pilot', score: 6, callsign: 'Ace' };
    board.slots.unshift({ id: 'dione_target_practice_offer', type: 'dione_target_practice',
      source: 'dione_target_practice', stationId: 'station_dione', title: 'Target Practice' });
    const saves = sim.registry.get('save');
    const oldSave = JSON.parse(JSON.stringify(saves.serialize('Old Dione range')));
    assert.equal(saves.loadEnvelope(oldSave), true);
    assert.equal(state.story.flags.dioneTargetPractice.score, 6);
    assert.equal(owner.ensureBoard('station_dione').slots.some(retired), false);
  } finally { sim.dispose(); }
});
