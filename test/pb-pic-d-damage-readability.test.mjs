// SF-223 and SF-225 — keep threats readable as hulls take damage and the dock look plays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';

import { createChaseCamera } from '../src/render/camera.js';
import { requestDockCameraLook } from '../src/ui/uiRoot.js';

const VIEWPORT = { innerWidth: 1600, innerHeight: 900 };
const DT = 1 / 60;
const FOV = 50;
const TILT = 60;

function ship(id, x, z, team, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: extras.alive ?? true,
    hull: extras.hull ?? 100,
    team,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    radius: extras.radius ?? 6,
    maxSpeed: 120,
    bank: 0,
    data: { combat: extras.combat ?? null },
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

function settleCamera(state) {
  const camera = createChaseCamera(state, VIEWPORT);
  camera.snapToPlayer();
  for (let i = 0; i < 180; i++) camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  return camera;
}

function hullExtent(camera, { pos, radius }) {
  camera.obj.updateMatrixWorld(true);
  const points = [
    [pos.x - radius, pos.z], [pos.x + radius, pos.z],
    [pos.x, pos.z - radius], [pos.x, pos.z + radius],
  ];
  return Math.max(...points.map(([x, z]) => {
    const ndc = new Vector3(x, 0, z).project(camera.obj);
    assert.ok(ndc.z >= -1 && ndc.z <= 1, 'the hull stays within camera depth');
    return Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
  }));
}

function frame(state) {
  settleCamera(state);
  return { ...state.camera.focus, zoom: state.camera.displayedZoom };
}

test('SF-223: taking hull damage leaves the armed threat in the same safe frame', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = ship(2, 110, 15, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [attacker]);
  const before = frame(state);
  attacker.hull = 12;
  const camera = settleCamera(state);

  assert.deepEqual({ ...state.camera.focus, zoom: state.camera.displayedZoom }, before,
    'hull damage leaves the focus and zoom steady while the threat is still armed');
  assert.ok(hullExtent(camera, attacker) <= 0.85, 'the damaged attacker stays inside the safe frame');
  assert.ok(hullExtent(camera, player) <= 0.70, 'the pilot stays in the central 70%');
});

test('SF-223: disarm relaxes the frame, repair restores it, and a wreck leaves no camera pull', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = ship(2, 115, 15, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const otherAttacker = ship(3, -90, 0, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [attacker, otherAttacker]);
  const armed = frame(state);

  state.combat.entities = { [attacker.id]: { capabilities: { weapon: false } } };
  const disarmedCamera = settleCamera(state);
  assert.ok(state.camera.focus.x < armed.x, 'the focus relaxes when the attacker loses its weapon');
  assert.ok(hullExtent(disarmedCamera, attacker) <= 1, 'the disarmed contact remains on screen');

  delete state.combat.entities;
  assert.deepEqual(frame(state), armed, 'repair restores the armed threat frame');

  attacker.alive = false;
  attacker.hull = 0;
  assert.deepEqual(frame(state), frame(stateWith(player, [otherAttacker])),
    'the wreck leaves the same frame as the remaining attacker alone');
});

test('SF-225: the dock look widens and returns while the pilot and armed threat stay in frame', () => {
  const player = ship(1, 0, 0, 0, { radius: 7 });
  const attacker = ship(2, 110, 15, 1, { combat: { targetId: 1, lockTarget: 1 } });
  const state = stateWith(player, [attacker]);
  const camera = settleCamera(state);
  const settledZoom = state.camera.displayedZoom;
  state.render = { cameraCtrl: camera };
  assert.equal(requestDockCameraLook(state, false), true, 'the dock transition requests its live camera look');

  let widest = settledZoom;
  let threatExtent = 0;
  let playerExtent = 0;
  // 360 frames: the zoom ceiling lift to 720 WU (89f620b52b) lengthened the return leg
  // from the widest point; the assertions below still pin widest-point extents and the
  // final return to the exact flight zoom.
  for (let i = 0; i < 360; i++) {
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    widest = Math.max(widest, state.camera.displayedZoom);
    threatExtent = Math.max(threatExtent, hullExtent(camera, attacker));
    playerExtent = Math.max(playerExtent, hullExtent(camera, player));
  }
  assert.ok(widest > settledZoom * 1.10, 'the dock look opens the view');
  assert.ok(Math.abs(state.camera.displayedZoom - settledZoom) < 1, 'the view returns to its flight zoom');
  assert.ok(threatExtent <= 0.85, 'the armed threat stays inside the safe frame through the dock look');
  assert.ok(playerExtent <= 0.70, 'the pilot stays in the central 70% through the dock look');
});
