import assert from 'node:assert/strict';
import { getLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { Vector3 } from 'three';
import { createGameState } from '../src/core/gameState.js';
import { planFoundryHall, FOUNDRY_START_PRESS_ID } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createChaseCamera, SWARM_CHASE_ZOOM } from '../src/render/camera.js';
import { createFoundryOpeningCamera, FOUNDRY_OPENING_VIEW } from '../src/render/foundryOpeningCamera.js';

const viewport = { innerWidth: 1280, innerHeight: 720 };
const center = { x: -1900, z: -2460 };
const frameOrigin = { x: -2048, z: -2048 };
const hall = planFoundryHall({ at: center });
const dt = 1 / 60;

function makeOpening(bus = null) {
  const state = createGameState(4242);
  const player = { id: 1, type: 'ship', alive: true, pos: { ...hall.start }, prevPos: { ...hall.start },
    vel: { x: 0, z: 0 }, rot: 0, radius: 10, data: {}, flags: {} };
  state.mode = 'loading';
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, wave: 1, phase: 'active', retireToken: 1 };
  state.world.frameOrigin = frameOrigin;
  state.input = { moveX: 0, moveZ: 0, actions: {} };
  state.render = {};
  state.settings.video.fov = 50;
  const camera = createChaseCamera(state, viewport, null, bus);
  function follow(step = dt, pageNowMs = 5000, gateOpen) {
    camera.follow({ gameDt: step, steerDt: step, wallDt: step, wallNowMs: performance.timeOrigin + pageNowMs },
      1, undefined, undefined, center, gateOpen);
  }
  function project({ x, y = 0, z }) {
    camera.obj.updateMatrixWorld(true);
    const point = new Vector3(x - frameOrigin.x, y, z - frameOrigin.z).project(camera.obj);
    return { x: (point.x + 1) * 640, y: (1 - point.y) * 360 };
  }
  return { state, camera, follow, project, player };
}

function assertClear(name, point) {
  assert.ok(point.x >= 48 && point.x <= 1232 && point.y >= 132 && point.y <= 440,
    `${name} projects inside the clear rectangle, got ${JSON.stringify(point)}`);
}

test('the prepared first picture fits the hall and the admitted native opening bodies', () => {
  const { state, camera, follow, project, player } = makeOpening();
  follow(0);
  assert.equal(camera.obj.fov, 50, 'the establishing pose uses the same lens as the live view');
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance);
  assert.equal(state.camera.displayFov, 50, 'the worker camera witness uses the drawn lens');
  assertClear('pilot', project(player.pos));
  assertClear('door face', project(hall.gateDoor.pos));
  assertClear('press throat', project(hall.presses.find(press => press.id === FOUNDRY_START_PRESS_ID).pos));
  assertClear('the near hearth rim', project({ x: center.x, y: hall.floorTopY, z: center.z + 70 }));
  // Positions of the three admitted rocks in the retained ordinary native first-control capture.
  for (const [x, z] of [[-1620.6221, -2308.9531], [-1546.1187, -2193.2622], [-1651.9670, -2044.1553]]) {
    assertClear('admitted rock', project({ x, z }));
  }
  const twentyWu = project(player.pos).x - project({ ...player.pos, x: player.pos.x + 20 }).x;
  assert.ok(twentyWu >= 16 && twentyWu <= 19, `opening scale is ${twentyWu} px per 20 WU`);
});

test('real movement eases the frame back to normal chase over 0.45 s and keeps it there (fh2.refvid.04 C2)', () => {
  const { state, camera, follow } = makeOpening();
  follow(0);
  state.mode = 'flight';
  state.input.turnIntentFromAim = true;
  state.input.turnIntent = 0.5;
  follow();
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance, 'idle cursor aim keeps the opening composition');
  state.input.moveZ = 1;
  follow(dt, 5000);
  assert.equal(camera.obj.fov, 50);
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance,
    'the first frame of the handover still shows the whole opening — no snap');
  assert.equal(state.input.moveZ, 1, 'camera never consumes flight controls');
  follow(dt, 5225);
  const midway = state.camera.displayedZoom;
  follow(dt, 5450);
  assert.ok(state.camera.displayedZoom < 330, 'the ease completes 0.45 s after the first input');
  assert.ok(midway > state.camera.displayedZoom && midway < FOUNDRY_OPENING_VIEW.distance,
    'midway through the ease the frame sits between the opening and chase distances');
  state.input.moveZ = 0;
  follow(dt, 5500);
  assert.ok(state.camera.displayedZoom < 330, 'releasing the controls cannot replay the establishing frame');
});

test('something on the Rope ends the wide look by itself, whatever key put it there', () => {
  const { state, follow } = makeOpening();
  follow(0);
  state.mode = 'flight';
  state.player.tether = { ...state.player.tether, active: false, targetId: null };
  follow(dt, 5000);
  follow(dt, 5600);
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance, 'an empty Rope leaves it alone');
  Object.assign(state.player.tether, { active: true, targetId: 77 });
  follow(dt, 5700);
  follow(dt, 6200);
  assert.ok(state.camera.displayedZoom < FOUNDRY_OPENING_VIEW.distance / 2, `${state.camera.displayedZoom}`);
});

