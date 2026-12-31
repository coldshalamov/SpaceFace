// fh2-x-read-the-enemy(-2): one camera zoom that glides, one readable-hull floor, bolts sized by the
// weapon and the hull that fires them, and streaks that cover their travel at any frame rate.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { isSwarmControls } from '../src/data/swarmControls.js';
import { buildSwarmAgainRequest, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import {
  composeChaseZoom,
  createChaseCamera,
  readableHullZoomCeiling,
  resolveDoorZoom,
  HOSTILE_HULL_MIN_SCREEN_FRACTION,
  SWARM_CHASE_ZOOM,
} from '../src/render/camera.js';
import { DEFAULT_ZOOM, SWARM_ZOOM, tableChaseFraming } from '../src/render/tabletopPolicy.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import {
  boltHeadCap,
  FIGHTER_BOLT_LENGTH_SHARE,
  SMALLEST_FIGHTER_LENGTH_WU,
} from '../src/render/weapons/pixelFloor.js';
import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import { EnergyBoltPool } from '../src/render/weapons/energyBoltPool.js';
import { createReplayWeaponStage } from '../src/render/replayWeaponStage.js';
import { stampOccupantGeneration } from '../src/core/entity.js';

const viewport = { innerWidth: 1280, innerHeight: 720 };

function makeFlight(run) {
  const state = createGameState(4242);
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 10, data: {}, flags: {} };
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, player);
  state.entityList.push(player);
  state.run = run;
  state.input = { moveX: 0, moveZ: 0, actions: {} };
  state.render = {};
  state.settings.video.fov = 50;
  const camera = createChaseCamera(state, viewport);
  const follow = (dt = 1 / 60) => camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1);
  return { state, camera, follow, player };
}

function addPack(state, count, distance, radius) {
  const ids = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const id = 100 + i;
    const x = Math.cos(a) * distance;
    const z = Math.sin(a) * distance;
    const ent = { id, type: 'ship', alive: true, team: 1, hull: 50, radius,
      pos: { x, z }, prevPos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, data: { combat: { targetId: 1 } }, flags: {} };
    state.entities.set(id, ent);
    state.entityList.push(ent);
    ids.push(id);
  }
  return ids;
}

const swarmRun = () => ({ kind: 'survival', ruleset: 'swarm', wave: 2, phase: 'active', retireToken: 1 });

test('each door has one default: Swarm rests at 160 WU, Adventure keeps the 144 chase', () => {
  assert.equal(SWARM_CHASE_ZOOM, 160);
  assert.equal(resolveDoorZoom({ run: swarmRun() }), 160);
  assert.equal(resolveDoorZoom({ run: { kind: 'adventure', phase: 'active' } }), DEFAULT_ZOOM);
  assert.equal(resolveDoorZoom({}), DEFAULT_ZOOM);
});

test('the camera installs the Swarm distance on entry, the wheel choice sticks per door, Adventure comes back', () => {
  const { state, camera, follow } = makeFlight({ kind: 'adventure', phase: 'active' });
  follow();
  assert.equal(state.camera.zoom, DEFAULT_ZOOM, 'Adventure keeps its request');
  state.run = swarmRun();
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM, 'a live Swarm run opens at its own distance');
  camera.applyZoomCommand({ delta: 30 });
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 30, 'the wheel still works in the run');
  state.run = { kind: 'adventure', phase: 'active' };
  follow();
  assert.equal(state.camera.zoom, DEFAULT_ZOOM, 'leaving the run gives Adventure its own frame back');
  state.run = swarmRun();
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 30, "the pilot's Swarm choice sticks for the session");
});

