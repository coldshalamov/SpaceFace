import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { QuarksVfxSystem } from '../src/render/vfx/quarksSystem.js';
import { createSpindleGeometry } from '../src/render/weapons/projectileGeometries.js';
import { EnergyBoltPool } from '../src/render/weapons/energyBoltPool.js';
import { createDynamicBufferCoordinator, disposeDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

test('origin shifts skip published-empty particle batches but preserve pending and live work', () => {
  const q = new QuarksVfxSystem({ scene: new THREE.Scene() });
  try {
    // First rebase publishes initially uninitialized empty batch counts.
    q.reproject(1, 1);
    let nativeCalls = 0, flowCalls = 0;
    for (const batch of q.renderer.batches) {
      const update = batch.update;
      batch.update = function (...args) { nativeCalls++; return update.apply(this, args); };
    }
    const flowUpdate = q.flow.batch.update;
    q.flow.batch.update = function (...args) { flowCalls++; return flowUpdate.apply(this, args); };
    q.reproject(3, -2);
    assert.equal(nativeCalls, 0); assert.equal(flowCalls, 0);
    q.spawnImpact(4, 1, 6, 1, 0, 0);
    const nativeParticle = q.impactSpall.particles[0], beforeX = nativeParticle.position.x;
    q.reproject(3, -2);
    assert.equal(nativeParticle.position.x, beforeX + 3);
    assert.ok(nativeCalls > 0, 'newly spawned, not-yet-published particles are uploaded');
    q.reset(); nativeCalls = flowCalls = 0;
    assert.ok(q.flow.emit({ kind: 'heat', x: 10, z: 20, count: 1, life: 1, deferUpload: true }) > 0);
    assert.equal(q.flow.batch.geometry.instanceCount, 0, 'flow particles can be live before publication');
    const particle = q.flow.system.particles[0], flowX = particle.position.x;
    q.reproject(3, -2);
    assert.equal(nativeCalls, 0); assert.equal(flowCalls, 1);
    assert.equal(particle.position.x, flowX + 3);
    q.reset(); nativeCalls = flowCalls = 0;
    q.renderer.batches[0].geometry.instanceCount = 1;
    q.reproject(3, -2);
    assert.equal(nativeCalls, 1, 'stale published instances are cleared even when no particles remain');
    assert.equal(q.renderer.batches[0].geometry.instanceCount, 0);
    q.reset(); nativeCalls = 0; q.spawnImpact(7, 1, 9, 1, 0, 0);
    const reused = q.impactSpall.particles[0], reusedX = reused.position.x;
    q.reproject(-4, 2);
    assert.equal(reused.position.x, reusedX - 4); assert.ok(nativeCalls > 0, 'reused pool republishes');
  } finally { q.dispose(); }
});

test('createSpindleGeometry produces 3D multi-planar vertices and indices', () => {
  const geo = createSpindleGeometry(3);
  const positions = geo.attributes.position;
  assert.equal(geo.type, 'BufferGeometry');
  assert.equal(geo.attributes.uv.count, positions.count);
  assert.ok(geo.index.count / 3 <= 1024, 'shared legacy plus curved-volume topology stays within its immutable volley geometry budget');
  assert.equal(geo.attributes.aBoltTopology.count, positions.count);
  assert.equal(Array.from(geo.attributes.aBoltTopology.array).filter((v,i)=>i%2===0&&v===0).length,135,
    'starter and ballistic families retain all original folded-fin vertices');
  assert.ok(positions.array.every(Number.isFinite));
  assert.ok(geo.index.array.every((index) => index < positions.count));
  geo.computeBoundingBox();
  assert.equal(geo.boundingBox.min.x, -0.5);
  assert.equal(geo.boundingBox.max.x, 0.5);
  assert.ok(geo.boundingBox.max.y - geo.boundingBox.min.y > 0.5);
  assert.ok(geo.boundingBox.max.z - geo.boundingBox.min.z > 0.5, 'cross-section occupies both transverse axes');
  geo.dispose();
});

test('EnergyBoltPool integrates 3D spindle geometry and non-billboard shader', () => {
  const pool = new EnergyBoltPool(null, { capacity: 4 });
  assert.ok(pool.geometry.attributes.position.count > 12, 'folds have actual cross-section geometry');
  assert.ok(pool.material.vertexShader.includes('r1 * shaped.y + r2 * shaped.z'));
  assert.ok(!pool.material.vertexShader.includes('cross(axis, toCam)'), 'billboard cross-product must be removed');
  pool.dispose();
});

test('EnergyBoltPool loss retirement releases JS owners without dispatching GPU disposal', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = new EnergyBoltPool(scene, { capacity: 2 });
  const owner = pool.dynamicBufferOwner;
  const resources = [pool.geometry, pool.material, pool.mesh];
  let disposeEvents = 0;
  for (const resource of resources) resource.addEventListener('dispose', () => { disposeEvents++; });

  pool.dispose({ disposeGpu: false });

  assert.equal(owner.disposed, true, 'dynamic-buffer callbacks are unregistered');
  assert.equal(pool.dynamicBufferOwner, null);
  assert.equal(pool.mesh.parent, null, 'the old pool is detached from its scene');
  assert.equal(disposeEvents, 0, 'lost-context retirement does not dispatch Three GPU dispose events');
  disposeDynamicBufferCoordinator(coordinator);
});

