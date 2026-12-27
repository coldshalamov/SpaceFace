import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { foundryDoorStroke } from '../src/render/arenaSets/foundryDoorMotion.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE } from '../src/data/foundryHall.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { HALL_GRID, HALL_STEPS } from '../src/render/post/hallShafts.js';

test('a real opening gate and GPU impact feed the existing quarter-scale flight tap on every tier', t => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(48, 16 / 9, 1, 5000);
  camera.position.set(0, 200, 220);
  camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const pool = createGpuParticlePool(scene, { puffCapacity: 0, shardCapacity: 4, streakCapacity: 4 });
  const set = createFoundrySet(scene);
  t.after(() => { set.dispose(); pool.dispose(); });
  const at = { x: 0, z: 0 };
  set.anchorHall(at);
  const arrival = { id: 9001, type: 'ship', alive: true, radius: 60,
    pos: { x: FOUNDRY_GATEHOUSE.x, z: FOUNDRY_GATEHOUSE.z }, data: { runCohort: 'survival' } };
  const frame = dt => { set.installBanks([arrival], 1); set.frame(dt, null, { camera }); };
  frame(1.05); frame(.6);
  assert.ok(set.gateOpen > 0);
  assert.ok(pool.spawnSpark(FOUNDRY_GATE_FACE_X + 20, 0, FOUNDRY_GATEHOUSE.z, 0, 0, 0, 42) >= 0);
  frame(1 / 60);
  let target, graph;
  const taps = [];
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: true }, autoClear: true,
    getRenderTarget: () => target, setRenderTarget(value) { target = value; }, clear() {}, render() {},
    renderQuadPass(quad) {
      const mat = quad.children[0].material;
      if (mat !== graph.bloomDownsampleMaterial) return;
      const u = mat.uniforms;
      if (u.uHallGain.value) {
        assert.equal(u.tHallDepth.value, graph.depthTexture);
        assert.equal(u.uHallSource.value.x, foundryDoorStroke(set.gateOpen, true),
          'the light follows the exposed opening through each mechanical pause');
        assert.equal(u.uHallGate.value.x, FOUNDRY_GATE_FACE_X);
        const dust = u.uHallDust.value;
        assert.equal(dust, pool.hallShafts.dust);
        assert.equal(dust.byteLength, HALL_GRID * HALL_GRID);
        assert.equal(dust[8 * 4 + 1] & 255, Math.round(255 * .035 * Math.exp(-3.8 / 60)));
        assert.equal(u.uHallSource.value.w, 2);
        assert.equal(u.uHallDust.needsUpdate, true);
        assert.ok(mat.fragmentShader.includes('i < ' + HALL_STEPS + ';'));
        taps.push([target.width, target.height]);
      } else {
        assert.equal(u.uHallDust.needsUpdate, false, 'other pyramid levels never upload dust');
      }
    },
  };
  for (const qualityPreset of ['low', 'medium', 'high', 'igpu60', 'phone', 'integrated']) {
    graph = new SpaceRenderGraph(renderer, { qualityPreset, ao: false, bloom: true,
      compactBloom: qualityPreset === 'low', bloomLevels: 2 });
    graph.setSize(1280, 720);
    taps.length = 0;
    graph.render(scene, camera);
    assert.deepEqual(taps, [[320, 180]], qualityPreset);
    taps.length = 0;
    graph.render(new THREE.Scene(), camera);
    assert.equal(graph.bloomDownsampleMaterial.uniforms.uHallDust.needsUpdate, false);
    assert.equal(taps.length, 0, 'no leaked shaft when the same graph draws Adventure');
    graph.dispose();
  }
  frame(2);
  assert.equal(pool.hallShafts.dust.some(n => n > 0), false);
  set.dispose();
  assert.equal(pool.hallShafts, null);
});
