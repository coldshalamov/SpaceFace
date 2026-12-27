import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationJournal, PRESENTATION_JOURNAL_KINDS } from '../src/core/presentationJournal.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { POSE_ROW, POSE_ROW_STRIDE, setActivePoseFeed } from '../src/core/simPoseTable.js';
import { render } from '../src/render/renderer.js';
import { applyAsteroidFieldPresentationDelta } from '../src/world/asteroidField.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { createPresentationQueries } from '../src/render/presentationQueries.js';
import {
  createPresentationWorld,
  PRESENTATION_DIRTY,
  PRESENTATION_FLAGS,
} from '../src/render/presentationWorld.js';
import './helpers/f07-frame-preparation.mjs';

function entity(id, {
  type = 'ship',
  x = 0,
  y = 0,
  z = 0,
  prevX = x,
  prevY = y,
  prevZ = z,
  rot = 0,
  prevRot = rot,
  bank = 0,
  prevBank = bank,
  pitch = 0,
  prevPitch = pitch,
  radius = 4,
  flags = {},
} = {}) {
  return {
    id,
    type,
    alive: true,
    pos: { x, y, z },
    prevPos: { x: prevX, y: prevY, z: prevZ },
    rot,
    prevRot,
    bank,
    prevBank,
    pitch,
    prevPitch,
    radius,
    flags,
    presentationVisualRevision: 0,
  };
}

function stateFor(entities) {
  return {
    entityList: entities,
    entities: new Map(entities.map((value) => [value.id, value])),
  };
}

function bind(world, value) {
  const handle = world.handleForEntityId(value.id);
  assert.ok(handle);
  const mesh = { userData: {} };
  assert.equal(world.bindMesh(handle, mesh, value, value.radius), true);
  return { handle, mesh };
}

test('full and sliced publications retain every new row across growth and retire only absences', () => {
  for (const paced of [false, true]) {
    const world = createPresentationWorld({ capacity: 16 });
    const rows = Array.from({ length: 72 }, (_, i) => entity(i + 1));
    function publish(sample) {
      if (paced) {
        for (const _ of world.updateFromEntitiesSteps(sample, null, null, 7)) { /* resume */ }
      } else world.updateFromEntities(sample);
    }
    publish([...rows, rows[68]]);
    assert.equal(world.activeCount, 72);
    assert.equal(world.diagnostics.duplicateIdRejects, 1);
    const handle = world.handleForEntityId(70);
    publish(rows.slice(20));
    assert.equal(world.activeCount, 52);
    assert.ok(world.isHandleValid(handle));
    world.dispose();
  }
});

test('PresentationWorld reuses dense slots without accepting stale handles', () => {
  const world = createPresentationWorld({ capacity: 16, cellSize: 64 });
  const first = entity(7, { x: 12 });
  const firstHandle = world.allocateEntity(first, 3);
  bind(world, first);

  assert.equal(world.activeCount, 1);
  assert.equal(world.boundCount, 1);
  assert.equal(world.isHandleValid(firstHandle), true);
  assert.equal(world.retire(first.id, 3), true);

  const replacement = entity(9, { x: -4 });
  const replacementHandle = world.allocateEntity(replacement, 1);
  assert.equal(replacementHandle.slot, firstHandle.slot);
  assert.notEqual(replacementHandle.generation, firstHandle.generation);
  assert.equal(world.isHandleValid(firstHandle), false);
  assert.equal(world.isHandleValid(replacementHandle), true);
  assert.equal(world.activeCount, 1);
});

test('worker endpoints own interpolation while static placements and a settled ship stay clean', () => {
  const world = createPresentationWorld();
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const display = createDisplaySample();
  const ship = { ...entity(3), occupantGeneration: 27 };
  const slot = world.allocateEntity(ship).slot;
  const rock = world.allocateEntity(entity(7, { type: 'asteroid', x: 91 })).slot;
  function send(tick, x) {
    ship.pos.x = x;
    writer.writeTick(stateFor([ship]), tick, tick / 60, tick);
    const { snapshot } = reader.read(tick);
    const applied = world.applySharedPoseTable(snapshot, true, reader);
    display.publish(world, snapshot.simTime, 1, { active: true, tableReader: reader, snapshot });
    return applied;
  }
  send(1, 10);
  assert.equal(send(2, 22), 1);
  assert.equal(world.poseHasDelta(slot), true);
  display.sample(1.5 / 60);
  assert.ok(Math.abs(display.presentedPose(3).x - 16) < 1e-5);
  assert.equal(send(3, 22), 1, 'one final sample at rest');
  assert.equal(world.poseHasDelta(slot), false);
  assert.equal(send(4, 22), 0);
  assert.equal(world.x[rock], 91);
  assert.equal(world.doomed[rock], 0);
  display.dispose();
  world.dispose();
});

