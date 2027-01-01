import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { rack } from '../src/render/opening/cabinet/rack.js';
import { followDrawer } from '../src/render/opening/well/camera.js';

test('the Cabinet draws finite instances from the real castings before and after a collapse', async t => {
  t.mock.method(T.TextureLoader.prototype, 'loadAsync', async () => new T.Texture());
  t.mock.method(globalThis, 'fetch', async path => new Response(await readFile(path)));
  const camera = new T.PerspectiveCamera(50, 16 / 9, 2, 780);
  const kit = { iron: new T.MeshStandardMaterial() };
  const site = enterTare('cabinet-out'), chase = followDrawer(camera, site);
  const morning = await rack(new T.Scene(), kit, new T.Texture(), camera);
  const escape = await rack(new T.Scene(), kit, new T.Texture(), camera, site);
  const levels = Array(6).fill(1);
  const peaks = {};
  let peak = 0, calls = 0;
  function draw(room) {
    room.step(site.state.simTime, levels, 720, .04);
    let count = 0, tris = 0;
    room.root.traverseVisible(m => {
      if (!m.isMesh) return;
      const n = m.isInstancedMesh ? m.count : 1;
      if (!n) return;
      count++;
      const triangles = n * (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
      tris += triangles;
      if (room === escape) peaks[m.name || m.geometry.type] = Math.max(triangles, peaks[m.name || m.geometry.type] || 0);
      if (m.isInstancedMesh) {
        assert.ok(m.instanceMatrix.array.subarray(0, n * 16).every(Number.isFinite));
      }
    });
    if (room === escape) peak = Math.max(peak, tris);
    calls = Math.max(calls, count);
    assert.ok(tris > 10000 && tris < 1600000);
    assert.ok(count < 200);
  }
  camera.position.set(100, 1, -1125);
  camera.lookAt(120, 0, -1125);
  camera.updateMatrixWorld();
  draw(morning);
  const input = { aimWorld: { x: 0, z: -1249 }, moveX: 0, moveZ: -1 };
  for (let i = 0; i < 2100 && !site.hall.title; i++) {
    tickTare(site, input);
    if (i % 19) continue;
    chase.follow(1 / 60, site.state.simTime);
    draw(escape);
  }
  assert.ok(peak < 160000);
  console.log(JSON.stringify(peaks));
  console.log('Cabinet scenery only, peak batches', calls, 'triangles', peak);
  await Promise.all([morning.dispose(), escape.dispose()]);
});
