import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { writeLeanTurnRecords } from '../src/core/leanTurnPublish.js';
import { createSimEventRing } from '../src/core/simEventRing.js';
import { restoreLeanPayload } from '../src/core/simGameplayFactChannel.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import {
  CAMERA_FRAMING_CONFIG,
  normalizeCameraFramingOptions,
  resolveCameraFramingOptions,
} from '../src/data/cameraFraming.js';
import {
  createCriticalSpring,
  clampFocusOffsetToScreenFraction,
  groundScreenSpanAtFocus,
  loadShareOfPair,
  projectGroundPointNdc,
  requiredLineSwingZoom,
  stepCriticalSpring,
} from '../src/render/cameraFraming.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import {
  COMPOSITION_ZOOM_MAX,
  applyMasslineReleaseCameraCue,
  createChaseCamera,
} from '../src/render/camera.js';
import { applyEntityVitals } from '../src/sim/runtime/simReadModel.js';
import { entityVitalsOf } from '../scripts/lib/simWorkerHost.mjs';
import { CameraDirectorMode } from '../src/render/cameraDirector.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { feel } from '../src/render/feel.js';
import { createCameraGate } from '../src/render/shakeAdmission.js';

const DT = 1 / 60;
const FOV = 50;
const VIEWPORT = { innerWidth: 1600, innerHeight: 900 };
const ASPECT = VIEWPORT.innerWidth / VIEWPORT.innerHeight;
const TILT_DEG = 60;

function makeRig({ zoom = 144, options = null, motionReduce = false, withBus = false } = {}) {
  const player = {
    id: 1,
    type: 'ship',
    isPlayer: true,
    alive: true,
    team: 0,
    hull: 400,
    hullMax: 400,
    radius: 6,
    maxSpeed: 120,
    bank: 0,
    rot: 0,
    pos: { x: 0, z: 0 },
    prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    flags: { boosting: false },
    data: {},
  };
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 0,
    tick: 0,
    timeScale: 1,
    settings: {
      video: { fov: FOV, motionReduce },
      accessibility: { flashReduce: false },
    },
    ui: { screenStack: [], docked: false },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    entities: new Map([[1, player]]),
    player: {
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
      masslineImpacts: null,
    },
    combat: { attachments: { byId: {} } },
    camera: {
      zoom,
      tilt: TILT_DEG,
      lookAhead: null,
      lerp: 6,
      trauma: 0,
      ...(options ? { options } : null),
    },
    input: { aimWorld: null },
    render: {},
  };
  state.render.cameraGate = createCameraGate();
  const bus = createBus();
  const cam = createChaseCamera(state, VIEWPORT, null, withBus ? bus : null);
  state.render.cameraCtrl = cam;
  state.render.camera = cam.obj;
  const timeEffects = createTimeEffects(state);
  const feelHost = Object.create(feel);
  feelHost._injectStyle = () => {};
  feelHost._mountVignette = () => {};
  feelHost._ensureVignette = () => null;
  feelHost._ensureHullCrit = () => null;
  feelHost._updateSpeedLines = () => {};
  const edge = { style: {}, isConnected: true };
  feelHost._ensureEdge = () => edge;
  feelHost.init({ state, bus, timeEffects });
  feelHost._edgeEl = edge;

  cam.snapToPlayer();
  return { state, player, cam, bus, feelHost };
}

function projectNdc(cameraObj, x, z) {
  cameraObj.updateMatrixWorld(true);
  const v = new THREE.Vector3(x, 0, z).project(cameraObj);
  return { x: v.x, y: v.y, z: v.z };
}

test('CX-019 combined screen offset cap uses exact tilted projection at applied zoom', () => {
  const out = { x: 0, z: 0, clamped: false, screenFraction: 0, projection: {} };
  for (const [focusX, focusZ] of [[240, -130], [0, 400]]) {
    const result = clampFocusOffsetToScreenFraction(focusX, focusZ, 0, 0, 144, FOV, ASPECT, TILT_DEG, 0.20, out);
    assert.equal(result.clamped, true);
    projectGroundPointNdc(0, 0, result.x, result.z, 144, FOV, ASPECT, TILT_DEG, result.projection);
    const screenFraction = Math.hypot(result.projection.ndcX * 0.5, result.projection.ndcY * 0.5);
    assert.ok(Math.abs(screenFraction - 0.20) < 1e-5, `combined offset must land at 20% of picture (got ${screenFraction})`);
  }
});

function cameraRollRadians(cameraObj) {
  // For zero camera rotation on a tilted top-down lookAt, camera local right (+X) has zero Y component.
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraObj.quaternion);
  return Math.asin(Math.max(-1, Math.min(1, right.y)));
}

function spawnHostile(state, id, x, z, vx = 0, vz = 0, opts = {}) {
  const ent = {
    id,
    type: opts.type || 'ship',
    alive: true,
    team: 1,
    hull: 100,
    hullMax: 100,
    radius: opts.radius ?? 6,
    pos: { x, z },
    prevPos: { x, z },
    vel: { x: vx, z: vz },
    data: {
      encounter: { id: 'cx019-fight' },
      combat: opts.targetingPlayer === false ? null : { targetId: 1, lockTarget: 1 },
      intent: opts.imminentFire ? { fire: true } : null,
    },
  };
  state.entities.set(id, ent);
  return ent;
}

function spawnRock(state, id, x, z, radius = 14) {
  const rock = {
    id,
    type: 'asteroid',
    alive: true,
    team: 0,
    mass: 180,
    radius,
    pos: { x, z },
    prevPos: { x, z },
    vel: { x: 0, z: 0 },
    data: { tetherPayload: true },
  };
  state.entities.set(id, rock);
  return rock;
}

// ── 1. Critically damped spring & data-file contract ──────────────────────────

test('CX-019 critically damped spring settles smoothly without overshoot (~90% at settleS)', () => {
  const s = createCriticalSpring(0);
  let prev = 0;
  let maxVal = 0;
  for (let i = 0; i < 48; i++) { // 48 frames = 0.80 s
    const v = stepCriticalSpring(s, 1.0, 0.80, DT);
    assert.ok(v >= prev - 1e-12, `monotone approach without oscillation at step ${i}`);
    prev = v;
    maxVal = Math.max(maxVal, v);
  }
  assert.ok(prev >= 0.88 && prev <= 0.92, `expected ~90% settled at 0.80 s (got ${prev.toFixed(4)})`);
  for (let i = 0; i < 180; i++) {
    const v = stepCriticalSpring(s, 1.0, 0.80, DT);
    maxVal = Math.max(maxVal, v);
  }
  assert.ok(maxVal <= 1.0 + 1e-6, `critically damped spring must never overshoot (max=${maxVal})`);
});

test('CX-019 options config supports leadAhead on/off and zoomBand clamping for Settings hookup', () => {
  const defaults = normalizeCameraFramingOptions();
  assert.equal(defaults.leadAhead, true);
  assert.equal(defaults.zoomBand, 0.15);

  const clamped = normalizeCameraFramingOptions({ leadAhead: false, zoomBand: 0.9 });
  assert.equal(clamped.leadAhead, false);
  assert.equal(clamped.zoomBand, 0.25);

  const zeroBand = normalizeCameraFramingOptions({ zoomBand: -0.5 });
  assert.equal(zeroBand.zoomBand, 0);

  const { state, cam } = makeRig();
  cam.setFramingOptions({ leadAhead: false, zoomBand: 0.10 });
  assert.deepEqual(cam.getFramingOptions(), { leadAhead: false, zoomBand: 0.10 });

  // Settings override takes precedence when CX-058 wires state.settings.video.
  state.settings.video.cameraLeadAhead = true;
  state.settings.video.cameraZoomBand = 0.20;
  assert.deepEqual(resolveCameraFramingOptions(state), { leadAhead: true, zoomBand: 0.20 });
});

// ── 2. Approach B: Velocity lead-ahead up to 6% of screen ────────────────────

test('CX-019 velocity lead-ahead shifts 6% of the screen in travel direction and respects leadAhead=false', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const span = groundScreenSpanAtFocus(144, FOV, ASPECT, TILT_DEG);
  // Fly at full governed cruise speed (210 WU/s) to hit the full lead ceiling.
  player.vel.x = 210;
  player.vel.z = 0;

  for (let i = 0; i < 180; i++) {
    player.prevPos.x = player.pos.x;
    player.pos.x += player.vel.x * DT;
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const leadScreenFrac = (state.camera.focus.x - player.pos.x) / span.screenW;
  assert.ok(
    leadScreenFrac >= 0.05 && leadScreenFrac <= 0.07,
    `lead should reach 5 to 7% of screen width at full speed (got ${(leadScreenFrac * 100).toFixed(2)}%)`,
  );

  // Turning leadAhead off smoothly centers back onto the ship.
  cam.setFramingOptions({ leadAhead: false });
  for (let i = 0; i < 180; i++) {
    player.prevPos.x = player.pos.x;
    player.pos.x += player.vel.x * DT;
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const diag = cam.zoomDiagnostics();
  assert.ok(Math.abs(diag.framing.leadX) < 0.5, `leadX should collapse to 0 when disabled (got ${diag.framing.leadX})`);
});

// ── 3. Approach C: Threat bias within 1.2 screens up to 10% ───────────────────

test('CX-019 threat bias pulls toward centroid of active threats within 1.2 screens, capped at 10%', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const span = groundScreenSpanAtFocus(144, FOV, ASPECT, TILT_DEG);
  // Two active threats east of the player, inside 1.2 screens.
  spawnHostile(state, 20, 140, 20);
  spawnHostile(state, 21, 160, -20);
  // Far hostile beyond 1.2 screens west — must be ignored.
  spawnHostile(state, 22, -span.screenW * 1.6, 0);

  for (let i = 0; i < 180; i++) {
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const diag = cam.zoomDiagnostics();
  assert.equal(diag.framing.activeThreatCount, 2, 'only threats within 1.2 screens participate');
  const biasFrac = Math.hypot(diag.framing.threatBiasX / span.screenW, diag.framing.threatBiasZ / span.screenH);
  assert.ok(diag.framing.threatBiasX > 0, 'bias pulls toward east threat centroid');
  assert.ok(
    biasFrac > 0.04 && biasFrac <= CAMERA_FRAMING_CONFIG.threatBias.maxScreenFraction + 0.005,
    `threat bias must stay <= 10% of screen (got ${(biasFrac * 100).toFixed(2)}%)`,
  );
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'player stays inside central 70%');
});

// ── 4. Approach E: Fight-extent zoom (~0.8 s); armed flanks past the ±15% band ──
//    ceiling widen through group fit instead of being cropped by the band (new rule).

