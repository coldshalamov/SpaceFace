// Velocity-language consumption probe for src/render/camera.js (luminous-wake extreme band).
//
// THE DEFECT THIS PINS. velocityLanguage.js publishes camera and provenance-bound speed fields on
// the shared record at
// state.render.velocityLanguage.drive — `cameraLeadWU` (a few WU of camera lead along the velocity
// vector), `shakeScale` (a deliberate REDUCTION of trauma shake at extreme speed), and the bounded
// `exceptionalSpeed` scalar consumed only when the record belongs to the current player. The first two were
// published with ZERO consumers: a grep for them outside velocityLanguage.js found only an unrelated
// LOCAL `shakeScale` in camera.js (the motionReduce factor). A published signal nobody reads is
// indistinguishable from a signal that does not exist, and a future edit that quietly drops either
// field from the record would never surface in gameplay.
//
// This probe asserts three things, in order of how likely they are to rot:
//   1. CONSUMPTION IS WIRED — camera.js imports readVelocityLanguage and reads the published
//      camera lead off the record (source pattern, like check-camera-trauma.mjs). A reader that
//      re-derives the band from speed becomes a second producer and drifts; the source pattern pins
//      that it does not.
//   2. THE RECORD CARRIES THE CONTRACT — velocityBandDrive publishes cameraLeadWU > 0 at extreme
//      speed with motionReduce OFF, and cameraLeadWU === 0 with motionReduce ON.
//   3. THE CAMERA ACTUALLY MOVES — the published lead shifts the chase focus along the velocity
//      vector by ~cameraLeadWU at extreme speed, and shifts it by ZERO under motionReduce (the
//      prompt's explicit requirement). Behavioral, deterministic, end-to-end.
//
// CX-019 (Director's review, 2026-12-02) made zero camera shake a hard law: trauma is recorded but
// never moves the picture. The previous consumer pin for `drive.shakeScale` therefore pinned an
// old rule (that speed-dependent shake reduction was visible) and would require the camera to
// re-enable shake to pass. It is replaced by a pin on the new rule below; the producer still
// carries shakeScale for any future non-zero-shake consumer, and the producer contract stays.
//
// The shake reduction is pinned by source pattern + producer value rather than by sampling
// shakeOffset magnitudes: camera.js sources its shake from Math.random() (cosmetic render jitter,
// intentionally not state.rng), so a magnitude-sampling test would be flaky without adding proof the
// source-pattern + producer pins do not already carry.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CHASE_ZOOM_DEFAULT,
  createChaseCamera,
} from '../src/render/camera.js';
import {
  VELOCITY_BAND,
  VL_BAND3_AT,
  VL_CAMERA_LEAD_WU_MAX,
  VL_TAPER_END,
  publishVelocityLanguage,
  readOwnedExceptionalSpeed,
  velocityBandDrive,
} from '../src/render/velocityLanguage.js';

const ROOT = new URL('../', import.meta.url);
const failures = [];

function check(label, fn) {
  try {
    fn();
    console.log(`ok    ${label}`);
  } catch (error) {
    failures.push(1);
    console.error(`FAIL  ${label}\n      ${error?.message || error}`);
  }
}

// ================================================================================================
// 1. CONSUMPTION IS WIRED (source pattern)
// ================================================================================================
// A published field with no reader is dead. The source pattern proves camera.js reaches through the
// published record rather than re-deriving the band from speed — a reader that derives is a second
// producer, and the whole point of the shared record is that the streaks, the sky and the camera all
// read the SAME band so they cannot drift.
const cameraSrc = readFileSync(new URL('src/render/camera.js', ROOT), 'utf8');

check('camera.js imports readVelocityLanguage (never re-derives the band)', () => {
  assert.match(cameraSrc, /import\s*\{[^}]*readVelocityLanguage[^}]*\}\s*from\s*['"]\.\/velocityLanguage\.js['"]/,
    'camera.js must import readVelocityLanguage from velocityLanguage.js — re-deriving the band is a second producer');
  // And it must CALL it at consume time, not merely import it.
  assert.match(cameraSrc, /readVelocityLanguage\(state\)/,
    'camera.js must call readVelocityLanguage(state) to read the published record');
  assert.match(cameraSrc, /readOwnedExceptionalSpeed\(state\)/,
    'camera.js must consume exceptional speed from the owner-bound shared record');
  assert.doesNotMatch(cameraSrc, /\bp\._flightFrame\b/,
    'camera.js must not re-read physics-earned provenance from the live flight frame');
});

