// CODEX-DS-CAMERA-NORTH-FIX
//
// Adventure's ordinary 144 WU chase, a Line latched to a throwable rock, three locked attackers and
// the cursor (or an assisted lead point) far north of the ship. The reported reproduction measured
// the player at NDC y -0.974 with the hull reaching 1.14: the ship was clipped off the bottom of
// the picture while the Line pointed north.
//
// Cause: the CX-019 solver clamps the player into the central 70% at its own zoom spring, then the
// camera adds the cursor aim lead afterwards. The final applied-zoom containment clamp that should
// catch that late contribution was skipped whenever the legacy group-fit containment floor was
// non-zero (`!(_contextMinZoom > 0)`), which is exactly what a three-attacker group creates for the
// first several seconds of a fight.
//
// These scenarios pin the report. The east-line control proves the fix does not re-centre
// Adventure's ordinary composed frame or flatten its Line/aim/zoom contributions.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { createChaseCamera } from '../src/render/camera.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { feel } from '../src/render/feel.js';
import { createCameraGate } from '../src/render/shakeAdmission.js';

const DT = 1 / 60;
const FOV = 50;
const TILT_DEG = 60;
const VIEWPORT = { innerWidth: 1280, innerHeight: 720 };
const ADVENTURE_ZOOM = 144;
const AIM_DIST = 900;

function makeRig(zoom = ADVENTURE_ZOOM) {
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
      video: { fov: FOV, motionReduce: false },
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
    camera: { zoom, tilt: TILT_DEG, lookAhead: null, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    render: {},
  };
  state.render.cameraGate = createCameraGate();
  const cam = createChaseCamera(state, VIEWPORT);
  state.render.cameraCtrl = cam;
  state.render.camera = cam.obj;

  const bus = createBus();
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
  return { state, player, cam };
}

function projectNdc(cameraObj, x, z) {
  cameraObj.updateMatrixWorld(true);
  const v = new THREE.Vector3(x, 0, z).project(cameraObj);
  return { x: v.x, y: v.y, z: v.z };
}

// The CX-019 hard law: the chase camera never rotates. For a tilted top-down look-at with no roll,
// the camera's local right axis has zero Y.
function cameraRollRadians(cameraObj) {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraObj.quaternion);
  return Math.asin(Math.max(-1, Math.min(1, right.y)));
}

function spawnHostile(state, id, x, z) {
  const ent = {
    id,
    type: 'ship',
    alive: true,
    team: 1,
    hull: 100,
    hullMax: 100,
    radius: 7,
    pos: { x, z },
    prevPos: { x, z },
    vel: { x: 0, z: 0 },
    // The real combat/AI packet: locked on the player and firing, so these attackers belong to
    // both the imminent-threat set and the legacy group-fit containment.
    data: {
      encounter: { id: 'codex-camera-north' },
      combat: { targetId: 1, lockTarget: 1 },
      intent: { fire: true },
    },
  };
  state.entities.set(id, ent);
  return ent;
}

function spawnThrowableRock(state, id, x, z, radius = 14) {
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
    // A swingable body: this is the tetherPayload flag the real tether system sets on throwable
    // rocks, which is what lets the Line frame the swing instead of treating it as mining.
    data: { tetherPayload: true },
  };
  state.entities.set(id, rock);
  return rock;
}

// Player hull footprint used by the probe that reported the defect. The centre can sit at the
// 0.64 NDC clamp and still keep every corner inside the picture.
function hullCorners(px, pz, headingRad) {
  const halfLength = 8;
  const halfWidth = 5;
  const c = Math.cos(headingRad);
  const s = Math.sin(headingRad);
  const out = [];
  for (const [lx, lz] of [
    [halfLength, halfWidth], [halfLength, -halfWidth],
    [-halfLength, halfWidth], [-halfLength, -halfWidth],
  ]) {
    out.push([px + lx * c - lz * s, pz + lx * s + lz * c]);
  }
  return out;
}