for (const transition of ['dock', 'swarm']) {
  test(`a partial zoom gesture cannot switch the view after ${transition}`, () => {
    const { state, player, camera, follow } = makeFlight({ kind: 'adventure', phase: 'active' });
    state.settings.gameplay.steeringView = 'overhead';
    player.prevRot = .25;
    player.rot = .5;
    follow();
    const push = () => camera.applyZoomCommand({ delta: -1.8 });
    camera.applyZoomCommand({ level: 45 });
    push();
    follow();
    assert.equal(state.camera.viewKind, 'overhead');
    if (transition === 'dock') {
      state.ui.docked = true;
      follow();
      state.ui.docked = false;
    } else {
      state.run = swarmRun();
      follow();
      assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM);
      camera.applyZoomCommand({ level: 45 });
    }
    follow();
    push();
    follow();
    assert.equal(state.camera.viewKind, 'overhead', transition);
    push();
    follow();
    assert.equal(state.camera.viewKind, 'racing', 'deliberate squeeze still enters chase');
    assert.ok(state.camera.viewMix > 0);
    camera.applyZoomCommand({ delta: 8 });
    follow();
    assert.equal(state.camera.viewKind, 'overhead');
    assert.equal(state.camera.zoom, 45);
    assert.equal(state.settings.gameplay.steeringView, 'overhead');
  });
}

test('a Swarm retry keeps the Swarm distance through the real run reset', async (t) => {
  const page = createBus();
  let opts;
  page.on('game:new', payload => { opts = structuredClone(payload); });
  assert.ok(requestCrucibleRun(page, swarmPlaySetup({ seed: 77 }), 'swarm'));
  assert.ok(opts?.crucibleLaunch);
  const host = await createSimTestHost({ seed: 77, boot: { kind: 'swarm', opts } });
  t.after(() => host.dispose());
  const { state } = host;
  await host.send(0, { kind: 'mode', mode: 'flight' });
  state.settings.video.fov = 50;
  const camera = createChaseCamera(state, viewport);
  const follow = () => camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1);

  async function retry(id) {
    const previous = state.meta;
    const request = buildSwarmAgainRequest();
    opts = null;
    assert.ok(requestCrucibleRun(page, request.setup, request.ruleset));
    assert.ok(opts?.crucibleLaunch);
    const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id, op: 'newGameBoot', args: { opts } });
    const ack = reply.rpcAcks?.find(row => row.id === id);
    assert.ok(ack?.ok && ack.result?.ok, 'Swarm retry refused: ' + JSON.stringify(ack)?.slice(0, 300));
    await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.notEqual(state.meta, previous, 'Again replaced the run');
    assert.ok(isSwarmControls(state), 'the retry entered a live Swarm run');
    follow();
  }

  assert.ok(isSwarmControls(state));
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM);
  await retry('chase-straight-retry');
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM, 'Again lands at 160, not the reset 144');

  camera.applyZoomCommand({ delta: 26 });
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 26);
  // This event runs after the reset and before the worker prepares the next arena.
  let framed = false;
  host.bus.on('game:newGame', () => {
    if (isSwarmControls(state)) return;
    follow();
    framed = true;
  });
  await retry('chase-framed-retry');
  assert.ok(framed, 'the camera saw a frame between reset and Swarm entry');
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 26, "the pilot's Swarm distance survives Again");
});

// FND-PLAY-SWARM-CLOSE-CAMERA: the fight is seen from close up. These drive the live camera.
function settle(follow, state, frames = 360) {
  for (let i = 0; i < frames; i++) follow();
  return state.camera.displayedZoom;
}
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.05,
  `${label}: ${actual.toFixed(2)} WU, wanted ${expected}`);
function place(state, id, x, z) {
  const ent = state.entities.get(id);
  ent.pos.x = x; ent.pos.z = z;
  ent.prevPos.x = x; ent.prevPos.z = z;
}