check('camera.js reads drive.cameraLeadWU off the published record', () => {
  assert.match(cameraSrc, /vl\.drive\.cameraLeadWU/,
    'camera.js must read vl.drive.cameraLeadWU — the published lead field');
  // The read must be finite-screened: a non-finite published value would otherwise displace the focus
  // by Infinity WU. The sibling readers in spaceBackground.js screen the same way.
  assert.match(cameraSrc, /Number\.isFinite\(vl\.drive\.cameraLeadWU\)/,
    'camera.js must screen vl.drive.cameraLeadWU for finiteness before applying it');
});

check('camera.js carries no shake surface at all (R10: camera shake is gone)', () => {
  // R10 (FH1-DEL-CAMERA-HUSK): the trauma/kick/kill-beat channels are deleted, not zeroed —
  // there is no chokepoint to pin anymore, so pin the absence: no offset field, no motion API,
  // no trauma write may reappear in camera.js. The published shakeScale is likewise a reduction
  // of a shake that does not exist; camera.js must not consume it.
  assert.doesNotMatch(cameraSrc, /vl\.drive\.shakeScale/,
    'CX-019 forbids camera shake; camera.js must not consume the shake-reduction field');
  assert.doesNotMatch(cameraSrc, /shakeOffset|kickOffset|addTrauma|impactKick|killCam|killBeat|stepCameraKick|decayCameraTrauma/,
    'R10: camera shake is gone — camera.js must not carry any shake offset field or motion API');
});

// ================================================================================================
// 2. THE RECORD CARRIES THE CONTRACT (producer values)
// ================================================================================================
// What the camera reads is what the field publishes. These pins are the contract the consumer above
// depends on. check-speed-lines pins the ramps themselves; this section pins the SPECIFIC values the
// camera lane cares about at the specific operating points the camera lane runs at.
const MAX_SPEED = 120; // representative hull combat speed

check('extreme speed (motionReduce OFF) publishes a positive camera lead and reduced shake', () => {
  const d = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, false);
  assert.equal(d.band, VELOCITY_BAND.EXTREME, 'taper-end speed must classify as band 3');
  assert.ok(d.cameraLeadWU > 0,
    `camera lead must be positive at extreme speed, got ${d.cameraLeadWU}`);
  assert.ok(d.cameraLeadWU <= VL_CAMERA_LEAD_WU_MAX,
    `camera lead ${d.cameraLeadWU} must respect the ${VL_CAMERA_LEAD_WU_MAX} WU ceiling`);
  // STRICT reduction — the prompt's explicit requirement. Equal-to-1 would mean the reduction is
  // nominal only, which is the failure mode this pin exists to catch.
  assert.ok(d.shakeScale < 1,
    `shake must be STRICTLY reduced at extreme speed, got ${d.shakeScale}`);
  assert.ok(d.shakeScale > 0,
    `shake must not be fully zeroed by the band (the camera's own motionReduce carries that), got ${d.shakeScale}`);
});

check('motionReduce forces cameraLeadWU to ZERO (the prompt requirement)', () => {
  // The field zeroes the lead under motionReduce. The camera lane reads the record as-is, so this is
  // what makes the lead respect motionReduce end-to-end — without re-deriving or second-guessing.
  const full = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, false);
  const reduced = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, true);
  assert.ok(full.cameraLeadWU > 0, 'lead must be positive without motionReduce (precondition)');
  assert.equal(reduced.cameraLeadWU, 0,
    'motionReduce must force cameraLeadWU to exactly 0 — the camera reads this verbatim');
});