test('CX-019 fight-extent zoom opens smoothly over ~0.8 s; armed flanks past the band ceiling widen through group fit rather than being cropped by the ±15% clamp (new rule)', () => {
  const baseZoom = 144;
  const { state, cam } = makeRig({ zoom: baseZoom });
  cam.follow({ gameDt: 0, wallDt: 0, steerDt: 0 }, 1); // The fight starts after the opening frame has settled.
  // Place active threats near the viewport edges so fight extent > 80% of view.
  const east = spawnHostile(state, 30, 118, 55);
  const west = spawnHostile(state, 31, -118, -50);

  cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  const startZoom = state.camera.displayedZoom;
  // Step 0.80 s (48 frames)
  for (let i = 0; i < 48; i++) {
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const zoomAt08s = state.camera.displayedZoom;
  // Step another 1.5 s to reach full steady state
  for (let i = 0; i < 90; i++) {
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const settledZoom = state.camera.displayedZoom;

  assert.ok(settledZoom > baseZoom * 1.10, `fight extent should open camera zoom (settled=${settledZoom.toFixed(2)})`);
  assert.ok(settledZoom <= COMPOSITION_ZOOM_MAX + 1e-4, `zoom must stay inside the composition ceiling (settled=${settledZoom.toFixed(2)})`);
  assert.equal(cam.zoomDiagnostics().framing.groupFit, true, 'armed flanks past the band ceiling engage group fit (new rule)');
  for (const [label, ent] of [['east', east], ['west', west]]) {
    const ndc = projectNdc(cam.obj, ent.pos.x, ent.pos.z);
    assert.ok(Math.abs(ndc.x) <= 0.95 && Math.abs(ndc.y) <= 0.95, `${label} flank stays in frame (got ${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
  }
  const progressAt08s = (zoomAt08s - startZoom) / Math.max(1e-6, settledZoom - startZoom);
  assert.ok(progressAt08s >= 0.75 && progressAt08s <= 0.98, `expected smooth ~0.8 s zoom-out (progress=${progressAt08s.toFixed(3)})`);
});

// A close imminent attacker must not blind the group-fit gate to a wider flanker that the
// group roster (not the smaller threat pool) carries: the flanker sits past 1.2 screens so
// it never enters the threat pool, yet inside the group-fit range locked on the player.
test('group-fit gate counts the group roster offscreen flanker even when a close attacker is imminent', () => {
  const { state, cam } = makeRig({ zoom: 144 });
  spawnHostile(state, 33, 55, 0); // close, locked: makes imminentCount positive
  const flanker = spawnHostile(state, 34, 0, 200); // locked, past the threat pool, offscreen at the band ceiling

  for (let i = 0; i < 180; i++) {
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }
  const diag = cam.zoomDiagnostics().framing;
  assert.ok(diag.imminentThreatCount >= 1, `close attacker is imminent (got ${diag.imminentThreatCount})`);
  assert.equal(diag.activeThreatCount, 1, 'the flanker never enters the smaller threat pool');
  assert.equal(diag.groupFit, true, 'group fit engages for the roster flanker past the band ceiling');
  assert.ok(diag.groupFitMemberCount >= 2, `both roster members are fitted (got ${diag.groupFitMemberCount})`);
  const ndc = projectNdc(cam.obj, flanker.pos.x, flanker.pos.z);
  assert.ok(Math.abs(ndc.x) <= 1.0 && Math.abs(ndc.y) <= 1.0,
    `the wide flanker is framed before it can fire from offscreen (got ${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
});

// ── 5. "The Line frames the swing" ────────────────────────────────────────────

test('CX-019 Line framing keeps both ends of a hummingbird orbit and wrecking-ball swing fully in frame', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const rock = spawnRock(state, 50, 80, 10, 14);
  state.player.tether = { active: true, targetId: rock.id };

  const orbitR = 88;
  for (let i = 0; i < 240; i++) {
    const angle = i * 0.045;
    player.prevPos.x = player.pos.x;
    player.prevPos.z = player.pos.z;
    player.pos.x = rock.pos.x + Math.cos(angle) * orbitR;
    player.pos.z = rock.pos.z + Math.sin(angle) * orbitR;
    player.vel.x = -Math.sin(angle) * orbitR * 0.045 / DT;
    player.vel.z = Math.cos(angle) * orbitR * 0.045 / DT;
    player.bank = 0.9;
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);

    // Check every frame after initial 30-frame latch settle: both ends in frame & player in central 70%.
    const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
    assert.ok(
      Math.abs(pNdc.x) <= 0.70 + 1e-4 && Math.abs(pNdc.y) <= 0.70 + 1e-4,
      `orbit frame ${i}: player left central 70% (${pNdc.x.toFixed(3)}, ${pNdc.y.toFixed(3)})`,
    );
    if (i >= 30) {
      const rNdc = projectNdc(cam.obj, rock.pos.x, rock.pos.z);
      assert.ok(
        Math.abs(rNdc.x) <= 1.0 && Math.abs(rNdc.y) <= 1.0,
        `orbit frame ${i}: Line anchor left view (${rNdc.x.toFixed(3)}, ${rNdc.y.toFixed(3)})`,
      );
    }
    assert.ok(Math.abs(cameraRollRadians(cam.obj)) < 1e-6, 'zero camera rotation during high-bank orbit');
  }
});


/** Swing a load round the ship, or the ship round it, as their weights have it: a second to settle, then two laps in five. */
function swingPair(rig, { shipMass, loadMass, load = {} }) {
  const rope = 100, turn = 2 * Math.PI * 2 / 5;
  const { state, player, cam } = rig;
  player.mass = shipMass;
  const rock = Object.assign(spawnRock(state, 50, rope, 0, 9), { mass: loadMass, ...load });
  state.player.tether = { active: true, targetId: rock.id, restLength: rope };
  const weight = rock.bodyMassT || loadMass;
  const share = weight / (shipMass + weight);
  const shots = [];
  for (let i = 0; i < 360; i++) {
    const angle = i * DT * turn;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    for (const [body, arm] of [[player, -share * rope], [rock, (1 - share) * rope]]) {
      Object.assign(body.pos, { x: c * arm, z: s * arm });
      Object.assign(body.prevPos, body.pos);
      body.vel = { x: -s * arm * turn, z: c * arm * turn };
    }
    state.tick++;
    state.simTime += DT;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    if (i < 60) continue; // the catch
    const { focus, displayedZoom } = state.camera;
    const dx = rock.pos.x - player.pos.x, dz = rock.pos.z - player.pos.z;
    shots.push({
      share: ((focus.x - player.pos.x) * dx + (focus.z - player.pos.z) * dz) / (rope * rope),
      zoom: displayedZoom, ship: projectNdc(cam.obj, player.pos.x, player.pos.z), load: projectNdc(cam.obj, rock.pos.x, rock.pos.z),
    });
  }
  return shots;
}

test('CX-019 the look point rests at the load\'s share of the weight, and one distance shows the whole lap', () => {
  for (const [shipMass, loadMass, low, high] of [[35, 10, 0.2, 0.3], [35, 35, 0.45, 0.55], [35, 300, 0.75, 0.85], [90, 10, 0.18, 0.22]]) {
    const shots = swingPair(makeRig({ zoom: 144 }), { shipMass, loadMass });
    const share = shots.reduce((sum, shot) => sum + shot.share, 0) / shots.length;
    const label = `${loadMass} t behind a ship of ${shipMass}`;
    assert.ok(share >= low && share <= high, `${label}: the look point is ${share.toFixed(2)} of the way`);
    const zooms = shots.map(shot => shot.zoom);
    assert.ok(Math.max(...zooms) - Math.min(...zooms) < 2, `${label}: the view goes from ${Math.min(...zooms).toFixed(1)} to ${Math.max(...zooms).toFixed(1)}`);
    for (const { ship, load } of shots) {
      assert.ok(Math.max(Math.abs(ship.x), Math.abs(ship.y)) <= 0.7 && Math.max(Math.abs(load.x), Math.abs(load.y)) < 1, `${label}: both are in the picture`);
    }
  }
});

test('CX-019 a worker game reads the load\'s real weight, not its size', () => {
  const mean = (load) => {
    const shots = swingPair(makeRig({ zoom: 144 }), { shipMass: 35, loadMass: 10, load });
    return shots.reduce((sum, shot) => sum + shot.share, 0) / shots.length;
  };
  // The page has no physics body. Its weight comes over as a number of its own, the way the worker sends it.
  const row = (mass, physicsBody) => {
    const page = { id: 50, mass };
    applyEntityVitals({ entities: new Map([[50, page]]) }, [[50, entityVitalsOf({ ...page, type: 'asteroid', alive: true, radius: 9,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, physicsBody })]]);
    assert.equal(page.physicsBody, undefined);
    return { mass: page.mass, bodyMassT: page.bodyMassT, fixedBody: page.fixedBody };
  };
  // Every load here is the same size and says 10 t: only the body on it differs.
  assert.ok(Math.abs(loadShareOfPair({ mass: 35 }, row(10, { dynamic: true, mass: 10 })) - 10 / 45) < 1e-9);
  assert.equal(loadShareOfPair({ mass: 35 }, row(10, { dynamic: true, mass: 300 })), 0.8);
  assert.equal(loadShareOfPair({ mass: 35 }, row(10, { dynamic: false, mass: 10 })), 0.8, 'bolted down, all of it');
  assert.equal(loadShareOfPair({ mass: 35 }, { radius: 40 }), 0.5, 'a size is never taken for a weight');
  assert.ok(mean(row(10, { dynamic: true, mass: 300 })) > mean(row(10, { dynamic: true, mass: 10 })) + 0.4);
});

test('CX-019 long Line swing zooms smoothly until both ends and swing margin fit the safe frame', () => {
  const baseZoom = 144;
  // Adventure: the one door where a long Rope still opens until both ends fit (Swarm caps it).
  const { state, player, cam } = makeRig({ zoom: baseZoom });
  const rock = spawnRock(state, 60, 380, 42, 14);
  state.player.tether = { active: true, targetId: rock.id };

  const zooms = [];
  for (let i = 0; i < 180; i++) {
    const angle = i * 0.035;
    rock.pos.x = player.pos.x + Math.cos(angle) * 380;
    rock.pos.z = player.pos.z + 42 + Math.sin(angle) * 250;
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    zooms.push(state.camera.displayedZoom);
  }

  const diag = cam.zoomDiagnostics();
  assert.equal(diag.framing.lineActive, true, 'the Line must own the swing frame for a roped payload rock');
  assert.ok(state.camera.displayedZoom > baseZoom * 1.12,
    `long Line must zoom out beyond the ordinary band (got ${state.camera.displayedZoom} from ${baseZoom})`);
  for (let i = 1; i < zooms.length; i++) {
    assert.ok(Math.abs(zooms[i] - zooms[i - 1]) <= CAMERA_FRAMING_CONFIG.springs.maxZoomRateWuPerS * DT + 1e-5,
      `zoom must stay continuous at frame ${i}`);
  }

  cam.obj.updateMatrixWorld(true);
  for (const [body, label] of [[player, 'player'], [rock, 'mass']]) {
    const margin = Math.max(1, body.radius) * 0.65;
    for (const [dx, dz] of [[0, 0], [-margin, 0], [margin, 0], [0, -margin], [0, margin]]) {
      const ndc = projectNdc(cam.obj, body.pos.x + dx, body.pos.z + dz);
      assert.ok(Math.abs(ndc.x) <= CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 1e-3
        && Math.abs(ndc.y) <= CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 1e-3,
        `${label} edge ${dx},${dz} left safe frame at ${ndc.x.toFixed(3)},${ndc.y.toFixed(3)}`);
    }
  }

  state.player.tether.active = false;
  state.player.tether.targetId = null;
  let lastZoom = state.camera.displayedZoom;
  for (let i = 0; i < 120; i++) {
    rock.pos.x += 5 * DT;
    state.simTime += DT;
    state.tick++;
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    const stepZoom = Math.abs(state.camera.displayedZoom - lastZoom);
    assert.ok(stepZoom <= CAMERA_FRAMING_CONFIG.springs.maxZoomRateWuPerS * DT * 1.25 + 1e-5, 'release zoom eases rather than snapping');
    lastZoom = state.camera.displayedZoom;
  }
});

// FND-PLAY-SWARM-CLOSE-CAMERA: the Swarm twin of the long swing. Swarm is seen from close up: one
// Rope camera, never past SWARM_ZOOM.rope, for a rock and for a live ship alike, and for the throw
// the Rope sends. A frame that close cannot always hold the far end, so the pilot is the end kept.
test('CX-019 a Swarm Rope never opens past its distance and never loses the pilot; a roped ship never pulls it closer than a fight', () => {
  for (const kind of ['rock', 'ship']) {
    const { state, player, cam, bus } = makeRig({ zoom: 144, withBus: true });
    state.run = { kind: 'survival', ruleset: 'swarm' };
    const body = kind === 'rock'
      ? spawnRock(state, 60, 0, 160, 14)
      : spawnHostile(state, 60, 0, 160, 0, 0, { radius: 12 });
    state.player.tether = { active: true, targetId: body.id };

    let last = null;
    let widest = 0;
    const place = (x, z) => {
      body.pos.x = x; body.pos.z = z;
      body.prevPos.x = x; body.prevPos.z = z;
    };
    const step = (label, floor = 0) => {
      state.simTime += DT;
      state.tick++;
      cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
      const zoom = state.camera.displayedZoom;
      widest = Math.max(widest, zoom);
      assert.ok(zoom <= SWARM_ZOOM.rope + 1e-6, `${kind} ${label}: the Rope opened to ${zoom.toFixed(1)}`);
      assert.ok(zoom >= floor - 1e-6, `${kind} ${label}: the view came in to ${zoom.toFixed(1)}`);
      if (last != null) {
        assert.ok(Math.abs(zoom - last) <= CAMERA_FRAMING_CONFIG.springs.maxZoomRateWuPerS * DT + 1e-5,
          `${kind} ${label}: the zoom stays continuous`);
      }
      last = zoom;
      const ndc = projectNdc(cam.obj, player.pos.x, player.pos.z);
      assert.ok(Math.abs(ndc.x) <= 0.70 + 1e-4 && Math.abs(ndc.y) <= 0.70 + 1e-4,
        `${kind} ${label}: the pilot left the glass (${ndc.x.toFixed(3)}, ${ndc.y.toFixed(3)})`);
      assert.equal(cam.zoomDiagnostics().director.mode, CameraDirectorMode.FOLLOW,
        `${kind} ${label}: one Rope camera in Swarm, never a director pair shot`);
    };
    const floor = kind === 'ship' ? SWARM_ZOOM.near : 0;
    for (const [label, x, z] of [
      ['160 up the screen', 0, 160], ['160 to the side', 160, 0],
      ['380 to the side', 380, 0], ['380 up the screen', 0, 380], ['380 down the screen', 0, -380],
    ]) {
      place(x, z);
      for (let i = 0; i < 150; i++) step(label, floor);
      assert.equal(cam.zoomDiagnostics().framing.lineActive, true, `${kind} ${label}: the Line owns the shot`);
    }
    for (let i = 0; i < 180; i++) {
      const angle = i * 0.035;
      place(Math.cos(angle) * 380, 42 + Math.sin(angle) * 250);
      step('long orbit', floor);
    }
    assert.ok(widest > SWARM_ZOOM.near + 10, `${kind}: a long Rope does open past a fight (${widest.toFixed(1)})`);

    // Let it go and throw it on, through the receipt the sim sends: the tail obeys the same cap.
    place(60, 0);
    body.vel = { x: 300, z: 0 };
    state.player.tether = { active: false, targetId: null };
    bus.emit('massline:throw', { payloadId: body.id, exitSpeed: 300, payloadSpeed: 300, tick: state.tick });
    let tailFrames = 0;
    for (let i = 0; i < 90; i++) {
      flyBody(body, 1);
      step('thrown');
      if (cam.zoomDiagnostics().framing.throwTailActive) tailFrames++;
    }
    assert.ok(tailFrames > 30, `${kind}: the throw tail owned the frame (${tailFrames} frames)`);
  }
});

// From close up a one-frame step of the picture reads as a cut. Two hand-overs used to make one: the
// end of the throw shot (the Line pull wound up behind the pilot clamp while the body flew off), and
// the pack shot taking the frame from the Rope or giving it up, which the pair shot used to ease.
test('CX-019 the Swarm view never cuts when a ship is caught, thrown or the pack takes the frame back', () => {
  // Glides peak near 0.07 of a half-screen in one frame here; each cut measured 0.18 or more.
  const limit = 0.10;
  for (const [speed, packed] of [[0, true], [120, true], [0, false], [120, false]]) {
    const { state, player, cam, bus } = makeRig({ zoom: 144, withBus: true });
    state.run = { kind: 'survival', ruleset: 'swarm' };
    const pack = (packed ? [70, 71, 72, 73] : []).map((id) => spawnHostile(state, id, 0, 0, speed, 0, { radius: 12 }));
    const caught = spawnHostile(state, 60, 0, 0, speed, 0, { radius: 12 });
    player.vel.x = speed;
    let last = null;
    let hold = true;
    let packFrames = 0;
    let handOvers = 0;
    let wasPack = null;
    const run = (label, frames) => {
      for (let i = 0; i < frames; i++) {
        flyBody(player, 1);
        pack.forEach((ent, k) => {
          const angle = 2.4 + k * 0.35;
          ent.pos.x = player.pos.x + 200 * Math.cos(angle); ent.pos.z = 140 * Math.sin(angle);
          ent.prevPos.x = ent.pos.x; ent.prevPos.z = ent.pos.z;
        });
        if (hold) { caught.pos.x = player.pos.x + 160; caught.pos.z = 0; caught.prevPos.x = caught.pos.x; }
        else flyBody(caught, 1);
        state.simTime += DT; state.tick++;
        cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
        const { groupFit } = cam.zoomDiagnostics().framing;
        if (groupFit) packFrames++;
        if (wasPack !== null && groupFit !== wasPack) handOvers++;
        wasPack = groupFit;
        const ndc = projectNdc(cam.obj, player.pos.x, player.pos.z);
        if (last) {
          const pan = Math.hypot(ndc.x - last.x, ndc.y - last.y);
          assert.ok(pan <= limit, `${label}${packed ? '' : ' alone'} at ${speed} WU/s, frame ${i}: the picture jumped ${pan.toFixed(3)}`);
        }
        last = ndc;
      }
    };
    run('settling', 60);
    run('before the catch', 180);
    state.player.tether = { active: true, targetId: caught.id };
    run('caught', 180);
    state.player.tether = { active: false, targetId: null };
    hold = false;
    caught.vel.z = 250;
    bus.emit('massline:throw', { payloadId: caught.id, exitSpeed: 250, payloadSpeed: 250, tick: state.tick });
    run('thrown', 200); // past the throw shot and its 0.45 s tail
    if (packed) assert.ok(packFrames > 60 && handOvers >= 2, `the pack took the frame and gave it up (${packFrames} frames, ${handOvers} hand-overs)`);
  }
});

test('CX-019 the Swarm Rope cap does not touch telekinesis aim, which keeps its own framing', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  state.run = { kind: 'survival', ruleset: 'swarm' };
  state.player.telekinesis = { phase: 'aim', boxes: [] };
  state.render.pointerWorld = { x: player.pos.x + 600, z: player.pos.z, ok: true };
  for (let i = 0; i < 120; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 0.03); }
  assert.ok(state.camera.displayedZoom > SWARM_ZOOM.rope + 5,
    `a far aim still opens to its own ceiling (${state.camera.displayedZoom.toFixed(1)})`);
});

// ── 6. 1,000-frame simulated/bot verification harness ─────────────────────────

function runThousandFrameScenario({ withImpacts }) {
  // Swarm/combat tactical baseline zoom (175 WU, between Adventure 144 and Swarm 235) with full
  // maneuvering, Line hummingbird orbits, wrecking-ball throws, and multi-bearing imminent attackers.
  const { state, player, cam, bus, feelHost } = makeRig({ zoom: 175 });
  // Swarm omits the Adventure earned-release zoom, which sits outside the fight-extent band.
  state.run = { kind: 'survival', ruleset: 'swarm' };

  // Deterministic PRNG for bot maneuvers and enemy attack waves.
  let seed = 0xC019F00D >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Persistent anchor rock for hummingbird orbit + tow phases.
  const rock = spawnRock(state, 900, 120, 40, 14);

  // Pool of dynamic attackers that enter, lock on, close to attack within 1 s, and cycle.
  const enemies = [];
  for (let k = 0; k < 4; k++) {
    const bearing = (k / 4) * Math.PI * 2 + 0.35;
    const dist = 105 + k * 14;
    const e = spawnHostile(
      state,
      100 + k,
      Math.cos(bearing) * dist,
      Math.sin(bearing) * dist,
      0,
      0,
      { radius: 7, imminentFire: k < 2 },
    );
    enemies.push({
      ent: e,
      phase: k * 1.4,
      attackCooldownS: k * 0.4,
      imminentTimerS: k < 2 ? 0.9 : 0,
      orbitSign: k % 2 === 0 ? 1 : -1,
    });
  }

  let playerInCentral70Frames = 0;
  let maxPlayerAbsNdcX = 0;
  let maxPlayerAbsNdcY = 0;
  let imminentChecks = 0;
  let imminentOnScreen = 0;
  let maxCameraRollRad = 0;
  let maxTrauma = 0;
  let minZoomSeen = Infinity;
  let maxZoomSeen = 0;
  let minFightZoomSeen = Infinity;
  let maxFightZoomSeen = 0;
  let minOpeningSeen = Infinity;
  let maxOpeningSeen = 0;
  const poseSamples = [];

  for (let frame = 0; frame < 1000; frame++) {
    const t = frame * DT;
    state.simTime = t;
    state.tick = frame;

    // ── Bot flight & Line behavior across 4 distinct combat regimes ──
    player.prevPos.x = player.pos.x;
    player.prevPos.z = player.pos.z;

    if (frame < 250) {
      // Phase 1: High-speed serpentine dogfight + boost bursts.
      const heading = Math.sin(t * 0.9) * 1.4 + t * 0.35;
      const speed = (frame % 90 < 30) ? 145 : 105;
      player.flags.boosting = frame % 90 < 30;
      player.vel.x = Math.cos(heading) * speed;
      player.vel.z = Math.sin(heading) * speed;
      player.bank = Math.cos(t * 1.8) * 1.0;
      state.player.tether.active = false;
      state.player.tether.targetId = null;
    } else if (frame < 500) {
      // Phase 2: Hummingbird orbit around rock with the Line latched.
      if (frame === 250) {
        rock.pos.x = player.pos.x + 78;
        rock.pos.z = player.pos.z + 18;
      }
      state.player.tether.active = true;
      state.player.tether.targetId = rock.id;
      player.flags.boosting = false;
      const ang = (frame - 250) * 0.055;
      const orbitR = 82;
      const nx = rock.pos.x + Math.cos(ang) * orbitR;
      const nz = rock.pos.z + Math.sin(ang) * orbitR;
      player.vel.x = (nx - player.pos.x) / DT;
      player.vel.z = (nz - player.pos.z) / DT;
      player.bank = 0.95;
    } else if (frame < 750) {
      // Phase 3: Wrecking-ball tow + release throw + sharp evasion turns.
      const cycle = (frame - 500) % 125;
      if (cycle === 0) {
        rock.pos.x = player.pos.x - 65;
        rock.pos.z = player.pos.z + 30;
        state.player.tether.active = true;
        state.player.tether.targetId = rock.id;
      } else if (cycle === 85) {
        // Release throw!
        state.player.tether.active = false;
        state.player.tether.targetId = null;
        rock.vel.x = player.vel.x * 1.6 + 80;
        rock.vel.z = player.vel.z * 1.6 - 40;
        if (withImpacts) {
          applyMasslineReleaseCameraCue(cam, state, {
            source: 'massline',
            physicsEarned: true,
            exitSpeed: 220,
            exitAngle: 0.4,
          });
        }
      }
      const turn = Math.sin(t * 1.7) * 2.1;
      player.vel.x = Math.cos(turn) * 115;
      player.vel.z = Math.sin(turn) * 115;
      player.bank = Math.sin(t * 2.5);
      if (state.player.tether.active) {
        // Towed rock lags behind player on the Line.
        const rdx = rock.pos.x - player.pos.x;
        const rdz = rock.pos.z - player.pos.z;
        const rd = Math.hypot(rdx, rdz) || 1;
        const targetDist = 74;
        rock.pos.x = player.pos.x + (rdx / rd) * targetDist + Math.sin(t * 3) * 1.5;
        rock.pos.z = player.pos.z + (rdz / rd) * targetDist + Math.cos(t * 3) * 1.5;
      } else {
        rock.pos.x += rock.vel.x * DT;
        rock.pos.z += rock.vel.z * DT;
      }
    } else {
      // Phase 4: Dense multi-direction evasion & jousting with sudden reversals.
      const burst = Math.floor((frame - 750) / 40);
      const heading = (burst * 2.15) + Math.sin(t * 2.2) * 0.4;
      player.flags.boosting = (frame % 50) < 20;
      const spd = player.flags.boosting ? 150 : 95;
      player.vel.x = Math.cos(heading) * spd;
      player.vel.z = Math.sin(heading) * spd;
      player.bank = (burst % 2 === 0 ? 1 : -1) * 0.85;
      state.player.tether.active = false;
      state.player.tether.targetId = null;
    }

    player.pos.x += player.vel.x * DT;
    player.pos.z += player.vel.z * DT;

    // ── Step enemy attackers: realistic engagement geometry (within 1 s of attacking) ──
    for (let k = 0; k < enemies.length; k++) {
      const slot = enemies[k];
      const e = slot.ent;
      e.prevPos.x = e.pos.x;
      e.prevPos.z = e.pos.z;

      const toPx = player.pos.x - e.pos.x;
      const toPz = player.pos.z - e.pos.z;
      const dist = Math.hypot(toPx, toPz) || 1;

      // Keep attackers maneuvering in realistic dogfight engagement envelope (70..135 WU when attacking).
      slot.attackCooldownS -= DT;
      if (slot.attackCooldownS <= 0) {
        slot.imminentTimerS = 0.85;
        slot.attackCooldownS = 1.6 + rand() * 0.9;
      }
      const imminent = slot.imminentTimerS > 0;
      if (imminent) slot.imminentTimerS = Math.max(0, slot.imminentTimerS - DT);

      const desiredDist = imminent ? 82 : 125;
      const radialGain = (dist - desiredDist) * 1.9;
      const nx = toPx / dist;
      const nz = toPz / dist;
      const tx = -nz * slot.orbitSign;
      const tz = nx * slot.orbitSign;
      const tangSpeed = imminent ? 42 : 65;

      // Match player velocity plus tactical approach + orbit so attackers close naturally.
      e.vel.x = player.vel.x * 0.88 + nx * Math.max(-95, Math.min(130, radialGain)) + tx * tangSpeed;
      e.vel.z = player.vel.z * 0.88 + nz * Math.max(-95, Math.min(130, radialGain)) + tz * tangSpeed;
      e.pos.x += e.vel.x * DT;
      e.pos.z += e.vel.z * DT;
      e.data.combat = { targetId: 1, lockTarget: 1 };
      e.data.intent = { fire: imminent };
    }

    // ── Impact storm (only in withImpacts run) to prove 0 camera offset from impacts ──
    if (withImpacts) {
      if (frame % 7 === 0) {
        bus.emit('combat:damage', {
          attackerId: 100,
          targetId: 1,
          isPlayer: true,
          hullHit: true,
          hullDamage: 65,
          amount: 65,
          weaponId: 'railgun_m',
          pos: { x: player.pos.x + 8, z: player.pos.z - 4 },
        });
      }
      if (frame % 11 === 0) {
        bus.emit('combat:damage', {
          attackerId: 1,
          targetId: 101,
          hullHit: true,
          amount: 90,
          weaponId: 'torpedo_l',
          approach: { x: 1, z: 0 },
        });
      }
      if (frame % 13 === 0) {
        bus.emit('physics:impact', {
          tick: frame,
          dp: 6000,
          aId: 1,
          bId: 900,
          playerInvolved: true,
          playerDeltaV: 120,
          preSolveClosingSpeed: 140,
          pos: { x: player.pos.x, z: player.pos.z },
          normal: { x: 0.7, z: 0.7 },
        });
      }
      if (frame % 23 === 0) {
        bus.emit('entity:killed', {
          id: 102,
          killerId: 1,
          mass: 220,
          pos: { x: enemies[2].ent.pos.x, z: enemies[2].ent.pos.z },
          cause: 'massline_whip',
          presentation: { direction: { x: 1, z: 0 } },
        });
        // R10: camera shake is gone — no killCam/trauma/kick calls exist to make here; the
        // bus events above are every camera-relevant source the storm carries.
      }
    }

    // Step presentation feel + chase camera.
    feelHost.frame(DT, state, DT);
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    cam.obj.updateMatrixWorld(true);

    // ── Measure CX-019 targets on this rendered frame ──
    const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
    maxPlayerAbsNdcX = Math.max(maxPlayerAbsNdcX, Math.abs(pNdc.x));
    maxPlayerAbsNdcY = Math.max(maxPlayerAbsNdcY, Math.abs(pNdc.y));
    if (Math.abs(pNdc.x) <= 0.70 + 1e-6 && Math.abs(pNdc.y) <= 0.70 + 1e-6) {
      playerInCentral70Frames++;
    }

    for (let k = 0; k < enemies.length; k++) {
      const slot = enemies[k];
      const e = slot.ent;
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      const closing = d > 1e-3 ? -((dx * (e.vel.x - player.vel.x) + dz * (e.vel.z - player.vel.z)) / d) : 0;
      const eta = closing > 10 ? d / closing : Infinity;
      const imminent = (slot.imminentTimerS > 0 && d <= 155) || eta <= 1.0;
      if (imminent) {
        imminentChecks++;
        const eNdc = projectNdc(cam.obj, e.pos.x, e.pos.z);
        if (Math.abs(eNdc.x) <= 1.0 && Math.abs(eNdc.y) <= 1.0 && eNdc.z > -1 && eNdc.z < 1) {
          imminentOnScreen++;
        }
      }
    }

    maxCameraRollRad = Math.max(maxCameraRollRad, Math.abs(cameraRollRadians(cam.obj)));
    maxTrauma = Math.max(maxTrauma, Number(state.camera.trauma) || 0);
    minZoomSeen = Math.min(minZoomSeen, state.camera.displayedZoom);
    maxZoomSeen = Math.max(maxZoomSeen, state.camera.displayedZoom);
    // Fight-extent zoom is the ±15% band. Speed and boost are a separate owner-approved opening
    // (1.4x at 2x cruise, 1.8x at 3x; cap 2.5), so normalize them out before measuring the band.
    // zoomOpening is the one speed x boost opening the composed zoom reads; a missing field fails
    // here instead of silently normalizing by 1.
    const zoomOpening = cam.zoomDiagnostics().zoomOpening;
    assert.ok(Number.isFinite(zoomOpening) && zoomOpening >= 1,
      `frame ${frame}: the camera reports its speed/boost opening (got ${zoomOpening})`);
    minOpeningSeen = Math.min(minOpeningSeen, zoomOpening);
    maxOpeningSeen = Math.max(maxOpeningSeen, zoomOpening);
    const fightZoom = state.camera.displayedZoom / zoomOpening;
    minFightZoomSeen = Math.min(minFightZoomSeen, fightZoom);
    maxFightZoomSeen = Math.max(maxFightZoomSeen, fightZoom);

    poseSamples.push({
      px: cam.obj.position.x,
      py: cam.obj.position.y,
      pz: cam.obj.position.z,
      qx: cam.obj.quaternion.x,
      qy: cam.obj.quaternion.y,
      qz: cam.obj.quaternion.z,
      qw: cam.obj.quaternion.w,
      fov: cam.obj.fov,
      zoom: state.camera.displayedZoom,
    });
  }

  return {
    playerInCentral70Frames,
    maxPlayerAbsNdcX,
    maxPlayerAbsNdcY,
    imminentChecks,
    imminentOnScreen,
    imminentOnScreenRatio: imminentChecks > 0 ? imminentOnScreen / imminentChecks : 1,
    maxCameraRollRad,
    maxTrauma,
    // R10: camera shake is gone — the controller exposes no trauma/kick/kill-beat API.
    shakeApiGone: typeof cam.addTrauma === 'undefined'
      && typeof cam.impactKick === 'undefined'
      && typeof cam.killCam === 'undefined',
    minZoomSeen,
    maxZoomSeen,
    minFightZoomSeen,
    maxFightZoomSeen,
    minOpeningSeen,
    maxOpeningSeen,
    poseSamples,
  };
}

test('CX-019 1,000-frame bot/combat harness: central 70% player (100%), >=90% imminent attackers on screen, 0 impact offset, 0 rotation', () => {
  const clean = runThousandFrameScenario({ withImpacts: false });
  const underFire = runThousandFrameScenario({ withImpacts: true });

  // Target 1: Player ship within central 70% of the view in 100% of frames.
  assert.equal(
    underFire.playerInCentral70Frames,
    1000,
    `player must stay inside central 70% in 1000/1000 frames (got ${underFire.playerInCentral70Frames}, maxNdc=(${underFire.maxPlayerAbsNdcX.toFixed(3)}, ${underFire.maxPlayerAbsNdcY.toFixed(3)}))`,
  );

  // Target 2: >= 90% of imminent attackers (within 1 s of attacking) are on screen.
  assert.ok(underFire.imminentChecks >= 500, `harness must exercise many imminent attacker checks (got ${underFire.imminentChecks})`);
  assert.ok(
    underFire.imminentOnScreenRatio >= 0.90,
    `>= 90% of imminent attackers must be on screen (got ${(underFire.imminentOnScreenRatio * 100).toFixed(2)}% = ${underFire.imminentOnScreen}/${underFire.imminentChecks})`,
  );

  // Target 3: 0 camera offset from impacts (bit-identical camera pose between quiet & impact-stormed runs).
  // R10: camera shake is gone — there is no shakeOffset/kickOffset surface left; the offset
  // proof is the bit-identical pose comparison below, and trauma stays identically 0.
  assert.equal(clean.shakeApiGone, true, 'R10: camera shake is gone — no addTrauma/impactKick/killCam API');
  assert.equal(underFire.maxTrauma, 0, 'camera trauma must remain identically 0');
  assert.ok(underFire.maxCameraRollRad < 1e-6, `zero camera rotation (max roll=${underFire.maxCameraRollRad})`);
  for (let i = 0; i < 1000; i++) {
    const a = clean.poseSamples[i];
    const b = underFire.poseSamples[i];
    const posDiff = Math.hypot(a.px - b.px, a.py - b.py, a.pz - b.pz);
    const quatDiff = Math.hypot(a.qx - b.qx, a.qy - b.qy, a.qz - b.qz, a.qw - b.qw);
    const fovDiff = Math.abs(a.fov - b.fov);
    const zoomDiff = Math.abs(a.zoom - b.zoom);
    assert.equal(posDiff, 0, `frame ${i}: impact caused camera position offset ${posDiff}`);
    assert.equal(quatDiff, 0, `frame ${i}: impact caused camera rotation offset ${quatDiff}`);
    assert.equal(fovDiff, 0, `frame ${i}: impact caused FOV punch ${fovDiff}`);
    assert.equal(zoomDiff, 0, `frame ${i}: impact caused zoom punch ${zoomDiff}`);
  }

  // Fight-extent zoom respected (±15% around base 175 WU). Speed/boost openings are normalized
  // out above; they are a separate owner-approved envelope and must not be flattened here.
  assert.ok(
    underFire.minFightZoomSeen >= 175 * 0.85 - 1e-3 && underFire.maxFightZoomSeen <= 175 * CAMERA_FRAMING_CONFIG.lineFraming.maxZoomMultiplier + 1e-3,
    `fight zoom must stay within ±15% band [${(175 * 0.85).toFixed(1)}, ${(175 * 1.15).toFixed(1)}], saw [${underFire.minFightZoomSeen.toFixed(1)}, ${underFire.maxFightZoomSeen.toFixed(1)}] with the speed/boost opening in [${underFire.minOpeningSeen.toFixed(3)}, ${underFire.maxOpeningSeen.toFixed(3)}]`,
  );

  // Verify analytic projection helper matches Three.js projection closely.
  const analytic = projectGroundPointNdc(40, 25, 0, 0, 144, FOV, ASPECT, TILT_DEG);
  assert.ok(analytic.onScreen, 'analytic ground projection agrees on in-view test point');
});

// A lock frames the fight with the Line's two-point fit; the ceiling is a minimum hull size.
function lockRig(rockZ, rockRadius) {
  const rig = makeRig({ zoom: 144 });
  const rock = spawnRock(rig.state, 20, rockZ, 100, rockRadius);
  for (let i = 0; i < 400; i++) { rig.state.tick++; rig.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  rig.zoomBefore = rig.cam.obj.position.y;
  rig.rock = rock;
  return rig;
}

test('S5 a held lock puts ship and target in one shot, eased, and returns when the lock drops', () => {
  const { state, player, cam, rock, zoomBefore } = lockRig(230, 14);
  state.player.targetId = rock.id;
  state.player.targetKind = 'object';
  const heights = [];
  for (let i = 0; i < 120; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); heights.push(cam.obj.position.y); }
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  const tNdc = projectNdc(cam.obj, rock.pos.x, rock.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'the ship stays in the central view');
  const safe = CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 0.02;
  assert.ok(Math.abs(tNdc.x) <= safe && Math.abs(tNdc.y) <= safe, `the target sits inside the safe frame (${tNdc.x.toFixed(2)}, ${tNdc.y.toFixed(2)})`);
  assert.ok(Math.abs(pNdc.x) <= safe && Math.abs(pNdc.y) <= safe, 'so does the ship');
  assert.ok(heights[heights.length - 1] > zoomBefore, 'the frame widened');
  assert.equal(cam.zoomDiagnostics().framing.targetOffFrame, false, 'the fit fits under the ceiling');
  for (let i = 1; i < heights.length; i++) assert.ok(Math.abs(heights[i] - heights[i - 1]) < zoomBefore * 0.06, `eased frame ${i}`);
  state.player.targetId = null;
  for (let i = 0; i < 600; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.ok(Math.abs(cam.obj.position.y - zoomBefore) < zoomBefore * 0.03, `the frame returns when the lock drops (${cam.obj.position.y} vs ${zoomBefore})`);
});

test('S5b a lock too far to read holds at the hull-size ceiling, keeps the ship central and flags the target off frame', () => {
  const { state, player, cam, rock, zoomBefore } = lockRig(230, 14);
  rock.pos.x = 5000; rock.pos.z = 5000;
  state.player.targetId = rock.id;
  state.player.targetKind = 'object';
  for (let i = 0; i < 240; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const farP = projectNdc(cam.obj, player.pos.x, player.pos.z);
  const farT = projectNdc(cam.obj, rock.pos.x, rock.pos.z);
  assert.ok(Math.abs(farP.x) <= 0.70 && Math.abs(farP.y) <= 0.70, 'a far lock never pulls the ship out of the central view');
  assert.ok(Math.abs(farT.x) > 1 || Math.abs(farT.y) > 1, 'the target is out of frame');
  assert.equal(cam.zoomDiagnostics().framing.targetOffFrame, true, 'targetOffFrame is raised for the arrow');
  assert.ok(cam.obj.position.y > zoomBefore, 'the camera backed out toward the ceiling');
});

// The lock pulls the focus toward the target, but never so far that the ship parks in a corner
// under the HUD; the target may go off frame (the arrow shows it).
const LOCK_SHIP_NDC_LIMIT = 0.36;
const LOCK_ZOOM_CEILING = 720;

test('S5c a far lock keeps the ship inside the HUD-safe area (600 and 2000 WU), not parked in a corner', () => {
  for (const dist of [200, 400, 600, 2000]) {
    const { state, player, cam, rock } = lockRig(230, 14);
    rock.pos.x = dist * 0.6; rock.pos.z = dist * 0.8;
    state.player.targetId = rock.id;
    state.player.targetKind = 'object';
    for (let i = 0; i < 420; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
    const p = projectNdc(cam.obj, player.pos.x, player.pos.z);
    if (process.env.LOCK_NDC_PRINT) console.log('lock', dist, 'ship ndc', p.x.toFixed(3), p.y.toFixed(3));
    if (dist >= 600) {
      assert.ok(Math.abs(p.x) <= LOCK_SHIP_NDC_LIMIT && Math.abs(p.y) <= LOCK_SHIP_NDC_LIMIT, `a ${dist} WU lock leaves the ship near the middle (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
    } else {
      assert.ok(Math.abs(p.x) <= 0.5 && Math.abs(p.y) <= 0.5, `a ${dist} WU lock keeps the ship clear of the corners (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
    }
  }
});

test('S5d roping a near rock while a 2000 WU lock is held never zooms past the ceiling or whips the focus', () => {
  const { state, player, cam, rock } = lockRig(230, 14);
  rock.pos.x = 1200; rock.pos.z = 1600;
  state.player.targetId = rock.id;
  state.player.targetKind = 'object';
  for (let i = 0; i < 420; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const near = spawnRock(state, 21, 60, 0, 14);
  near.data = { tetherPayload: true };
  state.player.tether = { active: true, targetId: near.id };
  let prevFocus = null;
  let maxJump = 0;
  let maxZoom = 0;
  for (let i = 0; i < 240; i++) {
    state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    const fr = cam.zoomDiagnostics().framing;
    maxZoom = Math.max(maxZoom, fr.zoom);
    const fx = cam.obj.position.x; const fz = cam.obj.position.z;
    if (prevFocus) maxJump = Math.max(maxJump, Math.hypot(fx - prevFocus.x, fz - prevFocus.z));
    prevFocus = { x: fx, z: fz };
    const p = projectNdc(cam.obj, player.pos.x, player.pos.z);
    assert.ok(Math.abs(p.x) <= 0.70 && Math.abs(p.y) <= 0.70, `the ship stays central while roping (frame ${i})`);
  }
  if (process.env.LOCK_NDC_PRINT) console.log('rope maxZoom', maxZoom, 'maxJump', maxJump);
  assert.ok(maxZoom <= LOCK_ZOOM_CEILING + 1e-6, `roping never zooms past the ceiling (${maxZoom})`);
  assert.ok(maxJump < 8, `the focus never whips (max per-frame move ${maxJump.toFixed(2)} WU)`);
});

// fh2-feel-frame-33: a hailed ship with no lock held takes the SAME selection branch as a
// lock (lockId ?? hailTargetId): the scanner-published hail mirror (player.hailTargetId; the
// real scanner route that publishes it is proven in selection-circle-follows-frame and
// contact-hail-mirror) names the second subject, the two-point fit holds ship and contact in
// one shot, and clearing the mirror returns the frame over the ordinary zoom-in settle.
function spawnHailTrader(state, id, x, z, radius = 14) {
  const ent = {
    id, type: 'ship', alive: true, team: 2, hull: 100, hullMax: 100, radius,
    pos: { x, z }, prevPos: { x, z }, vel: { x: 0, z: 0 },
    data: { trafficRole: 'hauler', ai: { passive: true } },
  };
  state.entities.set(id, ent);
  return ent;
}

test('hail framing: a hailed ship with no lock held puts ship and contact in one shot, and clearing the hail returns', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const trader = spawnHailTrader(state, 30, 20, 180, 14);
  for (let i = 0; i < 400; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const zoomBefore = cam.obj.position.y;
  assert.equal(state.player.targetId ?? null, null, 'no lock held for this shot');

  state.player.hailTargetId = trader.id;
  const heights = [];
  for (let i = 0; i < 160; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); heights.push(cam.obj.position.y); }
  const diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.lockFit, true, 'the hail takes the lock fit branch');
  assert.equal(diag.hailHold, true, 'the hail hold balances the frame');
  assert.equal(diag.targetOffFrame, false, 'the fit fits under the hull-size ceiling');
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  const tNdc = projectNdc(cam.obj, trader.pos.x, trader.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'the ship stays in the central view');
  const safe = CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 0.02;
  assert.ok(Math.abs(tNdc.x) <= safe && Math.abs(tNdc.y) <= safe, `the hailed ship sits inside the safe frame (${tNdc.x.toFixed(2)}, ${tNdc.y.toFixed(2)})`);
  assert.ok(Math.abs(pNdc.x) <= safe && Math.abs(pNdc.y) <= safe, 'so does the ship');
  assert.ok(heights[heights.length - 1] > zoomBefore, 'the frame widened for the conversation');
  for (let i = 1; i < heights.length; i++) assert.ok(Math.abs(heights[i] - heights[i - 1]) < zoomBefore * 0.06, `eased frame ${i}`);

  const widened = heights[heights.length - 1];
  state.player.hailTargetId = null;
  const back = [];
  for (let i = 0; i < 600; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); back.push(cam.obj.position.y); }
  const atQuarter = back[Math.round(0.25 / DT) - 1];
  assert.ok(atQuarter > zoomBefore + (widened - zoomBefore) * 0.35,
    `the return eases over the zoom-in settle, not a snap (${atQuarter.toFixed(1)} of ${zoomBefore.toFixed(1)}..${widened.toFixed(1)})`);
  assert.ok(Math.abs(back[back.length - 1] - zoomBefore) < zoomBefore * 0.03, `the frame returns when the hail clears (${back[back.length - 1]} vs ${zoomBefore})`);
  const cleared = cam.zoomDiagnostics().framing;
  assert.equal(cleared.lockFit, false, 'no lock fit with neither lock nor hail');
  assert.equal(cleared.hailHold, false, 'the hail hold drops with the mirror');
});

test('hail framing: the unlocked hail balances ship and contact more than an ordinary lock', () => {
  // The subject is live from the first settle frame; 400 frames is past every spring settle.
  const biasFor = (activate) => {
    const rig = makeRig({ zoom: 144 });
    const subject = activate(rig);
    for (let i = 0; i < 400; i++) { rig.state.tick++; rig.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
    return { ...rig, subject };
  };
  const hailRig = biasFor(({ state }) => {
    const trader = spawnHailTrader(state, 31, 120, 40, 14);
    state.player.hailTargetId = trader.id;
    return trader;
  });
  const hailDiag = hailRig.cam.zoomDiagnostics().framing;
  assert.equal(hailDiag.hailHold, true, 'unlocked hail reads as a hail hold');
  const hailBias = Math.hypot(hailDiag.lineBiasX, hailDiag.lineBiasZ);

  const plainRig = biasFor(({ state }) => {
    const rock = spawnRock(state, 32, 120, 40, 14);
    state.player.targetId = rock.id;
    state.player.targetKind = 'object';
    return rock;
  });
  const plainDiag = plainRig.cam.zoomDiagnostics().framing;
  assert.equal(plainDiag.lockFit, true, 'the ordinary lock also fits');
  assert.equal(plainDiag.hailHold, false, 'an ordinary lock keeps the ship-weighted frame');
  const plainBias = Math.hypot(plainDiag.lineBiasX, plainDiag.lineBiasZ);
  assert.ok(hailBias > plainBias * 1.15,
    `the hail frame sits closer to the midpoint (${hailBias.toFixed(1)} vs ordinary lock ${plainBias.toFixed(1)})`);
});

test('hail framing: a real lock held keeps priority over the hailed ship', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const trader = spawnHailTrader(state, 33, 230, 0, 14);
  const rock = spawnRock(state, 34, 20, 230, 14);
  for (let i = 0; i < 400; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }

  state.player.hailTargetId = trader.id;
  state.player.targetId = rock.id;
  state.player.targetKind = 'object';
  for (let i = 0; i < 240; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.lockFit, true, 'the lock fit is active');
  assert.equal(diag.hailHold, false, 'the hail hold does not steal the frame from the lock');
  assert.ok(Math.abs(diag.lineBiasZ) > Math.abs(diag.lineBiasX),
    `the bias pulls toward the locked rock (north), not the hailed trader (east): (${diag.lineBiasX.toFixed(1)}, ${diag.lineBiasZ.toFixed(1)})`);
  const safe = CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 0.02;
  const rNdc = projectNdc(cam.obj, rock.pos.x, rock.pos.z);
  assert.ok(Math.abs(rNdc.x) <= safe && Math.abs(rNdc.y) <= safe, `the locked rock sits inside the safe frame (${rNdc.x.toFixed(2)}, ${rNdc.y.toFixed(2)})`);
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'the ship stays in the central view');
});

test('telekinesis aim entry kisses the zoom from the main thread (the sim cannot reach the camera)', () => {
  const { state, cam, bus } = makeRig({ zoom: 144 });
  let pushed = null;
  cam.pushZoom = (f, d) => { pushed = [f, d]; };
  bus.emit('telekinesis:enter', { aimUntil: 3 });
  assert.deepEqual(pushed, [-0.05, 0.3]);
  pushed = null;
  state.settings.video.motionReduce = true;
  bus.emit('telekinesis:enter', { aimUntil: 3 });
  assert.equal(pushed, null, 'reduced motion skips it');
});

// ledger row 6: telekinesis aim widens the frame to the pointer on the wall clock, never the world clock.
test('telekinesis aim widens the frame toward the pointer in about 250 ms and returns in about 90 ms', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  for (let i = 0; i < 400; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const before = cam.obj.position.y;
  state.player.telekinesis = { phase: 'aim', boxes: [] };
  state.render.pointerWorld = { x: player.pos.x + 60, z: player.pos.z + 210, ok: true };
  const heights = [];
  for (let i = 0; i < 90; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 0.03); heights.push(cam.obj.position.y); }
  const full = heights[heights.length - 1];
  assert.ok(full > before * 1.05, `the frame widened (${before.toFixed(1)} -> ${full.toFixed(1)})`);
  assert.ok(full <= before * CAMERA_FRAMING_CONFIG.telekinesisFraming.maxZoomMultiplier * 1.02, 'within the clamp');
  const at250 = heights[Math.round(0.25 / DT) - 1];
  assert.ok(at250 - before >= (full - before) * 0.8, `most of the widening lands inside about 250 ms (${at250.toFixed(1)} of ${full.toFixed(1)})`);
  const tNdc = projectNdc(cam.obj, state.render.pointerWorld.x, state.render.pointerWorld.z);
  assert.ok(Math.abs(tNdc.x) <= 1 && Math.abs(tNdc.y) <= 1, 'the pointer is in view');
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'the ship stays central');
  // exit: back in about 90 ms (critical settle: 90% by then)
  state.player.telekinesis.phase = 'idle';
  const back = [];
  for (let i = 0; i < 60; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); back.push(cam.obj.position.y); }
  const at90 = back[Math.round(0.09 / DT) - 1];
  assert.ok(full - at90 >= (full - before) * 0.6, `most of the return lands inside about 90 ms (${at90.toFixed(1)})`);
  assert.ok(Math.abs(back[back.length - 1] - before) < before * 0.03, 'fully back');
});

test('camera follow tracks the drawn position the frame record answers, not the sim pose', () => {
  const { state, player, cam } = makeRig();
  // The sim pose sits at the origin; the hull is drawn 30 wu away (a fence/table pose).
  player.pos.x = 0; player.pos.z = 0; player.prevPos.x = 0; player.prevPos.z = 0;
  const asked = [];
  state.render.frameRecord = {
    frame: 1,
    presented: (id, out) => { asked.push(id); out.x = 30; out.z = 0; out.rot = 0; return out; },
  };
  for (let i = 0; i < 120; i++) cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  assert.ok(asked.includes(1), 'the camera asked presented(playerId)');
  assert.ok(Math.abs(state.camera.focus.x - 30) < 8, `focus ${state.camera.focus.x} follows the drawn hull`);
});

// fh2-feel-frame-03: only a lock frames. The free pointer never moves the view; telekinesis aim does.
test('the free pointer moved 600 px never changes the camera focus; the same move during telekinesis aim does', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  for (let i = 0; i < 400; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const base = { x: cam.obj.position.x, y: cam.obj.position.y, z: cam.obj.position.z };
  state.input.aimWorld = { x: player.pos.x + 600, z: player.pos.z - 450 };
  state.render.pointerWorld = { x: player.pos.x + 600, z: player.pos.z - 450, ok: true };
  for (let i = 0; i < 200; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.ok(Math.abs(cam.obj.position.x - base.x) < 1e-6, 'free pointer: no sideways pull');
  assert.ok(Math.abs(cam.obj.position.z - base.z) < 1e-6, 'free pointer: no depth pull');
  assert.ok(Math.abs(cam.obj.position.y - base.y) < 1e-6, 'free pointer: no zoom');
  state.player.telekinesis = { phase: 'aim', boxes: [] };
  for (let i = 0; i < 90; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 0.03); }
  const moved = Math.hypot(cam.obj.position.x - base.x, cam.obj.position.y - base.y, cam.obj.position.z - base.z);
  assert.ok(moved > 5, `telekinesis aim frames the pointer (${moved.toFixed(1)})`);
});

test('frame insets: default bottom 0.14, clamps per side and left+right together', () => {
  const d = getFrameInsets();
  assert.deepEqual({ ...d }, { top: 0, bottom: 0.14, left: 0, right: 0 });
  setFrameInsets({ top: 0.9, bottom: 0.9, left: 0.3, right: 0.3 });
  const r = getFrameInsets();
  assert.equal(r.top, 0.30); assert.equal(r.bottom, 0.30);
  assert.ok(r.left + r.right <= 0.45 + 1e-9);
  setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
});

test('frame insets: a lock fit keeps the target above the inset line; zero insets reproduce the symmetric fit', () => {
  const args = (ins) => requiredLineSwingZoom(
    0, 0, 14, 0, -120, 40, 0, -60, 144, FOV, ASPECT, TILT_DEG, 0.82, 0, LOCK_ZOOM_CEILING, null, ins,
  );
  const sym = args(null);
  const zero = args({ top: 0, bottom: 0, left: 0, right: 0 });
  assert.equal(zero.zoom, sym.zoom);
  const inset = args({ top: 0, bottom: 0.14, left: 0, right: 0 });
  assert.ok(inset.zoom > sym.zoom);
  // target (z=-120) is toward screen bottom: its lower hull edge must sit above -(0.82-0.14)
  const sinT = Math.sin(TILT_DEG * Math.PI / 180), cosT = Math.cos(TILT_DEG * Math.PI / 180);
  const tanH = Math.tan(FOV * Math.PI / 360);
  const dz = -120 + 60, depth = inset.zoom + cosT * dz;
  const low = sinT * dz / depth / tanH - 40 / (depth * tanH);
  assert.ok(low >= -(0.82 - 0.14) - 1e-6, `target lower edge ${low.toFixed(3)} stays above the inset line`);
});

// fh2-feel-frame-34: a boss-sized hull is framed as a fight, not a wall. Locking a hull far
// bigger than the fit's max half-span must frame the engagement edge (nearest hull point), keep
// the ship in the central 70%, never slam past the zoom ceiling, and return on lock drop. The
// boss centre stays out of frame — the fit no longer chases a centre it cannot hold.
test('boss framing: locking an oversized hull frames the engagement edge, ship central, zoom under the ceiling', () => {
  const { state, player, cam } = makeRig({ zoom: 144 });
  const boss = spawnRock(state, 77, 320, 0, 260);
  for (let i = 0; i < 400; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  const zoomBefore = cam.obj.position.y;
  assert.equal(cam.zoomDiagnostics().framing.largeSubject, false, 'no large subject before the lock');

  state.player.targetId = boss.id;
  state.player.targetKind = 'object';
  let maxFramingZoom = 0;
  for (let i = 0; i < 300; i++) {
    state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    maxFramingZoom = Math.max(maxFramingZoom, cam.zoomDiagnostics().framing.zoom);
  }
  const diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.largeSubject, true, 'the oversized hull is a large subject');
  assert.ok(maxFramingZoom <= LOCK_ZOOM_CEILING + 1e-6, `framing never zooms past the ceiling (max ${maxFramingZoom.toFixed(1)})`);
  assert.ok(diag.zoom < LOCK_ZOOM_CEILING * 0.92, `the fit stops at the engagement edge instead of slamming the ceiling (zoom ${diag.zoom.toFixed(1)})`);

  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, `the ship stays in the central 70% (${pNdc.x.toFixed(2)}, ${pNdc.y.toFixed(2)})`);
  // Nearest hull point toward the player: centre (320,0) pulled back by the 260 radius => (60,0).
  const edgeNdc = projectNdc(cam.obj, 60, 0);
  const safe = CAMERA_FRAMING_CONFIG.lineFraming.safeNdc + 0.03;
  assert.ok(Math.abs(edgeNdc.x) <= safe && Math.abs(edgeNdc.y) <= safe,
    `the engagement edge sits inside the safe frame (${edgeNdc.x.toFixed(2)}, ${edgeNdc.y.toFixed(2)})`);
  const centreNdc = projectNdc(cam.obj, boss.pos.x, boss.pos.z);
  assert.ok(Math.abs(centreNdc.x) > 1 || Math.abs(centreNdc.y) > 1,
    `the boss centre is not chased into frame (${centreNdc.x.toFixed(2)}, ${centreNdc.y.toFixed(2)})`);

  state.player.targetId = null;
  for (let i = 0; i < 600; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.largeSubject, false, 'dropping the lock ends the large-subject fit');
  assert.ok(Math.abs(cam.obj.position.y - zoomBefore) < zoomBefore * 0.03,
    `the frame returns when the boss lock drops (${cam.obj.position.y.toFixed(1)} vs ${zoomBefore.toFixed(1)})`);
});

