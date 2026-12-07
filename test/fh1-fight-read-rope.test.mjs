// FH1-FIGHT-READ-1 (part A) — the Line must read at a glance in a Swarm fight: a >= 2.5 px
// visible core at every chase zoom, a cyan slack core that holds against the bright Foundry deck,
// and taut brighter than slack. Pure modules only: no Three, no DOM, no game boot.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MASSLINE_CABLE_MIN_SCREEN_WIDTH_PX,
  masslineCableScreenWidthPx,
  resolveMasslineCableProfile,
  resolveMasslineCableRadiance,
  resolveMasslineScreenWidthScale,
} from '../src/render/masslinePresentation.js';
import { applyLineClassCableProfile, readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { worldSizeForPixels } from '../src/render/weapons/pixelFloor.js';

// CAMERA_ZOOM_MIN (45) .. the Gyre's maximum widen (840), with the shipping 144 inside the sweep.
const CHASE_ZOOM_DISTANCES = [45, 60, 90, 144, 220, 330, 480, 640, 840];
const FOV_DEG = 50;
const VIEWPORT_HEIGHT = 1000;
const EPS = 1e-9;

function cableInput(load) {
  return {
    chord: 90,
    load,
    taut: load === 1,
    whip: 0,
    reel: 0,
    bowMagnitude: 6,
    whipAmplitude: 0,
    shiverAmplitude: 0,
    collarCount: 10,
    segmentCapacity: 48,
  };
}

test('computed visible core stays >= 2.5 px across the chase zoom range', () => {
  let unscaledSlackAtDefault = Infinity;
  for (const distance of CHASE_ZOOM_DISTANCES) {
    const worldPerPixel = worldSizeForPixels(distance, 1, FOV_DEG, VIEWPORT_HEIGHT);
    for (const load of [0, 1]) {
      const profile = resolveMasslineCableProfile(cableInput(load));
      const scale = resolveMasslineScreenWidthScale(profile, { worldPerPixel });
      assert.ok(scale >= 1, `scale must never shrink the rope (distance ${distance}, load ${load})`);
      const scaledHalf = profile.coreHalfWidth * scale;
      const visiblePx = masslineCableScreenWidthPx(scaledHalf, worldPerPixel);
      assert.ok(
        visiblePx >= MASSLINE_CABLE_MIN_SCREEN_WIDTH_PX - EPS,
        `visible core ${visiblePx} px < 2.5 px at distance ${distance} (load ${load})`,
      );
      if (distance === 144 && load === 0) {
        unscaledSlackAtDefault = masslineCableScreenWidthPx(profile.coreHalfWidth, worldPerPixel);
      }
    }
  }
  // The floor is doing the work: the authored slack filament at the shipping chase zoom is a
  // hairline, which is the fault this packet fixes.
  assert.ok(
    unscaledSlackAtDefault < MASSLINE_CABLE_MIN_SCREEN_WIDTH_PX,
    `unscaled slack core at the default zoom should be under 2.5 px, got ${unscaledSlackAtDefault}`,
  );
});

test('no view scale means no change', () => {
  const profile = resolveMasslineCableProfile(cableInput(0));
  assert.equal(resolveMasslineScreenWidthScale(profile, { worldPerPixel: 0 }), 1);
  assert.equal(resolveMasslineScreenWidthScale(profile, { worldPerPixel: NaN }), 1);
  assert.equal(resolveMasslineScreenWidthScale(profile, {}), 1);
  assert.equal(resolveMasslineScreenWidthScale(profile), 1);
  assert.equal(resolveMasslineScreenWidthScale(null, { worldPerPixel: 1 }), 1);
  assert.equal(resolveMasslineScreenWidthScale({ coreHalfWidth: 0 }, { worldPerPixel: 1 }), 1);
});

test('applyLineClassCableProfile applies the floor after class width', () => {
  const profile = resolveMasslineCableProfile(cableInput(0));
  const authored = {
    coreHalfWidth: profile.coreHalfWidth,
    sheathHalfWidth: profile.sheathHalfWidth,
    collarCrownHalfWidth: profile.collarCrownHalfWidth,
    collarLipHalfWidth: profile.collarLipHalfWidth,
  };
  const line = { width: 1, heat: 0, worldPerPixel: worldSizeForPixels(330, 1, FOV_DEG, VIEWPORT_HEIGHT) };
  applyLineClassCableProfile(profile, line);
  assert.ok(
    masslineCableScreenWidthPx(profile.coreHalfWidth, line.worldPerPixel)
      >= MASSLINE_CABLE_MIN_SCREEN_WIDTH_PX - EPS,
    'the drawn core must clear the 2.5 px floor after the class width is applied',
  );
  assert.ok(profile.sheathHalfWidth > profile.coreHalfWidth, 'the coloured halo stays outside the core');
  assert.ok(profile.collarCrownHalfWidth > profile.coreHalfWidth, 'the ferrule crown stays proud of the core');
  // Every width field took the same multiplier, so the authored proportions survive the floor.
  const scale = profile.coreHalfWidth / authored.coreHalfWidth;
  assert.ok(scale > 1);
  for (const field of ['sheathHalfWidth', 'collarCrownHalfWidth', 'collarLipHalfWidth']) {
    assert.ok(
      Math.abs(profile[field] / authored[field] - scale) < 1e-9,
      `${field} must scale with the core (${profile[field] / authored[field]} vs ${scale})`,
    );
  }
});

test('taut reads brighter than slack', () => {
  const slack = resolveMasslineCableRadiance({ load: 0, taut: false });
  const taut = resolveMasslineCableRadiance({ load: 1, taut: true });
  assert.ok(taut.core > slack.core, 'the taut core filament must out-radiate the slack one');
  assert.ok(taut.sheath > slack.sheath, 'the taut halo must out-radiate the slack one');
});

// The camera is frame-local (M2) and entity.pos is galactic-global, so the midpoint in this state
// is (player 0, target -100) after the origin at x=100 is subtracted: midpoint x = -50.
function fakeChaseState(tether) {
  return {
    playerId: 1,
    player: { tether },
    entities: new Map([
      [1, { pos: { x: 100, z: 0 } }],
      [2, { pos: { x: 0, z: 0 } }],
    ]),
    render: {
      camera: { position: { x: 50, y: 120, z: 144 }, fov: 50 },
      viewport: { height: 1000 },
    },
    world: { frameOrigin: { x: 100, z: 0 } },
    settings: {},
  };
}

test('readLineVisualProfile measures the camera view at the cable midpoint', () => {
  const line = readLineVisualProfile(fakeChaseState({ active: true, targetId: 2 }), {});
  assert.ok(line.worldPerPixel > 0, 'an active cable with a live camera must produce a pixel scale');
  // Frame-local midpoint (-50, 0) vs camera (50, 120, 144):
  //   dx = 100, dy = 120 - 1.5 = 118.5, dz = 144 -> distance = sqrt(44778.25).
  const expectedDistance = Math.sqrt(44778.25);
  const expected = worldSizeForPixels(expectedDistance, 1, FOV_DEG, VIEWPORT_HEIGHT);
  assert.ok(
    Math.abs(line.worldPerPixel - expected) <= expected * 1e-9,
    `worldPerPixel ${line.worldPerPixel} != expected ${expected}`,
  );
  const inactive = readLineVisualProfile(fakeChaseState({ active: false, targetId: 2 }), {});
  assert.equal(inactive.worldPerPixel, 0, 'an inactive tether has no cable to floor');
});

test('the floor does not shrink the rope', () => {
  // Very close zoom: the authored widths already clear 2.5 px, so the floor must be exactly 1 and
  // every width must pass through untouched.
  const worldPerPixel = worldSizeForPixels(45, 1, FOV_DEG, VIEWPORT_HEIGHT);
  for (const load of [0, 1]) {
    const profile = resolveMasslineCableProfile(cableInput(load));
    const authored = {
      coreHalfWidth: profile.coreHalfWidth,
      sheathHalfWidth: profile.sheathHalfWidth,
      collarCrownHalfWidth: profile.collarCrownHalfWidth,
      collarLipHalfWidth: profile.collarLipHalfWidth,
    };
    assert.equal(resolveMasslineScreenWidthScale(profile, { worldPerPixel }), 1);
    applyLineClassCableProfile(profile, { width: 1, heat: 0, worldPerPixel });
    for (const field of Object.keys(authored)) {
      assert.equal(profile[field], authored[field], `${field} must not shrink at close zoom`);
    }
  }
});
