import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { save } from '../src/save/saveSystem.js';
import { writePhysicsBodyResponse } from '../src/core/physicsAuthority.js';
import { TransformTable } from '../src/core/transformTable.js';
import { makeEntity } from '../src/core/entity.js';

const DT = 1 / 60;
const clone = value => JSON.parse(JSON.stringify(value));
function actor(id, x = 0, mass = 24) {
  return { id, type: 'ship', alive: true, isPlayer: id === 1, radius: 3, mass,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    data: { defId: 'ship_kestrel' }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 3, mass, inertiaY: mass * 2,
      dynamic: true, shape: 'ball', ccd: false, revision: 0 } };
}
async function ownerFor(entities, options = {}) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, ...options });
  owner.syncFromEntities(entities);
  return owner;
}
function adapter(owner, entities) {
  const state = createGameState(44);
  state.mode = 'flight'; state.tick = 12;
  state.entityList = entities; state.entities = new Map(entities.map(e => [e.id, e]));
  state.playerId = entities.find(e => e.isPlayer)?.id || entities[0]?.id;
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = owner;
  return system;
}

const reload = (owner, entities, cache, remap) => owner.rebuildWorldFromEntities(entities, {
  bodyRecords: cache, bodyRecordsTick: 0,
  entityIdRemap: remap || new Map(entities.map(e => [String(e.id), e.id])) });

test('a reload maps saved body rows to current IDs through the explicit remap', async () => {
  const original = [actor(1, 0, 24), actor(2, 50, 240)];
  const source = await ownerFor(original), target = await ownerFor([]);
  try {
    original[0].isPlayer = false; source.records.get(1).entity.isPlayer = false;
    const cache = clone(source.exportBodyRecords());
    const current = original.map(e => ({ ...clone(e), id: e.id === 1 ? 2 : 1 }));
    reload(target, current, cache, new Map([['1', 2], ['2', 1]]));
    assert.equal(target.records.get(2).body.mass(), 24);
    assert.equal(target.records.get(1).body.mass(), source.records.get(2).body.mass());
    assert.equal(target.records.size, 2);
  } finally { source.dispose(); target.dispose(); }
});

test('a reload after a kill wave carries no retired pooled body and the pool still serves new spawns', async () => {
  const ship = actor(1), projectile = actor(2, 500);
  projectile.type = 'pickup'; projectile.data = {}; projectile.physicsBody.material = 'projectile';
  const source = await ownerFor([ship, projectile]), target = await ownerFor([]);
  try {
    projectile.alive = false; source.syncFromEntities([ship]);
    assert.equal([...source._retiredBodyPool.values()].flat().length, 1);
    const current = clone(ship);
    reload(target, [current], clone(source.exportBodyRecords()));
    assert.equal(target.world.bodies.len(), 1);
    assert.equal(target.records.get(1).body.isValid(), true);
    assert.equal([...target._retiredBodyPool.values()].flat().length, 0);
    const incoming = clone(projectile); incoming.alive = true; incoming.id = 3;
    target.syncFromEntities([current, incoming]); target.step(DT);
    assert.equal(target.records.get(3).body.isValid(), true);
  } finally { source.dispose(); target.dispose(); }
});

test('a saved hard-rope attachment reloads as a working spring at the same endpoints', async () => {
  const historical = JSON.parse(readFileSync(new URL('./fixtures/physics-save-schema3.json', import.meta.url)));
  const { spring } = historical.planarSmall.payload.attachments.tether_a;
  const entities = [actor(1), actor(2, 80)];
  const source = await ownerFor(entities), target = await ownerFor([]);
  try {
    assert.ok(source.createAttachment({ attachmentId: 'tow', defId: 'attachment_massline',
      ownerId: 1, targetId: 2, restLength: 50 }));
    const payload = clone(source.exportBodyRecords());
    payload.attachments.tow.spring = spring;
    reload(target, clone(entities), payload);
    const line = target.attachments.get('tow');
    assert.deepEqual([line.ownerId, line.targetId, line.restLength], [1, 2, 50]);
    assert.equal(line.spring.mode, 'spring');
    assert.equal(target.world.impulseJoints.len(), 0);
    for (let i = 0; i < 8; i++) target.step(DT);
    assert.ok(target.getAttachmentTelemetry({ attachmentId: 'tow' }).tension > 0);
  } finally { source.dispose(); target.dispose(); }
});

test('a reload keeps entity order, so body and rope mutation order survives nonnumeric insertion history', async () => {
  const entities = [actor(3, 100), actor(1), actor(2, 40)];
  const source = await ownerFor(entities), target = await ownerFor([]);
  try {
    reload(target, clone(entities), clone(source.exportBodyRecords()));
    assert.deepEqual([...target.records.keys()], [3, 1, 2]);
    assert.deepEqual([...target.dynamicRecords].map(rec => rec.entity.id), [3, 1, 2]);
  } finally { source.dispose(); target.dispose(); }
});

