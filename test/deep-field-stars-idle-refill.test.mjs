// HITCH-HUNT-2: a resize or fullscreen at the title no longer costs the launch press ~90 ms.
//
// The deep-field stellar formation reprojects 8 x 8192 stars whenever the window aspect or the
// drawing-buffer height changed since the last bake (node: 58.8 ms; in game 85-95 ms). Nothing
// re-baked on resize, so the session's first sector entry paid it inside the "Launch round 1"
// frame. A placement change now refills into a staging copy in idle slices and swaps it in whole;
// the bake finds the placement current, or finishes only the remaining slices of a matching refill.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rebuildDeepFieldStars, scheduleDeepFieldStarsRefill, pumpDeepFieldStarsRefill } from '../src/render/deepFieldStars.js';
import { installDeepFieldPresentation } from '../src/render/deepFieldPresentation.js';

function makeBackground() {
  const camera = new THREE.PerspectiveCamera(50, 1.6, 0.1, 20000);
  camera.position.set(30, 125, -72); camera.lookAt(30, 0, 0); camera.updateMatrixWorld(true);
  const size = new THREE.Vector2(1440, 900);
  const renderer = { getDrawingBufferSize: out => out.copy(size), size };
  return { camera, renderer, group: new THREE.Group(), seed: 47, bgY: -264, H: 120,
    state: { world: { frameOrigin: { x: 0, z: 0 } } }, bgTime: 0, tierName: 'high', lowTier: false,
    deepFieldRecipe: { id: 'helios_orbital_void' } };
}
const resize = (bg) => { bg.camera.aspect = 2.35; bg.camera.updateProjectionMatrix(); bg.renderer.size.set(2560, 1080); };
const arrays = (record) => {
  const g = record.points.geometry; const p = record.paint.geometry.attributes;
  return [...['position', 'aStellarColor', 'aStellarSize', 'aStellarFamily'].map((n) => g.getAttribute(n).array),
    p.position.array, p.aFormationUv.array, p.aStellarFamily.array].map((a) => Array.from(a));
};
const dispose = (record) => {
  record.points.geometry.dispose(); record.points.material.dispose();
  record.paint.geometry.dispose(); record.paint.material.dispose();
};

// Reference: the old path, a synchronous refill inside the bake.
function syncResized() {
  const bg = makeBackground();
  const record = rebuildDeepFieldStars(bg);
  resize(bg);
  rebuildDeepFieldStars(bg);
  return { bg, record };
}

test('a resize refills in idle slices; the next bake does no work and the field is identical', () => {
  const ref = syncResized();
  const bg = makeBackground();
  const record = rebuildDeepFieldStars(bg);
  resize(bg);
  assert.equal(scheduleDeepFieldStarsRefill(bg), true, 'a placement change starts an idle refill');
  assert.equal(scheduleDeepFieldStarsRefill(bg), true, 'a second resize event to the same shape keeps it');
  let slices = 0;
  while (pumpDeepFieldStarsRefill(bg, 0)) slices += 1;
  assert.ok(slices >= 50, `the refill is sliced (${slices} slices)`);
  assert.equal(record.pendingRefill, null, 'committed');
  assert.equal(record.refills, 1);
  const position = record.points.geometry.getAttribute('position');
  const uploaded = position.version;

  assert.equal(rebuildDeepFieldStars(bg), record, 'the bake keeps the record');
  assert.equal(record.refills, 1, 'the bake refilled nothing');
  assert.equal(position.version, uploaded, 'and uploaded nothing');
  assert.deepEqual(arrays(record), arrays(ref.record), 'the idle refill wrote exactly the field a bake would');
  assert.equal(record.anchorX, ref.record.anchorX);
  assert.equal(record.points.material.uniforms.uPixelScale.value, ref.record.points.material.uniforms.uPixelScale.value);
  dispose(record); dispose(ref.record);
});

test('a bake during an unfinished refill finishes only its remaining slices', () => {
  const ref = syncResized();
  const bg = makeBackground();
  const record = rebuildDeepFieldStars(bg);
  resize(bg);
  scheduleDeepFieldStarsRefill(bg);
  for (let i = 0; i < 10; i++) pumpDeepFieldStarsRefill(bg, 0);
  assert.notDeepEqual(arrays(record), arrays(ref.record), 'the live field is untouched until the swap');
  assert.equal(rebuildDeepFieldStars(bg), record);
  assert.equal(record.pendingRefill, null);
  assert.equal(record.refills, 1);
  assert.deepEqual(arrays(record), arrays(ref.record));
  dispose(record); dispose(ref.record);
});

test('a refill made for a shape the window has left is never swapped in', () => {
  const bg = makeBackground();
  const record = rebuildDeepFieldStars(bg);
  resize(bg);
  scheduleDeepFieldStarsRefill(bg);
  pumpDeepFieldStarsRefill(bg, 0);
  bg.camera.aspect = 1.6; bg.camera.updateProjectionMatrix(); bg.renderer.size.set(1440, 900); // back to the original
  while (pumpDeepFieldStarsRefill(bg, 1000)) { /* drain */ }
  assert.equal(record.refills, 0, 'the stale refill was dropped, and the original placement needs none');
  assert.equal(record.pendingRefill, null);
  dispose(record);
});

test('the background resize hook starts the idle refill', () => {
  class Background {
    _resolveTier() { return 'high'; }
    _buildLayers() {}
    _createPlanetBakeMaterial() { return new THREE.ShaderMaterial(); }
    onResize() { this.resized = (this.resized || 0) + 1; }
  }
  assert.equal(installDeepFieldPresentation(Background), true);
  const bg = Object.assign(new Background(), makeBackground());
  const record = rebuildDeepFieldStars(bg);
  bg.onResize();
  assert.equal(bg.resized, 1, 'the original resize still runs');
  assert.equal(record.pendingRefill, null, 'same shape: nothing to refill');
  resize(bg);
  bg.onResize();
  assert.ok(record.pendingRefill, 'a new shape starts the idle refill');
  record.pendingRefill = null;
  dispose(record);
});
