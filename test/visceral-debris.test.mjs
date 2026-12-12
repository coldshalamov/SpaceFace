import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { aftermathWrecks, aftermathForSector } from '../src/systems/aftermathWrecks.js';
import { mining } from '../src/systems/mining.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { notePendingSlam } from '../src/systems/hullFracture.js';
import { publishHitstunImpulse } from '../src/combat/impulseKernel.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips,
  settleColdHulk, wreckPackagedFile } from '../src/render/visualFactory.js';
import { releaseOwnerInstances } from '../src/render/partsLibrary.js';
import { applyFeatureConfigToMaps, snapshotFeatureMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';

const dt = 1 / 60;
function split(t) {
  const previous = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(previous));
  const sim = createSimulation({ seed: 515, systems: [combat, tumbleStates, aftermathWrecks, mining] });
  const { bus, state, registry } = sim;
  const tracker = createShipMicroMotionTracker();
  tracker.bindEvents(bus);
  t.after(() => { tracker.unbindEvents(); sim.dispose(); });
  state.mode = 'flight';
  state.world = { ...state.world, currentSectorId: 'sector_ceres_belt' };
  state.playerId = sim.spawn({ type: 'ship', team: 0, radius: 11, mass: 40,
    pos: { x: -95, z: 0 }, hull: 140, hullMax: 140, data: { defId: 'ship_kestrel' } }).id;
  const victim = sim.spawn({ type: 'ship', team: 1, mass: 45, radius: 14, pos: { x: 0, z: 0 },
    vel: { x: -8, z: 2 }, rot: 0.2, angVel: -0.35, hull: 40, hullMax: 40,
    data: { defId: 'ship_wasp', combatProfileId: 'combat_profile_standard_ship',
      swarmCharacter: { hue: 0xf18c32 } } });
  const fighters = registry.get('combat');
  fighters.kernel.prePhysics(dt);
  publishHitstunImpulse(bus, { source: 'weapon', victimId: victim.id, attackerId: state.playerId,
    attackerMass: 33, victimMass: victim.mass, deltaV: 82, dirX: 1, dirZ: 0, leverArm: 0.88 });
  for (let i = 0; i < 24; i++) {
    state.simTime = ++state.tick * dt;
    fighters.kernel.prePhysics(dt);
    registry.get('tumbleStates').update(dt, state);
  }
  updateShipPitchPresentation(state, dt, state.simTime);
  const parent = new THREE.Group(), hull = new THREE.Group();
  parent.userData.hull = hull;
  parent.add(hull);
  hull.rotation.set(victim.bank, 0, victim.pitch);
  tracker.updateCraftMicroMotion(victim, parent, state.simTime, dt);
  assert.ok(Math.abs(hull.rotation.z) > 0.3);
  assert.ok(notePendingSlam(victim, { tick: state.tick, closingSpeed: 40, contact: { x: 8, z: 5 } }));
  fighters.kill(victim, state.playerId);
  bus.flush();
  sim.helpers.drainEntitySpawnJobs?.();
  const part = state.entityList.find(e => e.alive && e.data?.fracturePiece === 'remainder');
  assert.equal(part?.data.fractureVisual.sourceId, victim.id);
  assert.equal(part.data.fractureVisual.sourceGeneration, victim.occupantGeneration);
  assert.equal(part.angVel, victim.angVel);
  return { part, victim, tracker, sim, hull };
}

test('a spinning Wasp splits at the last presented angle, then coasts without rewriting solved yaw', t => {
  const { part, tracker, sim, hull } = split(t);
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  root.userData.hull = body;
  root.rotation.y = -part.rot;
  const scenery = createInfrastructureMotionTracker();
  const now = sim.state.simTime;
  function draw(age, reducedMotion = false) {
    tracker.updateDeathSpiral(part, root, now + age, dt, { reducedMotion });
    scenery.updateWreckMotion(part, root, now + age, dt, { reducedMotion });
  }
  draw(0);
  assert.equal(body.rotation.z, hull.rotation.z);
  assert.equal(body.rotation.x, hull.rotation.x);
  draw(0.1);
  const visual = part.data.fractureVisual;
  assert.ok((body.rotation.z - hull.rotation.z) * visual.pitchVel > 0);
  assert.ok((body.rotation.x - hull.rotation.x) * visual.rollVel > 0);
  assert.equal(root.rotation.y, -part.rot);
  assert.equal(root.scale.x, 1);
  draw(0.2, true);
  assert.equal(body.rotation.z, hull.rotation.z);
  const native = root.quaternion.clone();
  root.userData.freeAttitude = true;
  draw(0.3);
  assert.ok(root.quaternion.equals(native));

  const system = sim.registry.get('aftermathWrecks');
  const saved = JSON.parse(JSON.stringify(system.serialize()));
  system.deserialize(saved);
  const restored = aftermathForSector(sim.state, sim.state.world.currentSectorId).find(m => m.fracturePiece);
  assert.equal(restored.fractureVisual.stripe, '#f18c32');
  assert.equal(restored.fractureVisual.pitchVel, visual.pitchVel);
});

test('the resident torn rim keeps the parent paint after cooling without staining the reserve', async t => {
  const { part, victim } = split(t);
  const cache = createReadyPackagedBodyCache({ residency: { retain() { return true; }, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const file = wreckPackagedFile(part);
  const spec = hulkExemplarSpecsForShips([victim]).find(e => wreckPackagedFile(e) === file);
  const skin = new THREE.MeshStandardMaterial(), group = new THREE.Group();
  skin.name = 'Material_Armor_torn';
  const geometry = new THREE.BoxGeometry(2, 1, 1);
  group.add(new THREE.Mesh(geometry, skin));
  for (const _ of deadenPackagedHulkSteps(group, { residualLife: true })) { /* consume */ }
  assert.ok(captureReadyWreck(cache, file, spec, group, { assetId: file, residency: { key: file } }, cache.generation));
  const warm = factory.build(part);
  const other = factory.build({ ...part, id: 715,
    data: { ...part.data, fractureVisual: { ...part.data.fractureVisual, stripe: '#139fb7' } } });
  const paint = root => root.userData.hull.children[0].material;
  settleColdHulk(warm);
  settleColdHulk(other);
  assert.equal(paint(warm).userData.fractureStripe, '#f18c32');
  assert.equal(paint(warm).emissiveIntensity, 0);
  assert.notEqual(paint(warm).color.getHex(), paint(other).color.getHex());
  assert.equal(group.children[0].material.userData.fractureStripe, undefined);
  await releaseOwnerInstances(warm);
  await releaseOwnerInstances(other);
  cache.clear();
  geometry.dispose();
  skin.dispose();
});