test('QuarksVfxSystem attaches to scene, spawns 3D particle bursts, and disposes cleanly', () => {
  const scene = new THREE.Scene();
  const quarks = new QuarksVfxSystem({ scene });

  assert.ok(quarks.renderer.parent === scene, 'renderer should be attached to scene');
  assert.ok(quarks.root.parent === scene, 'emitters root should be attached to scene');

  // 1. Spawn impact spall (hull hit)
  quarks.spawnImpact(5, 0, 10, 0, 0, 1, false, 2);
  quarks.update(0.016);
  assert.ok(quarks.impactSpall.particleNum > 0, 'impact spall particles should be live');

  // 2. Spawn shield shards (shield hit & break)
  quarks.spawnImpact(5, 0, 10, 0, 0, 1, true, 0);
  quarks.spawnShieldBreak(0, 0, 0, 24);
  quarks.update(0.016);
  assert.ok(quarks.shieldShards.particleNum > 0, 'shield shard particles should be live');

  // 3. Spawn muzzle sparks & casing ejection
  quarks.spawnMuzzle(0, 0, 0, 1, 0, 0, 2, true);
  quarks.update(0.016);
  assert.ok(quarks.muzzleSparks.particleNum > 0, 'muzzle sparks should be live');
  assert.ok(quarks.casingEjection.particleNum > 0, 'casing ejection particles should be live');

  // 4. Spawn backwards thruster cryogenic venting
  quarks.spawnRetroVenting(0, 0, 0, 0, 0, -1, 0.8);
  quarks.update(0.016);
  assert.ok(quarks.retroVenting.particleNum > 0, 'retro venting particles should be live');

  // 5. Spawn mining asteroid ejecta
  quarks.spawnMiningEjecta(10, 0, 10, 0, 1, 0, 8);
  quarks.update(0.016);
  assert.ok(quarks.miningEjecta.particleNum > 0, 'mining ejecta particles should be live');

  // 6. Spawn collision rock spall
  quarks.spawnCollisionSpall(2, 0, 4, 1, 0, 0, 12);
  quarks.update(0.016);
  assert.ok(quarks.collisionSpall.particleNum > 0, 'collision spall particles should be live');

  // 7. Spawn low-hull damage venting
  quarks.spawnDamageVenting(0, 0, 0, 0, 0, -1, 4);
  quarks.update(0.016);
  assert.ok(quarks.damageVenting.particleNum > 0, 'damage venting particles should be live');

  // 8. Spawn explosion shrapnel
  quarks.spawnExplosion(0, 0, 0, 20);
  quarks.update(0.016);
  assert.ok(quarks.shrapnel.particleNum > 0, 'shrapnel particles should be live');

  quarks.reset();
  assert.equal(quarks.impactSpall.particleNum, 0);
  assert.equal(quarks.shieldShards.particleNum, 0);
  assert.equal(quarks.muzzleSparks.particleNum, 0);
  assert.equal(quarks.casingEjection.particleNum, 0);
  assert.equal(quarks.retroVenting.particleNum, 0);
  assert.equal(quarks.miningEjecta.particleNum, 0);
  assert.equal(quarks.collisionSpall.particleNum, 0);
  assert.equal(quarks.damageVenting.particleNum, 0);
  assert.equal(quarks.shrapnel.particleNum, 0);

  quarks.dispose();
  assert.equal(quarks.scene, null);
});

test('QuarksVfxSystem families carry designed material languages, not flat primitives', () => {
  const scene = new THREE.Scene();
  const quarks = new QuarksVfxSystem({ scene });

  // Cold solid matter is scene-lit (M1), never self-glowing additive.
  assert.equal(quarks.collisionSpall.material.type, 'MeshStandardMaterial', 'rock spall must be lit solid matter');
  assert.equal(quarks.casingEjection.material.type, 'MeshStandardMaterial', 'casings must be lit solid matter');
  assert.equal(quarks.miningEjecta.material.type, 'MeshStandardMaterial', 'mineral chips must retain solid matter');
  assert.equal(quarks.shrapnel.material.type, 'MeshStandardMaterial', 'hull fragments must retain solid matter');

  // Energy families keep HDR headroom: the generated batch material must not tone-map the
  // gradient stops back below 1.0 before bloom sees them (B8).
  const energySystems = [
    quarks.impactSpall, quarks.shieldShards, quarks.muzzleSparks,
    quarks.retroVenting, quarks.damageVenting,
  ];
  for (const sys of energySystems) {
    const batchIndex = quarks.renderer.systemToBatchIndex.get(sys);
    const batch = quarks.renderer.batches[batchIndex];
    assert.equal(batch.material.toneMapped, false, 'energy batch must pass HDR through to bloom');
  }

  // Every family has a temporal envelope (ColorOverLife at minimum) so no burst is a uniform
  // shell fading on opacity alone (B10/B17/B18).
  for (const sys of [...energySystems, quarks.collisionSpall, quarks.casingEjection, quarks.miningEjecta, quarks.shrapnel]) {
    assert.ok(sys.behaviors.some((b) => b.type === 'ColorOverLife'), 'family needs a temperature track');
  }

  // Debris-class families tumble; flat-faceted geometry carries the cut-material read.
  for (const sys of [quarks.shieldShards, quarks.miningEjecta, quarks.collisionSpall, quarks.shrapnel, quarks.casingEjection]) {
    assert.ok(sys.behaviors.some((b) => b.type === 'Rotation3DOverLife'), 'debris must tumble');
  }

  quarks.dispose();
});

