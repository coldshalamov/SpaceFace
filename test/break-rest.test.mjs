import assert from 'node:assert/strict';
import test from 'node:test';

import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../src/core/physicsAuthority.js';
import { mulberry32 } from '../src/core/rng.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { spawnFracturePieces } from '../src/systems/hullFracture.js';

const DT = 1 / 60;

// Production pair via spawnFracturePieces; spawnEntity materialises the spec
// (id, alive, generation) and registers it in the state indexes.
function fracturePair(seed) {
  const victim = { id: 1, type: 'ship', alive: false, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, mass: 900, radius: 14, flags: {}, data: {} };
  const entities = new Map([[victim.id, victim]]);
  const entityList = [victim];
  let nextId = 2;
  const state = { rng: mulberry32(seed), simTime: 0, tick: 0, playerId: 999, entities, entityList, world: null };
  const helpers = { spawnEntity(spec) {
    const entity = { ...spec, id: nextId++, alive: true, occupantGeneration: 1, rot: 0, flags: {} };
    entities.set(entity.id, entity); entityList.push(entity); return entity;
  } };
  const note = { victimId: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, mass: 900, radius: 14, closingSpeed: 40 };
  const spawned = spawnFracturePieces({ state, helpers, bus: null }, note);
  assert.ok(spawned?.pieces?.length === 2, 'the production fracture spawns two physical pieces');
  return spawned.pieces;
}

// Sync into the native owner, step the queued split kick through the normal
// path so it is consumed, then settle to rest. Sleep happens only on its own.
async function settledPair(seed) {
  const pieces = fracturePair(seed);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  let tick = 0;
  const step = (n) => { for (let i = 0; i < n; i++) owner.step(DT, tick++); };
  owner.syncFromEntities(pieces);
  step(2); // consume the queued split kick before settling
  for (const piece of pieces) {
    queuePhysicsImpulse(piece, { x: -piece.mass * piece.vel.x, z: -piece.mass * piece.vel.z });
  }
  step(1);
  return { owner, pieces, step };
}

test('a cooled, settled wreck piece sleeps on the normal path and a queued impulse wakes and moves it', async () => {
  const { owner, pieces, step } = await settledPair(1234);
  try {
    const sleeper = pieces[0];
    const rec = owner.records.get(sleeper.id);
    let slept = false;
    for (let t = 0; t < 900 && !slept; t++) { step(1); slept = rec.body.isSleeping(); }
    assert.ok(slept, 'a settled wreck piece reaches native island sleep by itself');
    assert.equal(sleeper.physicsSleeping, true, 'the entity mirrors the native verdict');
    step(30);
    assert.equal(rec.body.isSleeping(), true, 'plain idle ticks do not wake it');
    const startX = sleeper.pos.x;
    queuePhysicsImpulse(sleeper, { x: sleeper.mass * 3, y: 0, z: 0 });
    step(1);
    assert.equal(rec.body.isSleeping(), false, 'a queued impulse wakes the sleeper');
    step(30);
    assert.ok(sleeper.vel.x > 0.1 && sleeper.pos.x > startX + 0.05,
      'the wake impulse actually moves the body');
  } finally { owner.dispose(); }
});

test('slow drift and spin alone each keep a fragment awake', async () => {
  const { owner, pieces, step } = await settledPair(987);
  try {
    const [spinner, drifter] = pieces;
    queuePhysicsImpulse(drifter, { x: 0.1 * drifter.mass, z: 0 });
    queuePhysicsTorqueImpulse(spinner, { y: 0.1 * spinner.physicsBody.inertiaY });
    const startX = drifter.pos.x, startAngle = spinner.rot;
    step(240);
    for (const piece of pieces) assert.equal(owner.records.get(piece.id).body.isSleeping(), false);
    assert.ok(drifter.pos.x > startX + 0.25, 'the drifting fragment kept moving');
    assert.ok(Math.abs(spinner.rot - startAngle) > 0.2, 'the spinning fragment kept rotating');
  } finally { owner.dispose(); }
});

test('a rope wakes settled fragments on attachment, before the next solver step', async () => {
  const { owner, pieces: [a, b], step } = await settledPair(222);
  try {
    step(240);
    assert.equal(a.physicsSleeping, true);
    assert.equal(b.physicsSleeping, true);
    const line = owner.createAttachment({ attachmentId: 'tow', defId: 'tether_standard',
      ownerId: a.id, targetId: b.id, sourceWorld: a.pos, targetWorld: b.pos });
    assert.ok(line);
    assert.equal(owner.records.get(b.id).body.isSleeping(), false);
    assert.equal(b.physicsSleeping, false);
    queuePhysicsImpulse(a, { x: a.mass * 6, z: 0 });
    step(10);
    assert.equal(owner.records.get(b.id).body.isSleeping(), false);
  } finally { owner.dispose(); }
});
