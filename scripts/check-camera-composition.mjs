import assert from 'node:assert/strict';

import {
  CAMERA_ZOOM_MAX,
  CHASE_ZOOM_DEFAULT,
  PHYSICS_EARNED_SPEED_ZOOM_MAX,
  SPEED_ZOOM_MAX,
  SPEED_ZOOM_MIN,
  SPEED_ZOOM_SAMPLE_INTERVAL,
  SPEED_ZOOM_SPEED_SMOOTHING_S,
  clampFocusToPlayerSafeRect,
  recenterBiasScale,
  resolveExceptionalSpeedZoomFactor,
  resolveInitialChaseZoom,
  resolveSpeedZoomFactor,
} from '../src/render/camera.js';

function ship(id, x, z, team = 'enemy') {
  return {
    id,
    type: 'ship',
    team,
    hull: 100,
    alive: true,
    pos: { x, z },
    data: team === 'enemy' ? { encounter: { id: 'camera-composition-check-hostile' } } : {},
  };
}

function near(actual, expected, label) {
  assert(Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`);
}

const player = ship(1, 0, 0, 'player');

const wideFocus = clampFocusToPlayerSafeRect({ x: 160, z: 120 }, player, { zoom: 95, fov: 50, aspect: 16 / 9 });
assert.equal(wideFocus.clamped, true, 'camera safety clamp should engage when composition would lose the player');
assert.ok(Math.abs(wideFocus.x - player.pos.x) < 60, 'camera safety clamp should keep player horizontally inside the safe view');
assert.ok(Math.abs(wideFocus.z - player.pos.z) < 40, 'camera safety clamp should keep player vertically inside the safe view');

const calmFocus = clampFocusToPlayerSafeRect({ x: 12, z: 8 }, player, { zoom: 95, fov: 50, aspect: 16 / 9 });
assert.equal(calmFocus.clamped, false, 'camera safety clamp should preserve small loose-follow offsets');
near(calmFocus.x, 12, 'safe focus should preserve horizontal breathing room');
near(calmFocus.z, 8, 'safe focus should preserve vertical breathing room');

const missingFocus = clampFocusToPlayerSafeRect(null, player, { zoom: 95, fov: 50, aspect: 16 / 9 });
assert.equal(missingFocus.clamped, false, 'camera safety clamp should tolerate missing focus during startup');
near(missingFocus.x, player.pos.x, 'missing focus should fall back to the player x position');
near(missingFocus.z, player.pos.z, 'missing focus should fall back to the player z position');

near(recenterBiasScale(0.4, 0.4), 1, 'recenter should start with the current bias instead of snapping to center');
assert.ok(recenterBiasScale(0.383, 0.4) > 0.99, 'recenter should barely move on its first frame');
near(recenterBiasScale(0, 0.4), 0, 'recenter should end fully player-centered');

near(CAMERA_ZOOM_MAX, 330, 'manual camera zoom-out should extend 50 percent beyond the previous 220 ceiling');
near(CHASE_ZOOM_DEFAULT, 144, 'normal gameplay should use the selected wide 144 WU framing');
near(resolveInitialChaseZoom(undefined), CHASE_ZOOM_DEFAULT,
  'missing camera state should fall back to recovery framing');
near(resolveInitialChaseZoom(72), 72,
  'an explicit 72 WU camera selection should retain its exact zoom semantics');
near(resolveInitialChaseZoom(96), 96,
  'an explicit non-default camera selection should retain its exact zoom semantics');
assert.ok(SPEED_ZOOM_SPEED_SMOOTHING_S >= 0.05, 'speed zoom target should follow a smoothed speed, not retarget from raw per-frame velocity');
assert.ok(SPEED_ZOOM_SAMPLE_INTERVAL >= 0.1, 'legacy sample interval stays exported for compatibility');
near(resolveSpeedZoomFactor(0, 120), SPEED_ZOOM_MIN, 'idle speed zoom should keep the tight low-speed factor');
assert.ok(resolveSpeedZoomFactor(60, 120) > 1, 'mid/high speed should naturally widen past base zoom');
near(resolveSpeedZoomFactor(120, 120), SPEED_ZOOM_MAX, 'ship max speed should reach the speed zoom-out cap');
near(resolveSpeedZoomFactor(240, 120, false), SPEED_ZOOM_MAX,
  'unearned overspeed should stay at the ordinary speed zoom cap');
const exceptionalMid = SPEED_ZOOM_MAX + (PHYSICS_EARNED_SPEED_ZOOM_MAX - SPEED_ZOOM_MAX) * 0.5;
near(resolveExceptionalSpeedZoomFactor(0.5), exceptionalMid,
  'Zip around, stay in control of the combat area — the shared midpoint scalar should open the scene halfway to the exceptional cap');
near(resolveExceptionalSpeedZoomFactor(1), PHYSICS_EARNED_SPEED_ZOOM_MAX,
  'the shared exceptional scalar should reach its bounded wide cap');
near(resolveExceptionalSpeedZoomFactor(99), PHYSICS_EARNED_SPEED_ZOOM_MAX,
  'out-of-range shared scalars should remain bounded');

console.log('Camera composition checks OK');