test('an accepted roster bypasses static room rows and reuses the grid endpoint until a local write', () => {
  const world = createPresentationWorld();
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const display = createDisplaySample();
  const ship = { ...entity(3, { x: 17, bank: 0.1 }), occupantGeneration: 20 };
  const room = { ...entity(8, { type: 'fx', x: 45 }), dressingResident: true };
  const slot = world.allocateEntity(ship).slot;
  world.allocateRecord({ entityId: room.id, generation: 1, sequence: 1, x: room.pos.x }, room);
  const late = world.allocateRecord({ entityId: 9, generation: 1, sequence: 9 }, entity(9)).slot;
  let roomVisits = 0, reads = 0, lookups = 0;
  Object.defineProperty(room, 'dressingResident', { get() { roomVisits++; return true; } });
  const owner = { rowOf(snapshot, id) { lookups++; return reader.rowOf(snapshot, id); } };
  function send(tick, journalEnd) {
    writer.writeTick(stateFor([ship]), tick, tick / 60, tick);
    const { snapshot } = reader.read(tick);
    const counted = { ...snapshot, journalEnd, rows: new Proxy(snapshot.rows, {
      get(target, key) { if (key === '3') reads++; return target[key]; },
    }) };
    world.applySharedPoseTable(counted, true, owner);
    display.publish(world, counted.simTime, 1, { active: true, tableReader: owner, snapshot: counted });
  }
  send(1, 7);
  assert.equal(world.doomed[late], 0);
  reads = roomVisits = 0;
  ship.pos.x = 18;
  send(2, 9);
  assert.equal(world.doomed[late], 1, 'an unchanged roster still retires newly covered births');
  assert.equal(display.presentedPose(8).x, 45);
  assert.equal(display.presentedPose(3).x, 18);
  assert.equal(reads, 1, 'one read for grid and mesh combined');
  assert.equal(roomVisits + lookups, 0, 'room owns its position without a table visit or fallback lookup');
  world.refreshVisibleEntity(slot, { ...ship, pos: { x: 12, y: 0, z: 0 } });
  assert.equal(world.x[slot], 12);
  assert.equal(display.presentedPose(3).x, 18, 'a local rewrite cannot replace the selected worker endpoint');
  display.dispose();
  world.dispose();
});

test('live pose bindings follow reordered rows, late births, remints and reused local slots', () => {
  const world = createPresentationWorld();
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { generationOf: e => e.id + 100 });
  const reader = createRenderTableReader(table);
  const send = (tick, rows) => {
    writer.writeTick(stateFor(rows), tick, tick / 60, tick);
    world.applySharedPoseTable(reader.read(tick).snapshot, true, reader);
  };
  const a = { ...entity(3), occupantGeneration: 20 };
  const b = { ...entity(4), occupantGeneration: 21 };
  const slot = world.allocateEntity(a, 7).slot;
  a.pos.x = 8;
  send(1, [a, b]);
  assert.equal(world.x[slot], 8, 'exact occupant beats reminted source generation');
  const second = world.allocateEntity(b, 8).slot;
  b.pos.x = 24;
  send(2, [a, b]);
  assert.equal(world.x[second], 24, 'birth joins unchanged worker membership');
  a.pos.x = 40;
  send(3, [a, b]);
  assert.equal(world.x[slot], 40);
  send(4, [b, a]);
  assert.equal(world.x[second], 24);
  assert.equal(world.x[slot], 40);
  world.retire(a.id);
  const fresh = world.allocateEntity(entity(5, { x: 70 })).slot;
  assert.equal(fresh, slot);
  send(5, [b, a]);
  assert.equal(world.x[fresh], 70, 'previous occupant cannot repopulate recycled slot');
  assert.equal(world.doomed[fresh], 0, 'unstamped life has no covered spawn');
  send(6, [{ ...b, occupantGeneration: 22, pos: { x: 90, y: 0, z: 0 } }]);
  assert.equal(world.x[second], 24);
  assert.equal(world.doomed[second], 1, 'observed replacement hides the old life');
});

test('a worker promotion arriving before the field handoff keeps the same rock visible through both packets', () => {
  const state = { world: {} };
  applyAsteroidFieldPresentationDelta(state, [{ kind: 'rock', id: 90, x: 10, z: 0, radius: 8 }]);
  const dormant = state.world.asteroidField.byId.get(90);
  const world = createPresentationWorld();
  const { slot } = world.allocateEntity(dormant);
  const { handle, mesh } = bind(world, dormant);
  const queries = createPresentationQueries(world);
  const visible = () => queries.query({ bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 } })
    .visibleSlots.map(i => world.meshRefs[i]);
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const send = (tick, rock) => {
    writer.writeTick(stateFor([rock]), tick, tick / 60, tick);
    world.applySharedPoseTable(reader.read(tick).snapshot, true, reader);
  };
  const live = { ...entity(90, { type: 'asteroid', x: 11, radius: 8 }), occupantGeneration: 3516 };
  assert.deepEqual(visible(), [mesh]);
  send(1, live);
  assert.deepEqual(visible(), [mesh], 'the mobile roster cannot hide the independent field owner');
  assert.equal(world.x[slot], 10);
  applyAsteroidFieldPresentationDelta(state, [], [90]);
  world.refreshVisibleEntity(slot, live);
  assert.equal(world.bindMesh(handle, mesh, live), true);
  live.pos.x = 13;
  send(2, live);
  assert.deepEqual(visible(), [mesh], 'the next mobile packet keeps the promoted slot');
  assert.equal(world.x[slot], 13);
  send(3, { ...live, occupantGeneration: 3517 });
  assert.deepEqual(visible(), [], 'an actual replacement still retires the old body');
});

