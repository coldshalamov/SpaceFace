import assert from 'node:assert/strict';
import test from 'node:test';

import { runXpForLevel } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RANK_PLATING_ID } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';
import { buildSlotList, makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { swarmElites } from '../src/systems/swarmElites.js';

test('two Plating ranks survive fitting and stripping a hull upgrade at the Swarm Bench', (t) => {
  const seed = 1;
  const sim = createSimulation({ seed, systems: [ships, runSession, survivalDraft, swarmElites] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const shipyard = registry.get('ships');
  shipyard.newGame({ unfittedHullId: 'ship_hornet' });
  const owned = shipyard.ownedShip();
  const ship = sim.spawn(makeShipEntitySpec(owned.defId, {
    isPlayer: true, player: state.player, fittings: owned.fittings, legacyWeaponFallback: false,
  }));
  state.playerId = ship.id;
  state.mode = 'flight';
  const baseHull = ship.hullMax;

  const transition = (expectedPhase, nextPhase) => {
    bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: state.tick });
    assert.equal(state.run.phase, nextPhase);
  };
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
  transition('loadout', 'arena_intro');
  transition('arena_intro', 'wave_intro');
  transition('wave_intro', 'active');
  bus.emit('run:awardRequested', { xp: runXpForLevel(3), reason: 'kill', wave: state.run.wave });
  transition('active', 'cleanup');
  transition('cleanup', 'draft');

  for (let rank = 1; rank <= 2; rank += 1) {
    const index = state.run.pilot.offer.cards.indexOf(SWARM_RANK_PLATING_ID);
    assert.ok(index >= 0, `the seeded hand deals Plating rank ${rank}`);
    bus.emit('run:pilotCardRequested', { index });
    registry.get('swarmElites').update(1 / 60);
    assert.equal(ship.hullMax, baseHull + 14 * rank);
  }

  const patchKit = 'mod_hull_patch_kit_s';
  bus.emit('ships:grantModule', { defId: patchKit, reason: 'test' });
  const { instanceId } = state.player.moduleInventory.find(({ defId }) => defId === patchKit);
  const hullDef = SHIPS.find(({ id }) => id === owned.defId);
  const slotIndex = buildSlotList(hullDef).findIndex(({ type }) => type === 'utility');
  bus.emit('run:refitFitRequested', { slotIndex, instanceId });
  assert.equal(owned.fittings[slotIndex], patchKit);
  assert.equal(ship.hullMax, baseHull + 30 + 28, 'the Bench adds the patch kit to the plated hull');

  bus.emit('run:refitStripRequested', { slotIndex });
  assert.equal(owned.fittings[slotIndex], null);
  registry.get('swarmElites').update(1 / 60);
  assert.equal(ship.hullMax, baseHull + 28, 'stripping and the next tick keep exactly two ranks');
});
