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
import { createShipMicroMotionTracker, globalShipMicroMotion } from '../src/render/shipMicroMotion.js';
import { KILL_HOLD_S } from '../src/render/feel.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { render } from '../src/render/renderer.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createPresentationQueries } from '../src/render/presentationQueries.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips,
  updateHulkEmber, wreckPackagedFile } from '../src/render/visualFactory.js';
import { releaseOwnerInstances } from '../src/render/partsLibrary.js';
import { fractureTravel, resolveFracturePose } from '../src/render/vfx/wreckAftermathState.js';
import { applyFractureStripe, fractureStripeColor } from '../src/render/illustratedLivery.js';

const dt = 1 / 60;
function split(t) {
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
  assert.ok(notePendingSlam(state, victim, { tick: state.tick, closingSpeed: 40, contact: { x: 8, z: 5 } }));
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
  // Inside the kill hold the intact silhouette owns the screen; the successor
  // piece stays hidden until the hold releases (FX-HIT-WEIGHT rule).
  assert.equal(root.visible, false);
  draw(0.1);
  assert.equal(root.visible, true);
  // First revealed frame: the parent's last presented tilt plus only the
  // damped coast travel — no snap to bind pose, no extra throw.
  const travel01 = fractureTravel(0.1, false);
  const visual0 = part.data.fractureVisual;
  assert.ok(Math.abs(body.rotation.z - (hull.rotation.z + visual0.pitchVel * travel01)) < 1e-6);
  assert.ok(Math.abs(body.rotation.x - (hull.rotation.x + visual0.rollVel * travel01)) < 1e-6);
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

/** The renderer's own pass over one wreck, on a page that has its row. */
function photo(part, state) {
  const scene = new THREE.Scene(), root = new THREE.Group(), body = new THREE.Group();
  scene.add(root);
  root.add(body);
  root.userData.hull = body;
  root.userData.updateAuthoredMotion = () => {}; // animated hulls refresh even on a clean snapshot
  const world = createPresentationWorld();
  const handle = world.allocateEntity(part, 1);
  world.bindMesh(handle, root, part, part.radius);
  const fence = createDisplaySample();
  fence.publish(world, state.simTime, 1);
  const view = Object.assign(Object.create(render), {
    scene, state, _meshes: new Map([[part.id, root]]),
    _frameMembrane: { origin: { x: 0, z: 0 }, toLocal: pose => pose },
    _snapshotFence: fence, _presentationWorld: world, _presentationFrameDt: dt,
    _presentationQueryOptions: {}, _presentationQueries: createPresentationQueries(world),
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 130, halfZ: 90 }),
    _entityFrame: createRenderEntityFrame(), _entityViewDiagnostics: {},
    _hlodDiagnostics: {}, _syncShadowCasterPolicyChecked: () => null,
  });
  return { root, body, view };
}

test('Photo redraw reapplies the rolling fragment tilt after a fresh snapshot write', t => {
  const { part, sim } = split(t);
  sim.state.simTime += 0.2;
  const { root, body, view } = photo(part, sim.state);
  view.syncEntityViews(1);
  const { x, z } = body.rotation;
  assert.ok(Math.hypot(x, z) > 0.01, 'the revealed fragment is tilted');
  root.rotation.y += 1;
  view._presentationFrameDt = 0;
  view.syncEntityViews(1);
  assert.equal(root.userData.sfRowFaultedEpoch, undefined);
  assert.ok(Math.abs(root.rotation.y + part.rot) < 1e-5, 'the snapshot actually rewrote the pose');
  assert.equal(body.rotation.x, x);
  assert.equal(body.rotation.z, z);
});

