import assert from 'node:assert/strict';
import test from 'node:test';
import { FrontSide, Raycaster, Vector3 } from 'three';
import { buildConcordPatrol } from '../src/render/ships/concordPatrol.js';
import { buildDriftBarge } from '../src/render/ships/driftBarge.js';
import { buildMeridianTrader } from '../src/render/ships/meridianTrader.js';
import { buildQuietRaider } from '../src/render/ships/quietRaider.js';
import { buildReaverPirate } from '../src/render/ships/reaverPirate.js';
import { stubCanvas } from './helpers/canvasStub.mjs';

globalThis.document = { createElement: stubCanvas };

// Trace the full ship from outside. A ray aimed only at the paint would miss
// occlusion by a hull ridge, a replacement plate or the pirate's gun barrel.
function checkPaint(root, name, substrate, side, [x, y, width, height], dropsAtDistance = true) {
  const paint = root.getObjectByName(name);
  const frame = root.getObjectByName('Reaver_BaseHull') || root.userData.hull;
  const scale = frame.getWorldScale(new Vector3()).x;
  assert.ok(paint?.isMesh, name);
  assert.equal(paint.material.side, FrontSide, name);
  assert.equal(paint.material.depthWrite, false, name);
  assert.equal(paint.geometry.groups.length, 0, name);
  const ray = new Raycaster();
  ray.ray.direction.set(0, 0, -side).transformDirection(frame.matrixWorld);
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const u = (col + 0.5) / 9, v = (row + 0.5) / 9;
      const sample = `${name} at ${col},${row}`;
      ray.ray.origin.set(x + side * width * (u - 0.5), y + height * (v - 0.5), side * 10)
        .applyMatrix4(frame.matrixWorld);
      const hits = ray.intersectObject(root);
      const mark = hits[0], backing = hits.find(hit => !hit.object.material.transparent);
      assert.equal(mark?.object.name, name, sample);
      assert.equal(backing?.object.name, substrate, sample);
      const gap = (backing.distance - mark.distance) / scale;
      assert.ok(gap > 0.005 && gap < 0.007, `${sample} gap ${gap} m`);
      assert.ok(Math.abs(mark.uv.x - u) < 1e-5 && Math.abs(mark.uv.y - v) < 1e-5, sample);
      assert.ok(mark.normal.normalize().dot(backing.normal.normalize()) > 0.99999, sample);
    }
  }
  for (const level of ['lod1', 'lod2', 'lod0']) {
    root.userData.updateLod(level);
    assert.equal(paint.visible, level !== 'lod2' || !dropsAtDistance, `${name} ${level}`);
  }
}

for (const [build, prefix, stencil, bounds] of [
  [buildConcordPatrol, 'Concord', 'Insignia', [4.2, 0.15, 1.8, 1.15]],
  [buildDriftBarge, 'Drift', 'Chevron', [6.2, 0.05, 1.5, 1]],
  [buildMeridianTrader, 'Meridian', 'Brand', [3.2, 0.15, 2.2, 1.5]],
  [buildQuietRaider, 'Quiet', 'Registration', [3.4, 0.05, 1.15, 0.28]],
]) {
  test(`${prefix} paint follows both tapered flanks and reads left to right`, () => {
    const root = build({ radius: 16 });
    root.userData.hull.rotation.x = 0.3;
    root.updateMatrixWorld();
    const hull = `${prefix}_Pressure_Hull`;
    checkPaint(root, `${prefix}_${stencil}_Port`, hull, -1, bounds);
    checkPaint(root, `${prefix}_${stencil}_Starboard`, hull, 1, bounds);
    if (prefix === 'Meridian') {
      checkPaint(root, 'Meridian_Dock_Wear', hull, 1, [-4, 0.1, 3.6, 1.3], false);
    }
  });
}

test('Reaver tag rides the pitched repair panel and stays clear of the cannon', () => {
  const root = buildReaverPirate({ radius: 14 });
  root.updateMatrixWorld();
  const panel = root.getObjectByName('Reaver_Repair_Panel');
  assert.equal(root.getObjectByName('Reaver_Decal_Tag').parent.id, panel.id);
  checkPaint(root, 'Reaver_Decal_Tag', panel.name, 1, [2.4, 0.2, 2.2, 1.05]);
});
