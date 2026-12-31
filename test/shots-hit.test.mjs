import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightMouseDownDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { modelTruthShotOrigin } from '../src/data/modelTruth.js';
import { COMBAT_DRAW_ROW } from '../src/runtime/combatDrawPacket.js';
import { createProjectileDrawWriter, createProjectileDrawView, PROJECTILE_DRAW_SCOPE } from '../src/runtime/projectileDrawFrames.js';

for (const [dx, dz] of [[0, 30], [-12, -25], [23, 19]]) {
  test(`mouse fire from the Kestrel socket sweeps the hull at offset (${dx}, ${dz}) in one step`, t => {
    fireAcrossHull(t, dx, dz);
  });
}

test('the first drawn step starts at the firing socket even though physics already flew the round', t => {
  const { state, muzzle, bolt, engine } = launch(t, 0, 100);
  engine.sweepProjectiles(SIM_DT, state);
  assert.ok(Math.abs(muzzle.y) > 1e-4, 'the socket is above or below the flight plane');
  assert.equal(bolt.pos.y, 0, 'the first step has already reached the plane');
  assert.equal(bolt.vel.y, 0);
  assert.ok(Math.abs(Math.hypot(bolt.pos.x - muzzle.x, bolt.pos.z - muzzle.z) - 60) < 1e-3);
  const view = createProjectileDrawView();
  const rows = new Float64Array(COMBAT_DRAW_ROW.STRIDE);
  const { rowCount } = createProjectileDrawWriter()(state, { rows, capacity: 1 });
  assert.equal(rowCount, 1);
  view.apply({ rows, rowCount, scope: PROJECTILE_DRAW_SCOPE, epoch: 1, sequence: 1,
    coverageTick: state.tick, simTime: state.simTime });
  for (const alpha of [0, 0.5, 1]) {
    view.presentAt(state.simTime - (1 - alpha) * SIM_DT);
    const [picture] = view.entities;
    assert.equal(picture?.id, bolt.id);
    for (const axis of ['x', 'y', 'z']) {
      const expected = muzzle[axis] + (bolt.pos[axis] - muzzle[axis]) * alpha;
      assert.ok(Math.abs(picture.pos[axis] - expected) < 1e-4, `socket to bolt ${axis} at ${alpha}`);
    }
    assert.ok(Math.abs(picture.travelDistance - alpha * Math.hypot(60, muzzle.y)) < 1e-3);
    assert.equal(picture.vel.y, 0, 'the renderer does not continue the dive below the plane');
  }
});

test('the Tab lead pip predicts the crossing at the primary socket, even broadside', t => {
  const { state, target, bolt, muzzle } = launch(t, 0, 100, true);
  const pip = state.player.aimLead;
  assert.equal(pip.targetId, target.id);
  assert.equal(pip.valid, true);
  const point = { x: target.pos.x + pip.dx, z: target.pos.z + pip.dz };
  const flight = Math.hypot(point.x - muzzle.x, point.z - muzzle.z) / Math.hypot(bolt.vel.x, bolt.vel.z);
  assert.ok(Math.abs(point.x - (target.pos.x + target.vel.x * flight)) < 1e-4);
  const miss = Math.hypot(muzzle.x + bolt.vel.x * flight - point.x, muzzle.z + bolt.vel.z * flight - point.z);
  assert.ok(miss < target.radius, 'the primary shot crosses the pip within its spread');
});

function launch(t, dx, dz, lock = false) {
  const sim = createSimulation({ seed: 4242, systems: [input, autoTargetAssist, weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, pos: { x: 100, z: 70 }, rot: 0,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
  }));
  state.playerId = player.id;
  const gun = player.data.weapons.find(w => w.defId === 'wpn_pulse_laser_s');
  if (!lock) gun.projSpeed = 3600;
  player.data.weapons = [gun];
  const muzzle = modelTruthShotOrigin(player, gun);
  const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 100 + dx, z: 70 + dz },
    radius: 1, hull: 100, hullMax: 100, collides: true, vel: { x: lock ? 85 : 0, z: 0 },
    data: { ai: { archetype: 'pirate' }, combat: {} } });
  const hits = [];
  bus.on('projectile:hit', p => hits.push(p));
  const controls = registry.get('input');
  controls.ingestLaneDomEvent(flightMouseDownDescriptor({ button: 0, timeStamp: 1000 }, null,
    { clientX: 640, clientY: 580 }, state, () => target.pos));
  if (lock) controls.ingestLaneDomEvent({ type: 'keydown', code: 'Tab', pressed: true });
  controls.update(SIM_DT, state);
  registry.get('autoTargetAssist').update(SIM_DT, state);
  registry.get('weapons').update(SIM_DT, state);
  const [bolt] = state.entityIndex.projectiles;
  assert.equal(state.input.aimIntentActive, true);
  assert.equal(state.input.autoAim?.targetId, lock ? target.id : undefined);
  assert.ok(bolt);
  assert.ok(Math.hypot(bolt.pos.x - muzzle.x, bolt.pos.y - muzzle.y, bolt.pos.z - muzzle.z) < 1e-4);
  const engine = registry.get('physics');
  engine._integrateProjectiles(state, { fixedDt: SIM_DT, _frameOrigin: { x: 0, z: 0 },
    world: { integrationParameters: { numSolverIterations: 4 } } }, 1);
  return { state, engine, hits, target, bolt, muzzle };
}

function fireAcrossHull(t, dx, dz) {
  const { state, engine, hits, target, bolt, muzzle } = launch(t, dx, dz);
  const offsetX = target.pos.x - muzzle.x, offsetZ = target.pos.z - muzzle.z;
  const distance = Math.hypot(offsetX, offsetZ);
  assert.ok(distance > target.radius + bolt.radius);
  const past = ((bolt.pos.x - target.pos.x) * offsetX + (bolt.pos.z - target.pos.z) * offsetZ) / distance;
  assert.ok(past > target.radius + bolt.radius, 'an endpoint-only test would miss');
  engine.sweepProjectiles(SIM_DT, state);
  assert.deepEqual(hits.map(p => p.targetId), [target.id]);
  assert.equal(hits[0].projectileId, bolt.id);
  assert.ok(target.hull < 100);
  t.diagnostic(`hull 100 -> ${target.hull}, ${hits.length} swept impact`);
}
