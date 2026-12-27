// The chase camera and the worker's derived view share the previous frame's drive.
// Use a fixed, unsaturated velocity so a camera that re-derives speed cannot pass.
import assert from 'node:assert/strict';
import { CHASE_ZOOM_DEFAULT, createChaseCamera } from '../src/render/camera.js';
import { tableChaseFraming } from '../src/render/tabletopPolicy.js';
import {
  VELOCITY_BAND, VL_CAMERA_LEAD_WU_MAX, VL_TAPER_END,
  publishVelocityLanguage, readOwnedExceptionalSpeed, velocityBandDrive,
} from '../src/render/velocityLanguage.js';

const maxSpeed = 120;
const viewport = { width: 1600, height: 900, innerWidth: 1600, innerHeight: 900 };
const frame = { gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 };
function makeState(speed = 60, zoom = 72) {
  const player = { id: 1, type: 'ship', alive: true, hull: 100, team: 0, pos: { x: 0, z: 0 },
    vel: { x: speed, z: 0 }, radius: 7, maxSpeed, combatSpeed: maxSpeed };
  return {
    playerId: 1, entities: new Map([[1, player]]),
    player: { cruise: null, tether: { active: false, targetId: null } },
    settings: { video: { fov: 50, motionReduce: false } },
    camera: { zoom, tilt: 60, lookAhead: 0, lerp: 6 },
    input: { aimWorld: null }, world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
  };
}

function chase(state) {
  const camera = createChaseCamera(state, viewport);
  camera.snapToPlayer();
  const advance = frames => {
    for (let i = 0; i < frames; i++) camera.follow(frame);
    return camera.obj.position.distanceTo(state.camera.focus);
  };
  return { state, advance };
}

const extreme = reduced => velocityBandDrive(VL_TAPER_END * maxSpeed, maxSpeed, false, reduced);
const full = extreme(false);
const reduced = extreme(true);
assert.equal(full.band, VELOCITY_BAND.EXTREME);
assert.ok(full.cameraLeadWU > 0 && full.cameraLeadWU <= VL_CAMERA_LEAD_WU_MAX);
assert.equal(reduced.cameraLeadWU, 0);
assert.ok(full.shakeScale > 0 && full.shakeScale < 1);
assert.equal(full.shakeScale, reduced.shakeScale);

function focus(drive, change = () => {}) {
  const state = makeState();
  if (drive) change(publishVelocityLanguage(state, drive, null), state);
  // Read the derived view before a real pose exists. Once published it wins by design.
  const projected = tableChaseFraming(state, viewport).focusX;
  chase(state).advance(180);
  return { projected, drawn: state.camera.focus.x };
}

const silent = velocityBandDrive(0.5 * maxSpeed, maxSpeed, false, false);
assert.equal(silent.cameraLeadWU, 0);
const baseline = focus(silent);
function expectLead(label, sample, lead) {
  for (const view of ['drawn', 'projected']) {
    const delta = sample[view] - baseline[view];
    assert.ok(Math.abs(delta - lead) < 0.01, `${view} ${label}: expected ${lead} WU, got ${delta}`);
  }
}
expectLead('published speed', focus(full), full.cameraLeadWU);
expectLead('no record', focus(null), 0);
expectLead('stale pilot', focus(extreme(false), record => { record.ownerId = 2; }), 0);
expectLead('wrong schema', focus(extreme(false), record => { record.schema = 'unknown'; }), 0);
expectLead('nonfinite', focus({ ...full, cameraLeadWU: Infinity }), 0);
expectLead('reduced motion', focus(reduced, (_, state) => { state.settings.video.motionReduce = true; }), 0);
expectLead('reduced since publication', focus(full, (_, state) => {
  state.settings.accessibility = { motionPreference: 'reduce' };
}), 0);

function zoom(speed, earned, change = () => {}) {
  const state = makeState(speed, CHASE_ZOOM_DEFAULT);
  // The live governor disagrees on purpose. The published record owns the view.
  state.entities.get(1)._flightFrame = { governor: { physicsEarned: !earned } };
  const drive = velocityBandDrive(speed, maxSpeed, false, false, earned);
  const record = publishVelocityLanguage(state, drive, null);
  assert.equal(record.schema, 'velocity_language_v1');
  assert.equal(record.ownerId, state.playerId);
  assert.equal(readOwnedExceptionalSpeed(state), earned ? 0.5 : 0);
  change(record, state);
  const follow = chase(state);
  return { ...follow, distance: follow.advance(360) };
}

const ordinary = zoom(maxSpeed, false).distance;
const atSpeed = zoom(maxSpeed * 2, false).distance;
const stale = zoom(maxSpeed * 2, true, record => { record.ownerId = 2; });
assert.equal(readOwnedExceptionalSpeed(stale.state), 0);
assert.ok(Math.abs(stale.distance - atSpeed) < 0.5, 'a different pilot cannot widen the view');
const invalid = zoom(maxSpeed * 2, true, record => { record.drive.exceptionalSpeed = Infinity; });
assert.equal(readOwnedExceptionalSpeed(invalid.state), 0);
assert.ok(Math.abs(invalid.distance - atSpeed) < 0.5);
const switched = zoom(maxSpeed * 2, true, (_, state) => { state.settings.video.motionReduce = true; });
assert.ok(Math.abs(switched.distance - ordinary) < 0.5, 'reduced motion retains the ordinary frame');

const earned = zoom(maxSpeed * 2, true);
assert.ok(earned.distance >= ordinary * 1.12, 'earned overspeed opens at least 12% farther');
publishVelocityLanguage(earned.state, velocityBandDrive(2 * maxSpeed, maxSpeed, false, false, false), null);
const samples = Array.from({ length: 60 }, () => earned.advance(1));
assert.ok(samples[0] > earned.distance * 0.96, 'losing earned speed must ease inward');
assert.ok(samples[12] < earned.distance - 0.5 && samples[12] > ordinary, 'return has an intermediate view');
for (let i = 1; i < samples.length; i++) {
  assert.ok(samples[i] <= samples[i - 1] + 0.02, `outward rebound at frame ${i}`);
}
assert.ok(Math.abs(earned.advance(360) - ordinary) < 0.5, 'settled back to ordinary framing');
console.log(`PASS check:camera:velocity-language · ${full.cameraLeadWU} WU in both views, stale/reduced lead 0`);