check('shakeScale is NOT further reduced by motionReduce (reserved for a future shake consumer)', () => {
  // velocityLanguage.js deliberately leaves shakeScale UNSCALED by motionReduce: the field applies MR
  // to every channel that moves the vestibular system EXCEPT this one, because shakeScale is already
  // a reduction. CX-019 currently forbids camera shake, so no consumer reads it; the producer contract
  // stays honest for any future non-zero-shake consumer and stops a future edit double-reducing it.
  // A future edit that folds MR into shakeScale would make extreme-speed shake imperceptible — and
  // because the two reductions would live in different files, the bug would be invisible to any test
  // that reads only one of them.
  const full = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, false);
  const reduced = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, true);
  assert.equal(full.shakeScale, reduced.shakeScale,
    `shakeScale must be identical with/without motionReduce (got ${full.shakeScale} vs ${reduced.shakeScale}); ` +
    'R10: camera shake is gone — no camera consumer of shakeScale exists');
});

check('exceptional speed is published on the same owner-bound v1 record', () => {
  const state = { playerId: 7 };
  const drive = velocityBandDrive(2 * MAX_SPEED, MAX_SPEED, false, false, true);
  const node = publishVelocityLanguage(state, drive, null);
  assert.equal(node.schema, 'velocity_language_v1');
  assert.equal(node.ownerId, 7);
  assert.equal(readOwnedExceptionalSpeed(state), 0.5);
  node.ownerId = 8;
  assert.equal(readOwnedExceptionalSpeed(state), 0, 'stale player records must fail closed');
  node.ownerId = 7;
  node.drive.exceptionalSpeed = Infinity;
  assert.equal(readOwnedExceptionalSpeed(state), 0, 'non-finite shared scalars must fail closed');
});

// ================================================================================================
// 3. THE CAMERA ACTUALLY MOVES (behavioral, end-to-end)
// ================================================================================================
// The lead is applied in camera.js as an offset along the velocity vector on TOP of the framing
// focus (after stepCameraFraming), then safe-rect clamped. To isolate it, lookAhead is pinned to 0
// (camera.js legacy rule: lookAhead 0 disables Approach-B leadAhead/leadSpring only) and the fixture
// speed stays below safe-rect saturation. The remaining velocity-axis baseline — the framing
// playerSpring's vel*followLag feed-forward in src/render/cameraFraming.js — is identical across
// runs at the same velocity, so it cancels in the difference and the residual is exactly the
// published lead.
const FOV = 50;
const TILT = 60;
const DT = 1 / 60;
const SETTLE_FRAMES = 180; // lerp 6 → focus is within ~1e-4 of target after 3s

globalThis.window = { innerWidth: 1600, innerHeight: 900 };

function makePlayer() {
  return {
    id: 1,
    type: 'ship',
    alive: true,
    hull: 100,
    team: 0,
    pos: { x: 0, z: 0 },
    // +X velocity above the 1 WU/s threshold that gates the published-lead block, along +X so the
    // lead must displace the focus in +X. Deliberately UNSATURATED: today's framing brain
    // (src/render/cameraFraming.js stepCameraFraming) owns the baseline focus — its playerSpring
    // feed-forwards px + vel*followLag (followSettleS lag, ~0.172 s) even with leadAhead off — and
    // camera.js then clamps to the HUD safe rect (clampFocusToPlayerSafeRect; at this fixture's
    // zoom 72 / fov 50 / 16:9 the +X limit is 22.347 WU). At the old 900 WU/s fixture the baseline
    // alone saturates that clamp, so the published 6 WU lead was clamped away (delta 0.000) and
    // the pin measured the clamp, not the lead. At 60 WU/s the baseline sits at ~10.3 WU and the
    // published lead lands visibly on top of it.
    vel: { x: 60, z: 0 },
    radius: 7,
    maxSpeed: MAX_SPEED,
    // PQ-137.03: the chase zoom envelope keys the ordinary frame to the hull's GOVERNED combat
    // speed (propulsionCatalog.resolveGovernedCombatSpeed reads entity.combatSpeed first), not to
    // the legacy derived maxSpeed. Without this the fixture falls through to the default drive
    // profile (cap 210) and MAX_SPEED stops meaning at-cap framing below.
    combatSpeed: MAX_SPEED,
    bank: 0,
  };
}

