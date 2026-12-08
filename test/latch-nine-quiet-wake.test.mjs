import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { latchBodySpec, LATCH_RADIUS } from '../src/data/latchNineBody.js';
import { bindLatchNative, requestLatchPaddles } from '../src/core/latchNineNative.js';
import { stepLatchPropulsion } from '../src/systems/latchNinePropulsion.js';
import { LATCH_GEOMETRY } from '../src/data/latchNineGeometry.js';
import { createLatchNineVisualDriver, latchNinePropulsionAwake } from '../src/render/latchNineVisuals.js';

const trap = { entities: { values() { throw new Error('the quiet check walked the entities'); } } };

test('the Latch awake check skips the entity walk until a rig binds, and again after it is disposed', async () => {
  assert.equal(latchNinePropulsionAwake(trap), false, 'no rig bound: no walk');

  const sim = createSimulation({ seed: 9, systems: [] }), s = sim.state;
  s.mode = 'flight'; s.world.currentSectorId = 'sector_tethys_junction'; s.render = { scene: new THREE.Scene() };
  const e = sim.spawn({ type: 'prop', hull: 100, hullMax: 100, mass: 140, radius: LATCH_RADIUS, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, collides: true, physicsBody: latchBodySpec(),
    data: { role: 'latch_nine', placeId: 'place_latch_nine', latchNineService: { stationId: 'station_tethys',
      sectorId: 'sector_tethys_junction', box: { minX: 19, maxX: 21, minZ: -1, maxZ: 1 } } } });
  const root = new THREE.Group();
  root.userData.latchNineAuthoredSource = { assetId: 'SF_PLACE_LATCH_NINE', file: 'places/place_latch_nine.glb' };
  for (const paddle of LATCH_GEOMETRY.paddles) { const node = new THREE.Group(); node.name = `MOTION_LATCH_PADDLE_${paddle.id.toUpperCase()}`; root.add(node); }
  for (const thruster of LATCH_GEOMETRY.thrusters) {
    const socket = new THREE.Group(); socket.name = thruster.node; root.add(socket);
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial({ emissive: 0xffffff }));
      mesh.name = `HOOK_LATCH_THRUSTER_${thruster.id}_glow_${i}`; root.add(mesh);
    }
  }
  e.mesh = new THREE.Group(); e.mesh.add(root); s.render.scene.add(e.mesh); s.render.scene.updateMatrixWorld(true);
  const native = await createSg02DynamicBodyOwner({ mode: 'rapier-dynamic' });
  native.syncFromEntities(s.entityList);
  assert.ok(bindLatchNative(native, native.records.get(e.id)));
  const driver = createLatchNineVisualDriver(root, e);
  try {
    assert.equal(latchNinePropulsionAwake(trap), false, 'a built but unactivated driver is not a binding');
    assert.ok(driver.activate(e));
    requestLatchPaddles(e, [.1, .1, .1]);
    for (let i = 0; i < 10; i++) { native.step(1 / 60); stepLatchPropulsion(s, e, 1 / 60); s.render.scene.updateMatrixWorld(true); driver.update(e, {}); }
    assert.equal(latchNinePropulsionAwake(s), true, 'a bound rig with thrust wakes the plume');
    assert.ok(driver.activate(e), 'a second activate does not double-count');
    driver.dispose();
    driver.dispose();
    assert.equal(latchNinePropulsionAwake(trap), false, 'disposed: the walk is skipped again');
  } finally { driver.dispose(); native.dispose(); sim.dispose(); }
});
