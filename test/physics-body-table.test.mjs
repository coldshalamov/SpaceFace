// ENGINE Track A, step A1: the SG-02 owner's per-body bookkeeping lives in a column table.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PhysicsBodyTable, ROW_FLAG_POSE_KNOWN, ROW_FLAG_WORKFLEET,
} from '../src/core/physicsBodyTable.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { ColumnVec3, createEntityTransforms, TransformTable } from '../src/core/transformTable.js';

function track(entity, transforms) {
  const x = entity.pos.x, z = entity.pos.z;
  const slot = transforms.allocSlot(entity.id);
  entity.pos = transforms.vec('pos', slot);
  entity.prevPos = transforms.vec('prevPos', slot);
  entity.vel = transforms.vec('vel', slot);
  entity.pos.set(x, 0, z);
  entity.prevPos.copy(entity.pos);
  return entity;
}

function craft(id, x, extra = {}) {
  return {
    id, occupantGeneration: 1, type: 'ship', alive: true,
    radius: 6, mass: 24, maxSpeed: 100, combatSpeed: 100,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    flags: {}, data: { defId: 'ship_kestrel' },
    physicsBody: { schemaVersion: 1, radius: 6, mass: 24, inertiaY: 48, dynamic: true, ccd: true, revision: 0 },
    ...extra,
  };
}