test('a complete live pose roster keeps independently published dressing on the glass', () => {
  const world = createPresentationWorld();
  const dressing = { ...entity(5, { type: 'fx' }), dressingResident: true };
  const ship = entity(6);
  for (const row of [dressing, ship]) {
    world.allocateRecord({ entityId: row.id, generation: 1, sequence: row.id, x: 0, z: 0 }, row);
    bind(world, row);
  }
  const queries = createPresentationQueries(world);
  const visible = () => queries.query({ bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 } })
    .visibleSlots.map(slot => world.entityIds[slot]);
  assert.deepEqual(visible(), [dressing.id, ship.id]);

  world.applySharedPoseTable({ count: 0, journalEnd: 6, rows: new Float64Array(0) });
  assert.deepEqual(visible(), [dressing.id]);
  assert.equal(world.doomed[world.getSlotForEntityId(ship.id)], 1);
  assert.equal(world.retire(dressing.id, 1), true);
  assert.deepEqual(visible(), []);
});

test('stepped clear does not retire a same-id replacement minted while it is paused', () => {
  const world = createPresentationWorld({ capacity: 16 });
  world.allocateEntity(entity(1), 1);
  world.allocateEntity(entity(2), 1);

  const clear = world.clearSteps(1);
  assert.equal(clear.next().done, false, 'the clear yields after retiring its first captured row');
  assert.equal(world.getSlotForEntityId(1), -1);

  assert.equal(world.retire(2, 1), true);
  const replacement = entity(2, { x: 9, flags: { forceRender: true } });
  const replacementHandle = world.allocateEntity(replacement, 2);
  bind(world, replacement);
  assert.equal(clear.next().done, false, 'the old second row is checked at the next slice');
  assert.equal(clear.next().done, true);

  assert.equal(world.isHandleValid(replacementHandle), true,
    'a suspended clear must leave a newer same-id occupant intact');
  assert.equal(world.getSlotForEntityId(2), replacementHandle.slot);
  assert.equal(world.activeCount, 1);
  assert.equal(world.boundCount, 1, 'the replacement keeps its live mesh binding');
  assert.equal(world.getDiagnostics().bound, 1);
  const candidates = [];
  world.collectSpatialBounds(0, 20, 0, 20, candidates);
  assert.deepEqual(candidates, [replacementHandle.slot], 'the replacement stays queryable in the grid');
  const special = [];
  world.collectSpecialSlots(special);
  assert.deepEqual(special, [replacementHandle.slot], 'special-force membership stays intact');
});

test('a same-pose transform consumes its revision without redundant metadata or transform writes', () => {
  const world = createPresentationWorld({ capacity: 8 });
  const ship = entity(5, { x: 2, z: 3 });
  const handle = world.allocateRecord({
    entityId: 5, generation: 1, revision: 1, x: 2, z: 3, visualRevision: 1,
  }, ship);
  const slot = handle.slot;
  world.clearDirty(slot);
  world.applyTransform({
    entityId: 5, generation: 1, revision: 2, x: 2, y: 0, z: 3,
    prevX: 2, prevY: 0, prevZ: 3, rot: 0, prevRot: 0, bank: 0, prevBank: 0, pitch: 0, prevPitch: 0,
    visualRevision: 4,
  }, ship);
  assert.equal(world.revisions[slot], 2);
  assert.equal(world.visualRevisions[slot], 4);
  assert.equal(world.dirtyMasks[slot], 0, 'unchanged pose and metadata write no dirty bit');
  assert.equal(world.x[slot], 2);
  assert.equal(world.z[slot], 3);
});

test('applyVisual reads and writes visualRevision once through the shared transform path', () => {
  for (const value of [9, undefined]) {
    const world = createPresentationWorld({ capacity: 8 });
    const ship = entity(5, { x: 2, z: 3 });
    const handle = world.allocateRecord({
      entityId: 5, generation: 1, revision: 1, x: 2, z: 3, visualRevision: 1,
    }, ship);
    const slot = handle.slot;
    let reads = 0;
    let writes = 0;
    const record = {
      entityId: 5, generation: 1, revision: 2, x: 2, y: 0, z: 3,
      prevX: 2, prevY: 0, prevZ: 3, rot: 0, prevRot: 0, bank: 0, prevBank: 0,
      pitch: 0, prevPitch: 0,
    };
    if (value !== undefined) {
      Object.defineProperty(record, 'visualRevision', {
        enumerable: true,
        get() { reads++; return value; },
      });
    }
    const stored = world.visualRevisions;
    world.visualRevisions = new Proxy(stored, {
      set(target, property, next) {
        if (property === String(slot)) writes++;
        target[property] = next;
        return true;
      },
    });
    world.clearDirty(slot);
    assert.equal(world.applyVisual(record, ship), slot);
    assert.equal(world.visualRevisions[slot], value === undefined ? 1 : value);
    assert.equal(writes, 1, 'visualRevision is stored once');
    assert.equal(reads, value === undefined ? 0 : 2,
      'applyVisual adds no second visualRevision pass beyond applyTransform');
    assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
    assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  }
});