/**
 * Fly the reported north-Line dogfight. The player travels along `heading`; the throwable rock
 * stays 85 WU ahead on the Line and three locked attackers hold 95-115 WU ahead at their authored
 * lateral offsets. `aimDist` is the distance of the cursor / assisted lead point ahead of the ship,
 * which no longer moves the camera (only a lock frames).
 */
function runLineFight({
  zoom = ADVENTURE_ZOOM,
  heading = 0,
  aimDist = AIM_DIST,
  frames = 600,
} = {}) {
  const { state, player, cam } = makeRig(zoom);

  const rock = spawnThrowableRock(state, 50, 85, 0, 14);
  const hostiles = [
    spawnHostile(state, 20, 100, 10),
    spawnHostile(state, 21, 115, -12),
    spawnHostile(state, 22, 95, -25),
  ];
  state.player.tether = { active: true, targetId: rock.id };

  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const shipSpeed = 180;
  const attackerOffsets = [[100, 10], [115, -12], [95, -25]];

  let maxPlayerAbsNdcX = 0;
  let maxPlayerAbsNdcY = 0;
  let maxHullAbsNdc = 0;
  let maxLineAnchorAbsNdc = 0;
  let maxContextFloor = 0;
  let minZoom = Infinity;
  let maxZoom = -Infinity;
  let maxFocusAhead = 0;
  let maxLineBias = 0;
  let maxVelocityLead = 0;
  let maxFocusStepAfterWarmup = 0;
  let maxCameraRollRad = 0;
  let prevFocus = null;

  for (let i = 0; i < frames; i++) {
    state.simTime = i * DT;
    state.tick = i;

    player.prevPos.x = player.pos.x;
    player.prevPos.z = player.pos.z;
    player.vel.x = cos * shipSpeed;
    player.vel.z = sin * shipSpeed;
    player.rot = heading;
    player.bank = 0.9; // a hard turn: the camera must still not roll with the hull
    player.pos.x += player.vel.x * DT;
    player.pos.z += player.vel.z * DT;

    state.input.aimWorld = {
      x: player.pos.x + cos * aimDist,
      z: player.pos.z + sin * aimDist,
    };
    rock.pos.x = player.pos.x + cos * 85;
    rock.pos.z = player.pos.z + sin * 85;

    for (let k = 0; k < hostiles.length; k++) {
      const e = hostiles[k];
      const [ahead, side] = attackerOffsets[k];
      e.pos.x = player.pos.x + cos * ahead - sin * side;
      e.pos.z = player.pos.z + sin * ahead + cos * side;
      e.vel.x = player.vel.x * 0.9;
      e.vel.z = player.vel.z * 0.9;
    }
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);

    const pNdc = projectNdc(cam.obj, player.pos.x, player.pos.z);
    maxPlayerAbsNdcX = Math.max(maxPlayerAbsNdcX, Math.abs(pNdc.x));
    maxPlayerAbsNdcY = Math.max(maxPlayerAbsNdcY, Math.abs(pNdc.y));
    maxCameraRollRad = Math.max(maxCameraRollRad, Math.abs(cameraRollRadians(cam.obj)));

    const corners = hullCorners(player.pos.x, player.pos.z, heading);
    for (const [x, z] of corners) {
      const cNdc = projectNdc(cam.obj, x, z);
      maxHullAbsNdc = Math.max(maxHullAbsNdc, Math.abs(cNdc.x), Math.abs(cNdc.y));
    }

    const rockNdc = projectNdc(cam.obj, rock.pos.x, rock.pos.z);
    maxLineAnchorAbsNdc = Math.max(maxLineAnchorAbsNdc, Math.abs(rockNdc.x), Math.abs(rockNdc.y));

    const diag = cam.zoomDiagnostics();
    // 53b7aa9c6c deleted the legacy contextMinZoom diagnostic with the old chase composition.
    // Through the lane/framing seam the live containment floor is the framing fit zoom
    // (groupFitZoom stands down while a Line subject owns the frame).
    maxContextFloor = Math.max(maxContextFloor, diag.framing.fitZoom);
    minZoom = Math.min(minZoom, diag.dynamicZoom);
    maxZoom = Math.max(maxZoom, diag.dynamicZoom);
    const forwardX = cos;
    const forwardZ = sin;
    maxFocusAhead = Math.max(
      maxFocusAhead,
      (diag.focusX - player.pos.x) * forwardX + (diag.focusZ - player.pos.z) * forwardZ,
    );
    maxLineBias = Math.max(
      maxLineBias,
      Math.abs(diag.framing.lineBiasX * forwardX + diag.framing.lineBiasZ * forwardZ),
    );
    maxVelocityLead = Math.max(
      maxVelocityLead,
      Math.abs(diag.framing.leadX * forwardX + diag.framing.leadZ * forwardZ),
    );
    if (i >= 30 && prevFocus) {
      maxFocusStepAfterWarmup = Math.max(
        maxFocusStepAfterWarmup,
        Math.hypot(diag.focusX - prevFocus.x, diag.focusZ - prevFocus.z),
      );
    }
    prevFocus = { x: diag.focusX, z: diag.focusZ };
  }

  return {
    maxPlayerAbsNdcX,
    maxPlayerAbsNdcY,
    maxHullAbsNdc,
    maxLineAnchorAbsNdc,
    maxContextFloor,
    minZoom,
    maxZoom,
    maxFocusAhead,
    maxLineBias,
    maxVelocityLead,
    maxFocusStepAfterWarmup,
    maxCameraRollRad,
  };
}

