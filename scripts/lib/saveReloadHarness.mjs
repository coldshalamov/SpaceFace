import { createSimulation } from '../../src/core/sim.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { save } from '../../src/save/saveSystem.js';

// Keep the real save owner, entity allocator and entropy streams. Only sector
// entry is synthetic: it moves the player and can occupy the old target's id.
export function makeHarness(seed, { spawnInterloperOnEnter = false } = {}) {
  const world = {
    name: 'world',
    serialize() { return { currentSectorId: sim.state.world.currentSectorId }; },
    deserialize(data) { sim.state.world.currentSectorId = data.currentSectorId; },
    enterSector(sectorId) {
      const { state, bus } = sim;
      state.world.currentSectorId = sectorId;
      if (spawnInterloperOnEnter) sim.spawn({
        type: 'asteroid', alive: true, collides: true, radius: 6, mass: 200,
        pos: { x: -120, z: 80 }, data: { scenarioRole: 'restore_interloper' },
      });
      const player = state.entities.get(state.playerId);
      if (player) {
        player.pos.set(999, 0, 999);
        player.prevPos.copy(player.pos);
        player.vel.set(0, 0, 0);
        player.rot = player.prevRot = -2;
        player.angVel = 0;
      }
      bus.emit('sector:enter', { sectorId });
    },
  };
  const sim = createSimulation({ seed, systems: [world, save] });
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = NEW_GAME.startingSectorId;
  sim.bus.on('save:error', error => console.error('Save error', error));
  return { ...sim, save: sim.registry.get('save') };
}