// fh2-feel-frame-34 break beat, through the live feel route: swarm:bossDown -> feel.frame ->
// one boss-break look that widens and returns; a second receipt inside the rearm window issues
// nothing; only a telekinesis aim refuses it; and when the camera controller offers requestLook
// (the queued look the brief names) the break takes exactly that seam.
test('boss framing: a boss break issues one look that returns, never while telekinesis is aimed', () => {
  const cfg = CAMERA_FRAMING_CONFIG.bossFraming;

  // Landed fallback: one push-zoom widening, eased back to the pre-break frame.
  {
    const { state, cam, bus, feelHost } = makeRig({ zoom: 144 });
    state.run = { kind: 'survival', ruleset: 'swarm', wave: 3 };
    for (let i = 0; i < 120; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
    const baseY = cam.obj.position.y;
    const pushes = [];
    const origPush = cam.pushZoom;
    cam.pushZoom = (f, d, o) => { pushes.push([f, d, o]); return origPush(f, d, o); };
    // Fallback case: the frame-10 queue has landed on the controller, so stub it away to
    // pin the pre-queue push-zoom widening this block exists for.
    cam.requestLook = undefined;

    bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
    feelHost.frame(DT, state, DT);
    assert.equal(pushes.length, 1, 'the break issues exactly one look');
    assert.equal(pushes[0][0], cfg.breakZoomFactor, 'the look widens by the boss-break factor');
    assert.equal(pushes[0][1], cfg.breakHoldS + cfg.breakReturnS, 'the look holds then returns');
    bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
    feelHost.frame(DT, state, DT);
    assert.equal(pushes.length, 1, 'a second break inside the rearm window issues no second look');

    let maxY = 0;
    for (let i = 0; i < 360; i++) { state.tick++; cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); maxY = Math.max(maxY, cam.obj.position.y); }
    assert.ok(maxY > baseY * 1.04, `the shot gave the break a beat (${baseY.toFixed(1)} -> ${maxY.toFixed(1)})`);
    assert.ok(Math.abs(cam.obj.position.y - baseY) < baseY * 0.03,
      `the shot returns to the player frame (${cam.obj.position.y.toFixed(1)} vs ${baseY.toFixed(1)})`);
  }

  // Most bosses fall to something thrown: a live Rope does not refuse the look, an aimed box does.
  for (const [aiming, looks] of [[false, 1], [true, 0]]) {
    const { state, cam, bus, feelHost } = makeRig({ zoom: 144 });
    state.run = { kind: 'survival', ruleset: 'swarm', wave: 3 };
    state.player.tether = { active: true, targetId: 4242 };
    if (aiming) state.player.telekinesis = { phase: 'aim' };
    let asked = 0;
    cam.requestLook = () => { asked++; };
    bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
    feelHost.frame(DT, state, DT);
    assert.equal(asked, looks);
  }

  // Request-queue seam: when the controller offers requestLook, the break takes it verbatim.
  // The real receipt fires only once every boss body is dead, and the body may be reaped before
  // the next presented frame — so the subject is captured at emit time and survives both.
  {
    const { state, cam, bus, feelHost } = makeRig({ zoom: 144 });
    state.run = { kind: 'survival', ruleset: 'swarm', wave: 3 };
    const boss = spawnHostile(state, 88, 300, 0, 0, 0, { radius: 120 });
    boss.data.boss = { kind: 'swarm', wave: 3 };
    boss.alive = false;
    const looks = [];
    cam.requestLook = (req) => { looks.push(req); };
    let pushes = 0;
    const origPush = cam.pushZoom;
    cam.pushZoom = (f, d, o) => { pushes++; return origPush(f, d, o); };
    bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
    state.entities.delete(boss.id);
    feelHost.frame(DT, state, DT);
    bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
    feelHost.frame(DT, state, DT);
    assert.equal(looks.length, 1, 'a duplicate defeat cannot queue another shot');
    assert.equal(looks[0].kind, 'bossBreak');
    assert.equal(looks[0].subject, boss, 'the look is aimed at the boss hull');
    assert.equal(looks[0].priority, 3);
    assert.equal(looks[0].holdS, cfg.breakHoldS);
    assert.equal(looks[0].returnS, cfg.breakReturnS);
    assert.equal(pushes, 0, 'the queued look replaces the fallback widening');
  }
});

