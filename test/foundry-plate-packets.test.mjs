import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import {
  representativeCombatActorRecipe,
} from '../src/runtime/representativeCombatActors.js';
import { planArenaInstall, survivalArena } from '../src/systems/survivalArena.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

test('Foundry bank table rows preserve the materialized collision plates and installation tags', t => {
  const state = createGameState(19);
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const arena = Object.create(survivalArena);
  Object.assign(arena, { state, ctx: { helpers }, _roomIds: [], _roomSolids: new Map() });
  const anchor = { x: 178, z: -35 };
  const wave = 17;
  const install = planArenaInstall({ arenaId: FOUNDRY_ARENA_ID, arenaPhase: 'idle', seed: 19, wave, anchor });
  // FOUNDRY-HALL-1: the round's bank plates ride the table; the level's walls and machines are
  // collision-only bodies (`_noMesh`) the Foundry set draws, so they never enter it.
  const hall = planFoundryHall({ at: anchor });
  arena._materializeRoom(install.toys, wave);
  arena._materializeHall(hall);
  const levelPieces = state.entityIndex.stations.filter(entity => entity.data.foundryHallPiece);
  assert.equal(levelPieces.length, hall.solids.length);
  assert.ok(levelPieces.every(entity => entity._noMesh === true));
  const plates = state.entityIndex.stations.filter(entity => entity.data.roomKind === 'plate' && !entity.data.foundryHallPiece);
  assert.equal(plates.length, 3);

  // Move one authority sample away from the plan's pose before serializing.
  plates[0].pos.y = 5;
  plates[0].rot += 0.25;
  const committed = createCommittedCombatFrameView();
  const slot = createCombatTable({ capacity: 1024 }).publish(state, {
    admissionGeneration: 3, lifecycleGeneration: 4, simTime: 0, timeOrigin: 1000, monotonicMs: 1,
  });
  assert.ok(slot);
  assert.equal(committed.applyAccepted(slot.combat, 3), true);
  assert.equal(committed.actors.entities.length, plates.length, 'only the round plates are committed actors');
  assert.equal(new Set(committed.actors.entities.map(actor => actor.visualRecipe.key)).size, plates.length);
  for (const plate of plates) {
    const actor = committed.actors.byId.get(plate.id);
    assert.equal(actor.occupantGeneration, plate.occupantGeneration);
    assert.equal(actor.worldEpoch, slot.combat.epoch);
    assert.equal(actor.type, 'station');
    assert.equal(actor.collides, true);
    assert.equal(actor.ownerId, null);
    assert.equal(actor.data.roomWave, wave);
    for (const name of ['roomSolidId', 'roomToyId', 'roomKind', 'roomOwner', 'roomDynamic', 'propRole', 'surfaceMaterial', 'nocturne']) {
      assert.deepEqual(actor.data[name], plate.data[name]);
    }
    assert.deepEqual(actor.pos, { x: plate.pos.x, y: plate.pos.y || 0, z: plate.pos.z });
    assert.deepEqual(foundryPlateShape(actor), foundryPlateShape(plate));
  }

  assert.equal(representativeCombatActorRecipe(1_000_000_000).data.defId, 'ship_kestrel');
});
