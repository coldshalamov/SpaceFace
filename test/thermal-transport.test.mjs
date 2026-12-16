import test from 'node:test';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { preparePictureVfxTextures } from '../src/render/vfx.js';
import { createInstancedSpriteBuckets } from '../src/render/combat/instancedSpritePool.js';

test('the combat loader supplies a single linear motion field for fire and smoke', async () => {
  const pack = await preparePictureVfxTextures({loadTexture: async path => {
    if (path.endsWith('thermal_motion.png')) {
      const file = await readFile(new URL('../' + path, import.meta.url));
      assert.equal(file.readUInt32BE(16),512);
      assert.equal(file.readUInt32BE(20),512);
    }
    return new THREE.Texture();
  }});
  const flow = pack.flipbookTextures.motion;
  assert.equal(flow.colorSpace,THREE.NoColorSpace);
  const { flip } = createInstancedSpriteBuckets(new THREE.Scene(),4,undefined,undefined,undefined,undefined,pack.flipbookTextures);
  for (const [name, channel] of [['fire',1],['smoke',2]]) {
    const material = flip[name].mesh.material;
    assert.equal(material.uniforms.uFlow.value,flow);
    assert.equal(material.uniforms.uFlowChannel.value,channel);
    assert.ok(material.forceSinglePass);
  }
  assert.equal(flip.fire.mesh.material.blendDst,THREE.OneMinusSrcAlphaFactor);
  assert.equal(flip.spark.mesh.material.uniforms.uFlowChannel.value,0);
  assert.equal(flip.spark.mesh.material.uniforms.uAdditive.value,1);
  assert.equal(flip.fire.mesh.material.uniforms.uAdditive.value,2);
  const pool = createGpuParticlePool(new THREE.Scene(), {
    puffCapacity: 4, smokeSheet: pack.flipbookTextures.smoke, smokeFlow: flow,
  });
  assert.equal(pool.families.puff.material.uniforms.uFlow.value, flow);
  assert.equal(pool.families.puff.material.uniforms.uFlowChannel.value, 2);
  pool.dispose();
  let disposed = 0;
  flow.addEventListener('dispose',()=>disposed++);
  pack.dispose();
  assert.equal(disposed,1);
});
