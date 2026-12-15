// U13 / WF-15 — combat camera legibility during boost, dodges, and a dense pack.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import {
  BOOST_CAMERA_ZOOM_TARGET,
  COMPOSITION_ZOOM_MAX,
  createChaseCamera,
  stepBoostZoomFactor,
} from '../src/render/camera.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import {
  addFovPunch,
  feel,
  FOV_PUNCH_CAP,
  FOV_PUNCH_RISE_RATE,
  stepFovPunch,
} from '../src/render/feel.js';

const DT = 1 / 60;
const FOV = 50;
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
    mode: 'flight',
    simTime: 1,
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

  for (let i = 0; i < 180; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  camera.obj.updateMatrixWorld(true);

  const zoom = effectiveZoom(camera.obj, state.camera.focus);
  const width = projectedWidthFraction(camera.obj, player);
  assert.ok(zoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `boosting combat composition zoom ${zoom.toFixed(2)} must stay inside the settled cap`);
  assert.ok(width >= 0.04,
    `boosting player projected width ${(width * 100).toFixed(2)}% must preserve 4% hull legibility`);
});

// ── H2 / H4: composition FOV + conservative minZoom ───────────────────────────

test('H2: the live boost FOV pulse leaves the combat focus and distance steady', (t) => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = attackerShip(2, 100, 25);
  const state = stateWith(player, [attacker]);
  const camera = settleChase(state);
  const beforeFocus = { ...state.camera.focus };
  const beforeZoom = state.camera.displayedZoom;
  const bus = createBus();
  const effects = Object.assign(Object.create(feel), {
    _injectStyle() {},
    _mountVignette() {},
    _ensureHullCrit() { return null; },
    _updateSpeedLines() {},
    _ensureEdge() { return null; },
  });
  state.render = { camera: camera.obj, cameraCtrl: camera };
  effects.init({ state, bus, timeEffects: createTimeEffects(state) });
  t.after(() => effects.destroy());

  bus.emit('ship:boostPreKick', { shipId: player.id, windowS: 0.08 });
  let peakFov = FOV;
  for (let i = 0; i < 30; i++) {
    effects.frame(DT, state, DT);
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    peakFov = Math.max(peakFov, camera.obj.fov);
    assert.ok(Math.hypot(state.camera.focus.x - beforeFocus.x, state.camera.focus.z - beforeFocus.z) < 0.01,
      'the pulse leaves the combat focus steady');
    assert.ok(Math.abs(state.camera.displayedZoom - beforeZoom) < 0.01,
      'the pulse leaves the combat distance steady');
  }
  assert.ok(peakFov > FOV + 1, 'the boost pulse changes the display projection');
});

test('H4: a far attacker widens the live camera and stays inside the safe frame', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = attackerShip(2, 375, 20);
  const state = stateWith(player, [attacker]);
  const camera = settleChase(state);
  assert.ok(state.camera.displayedZoom > 144 * 2, 'the live group fit opens for the far attacker');
  assertInFrame(camera, player, 0.70, 'the pilot');
  assertInFrame(camera, attacker, 0.95, 'the far attacker');
});

test('H3: a brief nearer challenger leaves the live combat frame steady', () => {
  const player = ship(1, 0, 0, 0);
  const a = attackerShip(2, -80, 0);
  const b = attackerShip(3, 90, 0);
  const state = stateWith(player, [a, b]);
  const camera = settleChase(state);
  const before = { ...state.camera.focus };
  b.pos.x = 75;
  for (let i = 0; i < 6; i++) {
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    assert.ok(Math.hypot(state.camera.focus.x - before.x, state.camera.focus.z - before.z) < 5,
      'a brief crossing by the nearer attacker leaves the focus steady');
    assertInFrame(camera, player, 0.70, 'the pilot');
    assertInFrame(camera, a, 0.85, 'the original attacker');
    assertInFrame(camera, b, 0.85, 'the challenger');
  }
});