function rock(id, x) {
  return {
    id, occupantGeneration: 1, type: 'asteroid', alive: true, collides: true,
    radius: 4, mass: 80, pos: { x, z: 40 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    flags: {}, data: { typeId: 'ast_common_rock' },
    physicsBody: { schemaVersion: 1, radius: 4, mass: 80, dynamic: true, revision: 0 },
  };
}

test('rows are reused lowest-first; reclaim frees rows whose record left the records map', () => {
  const table = new PhysicsBodyTable(2);
  const recs = Array.from({ length: 5 }, (_, i) => ({ id: i }));
  for (const rec of recs) rec._row = table.alloc(rec, { id: rec.id }, rec.id, -rec.id);
  assert.deepEqual(recs.map((r) => r._row), [0, 1, 2, 3, 4]);
  assert.ok(table.capacity >= 5, 'the table grows past its initial capacity');
  assert.equal(table.poseX[3], 3);
  assert.equal(table.poseZ[3], -3);
  assert.ok(table.poseKnown(3));

  assert.ok(table.free(recs[2]._row, recs[2]));
  assert.equal(table.free(recs[2]._row, recs[2]), false, 'a row frees once');
  assert.equal(table.free(recs[1]._row, recs[0]), false, 'only the owning record frees its row');

  // Record 0 was swapped out of the map behind the table's back; record 4 was discarded.
  const map = new Map([[0, { id: 'swapped-in' }], [1, recs[1]], [3, recs[3]]]);
  assert.equal(table.reclaim(map), 2);
  assert.equal(table.count, 2);
  assert.ok(!table.isLive(0) && !table.isLive(4));
  assert.ok(table.owns(1, recs[1]) && table.owns(3, recs[3]));

  const late = { id: 9 };
  late._row = table.adopt(late, { id: 9 });
  assert.equal(late._row, 0, 'the lowest free row is reused');
  assert.equal(table.poseKnown(late._row), false, 'an adopted row starts with its pose unknown');
});

test('the f32 pose columns store exactly what Math.fround stores', () => {
  const table = new PhysicsBodyTable();
  const rec = {};
  rec._row = table.alloc(rec, null, 0.1, -1234.5678901);
  assert.equal(table.poseX[rec._row], Math.fround(0.1));
  assert.equal(table.poseZ[rec._row], Math.fround(-1234.5678901));
  table.forgetPose(rec._row);
  assert.equal(table.poseKnown(rec._row), false);
  table.setPose(rec._row, 7.3, 8.9);
  assert.equal(table.poseX[rec._row], Math.fround(7.3));
  assert.ok((table.flags[rec._row] & ROW_FLAG_POSE_KNOWN) !== 0);
});

test('the proxy key compares exactly the resolver\'s fast-dynamic field set for the row\'s kind', () => {
  const spec = { dynamic: true };
  const fresh = (kind) => {
    const table = new PhysicsBodyTable();
    const entity = craft(1, 0);
    entity.data.placeId = 'place_a';
    const rec = {};
    const row = table.alloc(rec, entity, 0, 0);
    table.rosterSpec[row] = spec;
    resolveCollisionProxyManifest(entity);
    // Exercise the selector's key shapes independent of the census loaded
    // by the test host. The fingerprint itself comes from the live resolver.
    entity._collisionProxyResolve.fastDynamicKind = kind;
    entity._collisionProxyResolve.manifest = { id: 'skin:x:hull' };
    return { table, entity, row };
  };
  const hit = ({ table, entity, row }) => table.cachedProxyId(row, entity, entity.physicsBody, spec);

  // Every kind: body fields, data shell, collides, the declared proxy and the def id.
  for (const kind of [1, 2, 3, 4]) {
    const flips = [
      (e) => { e.data.defId = 'ship_hornet'; },
      (e) => { e.data.collisionProxy = 'skin:y'; },
      (e) => { e.collides = false; },
      (e) => { e.physicsBody.collisionProxyManifest = { id: 'm' }; },
      (e) => { e.physicsBody.shape = 'ball'; },
      (e) => { e.physicsBody.material = 'ice'; },
      (e) => { e.physicsBody.useMeasuredSkin = false; },
      (e) => { e.data = { defId: 'ship_kestrel', placeId: 'place_a' }; },
    ];
    for (const flip of flips) {
      const c = fresh(kind);
      assert.equal(hit(c), 'skin:x:hull');
      flip(c.entity);
      assert.equal(hit(c), undefined, `kind ${kind}: ${flip}`);
    }
    const c = fresh(kind);
    assert.equal(c.table.cachedProxyId(c.row, c.entity, c.entity.physicsBody, { dynamic: true }), undefined, 'the spec is keyed');
  }
  // Kind 1 (model-truth def id) ignores the place id, like the resolver; kinds 2 and 3 key it.
  { const c = fresh(1); c.entity.data.placeId = 'place_b'; assert.equal(hit(c), 'skin:x:hull'); }
  { const c = fresh(2); c.entity.data.placeId = 'place_b'; assert.equal(hit(c), undefined); }
  // Kind 3 keys the id and the remaining identity fields; kind 2 does not.
  { const c = fresh(2); c.entity.data.typeId = 't'; assert.equal(hit(c), 'skin:x:hull'); }
  { const c = fresh(3); c.entity.data.typeId = 't'; assert.equal(hit(c), undefined); }
  { const c = fresh(3); c.entity.id = 77; assert.equal(hit(c), undefined); }
  { const c = fresh(3); c.entity.data.trafficRole = 'hauler'; assert.equal(hit(c), undefined); }
  { const c = fresh(4); c.entity.data.typeId = 't'; assert.equal(hit(c), undefined); }
  { const c = fresh(4); c.entity.data.lootTableId = 't'; assert.equal(hit(c), 'skin:x:hull'); }
  // A data-less body is cached only in kind 3, keyed by its id.
  {
    const table = new PhysicsBodyTable();
    const entity = craft(1, 0, { data: null });
    const row = table.alloc({}, entity, 0, 0);
    table.rosterSpec[row] = spec;
    resolveCollisionProxyManifest(entity);
    entity._collisionProxyResolve.fastDynamicKind = 3;
    assert.equal(table.cachedProxyId(row, entity, entity.physicsBody, spec), null);
    entity._collisionProxyResolve.fastDynamicKind = 1;
    assert.equal(table.cachedProxyId(row, entity, entity.physicsBody, spec), undefined);
  }
  // Kind 0 is never cached.
  { const c = fresh(0); assert.equal(hit(c), undefined); }
});

test('the workfleet verdict is skippable only for an unchanged no-role row', () => {
  const table = new PhysicsBodyTable();
  const entity = craft(1, 0);
  const rec = {};
  rec._row = table.alloc(rec, entity, 0, 0);
  assert.equal(table.workfleetSkippable(rec._row, entity), false, 'never evaluated');
  table.captureWorkfleet(rec._row, entity, false);
  assert.equal(table.workfleetSkippable(rec._row, entity), true);
  entity.data.ceresWorkfleetRole = 'worker';
  assert.equal(table.workfleetSkippable(rec._row, entity), false);
  table.captureWorkfleet(rec._row, entity, true);
  assert.ok((table.flags[rec._row] & ROW_FLAG_WORKFLEET) !== 0);
  assert.equal(table.workfleetSkippable(rec._row, entity), false, 'a role row is always visited');
});

test('owner: the world pose list feeds only displaced tracked bodies and tags writeback', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const transforms = createEntityTransforms();
    const moved = track(craft(1, 0), transforms), rest = track(craft(2, 300), transforms);
    const state = { transforms, entities: new Map([[moved.id, moved], [rest.id, rest]]) };
    owner.drainWorldPoseChanges(state);
    owner.syncFromEntityLayers([], [moved, rest], 0);
    const movedRec = owner.records.get(1), restRec = owner.records.get(2);
    assert.ok(movedRec && restRec);
    let resyncCalls = 0;
    const resync = owner._maybeResyncBodyPose;
    owner._maybeResyncBodyPose = function (rec, entity, ...args) {
      resyncCalls++;
      return resync.call(this, rec, entity, ...args);
    };
    let restReads = 0;
    const translation = restRec.body.translation.bind(restRec.body);
    restRec.body.translation = () => { restReads++; return translation(); };

    // An unchanged tracked tick drains nothing and never touches the pose reference path.
    owner.drainWorldPoseChanges(state);
    owner.syncFromEntityLayers([], [moved, rest], 0);
    assert.equal(owner._worldPoseDrained, 0);
    assert.equal(resyncCalls, 0, 'unchanged tracked rows skip the reference pose path');
    assert.equal(restReads, 0, 'an unchanged resting body issues no pose readback');

    // A column write lists only that slot and reaches Rapier in the same native sync.
    moved.pos.x = 420; moved.pos.z = -35;
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 1);
    assert.equal(owner._worldPoseResynced, 0);
    assert.equal(resyncCalls, 0, 'the sync consumes the resolved pending row in roster order');
    owner.syncFromEntityLayers([], [moved, rest], 0);
    assert.equal(owner._worldPoseResynced, 1);
    assert.equal(resyncCalls, 1);
    const bodyPose = movedRec.body.translation();
    assert.equal(bodyPose.x, 420);
    assert.equal(bodyPose.z, -35);
    assert.equal(restReads, 0);

    moved.pos.x = 490;
    assert.equal(owner.resyncEntityPose(moved), true);
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 0, 'an immediate native write consumed this displacement');
    moved.pos.x = 500;
    assert.equal(owner.resyncEntityPose(moved), true);
    moved.pos.z = 12;
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 1, 'a later world edit in the same tick wins');
    owner.syncFromEntityLayers([], [moved, rest], 0);
    assert.equal(movedRec.body.translation().z, 12);

    // Solver writeback lists poseStamp for publication but not the world pose log, so the next
    // drain neither resyncs nor wakes the body from its own writeback.
    owner.drainWorldPoseChanges(state);
    owner.step(1 / 60, 1);
    assert.equal(transforms.poseLogCount, 0, 'simulation writeback does not enter the world change list');
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 0);
    assert.equal(owner._worldPoseResynced, 0);
    assert.equal(restReads, 0);
    restRec.body.translation = translation;
  } finally { owner.dispose(); }
});

