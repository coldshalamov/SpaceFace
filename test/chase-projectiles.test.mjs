import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { flyProjectiles, projectileStoreFor } from '../src/core/projectileFlight.js';
import { weapons, launchVelocity } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { flightSocket } from '../src/combat/aimAssist.js';
import { reflectShot } from '../src/combat/surfaceReflection.js';

function close(a, b, eps = 1e-5) {
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
}

const gun = { ...WEAPONS.find(w => w.id === 'wpn_pulse_laser_s'),
  projSpeed: 320, spreadDeg: 0, npcProfile: { spreadDeg: 0 } };

function setup(t) {
  const sim = createSimulation({ seed: 47, systems: [weapons] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: {} });
  const opponent = sim.spawn({ type: 'ship', team: 1, pos: { x: 170, z: 20 }, data: {} });
  state.playerId = pilot.id;
  pilot._chaseFlight = true;
  pilot.pos.y = 62;
  pilot.vel.set(12, 33, 22);
  opponent.vel.set(-2, 0, 26);
  opponent.data.combat = { targetId: pilot.id };
  opponent.rot = Math.PI;
  const host = sim.registry.get('weapons');
  // Centre the NPC temperament spread when checking exact intercept.
  host._rng = () => 0.5;
  const fire = (ship, target, yaw = ship.rot) => {
    const mount = { ...gun, defId: gun.id, gimbalArc: Math.PI };
    host._serviceProjectileWeapon(ship, mount, gun, ship === pilot, 100, 1/60, state, yaw, target);
    return state.entityIndex.projectiles.at(-1);
  };
  return { state, pilot, opponent, host, fire };
}

function advance(state, steps) {
  flyProjectiles(null, { store: projectileStoreFor(state), state,
    ox: 0, oz: 0, steps, substeps: 6, h: Math.fround(Math.fround(1/60) / 6),
    consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 });
}

for (const npc of [false, true]) {
  test(npc ? 'fixed NPC gun leads a climbing pilot, who can dodge after launch'
    : 'pilot dives a locked shot toward a crossing plane-level ship', t => {
    const { state, pilot, opponent, fire } = setup(t);
    const [ship, target] = npc ? [opponent, pilot] : [pilot, opponent];
    // NPC intent supplies yaw only. Its existing combat identity supplies height.
    const shot = fire(ship, npc ? null : target);
    assert.equal(shot.data.kind, 'bullet');
    assert.equal(shot.prevPos.y, shot.pos.y);
    assert.ok(npc ? shot.vel.y > 0 : shot.vel.y < 0);
    const time = (target.pos.x - shot.pos.x) / (shot.vel.x - target.vel.x);
    assert.ok(time > 0);
    for (const axis of ['x', 'y', 'z']) {
      close(shot.pos[axis] + shot.vel[axis] * time, target.pos[axis] + target.vel[axis] * time);
    }
    close(Math.hypot(shot.vel.x - ship.vel.x, shot.vel.y - ship.vel.y, shot.vel.z - ship.vel.z), 320);
    const y = shot.pos.y, vy = shot.vel.y;
    target.vel.y = -200;
    advance(state, 60);
    close(shot.pos.y, y + vy, 0.002);
    close(shot.prevPos.y, y);
    close(shot.vel.y, vy, 0.0001);
  });
}

test('manual aim converges on the pointer, then falls back to pitch without pointer height', t => {
  const { state, pilot, fire } = setup(t);
  pilot.pitch = 0.28;
  state.input.aimIntentActive = true;
  state.input.aimWorld = { x: -130, y: 9, z: 70 };
  const shot = fire(pilot, null);
  const time = (-130 - shot.pos.x) / shot.vel.x;
  assert.ok(time > 0);
  close(shot.pos.y + shot.vel.y * time, 9);
  close(shot.pos.z + shot.vel.z * time, 70);
  delete state.input.aimWorld.y;
  const next = fire(pilot, null);
  close(Math.atan2(next.vel.y, Math.hypot(next.vel.x, next.vel.z)), pilot.pitch);
});

test('overhead keeps the planar aim-true launch and 2D flight budget', t => {
  const { pilot, fire, state } = setup(t);
  pilot._chaseFlight = false;
  pilot.pos.y = pilot.vel.y = 0;
  state.input.aimIntentActive = true;
  state.input.aimWorld = { x: 100, z: 0, y: 200 };
  const shot = fire(pilot, null);
  const planar = launchVelocity(0, 320, pilot.vel);
  close(shot.vel.x, planar.x);
  close(shot.vel.z, planar.z);
  assert.equal(shot.vel.y, 0);
  assert.equal(shot.data.spawnPos.y, undefined);
  advance(state, 1);
  assert.equal(shot.pos.y, shot.prevPos.y);
});

test('guided ordnance retains muzzle altitude and uses a single angular budget across axes', t => {
  const { pilot, host, opponent, state } = setup(t);
  const rack = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
  pilot.vel.set(0, 0, 0);
  host._spawnProjectile(pilot, { ...rack, defId: rack.id }, rack, 0, opponent, true, state, {});
  const shot = state.entityIndex.projectiles.at(-1);
  close(shot.pos.y, pilot.pos.y);
  close(shot.prevPos.y, pilot.pos.y);
  assert.ok(shot.vel.y < 0);
  const before = shot.vel.clone().normalize();
  opponent.pos.set(170, 105, 70);
  shot.data.turnRate = 0.6;
  host._steerHoming(1/60, state);
  const after = shot.vel.clone().normalize();
  close(Math.acos(before.dot(after)), 0.01);
  assert.ok(after.y > before.y && after.z > before.z);
  advance(state, 1);
  assert.ok(shot.pos.y < shot.prevPos.y);
});

test('positive bank lowers the right muzzle and spatial ricochets reflect altitude', () => {
  const ship = { _chaseFlight: true, bank: Math.PI/2, pos: { x: 0, y: 12, z: 0 } };
  close(flightSocket(ship, { x: 3, y: 0, z: 4 }).y, 8);
  const v = { x: 9, y: -12, z: 0 };
  assert.deepEqual(reflectShot(v, { x: 0, y: 1, z: 0 }), { x: 9, y: 12, z: 0 });
  assert.deepEqual(reflectShot(v, { x: 1, z: 0 }), { x: -9, y: -12, z: 0 });
});