test('a table-owned transform skips pose writes but still refreshes metadata and revisions', () => {
  const world = createPresentationWorld({ capacity: 8 });
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const ship = { ...entity(3, { x: 10, z: 4 }), occupantGeneration: 27 };
  const handle = world.allocateEntity({
    ...ship, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 },
  }, 27);
  const slot = handle.slot;
  writer.writeTick(stateFor([ship]), 1, 1 / 60, 1);
  const { snapshot } = reader.read(1);
  assert.equal(world.applySharedPoseTable(snapshot, true, reader), 1);
  world.clearDirty(slot);
  let poseReads = 0;
  let visualWrites = 0;
  const record = {
    entityId: 3, kind: PRESENTATION_JOURNAL_KINDS.TRANSFORM, generation: 27, revision: 2, tick: 1,
    get x() { poseReads++; return 99; },
    y: 0,
    get z() { poseReads++; return 99; },
    prevX: 99, prevY: 0, prevZ: 99, rot: 1, bank: 0, pitch: 0, prevRot: 1, prevBank: 0, prevPitch: 0,
    visualRevision: 5, entityType: 'ship',
  };
  const stored = world.visualRevisions;
  world.visualRevisions = new Proxy(stored, {
    set(target, property, next) {
      if (property === String(slot)) visualWrites++;
      target[property] = next;
      return true;
    },
  });
  assert.equal(world.applyTransform(record, ship, true), slot);
  assert.equal(poseReads, 0, 'the table-owned branch never samples journal pose fields');
  assert.equal(world.x[slot], 10);
  assert.equal(world.z[slot], 4);
  assert.equal(world.revisions[slot], 2);
  assert.equal(world.visualRevisions[slot], 5);
  assert.equal(visualWrites, 1);
  assert.equal(world.dirtyMasks[slot], 0);
  assert.strictEqual(world.poseBinding.latest, snapshot);

  ship.flags = { forceRender: true };
  record.kind = PRESENTATION_JOURNAL_KINDS.VISUAL;
  record.revision = 3;
  record.visualRevision = 6;
  assert.equal(world.applyVisual(record, ship, true), slot);
  assert.equal(poseReads, 0);
  assert.equal(world.x[slot], 10);
  assert.equal(world.visualRevisions[slot], 6);
  assert.equal(visualWrites, 2, 'the table-owned visual path stores visualRevision once');
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  assert.ok(world.flags[slot] & PRESENTATION_FLAGS.FORCE_RENDER);
  const special = [];
  world.collectSpecialSlots(special);
  assert.deepEqual(special, [slot]);
});

test('a same-pose transform still applies flag membership and type metadata changes', () => {
  const world = createPresentationWorld({ capacity: 8 });
  const ship = entity(5, { x: 2, z: 3 });
  const handle = world.allocateRecord({
    entityId: 5, generation: 1, revision: 1, x: 2, z: 3, visualRevision: 1, entityType: 'ship',
  }, ship);
  const slot = handle.slot;
  const record = {
    entityId: 5, generation: 1, revision: 2, x: 2, y: 0, z: 3,
    prevX: 2, prevY: 0, prevZ: 3, rot: 0, prevRot: 0, bank: 0, prevBank: 0,
    pitch: 0, prevPitch: 0, visualRevision: 1,
  };
  const special = [];
  world.clearDirty(slot);
  ship.flags = { forceRender: true };
  world.applyTransform(record, ship);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  assert.equal(world.flags[slot] & PRESENTATION_FLAGS.FORCE_RENDER, PRESENTATION_FLAGS.FORCE_RENDER);
  world.collectSpecialSlots(special);
  assert.deepEqual(special, [slot]);

  world.clearDirty(slot);
  ship.flags = {};
  record.revision = 3;
  world.applyTransform(record, ship);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  assert.equal(world.flags[slot], 0);
  special.length = 0;
  world.collectSpecialSlots(special);
  assert.deepEqual(special, []);

  world.clearDirty(slot);
  world.consumeAsteroidDirty();
  ship.type = 'asteroid';
  record.revision = 4;
  world.applyTransform(record, ship);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  assert.equal(world.isType(slot, 'asteroid'), true);
  assert.equal(world.consumeAsteroidDirty(), true);
});