test('a hostile close by opens the Swarm frame to 200, and only a close one', () => {
  const { state, follow } = makeFlight(swarmRun());
  near(settle(follow, state), 160, 'no hostile');
  const [id] = addPack(state, 1, 250, 12);
  near(settle(follow, state), 200, 'a hostile 250 to the side');
  place(state, id, 450, 0);
  near(settle(follow, state), 160, 'the same hostile 450 away');
  // Up the screen nothing but the floor can open the frame this far, so it shows the floor alone:
  // on inside 260, held out to 300, and not back on until 260 again.
  place(state, id, 0, 250);
  near(settle(follow, state), 200, 'on at 250');
  place(state, id, 0, 290);
  near(settle(follow, state), 200, 'still on at 290');
  place(state, id, 0, 310);
  near(settle(follow, state), 160, 'off at 310');
  place(state, id, 0, 290);
  near(settle(follow, state), 160, 'not back on at 290');
  place(state, id, 0, 250);
  near(settle(follow, state), 200, 'on again at 250');
  state.entities.get(id).alive = false;
  near(settle(follow, state), 160, 'a dead hull asks for nothing');
});

test('the close chase setting keeps its share of both distances', () => {
  const { state, follow } = makeFlight(swarmRun());
  state.settings.video.chaseClose = true;
  near(settle(follow, state), 160 * 0.85, 'resting');
  addPack(state, 1, 0, 12);
  place(state, 100, 0, 250);
  near(settle(follow, state), 200 * 0.85, 'a hostile close by');
});

test('a pack never opens the Swarm frame past 200', () => {
  const { state, follow, camera } = makeFlight(swarmRun());
  addPack(state, 9, 200, 12);
  let widest = 0;
  for (let i = 0; i < 360; i++) {
    follow();
    widest = Math.max(widest, state.camera.displayedZoom);
  }
  assert.ok(widest <= SWARM_ZOOM.near + 1e-6, `nine at 200 opened the frame to ${widest.toFixed(2)}`);
  near(state.camera.displayedZoom, 200, 'settled on the fight distance');
  assert.ok(camera.zoomDiagnostics().framing.imminentThreatCount > 0, 'the pack is really attacking');
});

test('a pilot who turns the wheel keeps that distance', () => {
  const out = makeFlight(swarmRun());
  out.follow();
  out.camera.applyZoomCommand({ delta: 400 - out.state.camera.zoom });
  addPack(out.state, 1, 250, 12);
  near(settle(out.follow, out.state), 400, 'turned out to 400');
  const inward = makeFlight(swarmRun());
  inward.follow();
  inward.camera.applyZoomCommand({ delta: 120 - inward.state.camera.zoom });
  addPack(inward.state, 1, 0, 12);
  place(inward.state, 100, 0, 250);
  near(settle(inward.follow, inward.state), 120, 'turned in to 120 with a hostile 250 away');
  // Keys multiply by 1.12 each way: four out and four back is the rest distance again, and the
  // fight distance with it, although the number comes back a hair over 160.
  const back = makeFlight(swarmRun());
  back.follow();
  for (const step of [1.12, 1.12, 1.12, 1.12, 1 / 1.12, 1 / 1.12, 1 / 1.12, 1 / 1.12]) {
    back.camera.applyZoomCommand({ delta: back.state.camera.zoom * (step - 1) });
  }
  assert.notEqual(back.state.camera.zoom, SWARM_ZOOM.rest, 'the round trip really misses by a rounding');
  addPack(back.state, 1, 0, 12);
  place(back.state, 100, 0, 250);
  near(settle(back.follow, back.state), 200, 'turned out and back to rest');
});

test('wideners do not stack: the frame opens to the largest one that asks', () => {
  // A group fit at 2x and a speed opening at 1.4x used to multiply to 2.8x.
  assert.equal(composeChaseZoom(184, 368, 1.4, 1), 368);
  assert.equal(composeChaseZoom(184, 184, 1.4, 1), 184 * 1.4);
  assert.equal(composeChaseZoom(184, 184, 1.1, 2.35), 184 * 2.35, 'the build view is one opening, not a product');
  // The idle tighten (fit below base) still scales with an opening, continuous at fit = 1.
  assert.equal(composeChaseZoom(144, 144 * 0.85, 1, 1), 144 * 0.85);
  assert.ok(Math.abs(composeChaseZoom(144, 144 * 0.9999, 1.3) - composeChaseZoom(144, 144, 1.3)) < 0.05);
});