test('owner: journal overflow, slot loss and a rebase each reseed all bindings once', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const transforms = new TransformTable({ capacity: 2 });
    const a = track(craft(1, 0), transforms), b = track(craft(2, 100), transforms);
    const entities = new Map([[a.id, a], [b.id, b]]);
    const state = { transforms, entities };
    owner.drainWorldPoseChanges(state);
    owner.syncFromEntityLayers([], [a, b], 0);
    assert.equal(owner._poseReseed, false);

    // Both slots written before the drain overflow the one-entry journal; the overflow reseed
    // still moves both bodies once.
    a.pos.x = 30; b.pos.x = 130;
    owner.drainWorldPoseChanges(state);
    assert.equal(transforms.poseLogOverflow, false, 'the overflow flag is consumed by the drain');
    assert.equal(owner._poseReseed, true, 'journal overflow asks for one full reseed');
    owner.syncFromEntityLayers([], [a, b], 0);
    assert.equal(owner._poseReseed, false);
    assert.equal(owner.records.get(1).body.translation().x, 30);
    assert.equal(owner.records.get(2).body.translation().x, 130);

    // Rebase reprojects every body and marks one full reseed.
    assert.equal(owner.setFrameOrigin({ x: 100, z: 0 }, 2), true);
    assert.equal(owner._poseReseed, true);
    assert.equal(owner.records.get(1).body.translation().x, -70);
    owner.syncFromEntityLayers([], [a, b], 0);
    assert.equal(owner._poseReseed, false);

    // A listed slot freed before its drain is slot loss: reseed all bindings once.
    a.pos.x = 40;
    assert.equal(transforms.freeSlot(ColumnVec3.slotOf(a.pos)), true);
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._poseReseed, true, 'slot loss asks for one full reseed');
    owner.syncFromEntityLayers([], [a, b], 0);
    assert.equal(owner._poseReseed, false);
    owner.reseedWorldPoseBindings();
    assert.equal(owner._poseReseed, true, 'load reseed is a one-shot mark');
    owner.syncFromEntityLayers([], [a, b], 0);
    assert.equal(owner._poseReseed, false);
  } finally { owner.dispose(); }
});