// fh2-feel-frame-11: a throw release makes the lead body (largest mass x speed) the frame's
// second point through the live bus route — telekinesis:cast reads the lastCast ids the TK
// system wrote, massline:throw carries its payloadId — until impact, slow flight or the cap.
function flyBody(ent, frames) {
  for (let i = 0; i < frames; i++) {
    ent.prevPos.x = ent.pos.x;
    ent.prevPos.z = ent.pos.z;
    ent.pos.x += ent.vel.x * DT;
    ent.pos.z += ent.vel.z * DT;
  }
}

test('throw release: a telekinesis cast frames ship and lead body until the impact receipt', () => {
  const { state, player, cam, bus } = makeRig({ zoom: 144, withBus: true });
  // Unstubbed live route, landed queue present: the throw tail is sole owner, so no look
  // may be issued for a throw — the spy counts every requestLook and none may fire.
  const looks = [];
  const landedRequestLook = cam.requestLook;
  cam.requestLook = (req) => { looks.push(req); return landedRequestLook(req); };
  const light = spawnRock(state, 31, 120, 40, 8);
  light.mass = 10;
  light.vel = { x: 200, z: 0 };
  const heavy = spawnRock(state, 32, 260, -60, 16);
  heavy.mass = 500;
  heavy.vel = { x: 120, z: 30 };
  // The live producer shape: the TK system writes lastCast, then emits the cast.
  state.player.telekinesis = {
    phase: 'idle',
    lastCast: { tick: state.tick, ids: [light.id, heavy.id], dir: { x: 1, z: 0 } },
  };
  bus.emit('telekinesis:cast', { thrown: 2, tick: state.tick, dir: { x: 1, z: 0 } });

  for (let i = 0; i < 60; i++) { state.tick++; flyBody(heavy, 1); flyBody(light, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  let diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.throwTailActive, true, 'the thrown body owns the second point');
  assert.equal(diag.throwTargetId, heavy.id, 'the lead body is the largest mass x speed, not the fastest');
  const focus = cam.zoomDiagnostics();
  assert.ok(focus.focusX > heavy.pos.x * 0.25, `the frame leans toward the flying body (focusX ${focus.focusX.toFixed(1)})`);
  const hNdc = projectNdc(cam.obj, heavy.pos.x, heavy.pos.z);
  assert.ok(Math.abs(hNdc.x) <= 1 && Math.abs(hNdc.y) <= 1,
    `the flying body stays in the shot (${hNdc.x.toFixed(2)}, ${hNdc.y.toFixed(2)})`);
  const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
  assert.ok(Math.abs(pNdc.x) <= 0.70 && Math.abs(pNdc.y) <= 0.70, 'the ship stays in the central view');
  assert.equal(looks.length, 0, 'no queue look is issued for a throw — the tail owns the shot');

  // A hit by another body does not end the tail; the lead body's own impact does.
  bus.emit('combat:damage', { impactorId: light.id, targetId: 999 });
  for (let i = 0; i < 10; i++) { state.tick++; flyBody(heavy, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTailActive, true, 'another body\'s impact leaves the tail flying');
  bus.emit('combat:damage', { impactorId: heavy.id, targetId: 999, hullHit: true });
  for (let i = 0; i < 120; i++) { state.tick++; flyBody(heavy, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.throwTailActive, false, 'the tail ends on the lead body\'s impact');
  assert.equal(diag.throwTargetId, null);
  const settled = cam.zoomDiagnostics();
  assert.ok(Math.abs(settled.focusX - player.pos.x) < 15, `the frame returns to the ship (focusX ${settled.focusX.toFixed(1)})`);
  assert.equal(looks.length, 0, 'still no queue look after the impact ends the tail');
});

test('throw release: slow flight, the time limit and a body gone from the widest view all end the tail', () => {
  const { state, cam } = makeRig({ zoom: 144, withBus: true });
  const rock = spawnRock(state, 33, 180, 0, 14);
  rock.vel = { x: 150, z: 0 };
  assert.ok(cam.noteThrowRelease(rock.id), 'a flying body arms the tail');
  for (let i = 0; i < 30; i++) { state.tick++; flyBody(rock, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTailActive, true);
  rock.vel = { x: 20, z: 0 };
  for (let i = 0; i < 30; i++) { state.tick++; flyBody(rock, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTailActive, false, 'below 40 WU/s the body no longer owns the frame');

  const flownFor = (id, x, speed) => {
    const body = spawnRock(state, id, x, 20, 14);
    body.vel = { x: speed, z: 0 };
    cam.noteThrowRelease(body.id);
    let frames = 0;
    do { state.tick++; flyBody(body, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
    while (cam.zoomDiagnostics().framing.throwTailActive && ++frames < 400);
    return { seconds: frames * DT, x: projectNdc(cam.obj, body.pos.x, body.pos.z).x };
  };
  const seen = flownFor(34, 40, 60);
  assert.ok(Math.abs(seen.seconds - CAMERA_FRAMING_CONFIG.throwFraming.durationS) < 0.05,
    `a body that stays in the picture keeps the tail for the full window (${seen.seconds.toFixed(2)} s)`);
  const gone = flownFor(35, 180, 400);
  assert.ok(gone.seconds < 1 && Math.abs(gone.x) > 1, `one the widest view cannot hold lets go (${gone.seconds.toFixed(2)} s, at ${gone.x.toFixed(2)})`);
});

test('throw release: a held lock (boss included) keeps the frame; dropping it resumes the tail', () => {
  const { state, cam, bus } = makeRig({ zoom: 144, withBus: true });
  const thrown = spawnRock(state, 35, 200, 0, 14);
  thrown.vel = { x: 160, z: 0 };
  const boss = spawnRock(state, 36, 320, 120, 260);
  state.player.telekinesis = {
    phase: 'idle',
    lastCast: { tick: state.tick, ids: [thrown.id], dir: { x: 1, z: 0 } },
  };
  bus.emit('telekinesis:cast', { thrown: 1, tick: state.tick, dir: { x: 1, z: 0 } });
  state.player.targetId = boss.id;
  state.player.targetKind = 'object';
  for (let i = 0; i < 45; i++) { state.tick++; flyBody(thrown, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  let diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.lockFit, true, 'the boss lock holds the frame while it exists');
  assert.equal(diag.largeSubject, true, 'boss framing is unchanged under a throw');
  assert.equal(diag.throwTailActive, false, 'the throw does not steal a held lock\'s frame');
  state.player.targetId = null;
  for (let i = 0; i < 15; i++) { state.tick++; flyBody(thrown, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  diag = cam.zoomDiagnostics().framing;
  assert.equal(diag.throwTailActive, true, 'dropping the lock returns the frame to the flying body');
  assert.equal(diag.throwTargetId, thrown.id);
});

test('throw release: a massline throw arms the tail, issues no queue look, and its tether echo does not restart it', () => {
  const { state, cam, bus } = makeRig({ zoom: 144, withBus: true });
  // Unstubbed live route, landed queue present: a counting spy on the real requestLook.
  // The throw tail is sole owner, so the count must stay zero through every release shape.
  const looks = [];
  const landedRequestLook = cam.requestLook;
  cam.requestLook = (req) => { looks.push(req); return landedRequestLook(req); };
  const rock = spawnRock(state, 37, 200, 0, 14);
  rock.vel = { x: 180, z: 20 };
  bus.emit('massline:throw', {
    releaseId: 'rel-1', source: 'massline', physicsEarned: true, payloadId: rock.id,
    payloadSpeed: 180, exitSpeed: 180, tick: state.tick,
  });
  // The massline throw's own tether:released echo arrives a tick or two later, same body.
  bus.emit('tether:released', { targetId: rock.id });
  for (let i = 0; i < 30; i++) { state.tick++; flyBody(rock, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTargetId, rock.id, 'the massline payload body owns the frame');
  assert.equal(looks.length, 0, 'no queue look for a massline throw or its tether echo');

  const rock2 = spawnRock(state, 38, 220, 30, 14);
  rock2.vel = { x: 170, z: 0 };
  bus.emit('tether:released', { targetId: rock2.id });
  for (let i = 0; i < 30; i++) { state.tick++; flyBody(rock2, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTargetId, rock2.id,
    'a rope let-go frames its body through the tail alone');
  assert.equal(looks.length, 0, 'no queue look for a rope let-go either');

  bus.emit('combat:damage', { impactorId: rock2.id, targetId: 999, hullHit: true });
  for (let i = 0; i < 60; i++) { state.tick++; flyBody(rock2, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTailActive, false, 'the tail ends on impact with the queue present');
  assert.equal(looks.length, 0, 'still no queue look after the tail ends');
});

test('throw release: the Adventure earned zoom is deleted — both doors arm the same tail, a self-sling moves nothing', () => {
  const { state, cam } = makeRig({ zoom: 144, withBus: true });
  state.run = { kind: 'adventure', ruleset: 'adventure' };
  const rock = spawnRock(state, 39, 240, 0, 14);
  rock.vel = { x: 190, z: 0 };
  let pushes = 0;
  const origPush = cam.pushZoom;
  cam.pushZoom = (...args) => { pushes++; return origPush(...args); };

  const receipt = applyMasslineReleaseCameraCue(cam, state, {
    releaseId: 'rel-adv', source: 'massline', physicsEarned: true, payloadId: rock.id,
    payloadSpeed: 190, exitSpeed: 190, tick: state.tick,
  });
  assert.equal(receipt.zoomFactor, 0, 'no earned-release zoom in Adventure any more');
  assert.equal(receipt.throwTargetId, rock.id, 'the thrown body is recorded as the tail subject');
  assert.equal(pushes, 0, 'no push-zoom fires');
  for (let i = 0; i < 30; i++) { state.tick++; flyBody(rock, 1); cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1); }
  assert.equal(cam.zoomDiagnostics().framing.throwTailActive, true, 'Adventure flies the same tail as Swarm');

  const sling = applyMasslineReleaseCameraCue(cam, state, {
    releaseId: 'rel-sling', source: 'massline', physicsEarned: true, targetId: null,
    selfSlingBonusDv: 110, exitSpeed: 210, tick: state.tick,
  });
  assert.equal(sling.zoomFactor, 0, 'a self-sling (no thrown body) applies no zoom');
  assert.equal(sling.throwTargetId, null, 'a self-sling arms no new body');
  assert.equal(pushes, 0);
});

/** A sim event as the page hears it: through the worker's projection and its record ring. */
function acrossTheWorker(t, payload) {
  const { flat } = projectBridgeEvent(t, payload);
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 14 });
  writeLeanTurnRecords(producer, { tick: 1, lifecycleGeneration: 1, stateTick: 1, events: [{ t, p: flat, lane: 'sim', m: 'flight' }] });
  let heard = null;
  consumer.drain((record) => { if (record.type === t) heard = restoreLeanPayload(record.payload).payload; });
  return heard;
}

/** Where the ship stands on a 1280x720 picture in the second and a bit after `push`, in pixels along `dir`. */
function surgePixels({ push, dir = { x: 1, z: 0 }, motionReduce = false, screenShake = 100 }) {
  const rig = makeRig({ withBus: true, motionReduce });
  const { state, player, cam, bus } = rig;
  state.settings.video.screenShake = screenShake;
  Object.assign(player.vel, { x: 100 * dir.x, z: 100 * dir.z });
  player.rot = Math.atan2(dir.z, dir.x);
  const at = () => {
    state.tick++;
    flyBody(player, 1);
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    const ndc = projectNdc(cam.obj, player.pos.x, player.pos.z);
    return -ndc.x * dir.x * 640 + ndc.y * dir.z * 360;
  };
  let rest = 0;
  for (let i = 0; i < 120; i++) rest = at();
  push({ player, step: at, send: (t, payload) => bus.emit(t, acrossTheWorker(t, payload)) });
  const out = [];
  for (let i = 0; i < 75; i++) out.push(at() - rest);
  return out;
}

test('a boost slides the ship forward once and home inside a second, a launch less, never over a limit', () => {
  // One press: the dash and the boost start arrive together.
  const boost = ({ send, player }) => {
    send('ship:dash', { shipId: player.id, impulse: 40, swung: false });
    send('ship:boostStart', { shipId: player.id, burnDir: null });
  };
  const steps = (rows) => rows.slice(1).map((v, i) => Math.abs(v - rows[i]));
  for (const dir of [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
    const rows = surgePixels({ push: boost, dir });
    const peak = Math.max(...rows);
    assert.ok(peak >= 40 && peak <= 90, `peak ${peak.toFixed(1)} px`);
    assert.ok(Math.min(...rows) > -2, 'it never swings behind its place');
    assert.ok(rows.slice(60).every((v) => Math.abs(v) < 2), 'home within a second');
    assert.ok(Math.max(...steps([0, ...rows])) <= 20);
  }
  const again = surgePixels({ push: (rig) => { boost(rig); for (let i = 0; i < 12; i++) rig.step(); boost(rig); } });
  assert.ok(Math.max(...again) <= 90 && Math.max(...steps(again)) <= 20, 'a second press does not add to the first');

  const launch = (launchDv) => ({ send, player }) => send('tether:cut', { targetId: 9, launchDv, velocity: { ...player.vel } });
  const full = Math.max(...surgePixels({ push: launch(80) }));
  const half = Math.max(...surgePixels({ push: launch(20) }));
  assert.ok(full > 40 && full <= 50, `a full launch reads ${full.toFixed(1)} px`);
  assert.ok(Math.abs(half - full / 2) < 2, 'a weak one shows less');

  const still = (options) => assert.ok(surgePixels(options).every((v) => Math.abs(v) < 0.5));
  still({ push: launch(0) }); // a slack let-go
  still({ push: ({ send }) => send('ship:dash', { shipId: 77, impulse: 40 }) }); // somebody else's
  still({ push: boost, motionReduce: true });
  still({ push: boost, screenShake: 0 });
});