test('one floor: every automatic widening stops before a hull falls under 28 px at 720p', () => {
  const r = 12;
  const ceiling = readableHullZoomCeiling(r, 50);
  // Diameter over the screen height at that distance is exactly the 28 px share of 720.
  const share = (2 * r) / (2 * ceiling * Math.tan(25 * Math.PI / 180));
  assert.ok(Math.abs(share - HOSTILE_HULL_MIN_SCREEN_FRACTION) < 1e-9);
  assert.ok(Math.abs(share * 720 - 28) < 1e-6);
  // A portrait phone reads the short side: the same hull may not shrink under 28/720 of the width.
  assert.ok(Math.abs(readableHullZoomCeiling(r, 50, 0.5) - ceiling * 2) < 1e-9);
  assert.equal(composeChaseZoom(184, 900, 2.5, 1, ceiling), ceiling, 'a Line fit past the floor is clamped');
  assert.equal(composeChaseZoom(184, 528, 2.5, 1, ceiling), 528, 'a group fit and overspeed open to the larger, not the product');
  assert.equal(readableHullZoomCeiling(0, 50), Infinity, 'no hostile, no ceiling');
  // The pilot's own base always wins over the floor: the wheel is never overruled.
  assert.equal(composeChaseZoom(330, 330, 1, 1, 200), 330);
  // The lock's old 22 px ceiling is folded in: the framing config carries no second fraction.
  assert.equal(CAMERA_FRAMING_CONFIG.selectionFraming.minHullScreenFraction, undefined);
});

test('the live chase camera clamps a stacked opening at the readable-hull ceiling', () => {
  // Adventure: the one door whose pack fit still opens this wide (Swarm stops at 200).
  const { state, follow, camera } = makeFlight({ kind: 'adventure', phase: 'active' });
  // The group solver drops contacts it cannot fit at the pilot's composition
  // cap. Keep the pack close enough to participate but too wide for 28 px hulls.
  const pack = addPack(state, 9, 300, 5);
  for (let i = 0; i < 240; i++) follow();
  const ceiling = readableHullZoomCeiling(5, 50);
  const { framing } = camera.zoomDiagnostics();
  assert.ok(framing.groupFit && framing.groupFitZoom > ceiling, 'the unclamped pack fit exceeds the hull ceiling');
  assert.ok(state.camera.displayedZoom > DEFAULT_ZOOM + 20, 'the pack really did ask for a wider frame');
  assert.ok(state.camera.displayedZoom <= ceiling + 1e-6,
    `displayed ${state.camera.displayedZoom.toFixed(1)} WU stays inside the ${ceiling.toFixed(1)} WU readable-hull ceiling`);
  // The pack dies at once: the frame glides back at the framing's zoom rate, never in one frame.
  for (const id of pack) state.entities.get(id).alive = false;
  let last = state.camera.displayedZoom;
  let worst = 0;
  for (let i = 0; i < 120; i++) {
    follow();
    worst = Math.max(worst, Math.abs(state.camera.displayedZoom - last));
    last = state.camera.displayedZoom;
  }
  assert.ok(worst <= 330 / 60 + 1e-6, `no zoom pop when the hostiles go (worst step ${worst.toFixed(2)} WU)`);
});

// Two zoom inputs cross: a wide pack fit dies while the pilot flies at an earned overspeed. The fit falls and the speed
// opening rises; the old composition took max() of two separately damped values, so the zoom rate
// kinked where they crossed and the player saw a velocity hitch. A kink is a step in the rate that
// does not shrink with the frame step; a continuous rate changes by less each frame as frames get shorter.
function worstRateStep(dt) {
  const { state, follow, player } = makeFlight({ kind: 'adventure', phase: 'active' });
  const pack = addPack(state, 9, 300, 12);
  for (let i = 0; i < Math.round(4 / dt); i++) follow(dt);
  const settled = state.camera.displayedZoom;
  for (const id of pack) state.entities.get(id).alive = false;
  state.render.velocityLanguage = { schema: 'velocity_language_v1', ownerId: player.id, drive: { exceptionalSpeed: 0.07 } };
  let last = state.camera.displayedZoom;
  let lastRate = 0;
  let worst = 0;
  for (let i = 0; i < Math.round(3 / dt); i++) {
    follow(dt);
    const rate = (state.camera.displayedZoom - last) / dt;
    if (i > 0) worst = Math.max(worst, Math.abs(rate - lastRate));
    last = state.camera.displayedZoom;
    lastRate = rate;
  }
  return { settled, worst, end: last };
}

