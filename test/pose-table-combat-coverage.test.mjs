import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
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

// Exercise the worker's own publication filter after the combat actor is confirmed.
test('worker render table retains a combat-owned body and its vitals', async () => {
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  const url = new URL('../src/core/wholeSimBrowserWorker.js?rtb2-coverage', import.meta.url);
  const hook = registerHooks({ load(moduleUrl, context, next) {
    const loaded = next(moduleUrl, context);
    if (moduleUrl !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `\nexport function testPublishTable(table, state, journal, actor) {
  localClock.enabled = true;
  const receipt = configureLeanTransport({ renderTable: table });
  appendCombatActorRows = actor; combatPoseState = state; combatPoseTick = state.tick;
  combatDrawAdmission = requestedDrawAdmission; localClock.stopped = false;
  let duplicateWrites = 0;
  poseWriter = { write() { duplicateWrites++; } };
  onSimStep(state, journal);
  return { shared: receipt.renderRoster, duplicateWrites };
}\n` };
  } });
  try {
    const worker = await import(url.href);
    const { state, player, append, columns } = fixture(true);
    append(state, columns); append.confirmPublication();
    assert.equal(append.coversPose(player), true);
    const table = createRenderTable({ capacity: 64, shared: false });
    let lookups = 0;
    const journal = {
      activePoseEntities: () => state.entityList.values(),
      getActiveGeneration: id => { lookups++; return id; },
    };
    assert.deepEqual(worker.testPublishTable(table, state, journal, append),
      { shared: true, duplicateWrites: 0 });
    const reader = createRenderTableReader(table);
    const slot = reader.latest().slot;
    assert.equal(slot.rowCount, 2);
    assert.ok(reader.rowOf(slot, player.id, 1) >= 0);
    assert.equal(reader.readVitals(slot, player.id, 1).hull, player.hull / player.hullMax);
    assert.equal(reader.readVitals(slot, player.id, 1).shield, player.shield / player.shieldMax);
    assert.ok(reader.rowOf(slot, 2, 2) >= 0, 'the other pose-roster body keeps its own generation');
    assert.equal(lookups, 2, 'one roster lookup per journal life');
    const stale = state.entityList[1];
    state.entities.set(stale.id, { ...stale, occupantGeneration: 99 });
    state.tick++;
    worker.testPublishTable(table, state, journal, append);
    assert.equal(reader.latest().slot.rowCount, 1, 'an old occupant cannot reappear from the shared roster');
    state.entities.set(stale.id, stale);
    for (let id = 3; id <= 65; id++) {
      const e = { ...stale, id };
      state.entities.set(id, e);
      state.entityList.push(e);
    }
    const larger = createRenderTable({ capacity: 128, shared: false });
    state.tick++;
    worker.testPublishTable(larger, state, journal, append);
    assert.equal(createRenderTableReader(larger).latest().slot.rowCount, 65,
      'the shared roster uses the full render capacity');
  } finally {
    hook.deregister();
    if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf;
  }
});