test('Adventure north Line + max aim lead: hull stays inside the picture through a live containment floor', () => {
  const run = runLineFight({ zoom: ADVENTURE_ZOOM, heading: Math.PI / 2 });

  // The reported case is a group-fit containment window, not an idle frame: if this drops to zero
  // the scenario has stopped reproducing the defect and the containment assertion below is empty.
  assert.ok(
    run.maxContextFloor > 1,
    `the north-line reproduction must run with a live containment floor (max fitZoom ${run.maxContextFloor})`,
  );

  // Pre-fix: player NDC y -0.974, hull corner 1.14 (the hull was clipped off the bottom edge).
  assert.ok(
    run.maxPlayerAbsNdcX <= 0.70 + 1e-6 && run.maxPlayerAbsNdcY <= 0.70 + 1e-6,
    `player must stay in the central 70% in every frame (worst |ndc| x=${run.maxPlayerAbsNdcX.toFixed(3)}, y=${run.maxPlayerAbsNdcY.toFixed(3)})`,
  );
  assert.ok(
    run.maxHullAbsNdc <= 1.0,
    `the whole hull must stay inside the picture while aiming north along the Line (worst corner |ndc| ${run.maxHullAbsNdc.toFixed(3)})`,
  );

  // The Line and aim still do their job: the frame leans ahead of the ship and the anchor stays in
  // view. Flattening the camera back onto the player would satisfy containment but lose the swing.
  assert.ok(
    run.maxFocusAhead > 30,
    `the Line/aim frame must still lead the ship north (max focus ahead ${run.maxFocusAhead.toFixed(1)} WU)`,
  );
  assert.ok(
    run.maxLineBias > 30,
    `Line framing must still bias the swing frame (max line bias ${run.maxLineBias.toFixed(1)} WU)`,
  );
  assert.ok(
    run.maxVelocityLead > 0.5,
    `velocity lead must still participate in the composed frame (max lead ${run.maxVelocityLead.toFixed(1)} WU)`,
  );
  assert.ok(
    run.maxLineAnchorAbsNdc <= 1.0,
    `the Line anchor must stay inside the frame (worst |ndc| ${run.maxLineAnchorAbsNdc.toFixed(3)})`,
  );
  assert.ok(
    run.maxCameraRollRad < 1e-6,
    `banking must never rotate the chase camera (max roll ${run.maxCameraRollRad})`,
  );

  // No broad reframing: the camera keeps Adventure's fight-extent band and only moves smoothly
  // after the initial Line latch.
  // Current rule (20dc7d84 "Frame the full Line swing", 12-04): Line-owned zoom may exceed the ordinary
  // ±15% fight band to keep both Line ends in frame, bounded by lineFraming.maxZoomMultiplier.
  assert.ok(
    run.minZoom >= ADVENTURE_ZOOM * 0.85 - 1e-3
      && run.maxZoom <= ADVENTURE_ZOOM * CAMERA_FRAMING_CONFIG.lineFraming.maxZoomMultiplier + 1e-3,
    `camera distance must stay inside the close floor and the Line-owned zoom ceiling (saw ${run.minZoom.toFixed(1)}..${run.maxZoom.toFixed(1)})`,
  );
  assert.ok(
    run.maxFocusStepAfterWarmup <= 8,
    `the fix must not introduce a focus snap after the latch settles (worst frame step ${run.maxFocusStepAfterWarmup.toFixed(2)} WU)`,
  );
});

