import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { shatterFrozen } from '../src/combat/emergentPrimitives.js';
import { PHYSICAL_BREAKUP_LAW, livePiecesFit, spawnCollisionTearOff, spawnFracturePieces,
  spawnShatterShards } from '../src/systems/hullFracture.js';

function fractureFixture(t, spin) {
  const sim = createSimulation({ seed: 905 });
  t.after(() => sim.dispose());
  const body = sim.spawn({ type: 'ship', pos: { x: 75, z: -14 }, vel: { x: 8, z: -19 },
    radius: 14, mass: 45, hull: 12, hullMax: 100, angVel: spin, data: {} });
  const note = { victimId: body.id, pos: body.pos, vel: body.vel, angVel: spin, radius: body.radius,
    mass: body.mass, tick: 0, closingSpeed: 90, normal: { x: 0.6, z: 0.8 } };
  return { sim, body, note };
}

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-7, label + ' ' + actual + ' vs ' + expected);
}

for (const spin of [0, 1.2, -1.2]) {
  test('unequal halves keep the centre and inherit the local seam velocity at spin ' + spin, t => {
    const { sim, note } = fractureFixture(t, spin);
    const { pieces } = spawnFracturePieces(sim, note);
    const [a, b] = pieces;
    assert.notEqual(a.mass, b.mass);
    close(a.mass + b.mass, note.mass, 'mass');
    let px = 0, pz = 0;
    for (const axis of ['x', 'z']) {
      close(a.pos[axis] * a.mass + b.pos[axis] * b.mass, note.pos[axis] * note.mass, 'centre');
    }
    for (const piece of pieces) {
      const kick = consumePhysicsCommand(piece).impulses[0];
      const vx = piece.vel.x + kick.x / piece.mass, vz = piece.vel.z + kick.z / piece.mass;
      const dx = piece.pos.x - note.pos.x, dz = piece.pos.z - note.pos.z;
      const rx = vx - note.vel.x, rz = vz - note.vel.z;
      close((dx * rz - dz * rx) / (dx * dx + dz * dz), spin, 'local angular contribution');
      assert.ok(rx * dx + rz * dz > 0, 'opening along the actual seam');
      close(piece.angVel, spin, 'spin carried into flight');
      px += piece.mass * vx;
      pz += piece.mass * vz;
    }
    close(px, note.mass * note.vel.x, 'momentum X');
    close(pz, note.mass * note.vel.z, 'momentum Z');
  });
}

test('the ice ring keeps its original mass and follows the rotating hull', t => {
  const { sim, body } = fractureFixture(t, -0.8);
  const pieces = spawnShatterShards(sim, { victim: body, plan: shatterFrozen(body, 50) });
  close(pieces.reduce((m, p) => m + p.mass, 0), body.mass, 'ring mass');
  let angular = 0;
  for (const p of pieces) {
    const dx = p.pos.x - body.pos.x, dz = p.pos.z - body.pos.z;
    angular += p.physicsBody.inertiaY * p.angVel
      + p.mass * (dx * (p.vel.z - body.vel.z) - dz * (p.vel.x - body.vel.x));
  }
  const inertia = body.physicsBody?.inertiaY ?? 0.5 * body.mass * body.radius ** 2;
  assert.ok(Math.abs(angular / (inertia * body.angVel) - 1) < 1e-6, 'the ring carries the hull spin');
});

test('a budget-sliced rupture pays every piece with the same balanced motion as a single birth', t => {
  function burst(defer) {
    const { sim, note } = fractureFixture(t, 1.5);
    const ledger = sim.helpers.spawnLedger;
    if (defer) ledger.charge(ledger.unitsPerTick);
    const born = spawnCollisionTearOff(sim, { ...note, dyingHullRupture: true, count: 5, pieceCap: 5 });
    assert.equal(born.length, defer ? 1 : 5);
    assert.equal(sim.helpers.pendingEntitySpawnJobs(), defer ? 4 : 0);
    sim.state.tick++;
    assert.equal(livePiecesFit(sim.state, PHYSICAL_BREAKUP_LAW.livePieceCap - 4), false,
      'all five pieces are reserved across ticks before the FIFO drains');
    sim.helpers.drainEntitySpawnJobs();
    assert.ok(livePiecesFit(sim.state, PHYSICAL_BREAKUP_LAW.livePieceCap - 5),
      'a minted piece no longer counts as pending');
    const pieces = sim.state.entityList.filter(e => e.data?.collisionTearOff);
    assert.equal(pieces.length, 5);
    for (const axis of ['x', 'z']) {
      close(pieces.reduce((sum, p) => sum + p.mass * (p.vel[axis] - note.vel[axis]), 0), 0, 'residual kick');
    }
    return pieces.map(p => [p.mass, p.pos.x, p.pos.z, p.vel.x, p.vel.z, p.angVel]);
  }
  assert.deepEqual(burst(true), burst(false));
});

test('a surviving wreck gives up the mass of the plate it loses and recoils', t => {
  const { sim, note } = fractureFixture(t, 0.25);
  const wreck = sim.spawn({ type: 'wreck', pos: note.pos, vel: note.vel, radius: 14, mass: 45,
    physicsBody: { mass: 45, dynamic: true }, hull: 1, data: {} });
  const [chip] = spawnCollisionTearOff(sim, { ...note, victimId: wreck.id, count: 1 });
  close(wreck.physicsBody.mass + chip.mass, 45, 'wreck plus plate');
  const recoil = consumePhysicsCommand(wreck).impulses[0];
  for (const axis of ['x', 'z']) {
    close(recoil[axis] + chip.mass * (chip.vel[axis] - note.vel[axis]), 0, 'single chip recoil');
  }
});