test('crossing zoom inputs never kink the zoom rate: one spring glides the composed frame', () => {
  const at60 = worstRateStep(1 / 60);
  const at240 = worstRateStep(1 / 240);
  assert.ok(at60.settled > DEFAULT_ZOOM * 1.4, `the pack held a wide frame (${at60.settled.toFixed(1)} WU)`);
  assert.ok(Math.abs(at60.end - at240.end) < 0.5, 'both frame rates settle on the same overspeed frame');
  assert.ok(at60.end > DEFAULT_ZOOM * 1.05, `the speed opening holds the frame open (${at60.end.toFixed(1)} WU)`);
  // HEAD before this job: 51.9 WU/s at 60 Hz and 45.2 WU/s at 240 Hz (the kink at the crossing).
  assert.ok(at240.worst < at60.worst * 0.5,
    `the per-frame rate step shrinks with the frame (60 Hz ${at60.worst.toFixed(1)}, 240 Hz ${at240.worst.toFixed(1)} WU/s)`);
  assert.ok(at240.worst < 15, `no velocity hitch at 240 Hz (${at240.worst.toFixed(1)} WU/s per frame)`);
});

test('the sim lane derives the same Swarm distance the camera stands at', () => {
  const lane = createGameState(91);
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, maxSpeed: 160, data: {}, flags: {} };
  lane.playerId = 1;
  lane.entities.set(1, player);
  lane.entityList.push(player);
  const view = { width: 1280, height: 720 };
  // The Adventure derivation of the same request is the reference: with nothing near, Swarm adds no
  // second widener.
  lane.run = { kind: 'adventure', phase: 'active' };
  lane.camera.zoom = SWARM_CHASE_ZOOM;
  const atRest = tableChaseFraming(lane, view).distance;
  lane.run = swarmRun();
  assert.equal(tableChaseFraming(lane, view).distance, atRest, 'one request derives one distance in either door');
  // Headless, or the first tick after a reset, carries the fresh 144 record and no camera frame: the
  // derived view stands where the camera is about to, at the Swarm door's own distance.
  lane.camera.zoom = DEFAULT_ZOOM;
  assert.equal(tableChaseFraming(lane, view).distance, atRest, 'no camera frame yet: the Swarm door distance');
  // A transported camera frame is the truth the player sees.
  lane.camera.zoom = SWARM_CHASE_ZOOM + 30;
  lane.camera.displayedZoom = SWARM_CHASE_ZOOM + 30;
  assert.equal(tableChaseFraming(lane, view).distance, SWARM_CHASE_ZOOM + 30);
});

test('the sim lane holds the same close fight distance as the camera', () => {
  const lane = createGameState(91);
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, maxSpeed: 160, data: {}, flags: {} };
  // Hostile without a lock on the pilot, so no other floor in the derivation can answer for it.
  const foe = { id: 2, type: 'ship', alive: true, team: 1, hull: 50, radius: 12, pos: { x: 0, z: 250 },
    vel: { x: 0, z: 0 }, data: { encounter: { id: 'near' } }, flags: {} };
  lane.playerId = 1;
  lane.run = swarmRun();
  for (const ent of [player, foe]) { lane.entities.set(ent.id, ent); lane.entityList.push(ent); }
  const view = { width: 1280, height: 720 };
  const distance = () => tableChaseFraming(lane, view).distance;
  assert.equal(distance(), SWARM_ZOOM.near, 'a hostile 250 away');
  foe.pos.z = 270;
  assert.ok(distance() < SWARM_ZOOM.near, 'none within 260');
  foe.pos.z = 250;
  lane.camera.zoom = 150;
  assert.ok(distance() < SWARM_ZOOM.near, "a turned wheel is the pilot's");
  lane.camera.zoom = DEFAULT_ZOOM;
  lane.run = { kind: 'adventure', phase: 'active' };
  assert.ok(distance() < SWARM_ZOOM.near, 'Adventure has no floor');
});