test('an unchanged-pose transform preserves pending NO_INTERPOLATION entry motion', () => {
  const world = createPresentationWorld({ capacity: 8, cellSize: 64 });
  const ship = { ...entity(5, { x: 0, z: 0 }), flags: { noInterp: true }, occupantGeneration: 4 };
  const handle = world.allocateEntity(ship, 1);
  const slot = handle.slot;
  const mesh = { userData: {}, position: { x: 0, y: 0, z: 0 } };
  assert.equal(world.bindMesh(handle, mesh, ship, ship.radius), true);
  world.takeEntryMotion();
  const row = new Float64Array(POSE_ROW_STRIDE);
  row[POSE_ROW.ID] = ship.id;
  row[POSE_ROW.GENERATION] = 1;
  row[POSE_ROW.OCCUPANT] = ship.occupantGeneration;
  row[POSE_ROW.X] = 10;
  const snapshot = {
    rows: row, count: 1, stride: POSE_ROW_STRIDE, omittedCount: 0,
    epoch: 1, membership: 1, writes: 1, simTime: 1 / 60, journalEnd: 1, overflow: false,
  };
  const owner = {};
  assert.ok(world.applySharedPoseTable(snapshot, false, owner) > 0);
  // The second shared write settles the stopped motion flag without refreshing metadata.
  world.applySharedPoseTable(snapshot, false, owner);
  assert.equal(world.poseHasDelta(slot), false);
  assert.equal(world.x[slot], 10);
  assert.equal(world.entryMotionEpoch[slot], 2);
  assert.equal(world.entryMotionX[slot], 0);
  assert.equal(world.entryMotionZ[slot], 0);
  world.clearDirty(slot);
  const unchanged = {
    entityId: 5, generation: 1, revision: 2, x: 10, y: 0, z: 0,
    prevX: 10, prevY: 0, prevZ: 0, rot: 0, prevRot: 0, bank: 0, prevBank: 0,
    pitch: 0, prevPitch: 0, visualRevision: 2, entityType: 'ship',
  };
  world.applyTransform(unchanged, ship);
  assert.equal(world.entryMotionEpoch[slot], 2);
  assert.equal(world.entryMotionX[slot], 0);
  assert.equal(world.entryMotionZ[slot], 0);
  unchanged.revision = 3;
  world.applyTransform(unchanged, ship, true);
  assert.equal(world.entryMotionEpoch[slot], 2);
  assert.equal(world.entryMotionX[slot], 0);
  assert.equal(world.entryMotionZ[slot], 0);
  ship.flags = { noInterp: true, forceRender: true };
  unchanged.revision = 4;
  world.applyTransform(unchanged, ship);
  assert.equal(world.entryMotionEpoch[slot], 2);
  assert.ok(Number.isNaN(world.entryMotionX[slot]), 'a metadata change still cancels pending entry motion');
  assert.ok(Number.isNaN(world.entryMotionZ[slot]));
});

test('PresentationWorld signals active and settled interpolation from live state', () => {
  const world = createPresentationWorld({ capacity: 16 });
  const ship = entity(1, {
    x: 20,
    z: -8,
    prevX: 16,
    prevZ: -10,
    rot: 0.8,
    prevRot: 0.5,
    bank: 0.2,
    prevBank: 0.1,
  });
  const handle = world.allocateEntity(ship, 1);
  const slot = handle.slot;

  assert.equal(world.x[slot], 20);
  assert.equal(world.rot[slot], 0.8);
  assert.equal(world.poseHasDelta(slot), true);

  ship.prevPos.x = ship.pos.x;
  ship.prevPos.z = ship.pos.z;
  ship.prevRot = ship.rot;
  ship.prevBank = ship.bank;
  assert.equal(world.refreshVisibleEntity(slot, ship), true);
  assert.equal(world.poseHasDelta(slot), false);
});

test('a table-owned visual record leaves the accepted table pose and binding cache intact', () => {
  const world = createPresentationWorld({ capacity: 8 });
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const ship = { ...entity(3, { x: 10 }), occupantGeneration: 27 };
  const handle = world.allocateEntity({
    ...ship, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 },
  }, 27);
  const slot = handle.slot;
  writer.writeTick(stateFor([ship]), 1, 1 / 60, 1);
  const { snapshot } = reader.read(1);
  assert.equal(world.applySharedPoseTable(snapshot, true, reader), 1);
  world.clearDirty(slot);
  world.applyVisual({
    entityId: 3, kind: PRESENTATION_JOURNAL_KINDS.VISUAL, generation: 27, revision: 2, tick: 1,
    x: 99, y: 0, z: 0, prevX: 99, prevY: 0, prevZ: 0, rot: 1, bank: 0, pitch: 0,
    prevRot: 1, prevBank: 0, prevPitch: 0, visualRevision: 5, entityType: 'ship',
  }, ship, true);
  assert.equal(world.x[slot], 10, 'a table-owned visual record cannot move the body');
  assert.strictEqual(world.poseBinding.latest, snapshot, 'the table binding cache stays valid');
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.VISUAL, PRESENTATION_DIRTY.VISUAL);
  assert.equal(world.visualRevisions[slot], 5);

  writer.writeTick(stateFor([]), 2, 2 / 60, 2);
  const { snapshot: released } = reader.read(2);
  world.applySharedPoseTable(released, true, reader);
  assert.equal(world.poseOffsets[slot], 0, 'a row released by the table clears its binding');
  world.clearDirty(slot);
  world.applyVisual({
    entityId: 3, kind: PRESENTATION_JOURNAL_KINDS.VISUAL, generation: 27, revision: 3, tick: 2,
    x: 88, y: 0, z: 0, prevX: 88, prevY: 0, prevZ: 0, rot: 1, bank: 0, pitch: 0,
    prevRot: 1, prevBank: 0, prevPitch: 0, visualRevision: 6, entityType: 'ship',
  }, ship, true);
  assert.equal(world.x[slot], 88, 'a released row takes the journal pose again');
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, PRESENTATION_DIRTY.TRANSFORM);
});