test('Adventure north Line keeps the hull in view at the close chase distance too', () => {
  const closeZoom = ADVENTURE_ZOOM * 0.85; // the saved Close chase setting
  const run = runLineFight({ zoom: closeZoom, heading: Math.PI / 2, frames: 420 });

  assert.ok(
    run.maxContextFloor > 1,
    `the Close-chase reproduction must run with a live containment floor (max fitZoom ${run.maxContextFloor})`,
  );
  assert.ok(
    run.maxPlayerAbsNdcX <= 0.70 + 1e-6 && run.maxPlayerAbsNdcY <= 0.70 + 1e-6,
    `Close chase must also keep the player in the central 70% (worst |ndc| x=${run.maxPlayerAbsNdcX.toFixed(3)}, y=${run.maxPlayerAbsNdcY.toFixed(3)})`,
  );
  assert.ok(
    run.maxHullAbsNdc <= 1.0,
    `Close chase must also keep the whole hull inside the picture (worst corner |ndc| ${run.maxHullAbsNdc.toFixed(3)})`,
  );
  assert.ok(
    run.maxLineBias > 30,
    `Close chase must keep the Line's swing bias (max line bias ${run.maxLineBias.toFixed(1)} WU)`,
  );
});

test('Adventure east Line keeps its composed offset instead of being re-centred', () => {
  const run = runLineFight({ zoom: ADVENTURE_ZOOM, heading: 0, frames: 600 });

  // Adventure's east-Line frame has always used the central-70% envelope, not a tight centre.
  // This control rejects a "fix" that simply pins the ship to screen centre and loses the swing.
  assert.ok(
    run.maxPlayerAbsNdcX <= 0.70 + 1e-6 && run.maxPlayerAbsNdcY <= 0.70 + 1e-6,
    `east Line must keep the player in the central 70% (worst |ndc| x=${run.maxPlayerAbsNdcX.toFixed(3)}, y=${run.maxPlayerAbsNdcY.toFixed(3)})`,
  );
  assert.ok(
    run.maxFocusAhead > 40,
    `east Line must keep its composed forward offset (max focus ahead ${run.maxFocusAhead.toFixed(1)} WU)`,
  );
  assert.ok(
    run.maxPlayerAbsNdcX > 0.4,
    `the east-Line frame must keep the ship off centre, not re-centred (max |ndcX| ${run.maxPlayerAbsNdcX.toFixed(3)}; the full-swing fit, 20dc7d84, holds it near 0.49 where the old frame reached 0.55)`,
  );
  assert.ok(
    run.maxLineAnchorAbsNdc <= 1.0,
    `the east Line anchor must stay inside the frame (worst |ndc| ${run.maxLineAnchorAbsNdc.toFixed(3)})`,
  );
});
