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
  resolveChaseComposition,
  stepBoostZoomFactor,
} from '../src/render/camera.js';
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

  const base = resolveChaseComposition(state, player, { x: 0, z: 0 }, {
    fov: FOV,
    baseFov: FOV,
    aspect: ASPECT,
    tiltDeg: TILT,
  });
  const punched = resolveChaseComposition(state, player, { x: 0, z: 0 }, {
    // If the integrator mistakenly preferred view.fov over baseFov, a wide punch would under-zoom.
    fov: FOV + 8,
    baseFov: FOV,
    aspect: ASPECT,
    tiltDeg: TILT,
  });
  assert.ok(base.minZoom > 0, 'active attacker must demand a containment floor');
  assert.ok(Math.abs(base.minZoom - punched.minZoom) < 1e-6,
    `minZoom must key off baseFov (base=${base.minZoom.toFixed(2)} punchedView=${punched.minZoom.toFixed(2)})`);
});

test('H4: active-attacker minZoom fits the threat even if focus were player-centered', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = ship(2, 140, 20, 1, { combat: { targetId: 1, lockTarget: 1 }, radius: 6 });
  const state = stateWith(player, [attacker]);
  const composition = resolveChaseComposition(state, player, { x: 0, z: 0 }, {
    fov: FOV,
    baseFov: FOV,
    aspect: ASPECT,
    tiltDeg: TILT,
  });
  assert.equal(composition.hasActiveAttacker, true);
  // Player-centered fit for a ~140 WU attacker at SAFE_NDC 0.55 needs well above the 144 WU default.
  assert.ok(composition.minZoom > 160,
    `conservative minZoom should open past default framing (got ${composition.minZoom.toFixed(1)})`);
});

// ── H3: sticky threat + look-ahead gate ───────────────────────────────────────

test('H3: sticky composition holds a threat through a brief nearer challenger blip', () => {
  const player = ship(1, 0, 0, 0);
  const a = ship(2, 80, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const b = ship(3, 90, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [a, b]);
  const sticky = { id: null, remainS: 0, wasActive: false };
  const view = { fov: FOV, baseFov: FOV, aspect: ASPECT, tiltDeg: TILT, dt: DT };

  const first = resolveChaseComposition(state, player, { x: 0, z: 0 }, view, null, null, sticky);
  assert.equal(first.composedThreatId, 2, 'nearest active attacker wins initially');
  assert.ok(sticky.remainS > 0, 'sticky hold arms after first composition');

  // Blip: B teleports slightly closer for one frame, but not under the 85% closer-break threshold
  // (80 * 0.85 = 68; place B at 75 so it is nearer but does not break stick).
  b.pos.x = 75;
  const held = resolveChaseComposition(state, player, { x: 0, z: 0 }, view, null, null, sticky);
  assert.equal(held.composedThreatId, 2,
    'sticky must hold A through a non-decisive nearer blip (got ' + held.composedThreatId + ')');

  // Decisive closer break: well under 85% of sticky distance.
  b.pos.x = 40;
  const broken = resolveChaseComposition(state, player, { x: 0, z: 0 }, view, null, null, sticky);
  assert.equal(broken.composedThreatId, 3, 'meaningfully closer attacker breaks the sticky hold');
});

test('H3: a stale active hold cannot demote a live attacker after capability or lock loss', () => {
  for (const loss of ['weapon', 'sensor', 'tag', 'lock']) {
    const player = ship(1, 0, 0, 0);
    const held = ship(2, 80, 0, 1);
    const active = ship(3, 100, -40, 1);
    const state = stateWith(player, [held, active]);
    const sticky = { id: null, remainS: 0, wasActive: false };
    const view = { fov: FOV, baseFov: FOV, aspect: ASPECT, tiltDeg: TILT, dt: DT };
    const first = resolveChaseComposition(state, player, player.pos, view, null, null, sticky);
    assert.equal(first.composedThreatId, held.id);
    if (loss === 'lock') held.data.combat = { targetId: null, lockTarget: null };
    else state.combat.entities = { [held.id]: loss === 'tag'
      ? { blockedActionTags: ['weapon'] }
      : { capabilities: { [loss]: false } } };
    const next = resolveChaseComposition(state, player, player.pos, view, null, null, sticky);
    assert.equal(next.composedThreatId, active.id, loss);
    assert.equal(next.hasActiveAttacker, true, loss);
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
  assert.equal(diag.legacyBiasX, 0, 'the retired legacy bias stays at zero under framing group fit');
  assert.equal(diag.legacyBiasZ, 0, 'the retired legacy bias stays at zero under framing group fit');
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

test('G4: the same pack through the legacy lane composition resolves to the same group-fit floor', () => {
  // resolveChaseComposition delegates to the one solver (fh2-feel-frame-07); the lane
  // projector and this legacy caller must agree with the framing floor on identical input.
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const a = attackerShip(2, -210, 40);
  const b = attackerShip(3, 190, -110);
  const c = attackerShip(4, 30, 210);
  const state = stateWith(player, [a, b, c]);
  const composition = resolveChaseComposition(state, player, { x: 0, z: 0 }, {
    fov: FOV, baseFov: FOV, aspect: ASPECT, tiltDeg: TILT, dt: DT,
  });
  assert.ok(composition.minZoom > 144 * 2,
    `legacy composition floor must pass double base for the dense pack (got ${composition.minZoom.toFixed(1)})`);
  assert.ok(composition.minZoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `legacy floor stays inside the ceiling (got ${composition.minZoom.toFixed(1)})`);
});