test('PresentationPublisher skips table-bound pose writes and falls back for uncovered rows or handback', () => {
  const ship = entity(3, { x: 4 });
  const state = stateFor([ship]);
  const journal = createPresentationJournal(16);
  journal.recordSpawn(1, ship);
  const world = createPresentationWorld({ capacity: 8 });
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { generationOf: () => 1 });
  const reader = createRenderTableReader(table);
  const publisher = createPresentationPublisher(world, state, { journal });
  const frame = {
    journal, journalStart: 0, journalEnd: 1, journalFullRebuild: false,
    journalRebuildGeneration: 0, journalValid: true,
  };
  const consumeOptions = { tableOwnsPose: true };
  assert.equal(publisher.consume(frame, consumeOptions).spawnedCount, 1);
  const slot = world.getSlotForEntityId(3);
  assert.equal(world.x[slot], 4, 'a new row without a table binding keeps its journal pose');
  ship.pos.x = 10;
  writer.writeTick(state, 1, 1 / 60, 1);
  const { snapshot } = reader.read(1);
  assert.equal(world.applySharedPoseTable(snapshot, true, reader), 1);
  assert.equal(world.x[slot], 10);
  world.clearDirty(slot);

  ship.pos.x = 99;
  ship.presentationVisualRevision = 5;
  journal.recordVisual(2, ship);
  frame.journalStart = 1;
  frame.journalEnd = 2;
  assert.equal(publisher.consume(frame, consumeOptions).applied, 1);
  assert.equal(publisher.getDiagnostics().visualRecords, 1);
  assert.equal(world.x[slot], 10, 'the journal visual record did not write the stale pose');
  assert.strictEqual(world.poseBinding.latest, snapshot);
  assert.equal(world.dirtyMasks[slot] & PRESENTATION_DIRTY.TRANSFORM, 0);
  assert.equal(world.visualRevisions[slot], 5);

  journal.discardThrough(journal.getWriteSequence());
  ship.pos.x = 77;
  ship.presentationVisualRevision = 6;
  journal.recordVisual(3, ship);
  frame.journalStart = 2;
  frame.journalEnd = journal.getWriteSequence();
  assert.equal(publisher.consume(frame).applied, 1);
  assert.equal(world.x[slot], 77, 'without table ownership the journal pose handback resumes');
  assert.notStrictEqual(world.poseBinding.latest, snapshot);
});

test('flight publication options enable table pose ownership only with an active table feed', () => {
  const ctx = {
    _snapshotFence: { newestSnapshot: () => null },
    _posePackLifecycleGeneration: null, _posePackEpoch: 0, _posePackSectorId: '',
    state: { world: { currentSectorId: '' } }, _packSimTime: () => 0,
  };
  const frame = { journalFullRebuild: false };
  assert.notEqual(render._livePosePublicationOptions.call(ctx, frame).tableOwnsPose, true);
  setActivePoseFeed({ active: true, tableReader: null, snapshot: {} });
  try {
    assert.notEqual(render._livePosePublicationOptions.call(ctx, frame).tableOwnsPose, true);
    setActivePoseFeed({ active: true, tableReader: {}, snapshot: {} });
    assert.equal(render._livePosePublicationOptions.call(ctx, frame).tableOwnsPose, true);
    assert.equal(render._livePosePublicationOptions.call(ctx, { journalFullRebuild: true }).tableOwnsPose, true);
  } finally {
    setActivePoseFeed(null);
  }
});

test('PresentationPublisher applies journal ranges idempotently and rebuilds generations', () => {
  const first = entity(1, { x: 2 });
  const second = entity(2, { type: 'asteroid', x: 8 });
  const state = stateFor([first, second]);
  const journal = createPresentationJournal(16);
  journal.recordSpawn(1, first);
  journal.recordSpawn(1, second);

  const world = createPresentationWorld({ capacity: 16 });
  const publisher = createPresentationPublisher(world, state, { journal });
  const frame = {
    journal,
    journalStart: 0,
    journalEnd: 2,
    journalFullRebuild: false,
    journalRebuildGeneration: 0,
    journalValid: true,
  };

  const published = publisher.consume(frame);
  assert.equal(published.applied, 2);
  assert.equal(published.spawnedCount, 2);
  assert.deepEqual(
    Array.from(world.pendingMeshBindings, slot => world.entityIds[slot]),
    [1, 2],
  );
  assert.equal(world.activeCount, 2);
  assert.equal(publisher.consume(frame).applied, 0);
  assert.equal(world.activeCount, 2);

  first.prevPos.x = first.pos.x;
  first.pos.x = 6;
  journal.recordTransform(2, first);
  frame.journalStart = 2;
  frame.journalEnd = 3;
  assert.equal(publisher.consume(frame).applied, 1);
  const firstSlot = world.getSlotForEntityId(first.id);
  assert.equal(world.poseHasDelta(firstSlot), true);
  assert.equal(world.x[firstSlot], 6);

  journal.recordDestroy(3, second);
  second.alive = false;
  state.entities.delete(second.id);
  frame.journalStart = 3;
  frame.journalEnd = 4;
  assert.equal(publisher.consume(frame).applied, 1);
  assert.equal(world.activeCount, 1);

  assert.equal(journal.rebuildFrom(state.entityList, 4), true);
  frame.journalStart = journal.getLastRebuildStart();
  frame.journalEnd = journal.getLastRebuildEnd();
  frame.journalFullRebuild = true;
  frame.journalRebuildGeneration = journal.getRebuildGeneration();
  const rebuilt = publisher.consume(frame);
  assert.equal(rebuilt.rebuilt, true);
  assert.equal(rebuilt.applied, 1);
  assert.equal(world.activeCount, 1);
  assert.equal(world.getSlotForEntityId(first.id) >= 0, true);
});