test('owner: each record holds a row; the pose mirror and roster stamps live in the table', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const ships = [craft(1, 0), craft(2, 100), craft(3, 200)];
    const rocks = [rock(4, 50), rock(5, 150)];
    const all = [...ships, ...rocks];
    owner.syncFromEntityLayers([], all, 0);
    const table = owner._bodyTable;
    for (const entity of all) {
      const rec = owner.records.get(entity.id);
      assert.ok(table.owns(rec._row, rec), `record ${entity.id} owns its row`);
      assert.equal('_bodyPoseX' in rec, false, 'the record carries no loose pose mirror');
      const p = rec.body.translation();
      assert.equal(table.poseX[rec._row], p.x);
      assert.equal(table.poseZ[rec._row], p.z);
    }

    // Second pass: every bound body is visited through its row (stamped), and none leaves.
    owner.syncFromEntityLayers([], all, 0);
    for (const entity of all) {
      const rec = owner.records.get(entity.id);
      assert.equal(table.stamp[rec._row], owner._syncSerial, `body ${entity.id} stamped this pass`);
      assert.ok(owner._dynamicLiveThisPass(entity.id));
    }
    assert.equal(owner._liveDynamicEntityIds.size, 0, 'bound bodies do not enter the live-id Set');

    // A body that leaves the roster is removed and its row is released for reuse.
    const leaving = owner.records.get(2);
    const freed = leaving._row;
    owner.syncFromEntityLayers([], all.filter((e) => e.id !== 2), 0);
    assert.equal(owner.records.has(2), false);
    assert.equal(table.isLive(freed), false);
    const fresh = craft(6, 400);
    owner.syncFromEntityLayers([], [...all.filter((e) => e.id !== 2), fresh], 0);
    assert.equal(owner.records.get(6)._row, freed, 'the lowest free row is reused');
    assert.equal(table.count, owner.records.size);
  } finally { owner.dispose(); }
});

test('owner: a record swapped in outside the owner adopts a row; the stale and staged rows are reclaimed', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const all = [craft(1, 0), rock(2, 100), rock(3, 200)];
    owner.syncFromEntityLayers([], all, 0);
    const table = owner._bodyTable;
    const old = owner.records.get(2);
    const oldRow = old._row;

    // The Orchard-style swap: a copy of the record replaces it through the built-in Map/Set
    // methods, and nobody tells the owner. The copy even carries the old row number.
    const standIn = { ...old };
    Map.prototype.set.call(owner.records, 2, standIn);
    Set.prototype.delete.call(owner.dynamicRecords, old);
    Set.prototype.add.call(owner.dynamicRecords, standIn);
    // A staged record built and then discarded (Ceres layout staging) also holds a row.
    const staged = {};
    const stagedRow = table.alloc(staged, { id: 999 }, 0, 0);

    owner.syncFromEntityLayers([], all, 0);
    assert.equal(table.isLive(stagedRow), false, 'the discarded staged row is reclaimed');
    assert.equal(table.owns(oldRow, old), false, 'the swapped-out record gives its row back');
    assert.ok(table.owns(standIn._row, standIn), 'the swapped-in record adopts a row');
    const p = standIn.body.translation();
    assert.ok(table.poseKnown(standIn._row), 'the adopted row learns its pose from a live read');
    assert.equal(table.poseX[standIn._row], p.x);
    assert.equal(table.poseZ[standIn._row], p.z);
    assert.equal(table.stamp[standIn._row], owner._syncSerial);

    owner.syncFromEntityLayers([], all, 0);
    assert.equal(table.count, owner.records.size, 'rows match the records map again');
  } finally { owner.dispose(); }
});