test('H3: an attacker losing its lock leaves the other attacker safely framed', () => {
  const player = ship(1, 0, 0, 0);
  const left = attackerShip(2, -80, 0);
  const right = attackerShip(3, 95, -25);
  const state = stateWith(player, [left, right]);
  const camera = settleChase(state);
  const before = state.camera.focus.x;

  left.data.combat = { targetId: null, lockTarget: null };
  for (let i = 0; i < 180; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  assert.ok(state.camera.focus.x > before, 'the focus drifts toward the remaining attacker');
  assertInFrame(camera, player, 0.70, 'the pilot');
  assertInFrame(camera, right, 0.90, 'the remaining attacker');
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
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  }
  assertInFrame(camera, player, 0.70, 'the dodging pilot');
  for (const [dx, dz] of [[attacker.radius, 0], [-attacker.radius, 0], [0, attacker.radius], [0, -attacker.radius]]) {
    const edge = { pos: { x: attacker.pos.x + dx, z: attacker.pos.z + dz } };
    assertInFrame(camera, edge, 0.80, 'the attacker hull edge after the dodge');
  }
});

// ── G: group fit lives in the framing (fh2-feel-frame-07) ─────────────────────

function attackerShip(id, x, z, radius = 6) {
  return ship(id, x, z, 1, { combat: { targetId: 1, lockTarget: 1 }, radius });
}

function settleChase(state, frames = 300) {
  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  camera.snapToPlayer();
  for (let i = 0; i < frames; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  camera.obj.updateMatrixWorld(true);
  return camera;
}

function assertInFrame(camera, entity, limit, label) {
  camera.obj.updateMatrixWorld(true);
  const ndc = new THREE.Vector3(entity.pos.x, 0, entity.pos.z).project(camera.obj);
  assert.ok(ndc.z >= -1 && ndc.z <= 1 &&
    Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) <= limit,
    `${label} stays within ${limit} NDC (got ${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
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
  assertInFrame(camera, player, 0.70, 'the pilot');
  for (const ent of pack) assertInFrame(camera, ent, 0.95, `pack member ${ent.id}`);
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

test('G4: the camera settles back to the pilot when a dense pack is defeated', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const pack = [
    attackerShip(2, -210, 40),
    attackerShip(3, 190, -110),
    attackerShip(4, 30, 210),
  ];
  const state = stateWith(player, pack);
  const camera = settleChase(state);
  const wide = state.camera.displayedZoom;
  assert.ok(wide > 144 * 2, 'the live group fit opens for the pack');

  for (const attacker of pack) attacker.alive = false;
  let previous = wide;
  for (let i = 0; i < 300; i++) {
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    const zoom = state.camera.displayedZoom;
    assert.ok(Math.abs(zoom - previous) < 9, 'the view closes without a zoom jump');
    previous = zoom;
  }
  assert.ok(Math.abs(previous - 144) < 1, 'quiet flight returns to the pilot zoom');
  assertInFrame(camera, player, 0.05, 'the pilot at the centre of the settled frame');
});

test('G5: two armed ships on opposite flanks both stay in frame with the pilot centred', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 1000 };
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const flankers = [attackerShip(2, -200, 0), attackerShip(3, 200, 0)];
  const state = stateWith(player, flankers);
  const camera = settleChase(state);

  const diag = camera.zoomDiagnostics();
  assert.equal(diag.framing.groupFit, true,
    `flank pair must engage framing group fit (groupFitZoom=${diag.framing.groupFitZoom})`);
  assert.ok(diag.framing.groupFitZoom <= COMPOSITION_ZOOM_MAX + 1e-6,
    `group fit zoom ${diag.framing.groupFitZoom.toFixed(1)} must stay inside the composition ceiling`);
  assertInFrame(camera, player, 0.70, 'the pilot');
  for (const ent of flankers) assertInFrame(camera, ent, 0.92, `flank attacker ${ent.id}`);
});