test('PresentationQueries return deterministic visible handles and exact transitions', () => {
  const world = createPresentationWorld({ capacity: 16, cellSize: 64 });
  const forced = entity(30, { x: 1000, flags: { forceRender: true } });
  const first = entity(10, { x: -10 });
  const second = entity(20, { x: 12 });
  for (const value of [forced, first, second]) {
    world.allocateEntity(value, 1);
    bind(world, value);
  }
  const queries = createPresentationQueries(world);
  const options = {
    bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 },
    origin: { x: 0, z: 0 },
    playerId: null,
  };

  const initial = queries.query(options);
  assert.deepEqual(
    initial.visibleSlots.map((slot) => world.entityIds[slot]),
    [10, 20, 30],
  );
  assert.equal(initial.newlyVisibleCount, 3);
  assert.equal(
    world.flags[world.getSlotForEntityId(forced.id)] & PRESENTATION_FLAGS.FORCE_RENDER,
    PRESENTATION_FLAGS.FORCE_RENDER,
  );

  second.prevPos.x = second.pos.x;
  second.pos.x = 500;
  world.refreshVisibleEntity(world.getSlotForEntityId(second.id), second);
  const movedOut = queries.query(options);
  assert.deepEqual(
    movedOut.visibleSlots.map((slot) => world.entityIds[slot]),
    [10, 30],
  );
  assert.deepEqual(
    movedOut.hiddenSlots.map((slot) => world.entityIds[slot]),
    [20],
  );

  assert.equal(queries.query(options).hiddenCount, 0);
  second.prevPos.x = second.pos.x;
  second.pos.x = 5;
  world.refreshVisibleEntity(world.getSlotForEntityId(second.id), second);
  const returned = queries.query(options);
  assert.deepEqual(
    returned.newlyVisibleSlots.map((slot) => world.entityIds[slot]),
    [20],
  );
});

test('camera pans reuse the same grid coverage but reevaluate exact visibility', () => {
  const world = createPresentationWorld({ cellSize: 128 });
  const near = entity(5, { x: 48 }), far = entity(3, { x: 480 });
  const other = entity(2, { x: 30 });
  for (const row of [near, far, other]) world.allocateEntity(row, 1);
  bind(world, near);
  bind(world, far);
  const queries = createPresentationQueries(world);
  const sweep = (x, contactIds) => queries.query({ bounds: { x, z: 0, halfX: 40, halfZ: 40 }, contactIds })
    .visibleSlots.map(s => world.entityIds[s]);
  const collect = world.collectSpecialSlots;
  let collections = 0;
  world.collectSpecialSlots = out => { collections++; return collect(out); };
  assert.deepEqual(sweep(0), []);
  assert.deepEqual(sweep(5), [5]);
  assert.equal(collections, 1, 'no second collection within the same cells');
  world.unbindMesh(near.id);
  bind(world, other);
  assert.deepEqual(sweep(6), [2], 'same bound count, different slots');
  assert.deepEqual(sweep(7, new Set([3])), [2, 3]);
  assert.deepEqual(sweep(8), [2]);
  far.flags.forceRender = true;
  world.refreshVisibleEntity(world.getSlotForEntityId(3), far);
  assert.deepEqual(sweep(9), [2, 3], 'out-of-grid force flag');
  far.flags.forceRender = false;
  world.refreshVisibleEntity(world.getSlotForEntityId(3), far);
  assert.deepEqual(sweep(10), [2]);
  far.pos.x = 120;
  world.refreshVisibleEntity(world.getSlotForEntityId(3), far, 4);
  assert.deepEqual(sweep(11), [2]);
  world.refreshVisibleEntity(world.getSlotForEntityId(3), far, 70);
  assert.deepEqual(sweep(12), [2, 3], 'an expanded radius reaches the camera inside the same cells');
});

