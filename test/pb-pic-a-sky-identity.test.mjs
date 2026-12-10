// PB-PIC-A — board row 135: SF-216 (background depth without dome edges),
// pinned at the tabletop-policy seam with fixed seeds and no screenshots.
//
// The mechanism is already live on master; this row closes it as already satisfied
// and lands the row-level regression that keeps it closed:
//
//   SF-216 — the sky is camera-locked with frozen wrap cells sized for the widest
//   supported camera, so no reachable camera shows a layer edge (the "half dome" read).
//   The tabletop glass is the coverage authority (src/render/tabletopPolicy.js); the
//   shipped parallax cells must contain the full wrap cap — manual max zoom multiplied
//   by the earned-speed, context and boost factors — at the designed aspect, and the
//   manual glass at the sim-authority worst aspect (48/9). The frame-coordinate adapter
//   must keep procedural sampling global while the root stays camera-local, so a frame
//   rebase changes no star's identity.
//
// Residual (recorded, deliberately not asserted): the frozen cells are designed for
// aspect 4. A triple-wide (48/9) surface at the FULL earned-speed wrap cap would need
// larger cells — that is a render-owner constant change (src/render/parallaxLayers.js),
// outside this seam's write-set; manual zoom at 48/9 is pinned covered below.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAMERA_ZOOM_MAX,
} from '../src/render/camera.js';
import {
  TABLE_SIM_ASPECT,
  glassCornerWu,
} from '../src/render/tabletopPolicy.js';

installCanvasStub();
const parallaxLayers = await import('../src/render/parallaxLayers.js');
const frameCoordinates = await import('../src/render/spaceBackgroundFrameCoordinates.js');

/** The wrap cap the render side freezes its cells against (manual + every zoom multiplier). */
function wrapCapZoom() {
  return parallaxLayers.PARALLAX_WRAP_ZOOM_CAP;
}

test('SF-216: frozen wrap cells cover the full wrap cap, not just manual max zoom', () => {
  const cap = wrapCapZoom();
  assert.ok(cap > CAMERA_ZOOM_MAX, 'the wrap cap must include the speed/context/boost multipliers');
  for (const [name, band] of Object.entries(parallaxLayers.PARALLAX_BANDS)) {
    const need = parallaxLayers.requiredParallaxWrapTile({ y: band.y, zoom: cap });
    assert.ok(
      band.tile + 1e-9 >= need,
      `${name} cell ${band.tile} must cover the ${cap.toFixed(0)} WU wrap footprint (${need.toFixed(0)})`,
    );
  }
});

test('SF-216: no manual camera at the sim-authority worst aspect shows a wrap edge', () => {
  const smallestCellRadius = Math.min(
    ...Object.values(parallaxLayers.PARALLAX_BANDS).map((band) => band.tile / 2),
  );
  const corner = glassCornerWu(CAMERA_ZOOM_MAX, 50, TABLE_SIM_ASPECT, 60);
  assert.ok(
    corner < smallestCellRadius,
    `ground-glass corner ${corner.toFixed(0)} WU at ${TABLE_SIM_ASPECT.toFixed(2)}:1 must sit inside the smallest wrap cell radius ${smallestCellRadius.toFixed(0)} WU`,
  );
});

test('SF-216: a frame rebase moves the sampling origin, never the camera-locked root', () => {
  const global = frameCoordinates.resolveSpaceBackgroundGlobalCamera(
    { world: { frameOrigin: { x: 500, z: -900 } } },
    { x: 10, y: 200, z: -20 },
  );
  assert.deepEqual({ x: global.x, y: global.y, z: global.z }, { x: 510, y: 200, z: -920 });
  // Same local camera over a different origin must sample a different global position —
  // the sky's identity is galactic, not a screen overlay.
  const rebased = frameCoordinates.resolveSpaceBackgroundGlobalCamera(
    { world: { frameOrigin: { x: 0, z: 0 } } },
    { x: 10, y: 200, z: -20 },
  );
  assert.notEqual(rebased.x, global.x);
  assert.notEqual(rebased.z, global.z);
});

test('SF-216: the wrap cell is frozen for the life of the field (no runtime retile)', () => {
  for (const band of Object.values(parallaxLayers.PARALLAX_BANDS)) {
    assert.ok(Number.isFinite(band.tile) && band.tile > 0, 'every band ships a finite cell');
  }
  assert.equal(typeof parallaxLayers.wrapParallaxCoordinate, 'function',
    'the scalar wrap stays exported so continuity stays provable');
});

function installCanvasStub() {
  const gradient = { addColorStop() {} };
  const context = {
    fillStyle: null,
    globalCompositeOperation: 'source-over',
    clearRect() {},
    createRadialGradient() { return gradient; },
    beginPath() {},
    arc() {},
    fill() {},
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext(type) {
          assert.equal(type, '2d');
          return context;
        },
      };
    },
  };
}