test('asking for stern during the wide opening starts at the picture already on screen', () => {
  const { state, follow, player, project } = makeOpening();
  follow(0);
  const before = project(player.pos);
  state.mode = 'flight';
  state.settings.gameplay.steeringView = 'racing';
  follow(dt, 5050);
  const next = project(player.pos);
  assert.ok(Math.hypot(next.x - before.x, next.y - before.y) < 5, 'no cut to ordinary overhead first');
  assert.ok(state.camera.viewMix > 0);
});

test('ordinary Swarm zoom admits the opening while a pilot zoom ends it', () => {
  const { state, camera, follow } = makeOpening();
  follow(0);
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM, 'the camera installs the Swarm door distance itself');
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance, 'the normal Swarm camera command preserves the opening');
  state.mode = 'flight';
  camera.applyZoomCommand({ delta: 8 });
  follow();
  assert.ok(state.camera.displayedZoom < 330, 'wheel, keyboard and trackpad zoom use the pilot request');
});

test('a visible phone pinch releases the opening through the direct zoom request', () => {
  const { state, follow } = makeOpening();
  state.camera.zoom = 550;
  follow(0);
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance, 'the opening can seed while covered');
  state.mode = 'flight';
  getLoadSession(state.render).veil.liftCost = { at: 5000, release: true };
  state.camera.zoom = 580;
  follow();
  assert.ok(state.camera.displayedZoom < FOUNDRY_OPENING_VIEW.distance);
  assert.equal(state.camera.zoom, 580, 'the camera does not clamp the phone request');
});

test('reduced motion gets the ordinary camera even on the prepared first picture', () => {
  const { state, follow, camera } = makeOpening();
  state.settings.accessibility.motionPreference = 'reduce';
  follow(0);
  assert.equal(camera.obj.fov, 50);
  assert.ok(state.camera.displayedZoom < 330);
  state.settings.accessibility.motionPreference = 'system';
  state.mode = 'flight';
  follow();
  assert.ok(state.camera.displayedZoom < 330, 'changing the setting does not replay the opening');
});

test('the camera compares the stamped frame to the page-relative reveal while game time holds', () => {
  const { state, follow } = makeOpening();
  follow(0);
  state.mode = 'flight';
  getLoadSession(state.render).veil.liftCost = { at: 5000, release: true };
  follow(0, 6000);
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance);
  follow(0, 7125);
  const midway = state.camera.displayedZoom;
  follow(0, 7450);
  assert.ok(Math.abs(midway - (FOUNDRY_OPENING_VIEW.distance + state.camera.displayedZoom) / 2) < 0.01);
  assert.ok(state.camera.displayedZoom < 330);
});

test('the one-shot starts counting at reveal and stays off for the rest of the run', () => {
  const opening = createFoundryOpeningCamera();
  const { state } = makeOpening();
  assert.equal(opening.weight(state, center, true, 5000), 1, 'asset admission cannot spend the visible window');
  state.mode = 'flight';
  getLoadSession(state.render).veil.liftCost = { at: 5000, release: true };
  assert.equal(opening.weight(state, center, true, 5700), 1);
  const settling = opening.weight(state, center, true, 7125);
  assert.ok(settling > 0 && settling < 1);
  assert.equal(opening.weight(state, center, true, 7450), 0);
  delete getLoadSession(state.render).veil.liftCost;
  assert.equal(opening.weight(state, center, true, 7600), 0);
  state.run = { ...state.run, retireToken: 2 };
  assert.equal(opening.weight(state, center, true, 7600), 1, 'Again can have its own establishment');
  state.run = { ...state.run, wave: 2 };
  assert.equal(opening.weight(state, center, true, 7600), 0, 'later rounds never launch the view');
});

test('the visible gate starts the ease once, even when reveal and the leaves run on different clocks', () => {
  for (const delay of [0, 3600]) {
    const { state, follow } = makeOpening();
    follow(0, 4900, 1);
    state.mode = 'flight';
    getLoadSession(state.render).veil.liftCost = { at: 5000, release: true };
    if (delay) {
      follow(dt, 5000 + delay - 16, 0.9);
      assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance);
    }
    follow(dt, 5000 + delay, 1);
    assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance);
    follow(dt, 5225 + delay, 1);
    const mid = state.camera.displayedZoom;
    follow(dt, 5450 + delay, 0);
    assert.ok(state.camera.displayedZoom < 330);
    assert.ok(Math.abs(mid - (FOUNDRY_OPENING_VIEW.distance + state.camera.displayedZoom) / 2) < 0.01);
  }
});

test('a resumed first wave skips the establishing shot without disabling a fresh Again', () => {
  const bus = createBus();
  const { state, follow } = makeOpening(bus);
  bus.emit('run:started', { runToken: state.run.retireToken, swarmResumed: true });
  follow(0);
  assert.ok(state.camera.displayedZoom < 330);
  state.run = { ...state.run, retireToken: 2 };
  follow(0);
  assert.equal(state.camera.displayedZoom, FOUNDRY_OPENING_VIEW.distance);
});