function makeState(motionReduce, drive) {
  const player = makePlayer();
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    player: { cruise: null, tether: { active: false, targetId: null } },
    settings: { video: { fov: FOV, motionReduce } },
    // lookAhead 0: the only velocity-axis focus bias is the published camera lead.
    camera: { zoom: 72, tilt: TILT, lookAhead: 0, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
  };
  if (drive) publishVelocityLanguage(state, drive, null);
  return { state, player };
}

// Steady-state focus offset along the velocity axis (focus.x − player.x), averaged over the tail of
// the run to absorb the residual damping oscillation. The player is moving at constant velocity, so
// the raw offset includes a constant damping lag; AVERAGING is fine because the lag is the same across
// runs with the same velocity, and cancels in any difference.
function steadyFocusOffset(state, camera) {
  camera.snapToPlayer();
  // Warm up: let the damping reach steady state.
  for (let i = 0; i < SETTLE_FRAMES; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  // Sample the tail.
  let sum = 0;
  const samples = 30;
  for (let i = 0; i < samples; i++) {
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    const p = state.entities.get(state.playerId);
    sum += state.camera.focus.x - p.pos.x;
  }
  return sum / samples;
}

function cameraDistance(state, camera) {
  return camera.obj.position.distanceTo(state.camera.focus);
}

function makeZoomEnvelopeState(speed, physicsEarned, motionReduce = false, recordOwnerId = 1) {
  const { state, player } = makeState(motionReduce, null);
  state.camera.zoom = CHASE_ZOOM_DEFAULT;
  player.vel.x = speed;
  // Camera deliberately consumes the prior render frame's owner-bound record. A conflicting live
  // flight frame must not become a second provenance producer in this lane.
  player._flightFrame = { governor: { physicsEarned: !physicsEarned } };
  const drive = velocityBandDrive(speed, MAX_SPEED, false, motionReduce, physicsEarned);
  publishVelocityLanguage(state, drive, null);
  state.render.velocityLanguage.ownerId = recordOwnerId;
  return { state, player, camera: createChaseCamera(state) };
}

function settleCameraDistance(state, camera, frames = 360) {
  camera.snapToPlayer();
  for (let i = 0; i < frames; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  return cameraDistance(state, camera);
}

check('extreme-speed lead shifts the chase focus along the velocity vector by ~cameraLeadWU', () => {
  const extremeDrive = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, false);
  assert.ok(extremeDrive.cameraLeadWU > 0, 'precondition: extreme drive must publish a lead');

  // With the lead published.
  const withLead = makeState(false, extremeDrive);
  const camWith = createChaseCamera(withLead.state);
  const offsetWith = steadyFocusOffset(withLead.state, camWith);

  // Without the lead (band 0: cameraLeadWU === 0, same player velocity).
  const silentDrive = velocityBandDrive(0.5 * MAX_SPEED, MAX_SPEED, false, false);
  assert.equal(silentDrive.cameraLeadWU, 0, 'precondition: band-0 drive must publish no lead');
  const withoutLead = makeState(false, silentDrive);
  const camWithout = createChaseCamera(withoutLead.state);
  // Same player velocity in both runs so the damping lag cancels in the difference.
  const offsetWithout = steadyFocusOffset(withoutLead.state, camWithout);

  const delta = offsetWith - offsetWithout;
  // The lead is applied verbatim along the unit velocity vector, so the residual should be very close
  // to the published cameraLeadWU. A loose bound (±25%) absorbs the residual damping oscillation
  // without weakening the assertion that the lead is REAL and of the designed magnitude.
  assert.ok(delta > extremeDrive.cameraLeadWU * 0.75 && delta < extremeDrive.cameraLeadWU * 1.25,
    `focus shifted ${delta.toFixed(3)} WU along velocity; expected ~${extremeDrive.cameraLeadWU.toFixed(3)} ` +
    `(offsetWith=${offsetWith.toFixed(3)} offsetWithout=${offsetWithout.toFixed(3)}); today's rule: camera.js adds the ` +
    'published lead after stepCameraFraming and before the safe-rect clamp — the unsaturated fixture keeps it observable');
  // And the sign is correct — lead is FORWARDS along the velocity vector (+X here), never backwards.
  assert.ok(delta > 0,
    'camera lead must shift the focus FORWARDS along the velocity vector (published lead added after framing, before safe-rect clamp)');
});

check('physics-earned overspeed opens farther than ordinary max thrust, then returns smoothly', () => {
  const ordinary = makeZoomEnvelopeState(MAX_SPEED, false);
  const ordinaryDistance = settleCameraDistance(ordinary.state, ordinary.camera);

  const earned = makeZoomEnvelopeState(MAX_SPEED * 2, true);
  const earnedDistance = settleCameraDistance(earned.state, earned.camera);
  assert.ok(earnedDistance >= ordinaryDistance * 1.12,
    `physics-earned 2x speed should open at least 12% farther (${earnedDistance.toFixed(3)} vs ` +
    `${ordinaryDistance.toFixed(3)} WU)`);

  publishVelocityLanguage(
    earned.state,
    velocityBandDrive(MAX_SPEED * 2, MAX_SPEED, false, false, false),
    null,
  );
  const returnSamples = [];
  for (let i = 0; i < 60; i++) {
    earned.camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    returnSamples.push(cameraDistance(earned.state, earned.camera));
  }
  // Ease bound is derived from the deliberate chase zoom rate (camera.js ZOOM_LERP = 4.0/s:
  // one 60 Hz frame closes 1-e^(-4/60) ~= 6.4% of the remaining gap). With the current earned
  // range the gap is ~44% of the earned distance, so a healthy first frame lands at ~97.1%.
  // 0.96 keeps margin over that while still catching a true cut (which would land at/below the
  // ~56% ordinary level) or a doubled zoom rate (~94.5%). Do not tighten past 0.97 without also
  // slowing ZOOM_LERP — the two pins share one time constant.
  assert.ok(returnSamples[0] > earnedDistance * 0.96,
    'clearing earned provenance must ease rather than snap the camera inward on one frame');
  assert.ok(returnSamples[12] < earnedDistance - 0.5 && returnSamples[12] > ordinaryDistance,
    'the return should make visible progress while retaining an intermediate composition');
  for (let i = 1; i < returnSamples.length; i++) {
    assert.ok(returnSamples[i] <= returnSamples[i - 1] + 0.02,
      `return path must not rebound outward (${returnSamples[i - 1].toFixed(3)} -> ` +
      `${returnSamples[i].toFixed(3)} WU at sample ${i})`);
  }
  for (let i = 0; i < 360; i++) earned.camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  const settledReturn = cameraDistance(earned.state, earned.camera);
  assert.ok(Math.abs(settledReturn - ordinaryDistance) < 0.5,
    `camera should settle back to ordinary framing (${settledReturn.toFixed(3)} vs ` +
    `${ordinaryDistance.toFixed(3)} WU)`);
});

check('motionReduce suppresses the earned pullback but retains ordinary max-speed framing', () => {
  const ordinary = makeZoomEnvelopeState(MAX_SPEED, false);
  const ordinaryDistance = settleCameraDistance(ordinary.state, ordinary.camera);
  const earnedReduced = makeZoomEnvelopeState(MAX_SPEED * 2, true, false);
  assert.equal(earnedReduced.state.render.velocityLanguage.drive.exceptionalSpeed, 0.5,
    'precondition: prior frame carries an earned midpoint scalar');
  // Accessibility changes before feel publishes its next record. Camera must consult the current
  // setting and suppress this one-frame-old earned scalar immediately, retaining ordinary framing.
  earnedReduced.state.settings.video.motionReduce = true;
  const earnedReducedDistance = settleCameraDistance(earnedReduced.state, earnedReduced.camera);
  assert.ok(Math.abs(earnedReducedDistance - ordinaryDistance) < 0.5,
    `motionReduce should suppress only the earned extension and retain ordinary max framing ` +
    `(${earnedReducedDistance.toFixed(3)} vs ${ordinaryDistance.toFixed(3)} WU)`);
});

check('stale exceptional records never transfer between player owners', () => {
  const ordinary = makeZoomEnvelopeState(MAX_SPEED * 2, false);
  const ordinaryDistance = settleCameraDistance(ordinary.state, ordinary.camera);
  const stale = makeZoomEnvelopeState(MAX_SPEED * 2, true, false, 2);
  const staleDistance = settleCameraDistance(stale.state, stale.camera);
  assert.ok(Math.abs(staleDistance - ordinaryDistance) < 0.5,
    `mismatched record owner must retain ordinary framing (${staleDistance.toFixed(3)} vs ` +
    `${ordinaryDistance.toFixed(3)} WU)`);
});

check('camera lead is ZERO under motionReduce (the prompt requirement, end-to-end)', () => {
  // motionReduce forces the published cameraLeadWU to 0 (section 2). The camera reads the record
  // verbatim, so the focus offset under motionReduce must equal the no-lead offset exactly — proving
  // the lead respects motionReduce without the camera lane re-deriving or second-guessing the field.
  const extremeMRDrive = velocityBandDrive(VL_TAPER_END * MAX_SPEED, MAX_SPEED, false, true);
  assert.equal(extremeMRDrive.cameraLeadWU, 0, 'precondition: motionReduce drive must publish lead 0');

  const mrState = makeState(true, extremeMRDrive);
  const mrCam = createChaseCamera(mrState.state);
  const mrOffset = steadyFocusOffset(mrState.state, mrCam);

  // The silent baseline (band 0, no motionReduce) from the previous check is the no-lead reference.
  // Under motionReduce the focus offset equals it: the lead contributed nothing.
  const silentDrive = velocityBandDrive(0.5 * MAX_SPEED, MAX_SPEED, false, false);
  const silentState = makeState(false, silentDrive);
  const silentCam = createChaseCamera(silentState.state);
  const silentOffset = steadyFocusOffset(silentState.state, silentCam);

  const delta = mrOffset - silentOffset;
  assert.ok(Math.abs(delta) < 0.5,
    `motionReduce focus offset ${mrOffset.toFixed(3)} differs from no-lead baseline ${silentOffset.toFixed(3)} ` +
    `by ${delta.toFixed(3)} — camera lead must contribute ZERO under motionReduce`);
});

check('absent record (nothing published) adds no lead over ordinary framing and shake at zero', () => {
  // Fail-safe, today's rule: if feel.js has not yet published (first frame, docked, or a future
  // code path that skips the publisher), the published lead falls back to 0 and the camera shows
  // ORDINARY framing — not a crash and not a stuck lead. Ordinary framing is the cameraFraming
  // brain (src/render/cameraFraming.js): its playerSpring feed-forwards px + vel*followLag, so at
  // this fixture's velocity the steady focus legitimately sits ahead of the hull (~10.3 WU at
  // 60 WU/s), clamped to the safe rect. The old pin demanded dead-centre (< 1.0 WU), which was
  // the deleted chase composition damping directly to the hull — that behaviour no longer exists.
  // The durable rule is equality with the silent (band-0, lead 0) baseline at the same velocity.
  // R10: camera shake is gone — no trauma surface remains to exercise, and camera trauma stays
  // identically 0 through ordinary steering.
  const { state } = makeState(false, null);
  assert.equal(state.render, undefined, 'precondition: nothing published');
  const cam = createChaseCamera(state);
  const absentOffset = steadyFocusOffset(state, cam);
  const silentDrive = velocityBandDrive(0.5 * MAX_SPEED, MAX_SPEED, false, false);
  assert.equal(silentDrive.cameraLeadWU, 0, 'precondition: silent baseline publishes no lead');
  const silent = makeState(false, silentDrive);
  const silentOffset = steadyFocusOffset(silent.state, createChaseCamera(silent.state));
  assert.ok(Math.abs(absentOffset - silentOffset) < 0.5,
    `absent record offset ${absentOffset.toFixed(3)} must match ordinary-framing baseline ` +
    `${silentOffset.toFixed(3)} (cameraFraming playerSpring vel*followLag feed-forward, safe-rect clamped; ` +
    'absent record adds no published lead over it — no stuck lead, no crash)');
  assert.equal(state.camera.trauma, 0, 'R10: camera shake is gone — steering never raises camera trauma');
});

// ================================================================================================
if (failures.length > 0) {
  console.error(`\nFAIL check:camera:velocity-language — ${failures.length} failing group(s)`);
  process.exit(1);
}
console.log('\nPASS check:camera:velocity-language');
