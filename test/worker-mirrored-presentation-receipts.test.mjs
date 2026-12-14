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
import { physics } from '../src/core/physics.js';
import { createOrchardMotorState } from '../src/core/anvilOrchardNative.js';
import { ANVIL_ORCHARD, createOrchardRecord } from '../src/data/anvilOrchard.js';
import { ORCHARD_GEOMETRY as G, orchardFrameBodySpec } from '../src/data/anvilOrchardBody.js';
import { ORCHARD_FRAME_FILE } from '../src/data/anvilOrchardIdentity.js';
import { createOrchardVisualDriver, recordOrchardAuthoredSource } from '../src/render/anvilOrchardVisuals.js';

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

test('Orchard arms and work guides follow the native frame and withdraw on a stale or lost pose', async t => {
  const sim = createSimulation({ seed: 11, systems: [physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = ANVIL_ORCHARD.sectorId;
  state.playerId = sim.spawn({ type: 'ship', pos: { x: 13400, z: 8300 }, hull: 100, radius: 6 }).id;
  const frame = sim.spawn({ type: 'wreck', pos: { x: 13200, z: 8300 }, rot: .713,
    radius: G.radius, mass: 1e6, hull: 300, hullMax: 300, physicsBody: orchardFrameBodySpec(),
    data: { orchardId: ANVIL_ORCHARD.id, orchardKind: 'frame', worldRecordId: G.worldRecordId,
      placeId: 'place_anvil_storm_orchard', authoredAssetId: G.assetId, authoredPayloadAssetId: G.assetId,
      masslineTetherable: false, orchardCollars: createOrchardMotorState() } });
  const facade = sim.registry.get('physics');
  assert.equal(await facade.prepareBackend(state), true);
  const owner = facade._sg02;
  t.after(() => owner.dispose());
  const { page, entity, publish } = mirror(state, frame);
  page.mode = state.mode;
  page.player = { targetId: frame.id };
  page.sites = { anvilOrchard: createOrchardRecord(0) };
  const root = entity.mesh = new THREE.Group();
  page.render.scene.add(root);
  assert.ok(recordOrchardAuthoredSource(root, entity, {
    assetId: G.assetId, url: `assets/ships/release/parts/${ORCHARD_FRAME_FILE}`,
    metadata: { authoringSourceSha256: G.sourceSha },
    motionBank: { bank: { sourceAssetId: G.assetId, sourceGlbSha256: G.sourceGlbSha256 } },
  }));
  const arms = G.rigs.map(rig => {
    const node = new THREE.Group();
    node.name = rig.node;
    node.position.fromArray(rig.pivotGltf);
    root.add(node);
    return node;
  });
  const driver = createOrchardVisualDriver(root, entity);
  t.after(() => driver.dispose());
  const draw = () => driver.update(entity, page.tick / 60, {}, page);
  draw();
  assert.ok(arms.every(node => node.visible));
  const guides = root.getObjectByName('OrchardWorkGuides');
  assert.ok(guides.visible);
  assert.ok(owner.requestOrchardMotion(frame, 0, 30, state.tick));
  owner.step(1 / 60, ++state.tick);
  owner.publishCompletedOrchardContacts(owner.completedOrchardTail(), () => owner.drainContactImpacts());
  publish();
  draw();
  assert.ok(arms.every(node => node.visible));
  assert.ok(Math.abs(arms[G.rigs.findIndex(rig => rig.socket === 0)].quaternion.y) > 0);
  page.tick += 4;
  draw();
  assert.ok(arms.every(node => !node.visible) && !guides.visible);
  owner.syncFromEntities([]);
  publish();
  assert.equal(entity.orchardFramePosePublic, null);
  draw();
  assert.ok(arms.every(node => !node.visible) && !guides.visible);
});