test('owner: a gameplay move resyncs from the pose columns; column-backed transforms read without getters', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const transforms = createEntityTransforms();
    const slot = transforms.allocSlot(1);
    const ship = craft(1, 0);
    ship.pos = transforms.vec('pos', slot);
    ship.vel = transforms.vec('vel', slot);
    ship.pos.set(10, 0, 20);
    ship.vel.set(3, 0, 4);
    owner.syncFromEntityLayers([], [ship], 0);
    const rec = owner.records.get(1);
    const table = owner._bodyTable;
    assert.equal(table.poseX[rec._row], 10);

    // Within the resync tolerance: no write.
    ship.pos.x = 10.005;
    assert.equal(owner._maybeResyncBodyPose(rec, ship), false);
    assert.equal(rec.body.translation().x, 10);

    // A real move: the body follows and the pose column mirrors the f32 the body now holds.
    ship.pos.x = 55.123456789;
    assert.equal(owner._maybeResyncBodyPose(rec, ship), true);
    assert.equal(rec.body.translation().x, Math.fround(55.123456789));
    assert.equal(table.poseX[rec._row], rec.body.translation().x);

    // An unknown mirror reads the body live and refills the row.
    table.forgetPose(rec._row);
    assert.equal(owner._maybeResyncBodyPose(rec, ship), false);
    assert.ok(table.poseKnown(rec._row));

    // The CCD gate reads the velocity columns: a fast craft turns CCD on.
    ship.vel.set(400, 0, 0);
    owner.contactResponse.applyCcdGate(rec, ship, 'ship');
    assert.equal(rec.ccdEnabled, true);
    ship.vel.set(0, 0, 0);
    owner.contactResponse.applyCcdGate(rec, ship, 'ship');
    assert.equal(rec.ccdEnabled, false);
  } finally { owner.dispose(); }
});

test('owner: a hull swap without a body revision still re-runs the proxy selector', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const ship = craft(1, 0);
    owner.syncFromEntityLayers([], [ship], 0);
    owner.syncFromEntityLayers([], [ship], 0);
    const before = owner.records.get(1);
    const table = owner._bodyTable;
    const cached = table.cachedProxyId(before._row, ship, ship.physicsBody, before.spec);
    assert.equal(cached, before.proxyId);
    ship.data.defId = 'ship_hornet';
    assert.equal(table.cachedProxyId(before._row, ship, ship.physicsBody, before.spec), undefined);
    owner.syncFromEntityLayers([], [ship], 0);
    const after = owner.records.get(1);
    assert.ok(after, 'the swapped hull keeps a body');
  } finally { owner.dispose(); }
});

test('native roster and queries agree on same-step authoring edits', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const ship = craft(1, 0);
    owner.syncFromEntityLayers([], [ship], 0);
    resolveCollisionProxyManifest(ship);
    const slot = ship._collisionProxyResolve;
    ship.physicsBody.useMeasuredSkin = false;
    owner.syncFromEntityLayers([], [ship], 0);
    assert.notEqual(ship._collisionProxyResolve, slot);
    assert.equal(resolveCollisionProxyManifest(ship), null);
    assert.equal(owner.records.get(1).proxyId, null);
  } finally { owner.dispose(); }
});

test('a bound native hull reads its revision and authored proxy only once', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const ship = craft(1, 0);
    owner.syncFromEntityLayers([], [ship], 0);
    const body = ship.physicsBody;
    const revision = body.revision, authored = body.collisionProxyManifest;
    let revisions = 0, declarations = 0;
    Object.defineProperties(body, {
      revision: { configurable: true, get() { revisions++; return revision; } },
      collisionProxyManifest: { configurable: true, get() { declarations++; return authored; } },
    });
    owner.syncFromEntityLayers([], [ship], 0);
    assert.deepEqual([revisions, declarations], [1, 1]);
  } finally { owner.dispose(); }
});

