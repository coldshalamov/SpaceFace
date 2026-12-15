import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { applyMasslineReleaseCameraCue, createChaseCamera } from '../src/render/camera.js';
import { feel } from '../src/render/feel.js';
import { createCameraGate } from '../src/render/shakeAdmission.js';

const DT = 1 / 60;
const VIEWPORT = { innerWidth: 1600, innerHeight: 900 };

function buildRig() {
  const player = {
    id: 1,
    type: 'ship',
    isPlayer: true,
    alive: true,
    team: 0,
    hull: 500,
    hullMax: 500,
    radius: 6,
    maxSpeed: 120,
    bank: 0.9,
    rot: 0,
    pos: { x: 10, z: -20 },
    prevPos: { x: 10, z: -20 },
    vel: { x: 0, z: 0 },
    flags: { boosting: false },
    data: {},
  };
  const foe = {
    id: 2,
    type: 'ship',
    alive: true,
    team: 1,
    hull: 100,
    hullMax: 100,
    radius: 6,
    mass: 200,
    pos: { x: 80, z: -20 },
    prevPos: { x: 80, z: -20 },
    vel: { x: 0, z: 0 },
    data: { encounter: { id: 'no-shake-test' } },
  };
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 10,
    tick: 600,
    timeScale: 1,
    settings: { video: { fov: 50, motionReduce: false }, accessibility: { flashReduce: false } },
    ui: { screenStack: [], docked: false },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    entities: new Map([[1, player], [2, foe]]),
    player: { tether: { active: false, targetId: null }, flybyFocus: { active: false, targetId: null } },
    combat: { attachments: { byId: {} } },
    camera: { zoom: 144, tilt: 60, lookAhead: null, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    render: {},
  };
  state.render.cameraGate = createCameraGate();
  const cam = createChaseCamera(state, VIEWPORT);
  state.render.cameraCtrl = cam;
  state.render.camera = cam.obj;

  const bus = createBus();
  const timeEffects = createTimeEffects(state);
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  const edge = { style: {}, isConnected: true };
  host._ensureEdge = () => edge;
  host.init({ state, bus, timeEffects });
  host._edgeEl = edge;
  cam.snapToPlayer();
  return { state, cam, bus, host };
}

test('CX-018 / CX-019: zero camera offset, zero shake, zero punch zoom, and zero rotation from any hit/impact/kill event', () => {
  const quiet = buildRig();
  const stormy = buildRig();

  // R10: camera shake is gone — the controller carries no trauma/kick/kill-beat API at all.
  assert.equal(typeof stormy.cam.addTrauma, 'undefined', 'R10: camera shake is gone — no addTrauma');
  assert.equal(typeof stormy.cam.impactKick, 'undefined', 'R10: camera shake is gone — no impactKick');
  assert.equal(typeof stormy.cam.killCam, 'undefined', 'R10: camera shake is gone — no killCam');

  // Settle both rigs identically first.
  for (let i = 0; i < 60; i++) {
    quiet.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    stormy.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
  }

  // Hammer the stormy rig with every impact/hit/kill/shake/kick/release source.
  stormy.bus.emit('combat:fire', { ownerId: 1, weaponId: 'torpedo_l' });
  stormy.bus.emit('combat:damage', {
    attackerId: 2, targetId: 1, isPlayer: true, brokeShield: true, hullHit: true,
    hullDamage: 120, amount: 120, weaponId: 'torpedo_l', pos: { x: 80, z: -20 },
  });
  stormy.bus.emit('combat:damage', {
    attackerId: 1, targetId: 2, hullHit: true, amount: 180, weaponId: 'railgun_m',
    approach: { x: 1, z: 0 },
  });
  stormy.bus.emit('physics:impact', {
    tick: 601, dp: 8000, aId: 1, bId: 2, playerInvolved: true, playerDeltaV: 140,
    preSolveClosingSpeed: 150, pos: { x: 10, z: -20 }, normal: { x: 1, z: 0 },
  });
  stormy.bus.emit('entity:killed', {
    id: 2, killerId: 1, capital: true, mass: 500, pos: { x: 80, z: -20 },
    cause: 'massline_whip', presentation: { direction: { x: 1, z: 0 } },
  });
  stormy.bus.emit('moment:holyShit', { score: 20, presentationOwner: 'stuntGrammar', framingSafe: true });
  stormy.bus.emit('tether:broken', { reason: 'overload' });
  stormy.bus.emit('charge:detonated', { pos: { x: 10, z: -20 } });
  // R10: camera shake is gone — the direct trauma/kick/killCam calls this harness used to make
  // have no API to call anymore; the bus events above are every shake source that exists.
  // CX-019: Swarm releases keep the frame still; the Adventure earned-release zoom is a separate
  // contract and is covered where it belongs. This test is the zero-offset proof, so run it in Swarm.
  quiet.state.run = { kind: 'survival', ruleset: 'swarm' };
  stormy.state.run = { kind: 'survival', ruleset: 'swarm' };
  applyMasslineReleaseCameraCue(stormy.cam, stormy.state, {
    source: 'massline', physicsEarned: true, exitSpeed: 240, exitAngle: 0,
  });

  // Step 60 frames and prove zero divergence on every single frame.
  for (let i = 0; i < 60; i++) {
    quiet.state.simTime += DT;
    stormy.state.simTime += DT;
    quiet.host.frame(DT, quiet.state, DT);
    stormy.host.frame(DT, stormy.state, DT);
    quiet.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    stormy.cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);

    assert.equal(stormy.state.camera.trauma, 0, `frame ${i}: trauma must stay 0`);
    assert.deepEqual(
      [stormy.cam.obj.position.x, stormy.cam.obj.position.y, stormy.cam.obj.position.z],
      [quiet.cam.obj.position.x, quiet.cam.obj.position.y, quiet.cam.obj.position.z],
      `frame ${i}: camera position must have 0 offset from impacts`,
    );
    assert.deepEqual(
      [stormy.cam.obj.quaternion.x, stormy.cam.obj.quaternion.y, stormy.cam.obj.quaternion.z, stormy.cam.obj.quaternion.w],
      [quiet.cam.obj.quaternion.x, quiet.cam.obj.quaternion.y, quiet.cam.obj.quaternion.z, quiet.cam.obj.quaternion.w],
      `frame ${i}: camera orientation must have 0 rotation offset from impacts`,
    );
    assert.equal(stormy.cam.obj.fov, quiet.cam.obj.fov, `frame ${i}: camera FOV must have 0 punch from impacts`);
    assert.equal(stormy.state.camera.displayedZoom, quiet.state.camera.displayedZoom, `frame ${i}: camera zoom must have 0 punch from impacts`);
  }
});
