import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { ships, makeShipEntitySpec } from '../../src/systems/ships.js';
import { cargo } from '../../src/systems/cargo.js';
import { combat } from '../../src/systems/combat.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { save } from '../../src/save/saveSystem.js';

export async function session() {
  const sim = createSimulation({ seed: 4242, systems: [ships, cargo, combat, flightV3, tetherGameplay, physics, save] });
  const state = sim.state, shipOwner = sim.registry.get('ships');
  state.mode = 'flight';
  state.ui.screenStack.length = 0;
  state.save.currentSlot = 'previous-session';
  shipOwner.newGame();
  const owned = state.player.ownedShips[0];
  const player = sim.spawn(makeShipEntitySpec(owned.defId, { team: 0, isPlayer: true,
    player: state.player, fittings: owned.fittings, pos: { x: -200, z: -80 } }));
  state.playerId = player.id;
  shipOwner.recomputeActiveShip();
  assert.equal(sim.registry.get('cargo').addCargo('cmdty_refined_metals', 99), 99);
  sim.registry.get('cargo').recompute();
  shipOwner.flushCargoMassRefresh();
  // Saved target 2 must not resolve to this outgoing asteroid after Continue.
  const rock = sim.spawn({ type: 'asteroid', mass: 200, radius: 6, pos: { x: -100, z: -80 },
    flags: { persistent: true }, data: { name: 'Old rock' } });
  const owner = sim.registry.get('physics');
  assert.equal(await owner.prepareBackend(state), true);
  const line = sim.registry.get('combat').kernel.attachments.create({
    defId: 'tether_standard', ownerId: player.id, targetId: rock.id,
  });
  assert.equal(line.ok, true, JSON.stringify(line));
  sim.registry.get('tetherGameplay').update(1 / 60, state);
  assert.equal(state.player.tether.active, true);
  return { sim, state, owner, saver: sim.registry.get('save'),
    dispose() { owner._sg02?.dispose(); sim.dispose(); } };
}
