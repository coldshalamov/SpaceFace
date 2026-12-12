import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { POOL_CAPS } from '../src/core/poolCaps.js';

function makeHarness(particleQuality = 'medium') {
  const scene = new THREE.Scene();
  const bus = createBus();
  const state = {
    playerId: 1,
    entities: new Map(),
    entityList: [],
    settings: {
      video: {
        particleQuality,
        engineTrails: true,
        motionReduce: false,
        bloom: true,
        energyMaterials: true,
      },
    },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: {} });
  assert.ok(system._scene, 'vfx must attach to the provided render scene at boot');
  return { scene, bus, state, system };
}

test('settings change burst density in place without orphaning live particles or re-creating the pool', t => {
  const { system, state, scene, bus } = makeHarness();
  t.after(() => system.destroy());
  const pool = system._leanEffects;
  const { mesh, buffer } = pool.families.shard;
  const point = new THREE.Color(0xffbb44);
  system._spawnParticle(1, 2, 4, 5, 8, 1, 0.1, point, point, 0.6, 0, 0);
  pool.advance(1 / 60);
  pool.commit();
  for (const [quality, burst] of [['medium', 0.8], ['low', 0.55], ['high', 1], ['med', 0.8]]) {
    state.settings.video.particleQuality = quality;
    bus.emit('settings:changed', { section: 'video', key: 'particleQuality', value: quality });
    const info = system.inspect();
    assert.equal(info.particleBurst, burst);
    assert.equal(info.particleCap, POOL_CAPS.particles.families.shard);
    assert.equal(info.liveParticles, 1);
    assert.equal(pool.families.shard.mesh, mesh);
    assert.equal(pool.families.shard.buffer, buffer);
    assert.deepEqual(scene.children.filter(obj => obj.userData.spacefaceGpuParticleFamily === 'shard'), [mesh]);
  }
});