test('same-shell boss, freight and material edits reach queries and the native roster immediately', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const ship = craft(1, 0);
    const sync = () => owner.syncFromEntityLayers([], [ship], 0);
    sync();
    const check = () => {
      // Spread drops the non-enumerable cache and forces a fresh selection.
      const expected = resolveCollisionProxyManifest({ ...ship })?.id ?? null;
      assert.equal(resolveCollisionProxyManifest(ship)?.id ?? null, expected);
      sync();
      assert.equal(owner.records.get(1).proxyId, expected);
      return expected;
    };
    ship.data.bossDressing = { kind: 'tidal_engine' };
    assert.match(check(), /^skin:tidal_engine\b/);
    ship.data.bossDressing.kind = 'manifold_warden';
    assert.match(check(), /^skin:manifold_warden\b/);
    delete ship.data.bossDressing;
    ship.data.defId = 'ship_mule';
    ship.data.team = 0;
    const pilot = check();
    ship.data.team = 2;
    ship.factionId = 'faction_free';
    assert.notEqual(check(), pilot);
    ship.factionId = 'faction_pitborn';
    check();
    ship.data.trafficRole = 'shuttle';
    check();
    ship.physicsBody.material = 'sensor';
    assert.equal(check(), null);
  } finally { owner.dispose(); }
});

test('local scenery bypasses empty proxy fingerprints but rechecks live opt-ins', () => {
  const table = new PhysicsBodyTable();
  const entity = craft(1, 0, { type: 'beacon' });
  const row = table.alloc({}, entity, 0, 0);
  const spec = table.rosterSpec[row] = { dynamic: true };
  const select = () => table.cachedProxyId(row, entity, entity.physicsBody, spec);
  assert.equal(resolveCollisionProxyManifest(entity), null);
  assert.equal(select(), null);
  entity.data.compoundSkin = true;
  assert.equal(select(), undefined);
  assert.ok(resolveCollisionProxyManifest(entity)?.id.startsWith('skin:'));
  entity.data.compoundSkin = false;
  assert.equal(select(), null);
  assert.equal(resolveCollisionProxyManifest(entity), null);
  entity.data.capitalBodyId = 'iron_maw';
  assert.equal(select(), undefined);
  assert.ok(resolveCollisionProxyManifest(entity)?.id.startsWith('skin:'));
  delete entity.data.capitalBodyId;
  entity.data.collisionProxy = 'station_ring_hub';
  assert.equal(select(), undefined);
  delete entity.data.collisionProxy;
  entity.physicsBody.collisionProxyManifest = { id: 'authored' };
  assert.equal(select(), undefined);
});

test('owner: a mint that grows the table mid-pass keeps every later bound body live', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    // 64 bodies fill the table's first capacity exactly; spread them so no spawn nudge runs.
    const bodies = Array.from({ length: 64 }, (_, i) => rock(i + 1, i * 40));
    const unbudgeted = { budgetMints: false };
    owner.syncFromEntityLayers([], bodies, 0, null, unbudgeted);
    owner.syncFromEntityLayers([], bodies, 0, null, unbudgeted);
    const capacity = owner._bodyTable.capacity;
    assert.equal(owner._bodyTable.count, 64);
    // Same pass: a new body mints first (the table grows and replaces its columns), body 10
    // leaves, and the other 63 bound bodies are stamped after the growth.
    const newcomer = rock(500, -400);
    const roster = [newcomer, ...bodies.filter((e) => e.id !== 10)];
    owner.syncFromEntityLayers([], roster, 0, null, unbudgeted);
    assert.ok(owner._bodyTable.capacity > capacity, 'the table grew inside the pass');
    assert.equal(owner.records.has(10), false, 'the departed body is removed');
    for (const entity of roster) assert.ok(owner.records.has(entity.id), `body ${entity.id} stays`);
    assert.equal(owner.dynamicRecords.size, 64);
  } finally { owner.dispose(); }
});