test('cell relinks inside a view preserve its candidates but contact and camera changes still decide visibility', () => {
  const world = createPresentationWorld({ cellSize: 64 });
  const ship = entity(5, { x: 10 }), edge = entity(3, { x: 186 }), far = entity(1, { x: -600 });
  for (const body of [ship, edge, far]) {
    world.allocateEntity(body, 1);
    bind(world, body);
  }
  const main = createPresentationQueries(world);
  const other = createPresentationQueries(world);
  const view = (x, ids = [], query = main) => query.query({
    bounds: { x, z: 0, halfX: 128, halfZ: 40 },
    contactIds: new Set(ids),
  }).visibleSlots.map(slot => world.entityIds[slot]);
  const move = (body, x) => {
    body.pos.x = x;
    world.refreshVisibleEntity(world.getSlotForEntityId(body.id), body);
  };
  let collections = 0;
  const collect = world.collectSpecialSlots;
  world.collectSpecialSlots = out => { collections++; return collect(out); };
  assert.deepEqual(view(0), [5]);
  move(ship, 75);
  move(far, -540);
  assert.deepEqual(view(1, [3, 5]), [3, 5]);
  assert.deepEqual(view(2, [5, 3]), [3, 5]);
  assert.deepEqual(view(3), [5]);
  assert.equal(collections, 1, 'neither mover crossed the perimeter and contacts were already candidates');
  assert.deepEqual(view(-540, [], other), [1]);
  move(far, 90);
  assert.deepEqual(view(2), [1, 5], 'a second camera cannot retain a stale list for the first');
  move(ship, 250);
  assert.deepEqual(view(1), [1], 'the old cell left the retained set');
  assert.deepEqual(view(0, [5]), [1, 5], 'an off-grid contact still bypasses the rectangle');
});

test('PresentationQueries admit a contact-band body the camera rectangle excludes', () => {
  const world = createPresentationWorld({ capacity: 8, cellSize: 64 });
  const payload = entity(50, { type: 'payload', x: 500 });
  world.allocateEntity(payload, 1);
  bind(world, payload);
  const queries = createPresentationQueries(world);
  const options = {
    bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 },
    origin: { x: 0, z: 0 },
    playerId: null,
  };

  assert.deepEqual(queries.query(options).visibleSlots, [],
    '500 wu behind the camera is outside the submit rectangle');
  const slot = world.getSlotForEntityId(50);
  const contact = new Set([50]);
  assert.deepEqual(queries.query({ ...options, contactIds: contact }).visibleSlots, [slot],
    'the collision-reach membership admits the same body');
  // Membership is the only change: the query must re-run its candidate walk rather than
  // retain the previous visible set, and dropping membership must retire the row again.
  const kept = queries.query({ ...options, contactIds: contact });
  assert.deepEqual(kept.newlyVisibleSlots, [], 'a retained contact row is not re-announced');
  assert.deepEqual(queries.query(options).visibleSlots, []);
});

test('PresentationQueries rechecks scalar inputs when a retired slot is reused by the same id', () => {
  const world = createPresentationWorld({ capacity: 8, cellSize: 64 });
  const first = entity(41, { x: 0 });
  const firstHandle = world.allocateEntity(first, 1);
  bind(world, first);
  const queries = createPresentationQueries(world);
  const options = {
    bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 },
    origin: { x: 0, z: 0 },
    playerId: null,
  };

  assert.deepEqual(queries.query(options).visibleSlots, [firstHandle.slot]);
  assert.equal(world.retire(first.id, 1), true);

  const replacement = entity(41, { x: 500 });
  const replacementHandle = world.allocateEntity(replacement, 1);
  assert.equal(replacementHandle.slot, firstHandle.slot);
  bind(world, replacement);

  const afterReuse = queries.query(options);
  assert.deepEqual(afterReuse.visibleSlots, []);
  assert.equal(world.entityRefs[replacementHandle.slot], replacement);
});

test('PresentationWorld rebuild skips duplicate ids instead of freezing the canvas', () => {
  const world = createPresentationWorld({ capacity: 16 });
  const first = entity(311, { x: 4 });
  const dressingTwin = entity(311, { x: 8, type: 'fx' });
  const other = entity(312, { x: -2 });
  assert.equal(world.rebuildFromEntities([first, dressingTwin, other]), true);
  assert.equal(world.activeCount, 2);
  assert.ok(world.handleForEntityId(311));
  assert.ok(world.handleForEntityId(312));
  assert.equal(world.getDiagnostics().duplicateIdRejects >= 1, true);
});

test('PresentationWorld drops stale maximum radius after large-root churn', () => {
  const world = createPresentationWorld({ capacity: 16, cellSize: 64 });
  const near = entity(1, { x: 0, radius: 4 });
  const far = entity(2, { x: 500, radius: 4 });
  const transientLarge = entity(3, { x: 0, radius: 1000 });
  for (const value of [near, far, transientLarge]) {
    world.allocateEntity(value, 1);
    bind(world, value);
  }

  assert.equal(world.maxRadius, 1000);
  transientLarge.radius = 8;
  world.refreshVisibleEntity(world.getSlotForEntityId(transientLarge.id), transientLarge, transientLarge.radius);
  assert.equal(world.maxRadius, 8);
  transientLarge.radius = 1000;
  world.refreshVisibleEntity(world.getSlotForEntityId(transientLarge.id), transientLarge, transientLarge.radius);
  assert.equal(world.maxRadius, 1000);
  assert.equal(world.retire(transientLarge.id, 1), true);
  assert.equal(world.maxRadius, 4);

  const result = createPresentationQueries(world).query({
    bounds: { x: 0, z: 0, halfX: 20, halfZ: 20 },
    origin: { x: 0, z: 0 },
    playerId: null,
  });
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(result.visibleSlots.map((slot) => world.entityIds[slot]), [near.id]);
});
