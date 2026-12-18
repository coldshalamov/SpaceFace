import assert from 'node:assert/strict';
import test from 'node:test';

import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../src/core/physicsAuthority.js';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { livePiecesFit, spawnFracturePieces } from '../src/systems/hullFracture.js';

const DT = 1 / 60;

// Production pair via spawnFracturePieces; spawnEntity materialises the spec
// (id, alive, generation) and registers it in the state indexes.
function fracturePair(seed) {
  const victim = { id: 1, type: 'ship', alive: false, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, mass: 900, radius: 14, flags: {}, data: {} };
  const { state, helpers } = createSimulation({ seed });
  helpers.spawnEntity(victim);
  const note = { victimId: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, mass: 900, radius: 14, closingSpeed: 40 };
  const spawned = spawnFracturePieces({ state, helpers, bus: null }, note);
  assert.ok(spawned?.pieces?.length === 2, 'the production fracture spawns two physical pieces');
  return { pieces: spawned.pieces, state };
}

// Sync into the native owner, step the queued split kick through the normal
// path so it is consumed, then settle to rest. Sleep happens only on its own.
async function settledPair(seed) {
  const { pieces, state } = fracturePair(seed);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  let tick = 0;
  const step = (n) => { for (let i = 0; i < n; i++) owner.step(DT, tick++); };
  owner.syncFromEntities(pieces);
  step(2); // consume the queued split kick before settling
  for (const piece of pieces) {
    queuePhysicsImpulse(piece, { x: -piece.mass * piece.vel.x, z: -piece.mass * piece.vel.z });
  }
  step(1);
  return { owner, pieces, state, step };
}

test('a cooled, settled wreck piece sleeps on the normal path and a queued impulse wakes and moves it', async () => {
  const { owner, pieces, state, step } = await settledPair(1234);
  try {
    const sleeper = pieces[0];
    const rec = owner.records.get(sleeper.id);
    let slept = false;
    for (let t = 0; t < 900 && !slept; t++) { step(1); slept = rec.body.isSleeping(); }
    assert.ok(slept, 'a settled wreck piece reaches native island sleep by itself');
    assert.equal(sleeper.physicsSleeping, true, 'the entity mirrors the native verdict');
    step(30);
    assert.ok(livePiecesFit(state, 30));
    assert.equal(livePiecesFit(state, 31), false, 'sleep does not free the piece slot');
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
    assert.ok(owner.cutAttachment({ attachmentId: 'tow' }));
    step(240);
    assert.equal(b.physicsSleeping, true, 'the last release lets a slack pair settle again');
    const atRest = { ...b.pos };
    step(10);
    assert.deepEqual({ ...b.pos }, atRest);
    assert.deepEqual([b.vel.x, b.vel.z, b.angVel], [0, 0, 0]);
    assert.ok(owner.createAttachment({ attachmentId: 'tow', defId: 'tether_standard',
      ownerId: a.id, targetId: b.id, sourceWorld: a.pos, targetWorld: b.pos }));
    queuePhysicsImpulse(a, { x: a.mass * 6, z: 0 });
    step(10);
    assert.equal(owner.records.get(b.id).body.isSleeping(), false);
  } finally { owner.dispose(); }
});