test('a picture in which no time passes shows a whole wreck as the one before it did', t => {
  const { part, victim, sim } = split(t);
  const { state } = sim, killedAt = part.data.killedAt;
  const wreck = { ...part, id: 902, data: { parentType: 'ship', killedAt, aftermath: { victimId: victim.id } } };
  globalShipMicroMotion.bindEvents({ on: () => () => {}, emit() {} });
  t.after(() => { globalShipMicroMotion.unbindEvents(); globalShipMicroMotion.prune(new Set()); });
  globalShipMicroMotion.onKilled({ id: victim.id, type: 'ship', pos: wreck.pos, radius: victim.radius });
  const { root, view } = photo(wreck, state);
  const picture = (age, frameDt) => {
    state.simTime = killedAt + age;
    view._presentationFrameDt = frameDt;
    view.syncEntityViews(1);
    assert.equal(root.userData.sfRowFaultedEpoch, undefined);
    return [root.visible, root.rotation.x, root.rotation.y, root.rotation.z];
  };
  // The ship itself is still held in the picture.
  assert.equal(picture(0.03, dt)[0], false);
  assert.equal(picture(0.03, 0)[0], false, 'no wreck beside the ship');
  for (let age = KILL_HOLD_S + 0.01; age < 0.6; age += dt) picture(age, dt);
  const shown = picture(0.6, dt);
  assert.ok(shown[0] && Math.abs(shown[2] + wreck.rot) > 1, `it is spinning: ${shown}`);
  root.rotation.y = -wreck.rot;
  assert.deepEqual(picture(0.6, 0), shown, 'it does not flick round');
  assert.deepEqual(picture(0.6, 0), shown);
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
  for (const _ of deadenPackagedHulkSteps(group)) { /* consume */ }
  assert.ok(captureReadyWreck(cache, file, spec, group, { assetId: file, residency: { key: file } }, cache.generation));
  const warm = factory.build(part);
  const other = factory.build({ ...part, id: 715,
    data: { ...part.data, fractureVisual: { ...part.data.fractureVisual, stripe: '#139fb7' } } });
  const paint = root => root.userData.hull.children[0].material;
  updateHulkEmber(warm.userData.hulkEmber, Infinity);
  updateHulkEmber(other.userData.hulkEmber, Infinity);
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

test('the aftermath decision reads the carried provenance: split tilt, damped coast, reduced freeze', () => {
  const visual = { sourceId: 9, sourceGeneration: 3, stripe: '#f18c32', bank: 0.4, pitch: -0.3, rollVel: 0.8, pitchVel: -0.5 };
  const out = { bank: NaN, pitch: NaN, rx: 9, rz: 9, active: false };
  resolveFracturePose(visual, 0, false, out);
  assert.equal(out.active, true);
  assert.equal(out.rx, 0.4, 'at the split the piece wears the parent tilt');
  assert.equal(out.rz, -0.3);

  resolveFracturePose(visual, 0.5, false, out);
  const travel = fractureTravel(0.5, false);
  assert.ok(Math.abs(out.rx - (0.4 + 0.8 * travel)) < 1e-12);
  assert.ok(Math.abs(out.rz - (-0.3 - 0.5 * travel)) < 1e-12);

  // Travel eases out: the coast gains less in the second half-second than the first.
  assert.ok(fractureTravel(1, false) - fractureTravel(0.5, false) < fractureTravel(0.5, false));
  assert.equal(fractureTravel(5, true), 0, 'reduced motion never coasts');

  resolveFracturePose(visual, 5, true, out);
  assert.equal(out.rx, 0.4, 'reduced motion holds the split tilt');
  assert.equal(out.rz, -0.3);

  // A latched presented pose (exact last occupant tilt) wins over sim-carried angles.
  const latched = { bank: 1.1, pitch: 2.2, rx: 0, rz: 0, active: false };
  resolveFracturePose(visual, 0, false, latched);
  assert.equal(latched.rx, 1.1);
  assert.equal(latched.rz, 2.2);

  // No provenance, no pose: ordinary wrecks keep their own presentation.
  const cold = { bank: 1, pitch: 1, rx: 5, rz: 5, active: true };
  resolveFracturePose(null, 1, false, cold);
  assert.equal(cold.active, false);
  assert.equal(cold.rx, 0);
  resolveFracturePose({ bank: 1, pitch: 1, rollVel: 3, pitchVel: 3 }, 1, false, cold);
  assert.equal(cold.active, false, 'a source-less visual never poses a piece');
});

test('both halves of a split carry the parent paint; non-fracture wrecks keep their own', () => {
  const mat = (name) => new THREE.MeshStandardMaterial({ name, color: new THREE.Color('#8a8a8a') });
  const plateFor = (piece, stripe) => {
    const torn = mat('Material_Armor_torn');
    const entity = { data: { fracturePiece: piece, fractureVisual: { sourceId: 9, stripe, team: 1 } } };
    applyFractureStripe([torn], entity);
    return torn;
  };
  const seam = plateFor('seam', '#f18c32');
  assert.equal(seam.userData.fractureStripe, '#f18c32', 'the light seam piece flashes the parent paint');
  const remainder = plateFor('remainder', '#f18c32');
  assert.equal(remainder.userData.fractureStripe, '#f18c32');

  const plain = mat('Material_Armor_torn');
  applyFractureStripe([plain], { data: {} });
  assert.equal(plain.userData.fractureStripe, undefined, 'an ordinary wreck is never repainted');

  const orphan = mat('Material_Armor_torn');
  applyFractureStripe([orphan], { data: { fracturePiece: 'seam', fractureVisual: { stripe: '#f18c32' } } });
  assert.equal(orphan.userData.fractureStripe, undefined, 'no source provenance, no paint');

  assert.equal(fractureStripeColor({ data: { fractureVisual: { sourceId: 9, stripe: '#139fb7', team: 1 } } }), '#139fb7');
  assert.equal(fractureStripeColor({ data: {} }), null);
});
