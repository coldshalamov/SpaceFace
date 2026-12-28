import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flyProjectiles, projectileStoreFor } from '../src/core/projectileFlight.js';
import { flightSocket } from '../src/combat/aimAssist.js';
import { foundryHallAnchorForStart, planFoundryHall } from '../src/data/foundryHall.js';
import { modelTruthShotOrigin } from '../src/data/modelTruth.js';
import { SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { WEAPONS } from '../src/data/weapons.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { weapons } from '../src/systems/weapons.js';

const dt = 1 / 60;
const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: -1900, z: -2200 }) });
const back = hall.solids.find(piece => piece.id === 'foundry_gatehouse_back');
const face = back.pos.x + back.halfX;
const pulse = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
const wasp = { x: -2264, z: -2200 };

function setup(t, { x = -2318.368408203125, z = -2132.509521484375, rot = Math.PI,
  defId = 'ship_kestrel', radius = 14, wall = back } = {}) {
  const sim = createSimulation({ seed: 39, systems: [physics, weapons, survivalArena] });
  t.after(() => sim.dispose());
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x, z }, radius, rot, data: { defId } });
  player.isPlayer = true;
  state.playerId = player.id;
  const solid = registry.get('survivalArena')._spawnRoomSolid(wall, wall.id, { clearPilot: false, hall });
  const gun = registry.get('weapons');
  gun._rng = () => 0.5; // Centre the authored spread to check pointer convergence.
  const mount = { slotIndex: 0, defId: pulse.id };
  const hits = [], origins = [], fractions = [];
  bus.on('projectile:hit', event => hits.push(event.targetId));
  bus.on('combat:fire', event => {
    origins.push({ ...event.origin });
    fractions.push(event.muzzleFraction);
  });
  function fire(point) {
    const aim = Math.atan2(point.z - z, point.x - x);
    Object.assign(state.input, { fire: true, autoFire: false, aimIntentActive: true, aimWorld: point, aimAngle: aim });
    gun._serviceProjectileWeapon(player, mount, pulse, true, 100, dt, state, aim, null);
    const shot = state.entityIndex.projectiles.at(-1);
    assert.ok(shot);
    return shot;
  }
  function firstHit() {
    const ctx = { state, store: projectileStoreFor(state), ox: 0, oz: 0, steps: 1, substeps: 6,
      h: Math.fround(Math.fround(dt) / 6), consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 };
    for (let i = 0; i < 24 && !hits.length; i++) {
      flyProjectiles(state.entityIndex.projectiles, ctx);
      registry.get('physics').sweepProjectiles(dt, state);
    }
    return hits[0];
  }
  return { sim, player, mount, solid, fire, firstHit, origins, fractions };
}

test('Hitch pinned nose-first against the spent gatehouse can fire back into the bay', t => {
  const { sim, player, mount, fire, firstHit, solid, origins, fractions } = setup(t);
  const target = sim.spawn({ type: 'ship', team: 1, pos: wasp, radius: 12,
    hull: 16, collides: true, data: { defId: 'ship_wasp', collisionProxy: 'skin:ship_wasp' } });
  assert.ok(modelTruthShotOrigin(player, mount).x < face);
  const shot = fire(wasp);
  const x = shot.pos.x;
  assert.ok(fractions[0] > 0 && fractions[0] < 1);
  assert.equal(x, player.pos.x + (modelTruthShotOrigin(player, mount).x - player.pos.x) * fractions[0]);
  assert.deepEqual(origins[0], { x, y: shot.pos.y, z: shot.pos.z });
  assert.ok(x > face + shot.radius && x < player.pos.x);
  assert.equal(firstHit(), target.id, `first contact must be the Wasp, not wall ${solid.id} (launch x=${x})`);
});

test('firing into the same wall still spends the bolt on the wall', t => {
  const { fire, firstHit, solid } = setup(t);
  fire({ x: face - 60, z: -2132 });
  assert.equal(firstHit(), solid.id);
});

test('a tip just clear of the wall still needs clearance for the bolt radius', t => {
  const { player, mount, fire, firstHit } = setup(t, { x: face + 12 });
  const tip = modelTruthShotOrigin(player, mount);
  const shot = fire(wasp);
  assert.ok(tip.x > face && tip.x - face < shot.radius);
  assert.ok(shot.pos.x > face + shot.radius);
  assert.equal(firstHit(), undefined);
});

test('the barrel cannot reach through a thinner wall to put a round on the far side', t => {
  const plate = { ...back, halfX: 0.25, pos: { x: face - 0.25, z: back.pos.z },
    collisionProxyManifest: { ...back.collisionProxyManifest, id: 'test:thin-gate',
      primitives: [{ ...back.collisionProxyManifest.primitives[0], hx: 0.25 / back.radius }] } };
  const { player, mount, fire, firstHit, solid } = setup(t, { x: face + 9, wall: plate });
  const tip = modelTruthShotOrigin(player, mount);
  const shot = fire({ x: face - 60, z: player.pos.z });
  assert.ok(tip.x + shot.radius < face - 0.5);
  assert.ok(shot.pos.x > face + shot.radius);
  assert.equal(firstHit(), solid.id);
});

test('the Shiv wing gun retracts along the rotated mount and converges in three dimensions', t => {
  const wall = hall.solids.find(piece => piece.id === 'foundry_gatehouse_s');
  const side = wall.pos.z - wall.halfZ;
  const { player, mount, fire, firstHit } = setup(t, { x: -2261, z: side - 7.8,
    rot: Math.PI / 2, radius: 11, defId: 'ship_wasp', wall });
  player._chaseFlight = true;
  player.pos.y = 12;
  player.pitch = 0.07;
  const tip = flightSocket(player, modelTruthShotOrigin(player, mount));
  const point = { x: -2205, y: 38, z: -2200 };
  const shot = fire(point);
  assert.ok(tip.z + shot.radius > side && shot.pos.z + shot.radius < side);
  const fraction = (shot.pos.z - player.pos.z) / (tip.z - player.pos.z);
  assert.ok(fraction > 0 && fraction < 1);
  for (const axis of ['x', 'y']) {
    const expected = player.pos[axis] + (tip[axis] - player.pos[axis]) * fraction;
    assert.ok(Math.abs(shot.pos[axis] - expected) < 0.001);
    const flight = (point.z - shot.pos.z) / shot.vel.z;
    assert.ok(Math.abs(shot.pos[axis] + shot.vel[axis] * flight - point[axis]) < 0.001);
  }
  assert.equal(firstHit(), undefined);
});

test('backing away restores the fitted socket unchanged', t => {
  const { player, mount, fire, fractions } = setup(t, { x: -2261 });
  const tip = modelTruthShotOrigin(player, mount);
  const shot = fire(wasp);
  assert.equal(fractions[0], 1);
  for (const axis of ['x', 'y', 'z']) assert.equal(shot.pos[axis], tip[axis]);
});

test('parallel upgrades retain the open lane and clip the lane behind the wall', t => {
  const { sim, fire, origins } = setup(t);
  sim.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm', modifiers: [],
    pilot: { points: {}, nodes: [SWARM_RANK_SHOT_ID] } };
  const shot = fire(wasp);
  assert.equal(sim.state.entityIndex.projectiles.length, 1);
  const origin = origins[0];
  assert.ok(origin.x > face + shot.radius && shot.pos.x > origin.x);
  assert.ok(Math.abs(Math.hypot(shot.pos.x - origin.x, shot.pos.z - origin.z) - 8) < 0.001);
});
