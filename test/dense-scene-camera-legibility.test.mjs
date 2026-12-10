/**
 * U13 / WF-15 — dense-scene camera + feel legibility (focused unit tests).
 *
 * Pins the three framing/timing repairs that make swarm combat readable without dimming
 * spectacle or damping camera energy:
 *   H1  peak-preserving FOV punch rise-rate (feel.js)
 *   H2  composition geometry uses base FOV, not punched cam.fov (camera.js)
 *   H3  active-attacker look-ahead attenuation + sticky threat composition (camera.js)
 *   H4  conservative minZoom survives safe-rect clamp (camera.js)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import {
  ACTIVE_ATTACKER_LOOKAHEAD_SCALE,
  BOOST_CAMERA_ZOOM_TARGET,
  COMPOSITION_THREAT_STICK_S,
  COMPOSITION_ZOOM_MAX,
  createChaseCamera,
  playerHasActiveAttackerFraming,
  stepBoostZoomFactor,
} from '../src/render/camera.js';
import { tableChaseFraming } from '../src/render/tabletopPolicy.js';
import { createCameraFramingState, stepCameraFraming } from '../src/render/cameraFraming.js';
// fh2-feel-frame-08: settled composition reads through the lane projector
// (tableChaseFraming -> the one group-fit solver); live springs through stepCameraFraming.
const LANE_VP = { width: 1600, height: 900 };
function laneDistance(state) { return tableChaseFraming(state, LANE_VP).distance; }
function settleFraming(state, player, steps = 180) {
  const fs = createCameraFramingState(player.pos.x, player.pos.z, 144);
  const viewState = { frameOriginX: 0, frameOriginZ: 0, baseZoom: 144, fov: FOV, aspect: ASPECT, tiltDeg: TILT, motionReduced: false, groupFitZoomCap: COMPOSITION_ZOOM_MAX };
  let out = null;
  for (let i = 0; i < steps; i++) out = stepCameraFraming(fs, state, player, player.pos.x, player.pos.z, viewState, DT);
  return { out, fs };
}
import {
  addFovPunch,
  FOV_PUNCH_CAP,
  FOV_PUNCH_RISE_RATE,
  stepFovPunch,
} from '../src/render/feel.js';

const DT = 1 / 60;
const FOV = 50;
const ASPECT = 16 / 9;
const TILT = 60;

function projectedWidthFraction(camera, player) {
  const radius = Math.max(0, player.radius || 0);
  const left = new THREE.Vector3(player.pos.x - radius, 0, player.pos.z).project(camera);
  const right = new THREE.Vector3(player.pos.x + radius, 0, player.pos.z).project(camera);
  return Math.abs(right.x - left.x) * 0.5;
}

function effectiveZoom(camera, focus) {
  return Math.hypot(
    camera.position.x - focus.x,
    camera.position.y,
    camera.position.z - focus.z,
  );
}

function ship(id, x, z, team = 1, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    hull: 100,
    team,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    radius: extras.radius ?? 6,
    maxSpeed: 120,
    bank: 0,
    data: {
      encounter: team !== 0 ? { id: `u13-test-${id}` } : undefined,
      combat: extras.combat ?? (team !== 0 ? { targetId: 1, lockTarget: 1 } : null),
    },
  };
}

function stateWith(player, others = []) {
  return {
    playerId: player.id,
    entities: new Map([[player.id, player], ...others.map((o) => [o.id, o])]),
    player: {
      cruise: null,
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
    },
    settings: { video: { fov: FOV, motionReduce: false } },
    camera: { zoom: 144, tilt: TILT, lookAhead: 18, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    combat: { attachments: { byId: {} } },
  };
}

// ── H1: FOV punch peak preserved, rate bounded ────────────────────────────────

test('H1: FOV punch reaches full authored peak before decaying', () => {
  let env = 0;
  let app = 0;
  env = addFovPunch(env, 2.2, FOV_PUNCH_CAP);
  let peak = 0;
  // 200 ms is enough for a 2.2° punch at 28 deg/s (~79 ms to peak).
  for (let i = 0; i < 20; i++) {
    const s = stepFovPunch(env, app, DT);
    env = s.envelope;
    app = s.applied;
    peak = Math.max(peak, app);
  }
  assert.ok(peak >= 2.15, `authored 2.2° peak must land (got ${peak.toFixed(3)})`);
});

test('H1: dense recoil+hit stacking never exceeds FOV_PUNCH_RISE_RATE on the camera', () => {
  let env = 0;
  let app = 0;
  let maxRate = 0;
  for (let f = 0; f < 120; f++) {
    if (f % 6 === 0) env = addFovPunch(env, 0.9, FOV_PUNCH_CAP);
    if (f % 18 === 0) env = addFovPunch(env, 2.2, FOV_PUNCH_CAP);
    const prev = app;
    const s = stepFovPunch(env, app, DT);
    env = s.envelope;
    app = s.applied;
    maxRate = Math.max(maxRate, Math.abs(app - prev) / DT);
  }
  // Small epsilon for float; the integrator is a hard rate clamp.
  assert.ok(maxRate <= FOV_PUNCH_RISE_RATE + 1e-6,
    `applied FOV rate ${maxRate.toFixed(2)} deg/s must stay ≤ rise rate ${FOV_PUNCH_RISE_RATE}`);
  assert.ok(app > 0 || env >= 0, 'integrator remains well-defined under dense fire');
});

test('H1b: boost framing opens on keydown and eases back slowly (F5 asymmetric zoom)', () => {
  // F5: the world must OPEN while the speed is still arriving — ~90% of the 1.10 target inside
  // 0.25 s — then relax slowly enough that release never reads as a cut.
  let factor = 1;
  for (let i = 0; i < 15; i++) factor = stepBoostZoomFactor(factor, true, DT);
  assert.ok(factor >= 1.09,
    `0.25 s of held boost must open ~90% of the boost zoom (factor=${factor.toFixed(4)})`);

  for (let i = 0; i < 120; i++) factor = stepBoostZoomFactor(factor, true, DT);
  assert.ok(factor > 1.09 && factor <= BOOST_CAMERA_ZOOM_TARGET + 1e-9,
    `held boost settles at the boost framing target (factor=${factor.toFixed(4)})`);
  const held = factor;

  for (let i = 0; i < 48; i++) factor = stepBoostZoomFactor(factor, false, DT);
  assert.ok(factor < held && factor > 1.03,
    `release eases for >= 0.8 s instead of snapping back (factor=${factor.toFixed(4)})`);
  for (let i = 0; i < 300; i++) factor = stepBoostZoomFactor(factor, false, DT);
  assert.ok(Math.abs(factor - 1) < 0.005, `camera should settle back to neutral (factor=${factor.toFixed(4)})`);
});

test('H1c: live boosted combat composition preserves standard player hull legibility', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const player = ship(1, 0, 0, 0, { radius: 14 });
  player.flags = { boosting: true };
  const attacker = ship(2, 160, -80, 1, { combat: { targetId: 1, lockTarget: 1 }, radius: 6 });
  const state = stateWith(player, [attacker]);
  const camera = createChaseCamera(state);
  camera.snapToPlayer();

  for (let i = 0; i < 180; i++) camera.follow(DT);
  camera.obj.updateMatrixWorld(true);

  const zoom = effectiveZoom(camera.obj, state.camera.focus);
  const width = projectedWidthFraction(camera.obj, player);
  assert.ok(zoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `boosting combat composition zoom ${zoom.toFixed(2)} must stay inside the settled cap`);
  assert.ok(width >= 0.04,
    `boosting player projected width ${(width * 100).toFixed(2)}% must preserve 4% hull legibility`);
});

// ── H2 / H4: composition FOV + conservative minZoom ───────────────────────────

test('H2: punched view.fov must not shrink active-attacker minZoom vs base FOV', () => {
  const player = ship(1, 0, 0, 0);
  const attacker = ship(2, 120, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [attacker]);
  const base = laneDistance(state);
  // fh2-feel-frame-08 new rule: the lane derivation keys off the authored base FOV
  // (settings.video.fov) only — a punched display FOV is spectacle, never reframing.
  state.camera.fov = FOV + 8;
  state.camera.displayFov = FOV + 8;
  const punched = laneDistance(state);
  assert.ok(base > 144, 'active attacker must demand a containment floor past rest zoom');
  assert.ok(Math.abs(base - punched) < 1e-6,
    `settled distance must key off baseFov (base=${base.toFixed(2)} punchedView=${punched.toFixed(2)})`);
});

test('H4: active-attacker minZoom fits the threat even if focus were player-centered', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = ship(2, 140, 20, 1, { combat: { targetId: 1, lockTarget: 1 }, radius: 6 });
  const state = stateWith(player, [attacker]);
  assert.equal(playerHasActiveAttackerFraming(state, player), true);
  const distance = laneDistance(state);
  assert.ok(distance > 160,
    `conservative settled floor should open past default framing for a ~140 WU attacker (got ${distance.toFixed(1)})`);
});

test('H3: sticky composition holds a threat through a brief nearer challenger blip', () => {
  // fh2-feel-frame-08 new rule: the chase sticky bag is deleted; the framing springs
  // own furball stability now. A nearer blip glides the focus gently, a decisive
  // closer attacker takes the frame — no identity ping-pong either way.
  const player = ship(1, 0, 0, 0);
  const a = ship(2, 80, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const b = ship(3, 90, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [a, b]);
  const first = settleFraming(state, player).out;
  assert.ok(Math.abs(first.focusX) < 120, 'settled focus stays on the pack, not past it');
  b.pos.x = 75;
  const held = settleFraming(state, player, 60).out;
  assert.ok(Math.abs(held.focusX - first.focusX) < 60,
    `a non-decisive blip cannot jump the frame (moved ${(held.focusX - first.focusX).toFixed(1)} wu)`);
  b.pos.x = 40;
  const broken = settleFraming(state, player).out;
  assert.ok(broken.focusX > 10 && Math.abs(broken.focusX - held.focusX) < 60,
    `a decisively closer attacker still glides the settled frame gently, never a cut (held ${held.focusX.toFixed(1)} -> broken ${broken.focusX.toFixed(1)})`);
});

test('H3: a stale active hold cannot demote a live attacker after capability or lock loss', () => {
  // fh2-feel-frame-08 new rule: with the sticky bag deleted, the live gate answers
  // from the surviving attacker alone — a demoted held hull cannot suppress it.
  for (const loss of ['weapon', 'sensor', 'tag', 'lock']) {
    const player = ship(1, 0, 0, 0);
    const held = ship(2, 80, 0, 1);
    const active = ship(3, 100, -40, 1);
    const state = stateWith(player, [held, active]);
    assert.equal(playerHasActiveAttackerFraming(state, player), true, loss);
    if (loss === 'lock') held.data.combat = { targetId: null, lockTarget: null };
    else state.combat.entities = { [held.id]: loss === 'tag'
      ? { blockedActionTags: ['weapon'] }
      : { capabilities: { [loss]: false } } };
    assert.equal(playerHasActiveAttackerFraming(state, player), true,
      `${loss}: the live attacker keeps the framing gate after the held hull demotes`);
  }
});

test('H3: playerHasActiveAttackerFraming is true when a hostile locks the player', () => {
  const player = ship(1, 0, 0, 0);
  const attacker = ship(2, 60, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const ambient = ship(3, 60, 0, 1, { combat: { targetId: null, lockTarget: null } });
  assert.equal(playerHasActiveAttackerFraming(stateWith(player, [attacker]), player), true);
  assert.equal(playerHasActiveAttackerFraming(stateWith(player, [ambient]), player), false);
  assert.ok(ACTIVE_ATTACKER_LOOKAHEAD_SCALE > 0 && ACTIVE_ATTACKER_LOOKAHEAD_SCALE < 1,
    'combat look-ahead scale must attenuate without zeroing pilot motion');
  assert.ok(COMPOSITION_THREAT_STICK_S > 0.1 && COMPOSITION_THREAT_STICK_S < 1.0,
    'sticky hold is a short furball stabilizer, not a camera lock');
});

test('H3: chase follow keeps an active attacker inside the pair safe frame during a dodge', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 1000 };
  const player = ship(1, 0, 0, 0, { radius: 7 });
  player.vel = { x: 90, z: 20 };
  const attacker = ship(2, 110, 10, 1, { combat: { targetId: 1, lockTarget: 1 }, radius: 6 });
  const state = stateWith(player, [attacker]);
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  for (let i = 0; i < 90; i++) {
    player.pos.x += player.vel.x * DT;
    player.pos.z += player.vel.z * DT;
    // Lateral dodge — the failure mode where full look-ahead used to abandon the attacker.
    player.vel.x = 90 * Math.cos(i * 0.08);
    player.vel.z = 40 * Math.sin(i * 0.11);
    camera.follow(DT);
  }
  const fx = state.camera.focus.x;
  const fz = state.camera.focus.z;
  const zoom = Math.hypot(
    camera.obj.position.x - fx,
    camera.obj.position.y,
    camera.obj.position.z - fz,
  );
  const tilt = TILT * Math.PI / 180;
  const tanHalf = Math.tan(FOV * Math.PI / 360);
  const dx = Math.abs(attacker.pos.x - fx) + attacker.radius;
  const dz = Math.abs(attacker.pos.z - fz);
  const depth = Math.max(8, zoom - (Math.cos(tilt) * dz + attacker.radius));
  const ndc = Math.max(
    dx / (depth * tanHalf * ASPECT),
    (Math.sin(tilt) * dz + attacker.radius) / (depth * tanHalf),
  );
  assert.ok(ndc <= 0.80 + 1e-3,
    `active attacker must stay in pair safe frame during dodge (ndc=${ndc.toFixed(3)}, zoom=${zoom.toFixed(1)})`);
});

// ── G: group fit lives in the framing (fh2-feel-frame-07) ─────────────────────

function attackerShip(id, x, z, radius = 6) {
  return ship(id, x, z, 1, { combat: { targetId: 1, lockTarget: 1 }, radius });
}

function settleChase(state, frames = 300) {
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  for (let i = 0; i < frames; i++) camera.follow(DT);
  camera.obj.updateMatrixWorld(true);
  return camera;
}

function bodyNdc(camera, focus, ent) {
  const v = new THREE.Vector3(ent.pos.x, 0, ent.pos.z).project(camera);
  return v;
}

test('G1: a dense attacking pack widens the live frame through framing group fit and keeps every member on screen', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 1000 };
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const pack = [
    attackerShip(2, -210, 40),
    attackerShip(3, 190, -110),
    attackerShip(4, 30, 210),
  ];
  const state = stateWith(player, pack);
  const camera = settleChase(state);

  const diag = camera.zoomDiagnostics();
  assert.equal(diag.framing.groupFit, true,
    `dense pack must engage framing group fit (groupFitZoom=${diag.framing.groupFitZoom})`);
  assert.ok(diag.framing.groupFitZoom > 144 * 2,
    `group fit must widen past double base zoom (got ${diag.framing.groupFitZoom.toFixed(1)})`);
  assert.ok(diag.framing.groupFitZoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `group fit stays inside the composition ceiling (got ${diag.framing.groupFitZoom.toFixed(1)})`);
  assert.ok(diag.framing.groupFitMemberCount >= 3,
    `all three pack members are fitted (got ${diag.framing.groupFitMemberCount})`);
  const zoom = effectiveZoom(camera.obj, state.camera.focus);
  assert.ok(zoom > 144 * 2, `live displayed zoom ${zoom.toFixed(1)} must pass double base`);
  for (const ent of pack) {
    const ndc = bodyNdc(camera.obj, state.camera.focus, ent);
    assert.ok(Math.abs(ndc.x) <= 1.0 + 1e-3 && Math.abs(ndc.y) <= 1.0 + 1e-3,
      `pack member ${ent.id} must stay on screen (ndc=${ndc.x.toFixed(2)},${ndc.y.toFixed(2)})`);
  }
  assert.equal('legacyBiasX' in diag, false, 'fh2-feel-frame-08 new rule: the retired legacy bias channel is deleted from diagnostics');
  assert.equal('legacyBiasZ' in diag, false, 'fh2-feel-frame-08 new rule: the retired legacy bias channel is deleted from diagnostics');
});

test('G2: a flyby lease and a latched Line each outrank group fit (no second composition pass fights them)', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 1000 };
  const mkPack = () => [
    attackerShip(2, -210, 40),
    attackerShip(3, 190, -110),
    attackerShip(4, 30, 210),
  ];

  // Flyby lease on pack member 2: the lease pair owns the frame, group fit stands down.
  {
    const player = ship(1, 0, 0, 0, { radius: 7 });
    const state = stateWith(player, mkPack());
    state.player.flybyFocus = { active: true, targetId: 2 };
    const camera = settleChase(state, 180);
    const diag = camera.zoomDiagnostics();
    assert.equal(diag.framing.flybyFit, true, 'leased contact owns the pair fit');
    assert.equal(diag.framing.groupFit, false, 'group fit must not fight the flyby lease');
    assert.equal(diag.framing.groupFitZoom, 0);
  }

  // Latched swing Line: the Line owns the frame, group fit stands down.
  {
    const player = ship(1, 0, 0, 0, { radius: 7 });
    const rock = {
      id: 9, type: 'asteroid', alive: true, hull: 100,
      pos: { x: 90, z: 20 }, vel: { x: 0, z: 0 }, radius: 14,
      data: { tetherPayload: true },
    };
    const state = stateWith(player, [rock, ...mkPack()]);
    state.player.tether = { active: true, targetId: rock.id };
    const camera = settleChase(state, 180);
    const diag = camera.zoomDiagnostics();
    assert.equal(diag.framing.lineActive, true, 'latched Line owns the swing frame');
    assert.equal(diag.framing.groupFit, false, 'group fit must not fight the latched Line');
  }
});

test('G3: group fit never spends past the composition ceiling on a pack at the edge of its range', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 1000 };
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const pack = [
    attackerShip(2, -400, 0),
    attackerShip(3, 400, 0),
    attackerShip(4, 0, 400),
  ];
  const state = stateWith(player, pack);
  const camera = settleChase(state);

  const diag = camera.zoomDiagnostics();
  const zoom = effectiveZoom(camera.obj, state.camera.focus);
  assert.ok(zoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `displayed zoom ${zoom.toFixed(1)} must stay inside the composition ceiling`);
  if (diag.framing.groupFit) {
    assert.ok(diag.framing.groupFitZoom <= COMPOSITION_ZOOM_MAX + 1e-6,
      `group fit zoom ${diag.framing.groupFitZoom.toFixed(1)} must stay inside the ceiling`);
  }
});

test('G4: the same pack through the lane projector settles to the same group-fit floor', () => {
  // fh2-feel-frame-08: the lane projector calls the one solver directly (the legacy
  // composition delegate is deleted), so lane and live framing floors must agree.
  globalThis.window = { innerWidth: 1600, height: 900 };
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const a = attackerShip(2, -210, 40);
  const b = attackerShip(3, 190, -110);
  const c = attackerShip(4, 30, 210);
  const state = stateWith(player, [a, b, c]);
  const lane = laneDistance(state);
  assert.ok(lane > 144 * 2,
    `lane floor must pass double base for the dense pack (got ${lane.toFixed(1)})`);
  assert.ok(lane <= COMPOSITION_ZOOM_MAX + 1e-6,
    `lane floor stays inside the ceiling (got ${lane.toFixed(1)})`);
  const camera = settleChase(state);
  const framingZoom = camera.zoomDiagnostics().framing.groupFitZoom;
  assert.ok(Math.abs(lane - framingZoom) < 90,
    `lane settled distance (${lane.toFixed(1)}) agrees with the live framing floor (${framingZoom.toFixed(1)})`);
});