test('the actual save owner reloads a compound-hull body from body records and a backend reset reports the scalar reason', async () => {
  const sim = createSimulation({ seed: 47, systems: [physics, save] });
  sim.state.mode = 'flight';
  const spec = actor(1); spec.physicsBody.shape = 'capsule';
  const player = sim.spawn({ ...spec, hull: 100, hullMax: 100 });
  sim.state.playerId = player.id;
  const system = sim.registry.get('physics'), saver = sim.registry.get('save');
  try {
    assert.equal(await system.prepareBackend(sim.state), true);
    const payload = saver.serialize('native-compound');
    assert.equal(saver.loadEnvelope(payload, 'native-compound'), true);
    assert.deepEqual(sim.state.physicsRuntime.nativeRestore, { mode: 'body-records', exact: true, reason: null });
    assert.equal(system._sg02.records.get(sim.state.playerId).colliders.length > 1, true);
    assert.equal(await system.prepareBackend(sim.state, { reset: true }), true);
    assert.equal(sim.state.physicsRuntime.nativeRestore.exact, false);
  } finally { system._sg02?.dispose(); }
});

test('a reload applies response-mass scales and the saved sleep state without an extra wake', async () => {
  const entities = [actor(1), actor(2, 80)];
  entities[1].activity = { simTier: 'S2_ABSTRACT' }; entities[1].physicsSleeping = true;
  const source = await ownerFor(entities), target = await ownerFor([]);
  try {
    writePhysicsBodyResponse(entities[0], { massScale: 2, inertiaScale: 3 });
    source.step(DT);
    const current = clone(entities);
    reload(target, current, clone(source.exportBodyRecords()));
    assert.equal(target.records.get(1).effectiveMass, 48);
    assert.equal(target.records.get(1).effectiveInertiaY, 144);
    assert.equal(target.records.get(2).body.isSleeping(), true);
    for (let tick = 0; tick < 3; tick++) { source.step(DT); target.step(DT); }
    assert.equal(target.records.get(1).body.mass(), source.records.get(1).body.mass());
    assert.equal(target.records.get(2).body.isSleeping(), source.records.get(2).body.isSleeping());
  } finally { source.dispose(); target.dispose(); }
});

test('repeated reloads preserve the contact episode budget', async () => {
  const entities = [actor(1), actor(2, 60)], source = await ownerFor(entities), target = await ownerFor([]);
  try {
    source.records.get(1)._playerContactLastTick = 0;
    source.records.get(1)._playerContactCumulativeDeltaV = 2.5;
    source.records.get(1).body.setLinvel({ x: 5, y: 0, z: 2 }, true);
    source.step(DT);
    const cache = clone(source.exportBodyRecords());
    for (let i = 0; i < 4; i++) {
      reload(target, clone(entities), cache);
      assert.equal(target.records.get(1)._playerContactLastTick, source.records.get(1)._playerContactLastTick);
      assert.equal(target.records.get(1)._playerContactCumulativeDeltaV, 2.5);
    }
  } finally { source.dispose(); target.dispose(); }
});

test('scalar rebuild publishes coincident-spawn mirrors into table-backed transform views', async () => {
  const transforms = new TransformTable({ capacity: 8 });
  const entities = [actor(1), actor(2)].map(spec => makeEntity(spec, transforms));
  const descriptor = Object.getOwnPropertyDescriptor(entities[1].pos, 'x');
  assert.equal('value' in descriptor, false, 'the transform table exposes x through an accessor');
  assert.equal(typeof descriptor.set, 'function', 'that accessor is writable');
  const target = await ownerFor([]);
  try {
    target.rebuildWorldFromEntities(entities);
    assert.equal(target.world.bodies.len(), 2);
    assert.ok(entities[1].pos.x > 0, 'the coincident second body keeps its staged nudge');
    assert.equal(entities[1].prevPos.x, entities[1].pos.x);
  } finally { target.dispose(); }
});

test('scalar rebuild publication failure rolls back staged coincident positions and all live ownership', async () => {
  const target = await ownerFor([actor(99, 200)]);
  try {
    const entities = [actor(1), actor(2)];
    entities.forEach(entity => { entity.prevPos = { ...entity.pos }; });
    Object.defineProperty(entities[1], 'physicsSleeping', { value: true, writable: false, configurable: false });
    const positions = entities.map(entity => clone([entity.pos, entity.prevPos]));
    const world = target.world, records = target.records;
    assert.throws(() => target.rebuildWorldFromEntities(entities), /entity_mirror_not_writable/);
    assert.deepEqual(entities.map(entity => [entity.pos, entity.prevPos]), positions);
    assert.equal(target.world, world); assert.equal(target.records, records);
    assert.equal(target.records.get(99).body.isValid(), true);
  } finally { target.dispose(); }
});