test('a bolt is sized by its weapon and the hull that fires it', () => {
  const wasp = ENEMY_TYPES.find((def) => def.id === 'wasp_swarmer');
  assert.ok(SMALLEST_FIGHTER_LENGTH_WU <= wasp.collisionRadius * 2, 'sized from the drawn Wasp, inside its collision disc');
  const pulse = resolveWeaponRecipe('wpn_pulse_laser_s').flight;
  const fighter = boltHeadCap(pulse, wasp.collisionRadius);
  assert.equal(fighter.length, SMALLEST_FIGHTER_LENGTH_WU * FIGHTER_BOLT_LENGTH_SHARE, 'fighter bolts stay at 60% of a Wasp');
  assert.equal(fighter.width, 3);
  assert.deepEqual(boltHeadCap(pulse, 6), fighter, 'a hull smaller than a Wasp still fires a Wasp-sized bolt');
  const gunship = boltHeadCap(pulse, 36);
  assert.ok(gunship.length > fighter.length * 2.5, 'a heavy hull fires a bolt in proportion to its own body');
  // Heavy guns keep their authored weight whatever fires them.
  const rail = resolveWeaponRecipe('wpn_railgun_m').flight;
  const siege = resolveWeaponRecipe('wpn_siege_lance_l').flight;
  assert.ok(rail.dashLength >= 24 && boltHeadCap(rail, wasp.collisionRadius).length === rail.dashLength,
    'the rail keeps its authored spear');
  const lance = boltHeadCap(siege, wasp.collisionRadius);
  assert.ok(siege.dashLength >= 18 && lance.length === siege.dashLength, 'the siege lance keeps its authored length');
  assert.ok(siege.width >= 4.1 && lance.width === siege.width, 'and its authored breadth');
});

