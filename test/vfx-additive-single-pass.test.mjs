import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';

const scene = new THREE.Scene();
const system = Object.create(vfx);
system._scene = scene;
system._initMiningBeam();
system._initTetherCable();
system._initArcPreview();
system._initSeamMarkers();

const surfaces = [
  system._miningBeam.mesh,
  system._miningBeam.glow,
  system._arcPreview.mesh,
  system._seamMarkers.mesh,
];

for (const surface of surfaces) {
  const material = surface.material;
  assert.equal(material.transparent, true, `${surface.name || surface.type} stays transparent`);
  assert.equal(material.side, THREE.DoubleSide, `${surface.name || surface.type} keeps both faces visible`);
  assert.equal(material.depthWrite, false, `${surface.name || surface.type} keeps alpha depth behavior`);
  assert.equal(material.blending, THREE.AdditiveBlending, `${surface.name || surface.type} keeps additive light blending`);
  assert.equal(material.forceSinglePass, true, `${surface.name || surface.type} avoids the redundant back/front submission`);
}

assert.equal(system._miningBeam.mesh.material.opacity, 0.7, 'mining beam authored intensity is unchanged');
const rope = system._tetherCable.mesh.material;
assert.ok(rope.transparent && rope.forceSinglePass && !rope.depthWrite && rope.premultipliedAlpha,
  'the Rope lights and covers in one pass, so its dark rim holds over bright plate');
assert.equal(system._arcPreview.mesh.material.opacity, 0.22, 'arc preview authored intensity is unchanged');
assert.equal(system._seamMarkers.mesh.material.opacity, 0.9, 'seam marker authored intensity is unchanged');

console.log('vfx-additive-single-pass: PASS');

// Track E lean effects: the GPU-aged additive families (shard sparks, trail streaks) keep the
// same single-pass additive contract as the legacy pools they replace.
const { createGpuParticlePool } = await import('../src/render/vfx/gpuParticlePool.js');
const leanPool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 4, streakCapacity: 4 });
for (const id of ['shard', 'streak']) {
  const material = leanPool.families[id].material;
  assert.equal(material.transparent, true, `lean ${id} stays transparent`);
  assert.equal(material.side, THREE.DoubleSide, `lean ${id} keeps both faces visible`);
  assert.equal(material.depthWrite, false, `lean ${id} keeps alpha depth behavior`);
  assert.equal(material.blending, THREE.AdditiveBlending, `lean ${id} keeps additive light blending`);
  assert.equal(material.forceSinglePass, true, `lean ${id} avoids the redundant back/front submission`);
}
console.log('vfx-additive-single-pass (lean families): PASS');
