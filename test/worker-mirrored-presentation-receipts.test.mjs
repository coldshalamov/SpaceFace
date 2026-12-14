import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { collectEntityVitals } from '../scripts/lib/simWorkerHost.mjs';
import { createReadModel, applySpawnInfos, applyEntityVitals } from '../src/sim/runtime/simReadModel.js';
import { CERES_WORKFLEET_CONTRACT as CERES } from '../src/data/ceresWorkfleet.js';
import { ceresWorkfleetHardwareSpec } from '../src/data/ceresWorkfleetHardware.js';
import { reconcileCeresWorkfleetPresentation } from '../src/systems/ceresWorkfleet.js';
import { bindMachineryPresentation, recordCeresWorkfleetAuthoredSource } from '../src/core/machineryPresentation.js';
import { markPhysicsBodyNativeFailure } from '../src/core/physicsAuthority.js';
import { presentationAllowsTargetLock } from '../src/core/presentationAdmission.js';
import { deliverPhysicalImpulseDetailed } from '../src/combat/physicalEffects.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';

// Spawn once, with only the static identity. All changing facts must arrive via the worker diff.
function mirror(worker, source) {
  const model = createReadModel(), shadow = new Map();
  const page = { entities: model.entities, playerId: worker.playerId, render: { scene: new THREE.Scene() },
    world: { currentSectorId: worker.world.currentSectorId, frameOrigin: { x: 0, z: 0 } } };
  applySpawnInfos(model, [{ entityId: source.id, type: source.type, occupantGeneration: source.occupantGeneration,
    data: source.data, x: source.pos.x, z: source.pos.z, rot: source.rot, radius: source.radius,
    ...(source.data?.orchardKind === 'frame' ? { physicsBody: source.physicsBody } : {}) }]);
  const entity = page.entities.get(source.id);
  page.entityList = [entity];
  function publish() {
    page.tick = worker.tick;
    page.simTime = worker.simTime;
    const rows = collectEntityVitals(worker, shadow);
    applyEntityVitals(model, JSON.parse(JSON.stringify(rows)), page);
  }
  publish();
  return { page, entity, publish };
}

test('Ceres contact lock needs both the effective worker proxy and the matching page asset', t => {
  const sim = createSimulation({ seed: 621, systems: [] });
  t.after(() => sim.dispose());
  sim.state.world.currentSectorId = CERES.sectorId;
  const cutter = sim.spawn({ ...ceresWorkfleetHardwareSpec('cutterHead'), pos: { x: 0, z: 0 } });
  reconcileCeresWorkfleetPresentation({ state: sim.state });
  const { page, entity, publish } = mirror(sim.state, cutter);
  function mount(asset) {
    const root = new THREE.Group();
    root.userData.authoredAssetState = 'authored';
    recordCeresWorkfleetAuthoredSource(root, asset);
    page.render.scene.add(root);
    entity.mesh = root;
    bindMachineryPresentation(entity, root, page);
  }
  mount(CERES.assets.breaker);
  assert.equal(presentationAllowsTargetLock(entity, page), false);
  mount(CERES.assets.cutterHead);
  assert.equal(presentationAllowsTargetLock(entity, page), true);
  markPhysicsBodyNativeFailure(cutter, {});
  publish();
  assert.equal(entity.machineryEffectivePublic, null);
  assert.equal(presentationAllowsTargetLock(entity, page), false);
});

test('an admitted lateral shove banks the page hull once and does not follow a replacement player', t => {
  const sim = createSimulation({ seed: 12, systems: [] });
  t.after(() => sim.dispose());
  const spec = { type: 'ship', isPlayer: true, pos: { x: 0, z: 0 }, rot: 0, radius: 5, mass: 10 };
  const ship = sim.spawn(spec);
  sim.state.playerId = ship.id;
  const { page, entity, publish } = mirror(sim.state, ship);
  assert.equal(entity.externalShoveReceipt, null);
  const hit = deliverPhysicalImpulseDetailed(sim.state, ship, { x: 0, z: 100 });
  assert.ok(hit.accepted && hit.deltaV > 0);
  assert.equal(Object.hasOwn(ship, 'externalShoveReceipt'), false);
  publish();
  const dt = 1 / 60;
  updateShipPitchPresentation(page, dt, 0);
  const kick = entity.presentation.externalShove.bv;
  updateShipPitchPresentation(page, dt, dt);
  assert.ok(entity.bank > 0 && entity.presentation.externalShove.bv < kick);
  sim.helpers.removeEntity(ship.id, { immediate: true });
  sim.spawn({ ...spec, id: ship.id });
  publish();
  assert.equal(entity.externalShoveReceipt, null);
});