test('Quarks batches receive authored 3D geometry instead of the library default quad', () => {
  const quarks = new QuarksVfxSystem({ scene: new THREE.Scene() });
  // The old nested emission option was ignored, silently emitting ten particles per second
  // from every idle family. Construction alone must never create an effect at world origin.
  for (let frame = 0; frame < 12; frame++) quarks.update(0.05);
  for (const name of ['impactSpall', 'shieldShards', 'muzzleSparks', 'casingEjection',
    'retroVenting', 'miningEjecta', 'collisionSpall', 'damageVenting', 'shrapnel']) {
    const sys = quarks[name];
    assert.equal(sys.particleNum, 0, `${name} must stay empty without a causal burst`);
    const batch = quarks.renderer.batches[quarks.renderer.systemToBatchIndex.get(sys)];
    assert.equal(batch.geometry.getAttribute('position'), sys.instancingGeometry.getAttribute('position'));
    sys.instancingGeometry.computeBoundingBox();
    const extent = sys.instancingGeometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(extent.x > 0 && extent.y > 0 && extent.z > 0, `${name} must occupy all three axes`);
    assert.ok(sys.instancingGeometry.getAttribute('position').count > 4, `${name} cannot silently render a quad`);
  }
  quarks.dispose();
});

test('mineral, collision and hull fragments remain opaque lit matter through their lifetime', () => {
  const quarks = new QuarksVfxSystem({ scene: new THREE.Scene() });
  quarks.spawnMiningEjecta(0, 0, 0, 0, 1, 0, 8);
  quarks.spawnCollisionSpall(0, 0, 0, 1, 0, 0, 8);
  quarks.spawnExplosion(0, 0, 0, 8);
  for (const sys of [quarks.miningEjecta, quarks.collisionSpall, quarks.shrapnel]) {
    const batch = quarks.renderer.batches[quarks.renderer.systemToBatchIndex.get(sys)];
    assert.equal(batch.material.type, 'MeshStandardMaterial');
    assert.equal(batch.material.transparent, false);
    assert.equal(batch.material.depthWrite, true);
    assert.equal(batch.material.blending, THREE.NormalBlending);
    assert.equal(batch.material.toneMapped, true);
  }
  for (let frame = 0; frame < 24; frame++) {
    quarks.update(0.05);
    for (const sys of [quarks.miningEjecta, quarks.collisionSpall, quarks.shrapnel]) {
      for (let i = 0; i < sys.particleNum; i++) {
        assert.equal(sys.particles[i].color.w, 1, 'solid retirement must not expose see-through fragments');
        assert.ok(Number.isFinite(sys.particles[i].size.x));
      }
    }
  }
  // The shattered-rock aftermath is the point now: collision spall blocks deliberately tumble
  // past the flash (1.1-2.3 s) so the broken body reads as matter that went somewhere. Opaque
  // lit matter still holds for every one of those frames, and everything retires by 2.5 s.
  for (let frame = 24; frame < 50; frame++) {
    quarks.update(0.05);
    for (const sys of [quarks.miningEjecta, quarks.collisionSpall, quarks.shrapnel]) {
      for (let i = 0; i < sys.particleNum; i++) {
        assert.equal(sys.particles[i].color.w, 1, 'solid retirement must not expose see-through fragments');
        assert.ok(Number.isFinite(sys.particles[i].size.x));
      }
    }
  }
  assert.equal(quarks.miningEjecta.particleNum + quarks.collisionSpall.particleNum + quarks.shrapnel.particleNum, 0,
    'every solid fragment retires by 2.5 s — matter lingers as aftermath, never as litter');
  quarks.dispose();
});

test('shield stress fragments have an open centre instead of a filled glowing plate', () => {
  const quarks = new QuarksVfxSystem();
  const positions = quarks.shieldShards.instancingGeometry.getAttribute('position');
  for (let i = 0; i < positions.count; i += 3) {
    const x = (positions.getX(i) + positions.getX(i + 1) + positions.getX(i + 2)) / 3;
    const z = (positions.getZ(i) + positions.getZ(i + 1) + positions.getZ(i + 2)) / 3;
    assert.ok(Math.hypot(x, z) > 0.16, 'lattice triangles must leave the centre empty');
  }
  quarks.dispose();
});
