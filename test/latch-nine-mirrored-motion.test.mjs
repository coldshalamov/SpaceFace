import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { createLatchNineRuntime } from '../src/systems/latchNine.js';
import { deliverPhysicalImpulseDetailed } from '../src/combat/physicalEffects.js';
import { LATCH_GEOMETRY as G } from '../src/data/latchNineGeometry.js';
import { isLatchActor, LATCH_PLACE_FILE } from '../src/data/latchNineIdentity.js';
import { bindMachineryPresentation, recordLatchAuthoredSource } from '../src/core/machineryPresentation.js';
import { presentationAllowsTargetLock } from '../src/core/presentationAdmission.js';
import { collectEntityVitals } from '../scripts/lib/simWorkerHost.mjs';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { createLatchNineVisualDriver, createLatchNinePlumeBatch, latchNinePropulsionAwake } from '../src/render/latchNineVisuals.js';
import { ContinuousPlumeSystem } from '../src/render/thruster/systems/continuousPlume.js';
import { resolveThrusterRecipes } from '../src/render/thruster/recipes/registry.js';

function mountTender(t, page, entity) {
  const root = entity.mesh = new THREE.Group();
  const source = { assetId: G.assetId, file: LATCH_PLACE_FILE };
  root.userData.latchNineAuthoredSource = source;
  root.userData.authoredAssetState = 'authored';
  recordLatchAuthoredSource(root, source);
  const paddles = G.paddles.map(p => {
    const node = new THREE.Group();
    node.name = `MOTION_LATCH_PADDLE_${p.id.toUpperCase()}`;
    node.position.fromArray(p.pivot);
    root.add(node);
    return node;
  });
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshStandardMaterial({ emissive: 0xffffff });
  for (const thruster of G.thrusters) {
    const socket = new THREE.Group();
    socket.name = thruster.node;
    socket.position.fromArray(thruster.position);
    root.add(socket);
    for (let lod = 0; lod < 3; lod++) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `HOOK_LATCH_THRUSTER_${thruster.id}_glow_${lod}`;
      root.add(mesh);
    }
  }
  page.render.scene.add(root);
  bindMachineryPresentation(entity, root, page);
  const driver = createLatchNineVisualDriver(root, entity);
  assert.ok(driver.activate(entity));
  const plume = new ContinuousPlumeSystem(THREE, resolveThrusterRecipes('engine_industrial').main,
    { maxSockets: G.thrusters.length, distortionEnabled: false });
  page.render.scene.add(plume.group);
  plume.bindDynamicBuffers(page.render.scene);
  const batch = createLatchNinePlumeBatch(plume, THREE.Vector3);
  t.after(() => { batch.dispose(); driver.dispose(); material.dispose(); geometry.dispose(); });
  return { driver, paddles, batch };
}

test('Latch Nine mirrors consumed thrust and paddle motion to the mounted page tender', async t => {
  const sim = createSimulation({ seed: 9, systems: [] }), { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 90,
    physicsBody: { dynamic: false, mass: 1e8, shape: 'ball', radius: 90 },
    data: { stationId: 'station_tethys', dockRadius: 90, collisionProxy: 'helios_trade_hub' } });
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, hull: 100, radius: 2,
    pos: { x: 250, z: 180 } }).id;
  const runtime = createLatchNineRuntime();
  runtime.init({ state, bus: sim.bus, helpers: { ...sim.helpers, spawnBudget: makeBudgetApi(state) } });
  const native = await createSg02DynamicBodyOwner();
  t.after(() => { runtime.destroy(); native.dispose(); sim.dispose(); });
  native.syncFromEntities(state.entityList);
  const tender = state.entityList.find(isLatchActor);
  const model = createReadModel(), shadow = new Map();
  applySpawnInfos(model, [{ entityId: tender.id, type: tender.type, data: tender.data,
    occupantGeneration: tender.occupantGeneration }]);
  const entity = model.entities.get(tender.id);
  const page = { entities: model.entities, render: { scene: new THREE.Scene() } };
  const { driver, paddles, batch } = mountTender(t, page, entity);
  const dt = 1 / 60;
  function publish() {
    page.tick = state.tick;
    page.simTime = state.simTime;
    applyEntityVitals(model, JSON.parse(JSON.stringify(collectEntityVitals(state, shadow))), page);
    driver.update(entity, {});
  }
  function step() {
    native.step(dt, ++state.tick);
    state.simTime += dt;
    runtime.update(dt);
    publish();
  }
  // Knock the tender off station. Its first correction is pending until the next native step.
  assert.ok(deliverPhysicalImpulseDetailed(state, tender, { x: -140, z: 0 }).accepted);
  step();
  assert.equal(entity.latchNineMotionFrame, null);
  assert.equal(presentationAllowsTargetLock(entity, page), true);
  step();
  assert.ok(paddles.some(node => Math.abs(node.quaternion.y) > 0));
  assert.ok(driver.binding.samples.some(s => s.level > 0 && s.materials.some(m => m.material.emissiveIntensity > 0)));
  assert.ok(latchNinePropulsionAwake(page));
  assert.ok(batch.update(page, dt, {}) > 0 && batch.plume.pool.activeCount > 0);
  page.tick += 4;
  assert.equal(latchNinePropulsionAwake(page), false);
  assert.equal(batch.update(page, dt, {}), 0);
  sim.bus.emit('sector:exit', { sectorId: state.world.currentSectorId });
  publish();
  assert.equal(entity.latchNineMotionFrame, null);
  assert.ok(paddles.every(node => node.quaternion.y === 0));
  assert.ok(driver.binding.samples.every(s => s.level === 0));
  assert.equal(batch.update(page, dt, {}), 0);
});