function chaseCamera() {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, SWARM_CHASE_ZOOM * Math.sin(Math.PI / 3), -SWARM_CHASE_ZOOM * Math.cos(Math.PI / 3));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function boltScene(weaponId, firerRadius) {
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  const firer = { id: 'foe', type: 'ship', alive: true, team: 1, radius: firerRadius, pos: { x: -60, z: 0 } };
  const round = { id: 9, type: 'projectile', alive: true, team: 1, ownerId: 'foe',
    pos: { x: 0, z: 0 }, prevPos: { x: -700 / 60, z: 0 }, vel: { x: 700, z: 0 },
    data: { weaponId, damageType: 'energy' } };
  presenter.state = {
    playerId: 'pilot',
    entityList: [round],
    entities: new Map([['foe', firer], [9, round]]),
    settings: { video: { bloom: false, motionReduce: false }, accessibility: { flashReduce: false } },
    render: { meshes: new Map() },
  };
  const camera = chaseCamera();
  const draw = (dt) => presenter.update(dt, { state: presenter.state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  return { presenter, round, firer, draw };
}

test('a 700 WU/s bolt at a 25 ms frame draws one continuous streak over its travel', () => {
  const frame = 0.025;
  const { presenter, round, draw } = boltScene('wpn_pulse_laser_s', 12);
  draw(frame);
  const bolts = presenter.bolts;
  assert.equal(bolts.live, 1);
  const firstHead = bolts.pos.getX(0);
  for (let i = 0; i < 4; i++) {
    round.prevPos.x = round.pos.x;
    round.pos.x += 700 * frame;
    draw(frame);
    const head = bolts.pos.getX(0);
    const tail = bolts.prev.getX(0);
    assert.equal(head, round.pos.x, 'the streak front sits on the round');
    assert.ok(tail <= round.pos.x - 700 * frame + 1e-6,
      `frame ${i}: the streak reaches back past where the round was drawn last frame (${tail.toFixed(2)})`);
    assert.ok(head - tail <= 700 * frame * 1.5, 'and no further than a short tail behind it');
  }
  assert.ok(bolts.pos.getX(0) > firstHead);
  // The head glow keeps the fighter cap; the swept segment is longer than the cap and is never cut.
  assert.equal(bolts.limits.getY(0), SMALLEST_FIGHTER_LENGTH_WU * FIGHTER_BOLT_LENGTH_SHARE);
  assert.ok(700 * frame > bolts.limits.getY(0), 'the travel per frame really is longer than the head cap');
  const shader = bolts.material.vertexShader;
  assert.match(shader, /float head = min\(max\(aBoltSize\.x, worldPerPx \* uMinLengthPixels\), capLength\);/);
  assert.match(shader, /float dash = max\(head, swept\);/);
  assert.match(shader, /vec3 mid = curr - axis \* \(dash \* 0\.5\);/, 'the streak is anchored at the round, reaching back');
  assert.match(shader, /float width = min\(max\(aBoltSize\.y \* ballisticWidth, worldPerPx \* minPixels\), capWidth\)/);
  presenter.dispose();
});

test('the live presenter hands heavy rounds their authored caps and fighters the Wasp share', () => {
  const read = (weaponId, firerRadius) => {
    const { presenter, draw } = boltScene(weaponId, firerRadius);
    draw(1 / 60);
    const out = { length: presenter.bolts.limits.getY(0), width: presenter.bolts.limits.getZ(0) };
    presenter.dispose();
    return out;
  };
  assert.deepEqual(read('wpn_pulse_laser_s', 12), { length: 12, width: 3 });
  const rail = resolveWeaponRecipe('wpn_railgun_m').flight;
  assert.equal(read('wpn_railgun_m', 12).length, Math.fround(rail.dashLength));
  const siege = resolveWeaponRecipe('wpn_siege_lance_l').flight;
  const lance = read('wpn_siege_lance_l', 12);
  assert.equal(lance.length, Math.fround(siege.dashLength));
  assert.equal(lance.width, Math.fround(siege.width));
  assert.ok(read('wpn_pulse_laser_s', 36).length > 12 * 2.5, 'a big hull fires a bigger bolt');
  // A firer that dies mid-flight leaves its round the size it was fired at, never a Wasp's.
  const { presenter, firer, draw } = boltScene('wpn_pulse_laser_s', 36);
  draw(1 / 60);
  const fired = presenter.bolts.limits.getY(0);
  presenter.state.entities.delete(firer.id);
  draw(1 / 60);
  assert.equal(presenter.bolts.limits.getY(0), fired);
  presenter.dispose();
});

test('the old global bolt cap is gone from the shader', () => {
  const shader = readFileSync(new URL('../src/render/weapons/energyBoltPool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(shader, /uMaxLengthWorld|uMaxWidthWorld|BOLT_MAX_LENGTH_WU|BOLT_MAX_WIDTH_WU/);
});

test('a reused projectile id never inherits the old round\'s firer', () => {
  // Ids recycle through freeIds the tick a round retires; the occupant generation is what tells
  // the new round from the old one (core/entity.js stampOccupantGeneration).
  const store = { nextOccupantGeneration: 1 };
  const { presenter, round, draw } = boltScene('wpn_pulse_laser_s', 36);
  stampOccupantGeneration(store, round);
  draw(1 / 60);
  const gunshipCap = presenter.bolts.limits.getY(0);
  assert.ok(gunshipCap > 12 * 2.5, 'the gunship fires a gunship-sized bolt');
  // Next frame: the gunship's round is gone and a Wasp's round holds id 9.
  const wasp = { id: 'wasp', type: 'ship', alive: true, team: 1, radius: 12, pos: { x: -30, z: 0 } };
  const reused = { id: 9, type: 'projectile', alive: true, team: 1, ownerId: 'wasp',
    pos: { x: 0, z: 0 }, prevPos: { x: -700 / 60, z: 0 }, vel: { x: 700, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_s', damageType: 'energy' } };
  stampOccupantGeneration(store, reused);
  presenter.state.entities.set('wasp', wasp);
  presenter.state.entities.set(9, reused);
  presenter.state.entityList[0] = reused;
  draw(1 / 60);
  assert.equal(presenter.bolts.limits.getY(0), SMALLEST_FIGHTER_LENGTH_WU * FIGHTER_BOLT_LENGTH_SHARE,
    'the Wasp\'s round on the reused id draws the Wasp share, not the gunship\'s head');
  // And the new round keeps its own latch when its firer dies.
  presenter.state.entities.delete('wasp');
  draw(1 / 60);
  assert.equal(presenter.bolts.limits.getY(0), SMALLEST_FIGHTER_LENGTH_WU * FIGHTER_BOLT_LENGTH_SHARE);
  presenter.dispose();
});

test('bolts sort on the streak centre the shader draws, not the (curr + prev) midpoint', () => {
  const pool = new EnergyBoltPool(new THREE.Scene(), { capacity: 4 });
  const camera = chaseCamera();
  pool.setCamera(camera, 720);
  pool.beginFrame();
  const bolt = (entityId, z, prevZ, az, length, headCapLength) => ({
    entityId, x: 0, y: 0.32, z, prevX: 0, prevY: 0.32, prevZ: prevZ, ax: 0, ay: 0, az,
    length, width: 1, intensity: 1, variant: 0, coreR: 1, coreG: 1, coreB: 1,
    sheathR: 1, sheathG: 1, sheathB: 1, minPixels: 0, headCapLength, headCapWidth: 3,
  });
  // A short swept round 6 WU beyond the origin: its 12 WU capped head reaches back to z = 0.
  pool.writeBolt(bolt('swept', 6, 5, 1, 1, 12));
  // An unswept 24 WU head at the origin flying at the camera (a rail spear, a motor flame) reaches
  // 24 WU away from it: its drawn centre is at z = 12, behind the swept round's, though its
  // (curr + prev) midpoint sits in front.
  pool.writeBolt(bolt('spear', 0, 0, -1, 24, 24));
  pool.commit();
  assert.deepEqual(['spear', 'swept'].map((id) => pool.byEntity.get(id)), [0, 1],
    'the spear, whose drawn body is farther from the camera, draws first');
  pool.dispose();
});

test('a death replay draws heavy rounds with their authored caps and fighters with the Wasp share', () => {
  const stage = createReplayWeaponStage(new THREE.Scene());
  stage.begin(chaseCamera(), 1 / 60, undefined, 720);
  // killcamStage.js writes each taped round as (index, weaponId, team, x, z, vx, vz, dt).
  stage.write(0, 'wpn_pulse_laser_s', 1, 0, 0, 700, 0, 1 / 60);
  stage.write(1, 'wpn_railgun_m', 1, 0, 30, 900, 0, 1 / 60);
  stage.write(2, 'wpn_siege_lance_l', 1, 0, 60, 400, 0, 1 / 60);
  stage.end();
  const caps = (id) => {
    const slot = stage.pool.byEntity.get(id);
    return { length: stage.pool.limits.getY(slot), width: stage.pool.limits.getZ(slot) };
  };
  assert.deepEqual(caps(0), { length: 12, width: 3 });
  const rail = resolveWeaponRecipe('wpn_railgun_m').flight;
  assert.equal(caps(1).length, Math.fround(rail.dashLength), 'the rail keeps its spear in the replay');
  const siege = resolveWeaponRecipe('wpn_siege_lance_l').flight;
  assert.deepEqual(caps(2), { length: Math.fround(siege.dashLength), width: Math.fround(siege.width) },
    'and the siege lance its lance');
  stage.dispose();
});
