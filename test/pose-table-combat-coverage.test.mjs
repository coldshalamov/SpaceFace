import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPosePlayerScalars, createPoseTableReader, createPoseTableWriter, createSharedPoseTable, POSE_ROW_STRIDE,
} from '../src/core/simPoseTable.js';
import { createRepresentativeCombatActorWriter } from '../src/runtime/representativeCombatActors.js';
import { COMBAT_DRAW_ROW } from '../src/runtime/combatDrawPacket.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';

test('a malformed or reordered transfer keeps the newest valid roster and its omission receipt', () => {
  const writer = createPoseTableWriter(null, { capacity: 64 });
  const reader = createPoseTableReader();
  const legacy = { id: 3, occupantGeneration: 31, pos: { x: 20, z: 0 } };
  const packetActor = { id: 4, occupantGeneration: 32, pos: { x: 12, z: 0 } };
  const state = { tick: 10, simTime: 10 / 60, entityList: [legacy, packetActor] };
  const journal = { getActiveGeneration: () => 1, getWriteSequence: () => 50 };
  const publish = () => {
    writer.write(state, journal, { lifecycleGeneration: 2, omitPose: e => e === packetActor });
    state.tick++;
    state.simTime = state.tick / 60;
    return writer.takeTransfer();
  };
  const first = publish();
  reader.acceptTransfer(first);
  assert.equal(reader.read().snapshot.tick, 10);

  reader.acceptTransfer(publish());
  const damaged = publish();
  // A compact transfer lost half of its exact-life omission record.
  reader.acceptTransfer(damaged.slice(0, damaged.byteLength - Float64Array.BYTES_PER_ELEMENT));
  const current = reader.read().snapshot;
  assert.equal(current.tick, 11);
  assert.equal(current.overflow, false);
  assert.equal(current.omittedCount, 1);
  assert.deepEqual([...current.rows.subarray(POSE_ROW_STRIDE, POSE_ROW_STRIDE + 2)], [4, 32]);

  reader.acceptTransfer(first);
  assert.deepEqual(reader.read(), { snapshot: current, advanced: false });
  reader.acceptTransfer(damaged);
  assert.equal(reader.read().snapshot.tick, 12, 'a valid newer transfer recovers immediately');
});

function fixture(shared) {
  const descriptor = shared ? createSharedPoseTable(64) : null;
  const writer = createPoseTableWriter(descriptor, { capacity: 64 });
  const reader = createPoseTableReader();
  if (descriptor) assert.equal(reader.bindShared(descriptor), true);
  const publish = (state, journal, omitPose) => {
    writer.write(state, journal, { lifecycleGeneration: 2, omitPose });
    if (!shared) reader.acceptTransfer(writer.takeTransfer());
    return reader.read().snapshot;
  };
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free',
      appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true, vel: { x: 3, z: 0 },
  };
  const legacy = { id: 2, type: 'wreck', occupantGeneration: 42, alive: true, pos: { x: 17, z: 0 } };
  const state = { playerId: 1, tick: 3, entityList: [player, legacy], entities: new Map([[1, player], [2, legacy]]) };
  const journal = {
    getActiveGeneration: () => 1,
    activePoseEntities: () => state.entityList,
    getWriteSequence: () => 50,
  };
  const append = createRepresentativeCombatActorWriter();
  const columns = { rows: new Float64Array(COMBAT_DRAW_ROW.STRIDE), capacity: 1 };
  return { state, player, legacy, append, columns, readPose: () => publish(state, journal, append.coversPose) };
}

for (const shared of [true, false]) {
  test(`legacy pose rows retire only after exact actor publication (${shared ? 'shared' : 'transfer'})`, () => {
    const { state, player, legacy, columns, append, readPose } = fixture(shared);
    assert.equal(append(state, columns), 1);
    assert.equal(readPose().count, 2, 'a staged actor still needs compatibility pose');
    append.confirmPublication();

    const sample = readPose();
    assert.equal(sample.count, 1);
    assert.equal(sample.omittedCount, 1);
    assert.equal(sample.lifecycleGeneration, 2);
    assert.equal(sample.player.hull, player.hull);
    assert.equal(sample.playerOccupantGeneration, 41);
    const matchedFacade = { ...player, hull: 1 };
    const reusedFacade = { ...player, occupantGeneration: 44, hull: 2 };
    assert.equal(applyPosePlayerScalars(sample, matchedFacade), true);
    assert.equal(matchedFacade.hull, player.hull);
    assert.equal(applyPosePlayerScalars(sample, reusedFacade), false);
    assert.equal(reusedFacade.hull, 2);
    assert.deepEqual([...sample.rows.subarray(0, 4)], [legacy.id, 1, legacy.occupantGeneration, 17]);
    assert.deepEqual([...sample.rows.subarray(POSE_ROW_STRIDE, POSE_ROW_STRIDE + 2)], [player.id, player.occupantGeneration]);

    const world = createPresentationWorld();
    world.allocateRecord({ entityId: 1, generation: 1, sequence: 1, spawnSequence: 1, occupantGeneration: 41, x: 10 }, player);
    world.allocateRecord({ entityId: 3, generation: 1, sequence: 2, spawnSequence: 2, occupantGeneration: 43, x: 0 }, { id: 3, occupantGeneration: 43 });
    const representedSlot = world.getSlotForEntityId(1);
    const goneSlot = world.getSlotForEntityId(3);
    world.applySharedPoseTable(sample);
    assert.equal(world.x[representedSlot], 10, 'the exclusion has no transform to overwrite');
    assert.equal(world.doomed[representedSlot], 0, 'late combat packets do not doom this lifetime');
    assert.equal(world.doomed[goneSlot], 1, 'legacy absence still retires fully covered lives');

    player.data.appearance = { ...player.data.appearance, hullColor: '#aa1177' };
    state.tick++;
    assert.equal(append(state, columns), 1, 'the live handback carries a marker');
    append.confirmPublication();
    const handback = readPose();
    assert.equal(handback.omittedCount, 0);
    assert.equal(handback.count, 2);

    const packetWorld = createPresentationWorld();
    const handle = packetWorld.allocateEntity({ ...player, occupantGeneration: 44, pos: { x: 55, y: 0, z: 0 } });
    assert.equal(packetWorld.sourceGenerations[handle.slot], 0);
    packetWorld.applySharedPoseTable(handback);
    assert.equal(packetWorld.x[handle.slot], 55);
    assert.equal(packetWorld.doomed[handle.slot], 0, 'a late full legacy row cannot hide a newer packet life');

    player.alive = false;
    state.tick++;
    append(state, columns);
    append.confirmPublication();
    assert.equal(readPose().count, 2, 'journaled death-tail poses still publish');

    const replacement = { ...player, alive: true, occupantGeneration: 44 };
    state.entities.set(1, replacement);
    state.entityList[0] = replacement;
    assert.equal(readPose().omittedCount, 0, 'an old classification cannot cover a different occupant');
  });
}
