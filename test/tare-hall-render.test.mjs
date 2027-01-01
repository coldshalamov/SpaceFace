import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { rack } from '../src/render/opening/cabinet/rack.js';
import { followDrawer } from '../src/render/opening/well/camera.js';
import { outbound } from '../src/render/opening/cabinet/out.js';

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
  console.log(JSON.stringify(peaks));
  console.log('Cabinet scenery only, peak batches', calls, 'triangles', peak);
  assert.ok(peak < 160000);
  await Promise.all([morning.dispose(), escape.dispose()]);
});

test('the escape view welds the tin, clears the leaves and holds on a backlit breach through the title', async t => {
  t.mock.method(T.TextureLoader.prototype, 'loadAsync', async () => new T.Texture());
  t.mock.method(globalThis, 'fetch', async path => new Response(await readFile(path)));
  const camera = new T.PerspectiveCamera(50, 16 / 9, 2, 780);
  const scene = new T.Scene(), root = new T.Group();
  const kit = { iron: new T.MeshStandardMaterial(), white: new T.MeshBasicMaterial(), people: new T.Texture() };
  for (const name of ['Armor', 'Hull', 'Mechanical', 'MechanicalDark', 'Beacon_Amber']) {
    const part = new T.Mesh(new T.BoxGeometry(), kit.iron);
    part.name = 'LOD2_' + name;
    root.add(part);
  }
  const site = enterTare('cabinet-out'), chase = followDrawer(camera, site);
  const view = await outbound(scene, kit, site, { root }, camera);
  const height = globalThis.innerHeight;
  globalThis.innerHeight = 720;
  t.after(() => {
    if (height === undefined) delete globalThis.innerHeight;
    else globalThis.innerHeight = height;
  });
  view(0);
  assert.equal(scene.background, null);
  let hold;
  for (let i = 0; i < 1960; i++) {
    tickTare(site, { aimWorld: { x: 0, z: -1249 }, moveX: 0, moveZ: -1 });
    chase.follow(1 / 60, site.state.simTime);
    if (i % 30) continue;
    view(site.state.simTime);
    const crew = scene.getObjectByName('linked-workers');
    if (!site.hall.outside) assert.equal(crew.count, 0);
    if (site.hall.title) {
      assert.equal(crew.count, 8);
      const lines = scene.getObjectByName('belt-lines').geometry;
      assert.equal(lines.drawRange.count, 96);
      const belt = new T.Vector3(), end = new T.Vector3(), matrix = new T.Matrix4();
      for (let j = 0; j < crew.count; j++) {
        crew.getMatrixAt(j, matrix);
        belt.set(0,-.36,-.3).applyMatrix4(matrix);
        const k = (j - Math.floor(j / 4)) * 16;
        if (j % 4) assert.ok(belt.distanceTo(end.fromBufferAttribute(lines.attributes.position, k - 1)) < .00013);
        if (j % 4 < 3) assert.ok(belt.distanceTo(end.fromBufferAttribute(lines.attributes.position, k)) < .00013);
      }
    }
    if (!site.hall.drift) continue;
    assert.ok(scene.background?.isTexture);
    hold ??= camera.matrixWorld.clone();
    assert.ok(hold.equals(camera.matrixWorld));
    const breach = new T.Vector3(0, 0, -1255).project(camera);
    assert.ok(breach.y > -1 && breach.y < -.35 && Math.abs(breach.x) < .7);
  }
  assert.ok(hold);
  await view.dispose();
  assert.equal(scene.background, null);
});
