// G18-03 — the missing feedback packet.
// 1. A light kill asks the camera for nothing at all — in a Swarm AND an Adventure state. The
//    kill reads through wreckage, fire, light and audio (del-feel-zombie: feel no longer calls
//    killCam, so the kill-beat log stays empty).
// 2. A heavy kill asks for nothing either: no zoom kiss, no kick, no hold request.
// 3. A real slingshot release emits its ~3 wu pull in the throw direction in Swarm — the S6
//    survival gate is gone. Unearned releases stay silent.
// 4. Reduced motion emits none of the moving beats.
// 5. The starter ship's boost top speed is 2.0x its governed cruise.
// G18-04 — the engine-feel garnish follows:
// 6. Lighting the engine from rest (throttle edge while speed < 5) emits ONE 0.4 s dark-grey
//    exhaust cough behind the ship; it does not re-fire while the throttle stays open, and it
//    stays silent once the ship is already rolling.
// 7. A hard turn (yaw rate above 70% of the hull's own max) vents small side-thruster puffs on
//    the OUTSIDE of the turn, at most four a second. Both effects go quiet under reduced motion.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import {
  applyMasslineReleaseCameraCue,
  createChaseCamera,
} from '../src/render/camera.js';
import { createFlightPlaneProjection } from '../src/render/flightPlaneProjection.js';
import { createUiInput } from '../src/ui/input.js';
import { flightBearingAngle } from '../src/ui/flightViewProjection.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { flightViewYaw, resolveSteeringView } from '../src/systems/racingSteer.js';
import { feel } from '../src/render/feel.js';
import { vfx } from '../src/render/vfx.js';
import { resolveActuatorScale } from '../src/render/rcsJets.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { getDerivedStats } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const DT = 1 / 60;
const PLAYER_ID = 'player';

function playerEntity() {
  return {
    id: PLAYER_ID, type: 'ship', alive: true, isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 40,
    hull: 100, hullMax: 100, flags: {}, data: {},
  };
}

function flightState({ swarm = false, motionReduce = false } = {}) {
  const player = playerEntity();
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: PLAYER_ID,
    entities: new Map([[PLAYER_ID, player]]), entityList: [player],
    player: { heat: 0, tether: null },
    settings: { video: { fov: 50, motionReduce } },
    camera: { zoom: 144, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    render: {},
    ui: { screenStack: [] },
  };
  if (swarm) state.run = { kind: 'survival', phase: 'live', ruleset: SWARM_RULESET };
  return { state, player };
}

for (const swarm of [false, true]) {
  test(`wheel and trackpad glide through the close stop in ${swarm ? 'Swarm' : 'Adventure'}`, t => {
    const { state, player } = flightState({ swarm });
    state.camera.tilt = 74;
    state.settings.gameplay = { steeringView: 'auto' };
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { body: {}, documentElement: {}, getElementById: () => null });
    const oldWindow = globalThis.window, oldDocument = globalThis.document;
    globalThis.window = Object.assign(win, { document: doc });
    globalThis.document = doc;
    t.after(() => {
      if (oldWindow) globalThis.window = oldWindow; else delete globalThis.window;
      if (oldDocument) globalThis.document = oldDocument; else delete globalThis.document;
    });
    const bus = createBus();
    const ui = createUiInput({ state, bus }, { isOpen: () => false, top: () => null });
    t.after(() => ui.dispose());
    const cam = createChaseCamera(state, { width: 1280, height: 720 }, null, bus);
    bus.on('camera:zoom', command => cam.applyZoomCommand(command));
    const wheel = (deltaY, ctrlKey = false) => win.dispatchEvent(Object.assign(
      new Event('wheel', { cancelable: true }), { deltaY, ctrlKey }));
    const project = createFlightPlaneProjection();
    const pose = state.camera;
    const follow = () => {
      cam.follow({ gameDt: DT, steerDt: DT, wallDt: DT });
      cam.obj.updateMatrixWorld();
      const hit = project(cam.obj, { x: 0.1, y: -0.1 });
      const yaw = flightViewYaw(state, player);
      const m = cam.obj.matrixWorld.elements;
      assert.ok(Math.abs(m[1]) < 1e-8, 'level horizon');
      assert.ok(Math.abs(yaw - Math.atan2(-m[10], -m[8])) < 1e-8, 'controls follow the eye');
      assert.ok(Math.abs(flightBearingAngle(state, player, { x: 100, z: 0 }) + yaw) < 1e-8);
      return { x: hit.x, z: hit.z, mix: pose.viewMix };
    };
    follow();
    cam.applyZoomCommand({ level: 49 });
    wheel(-100);
    assert.equal(pose.zoom, 45);
    const overhead = follow();
    assert.equal(overhead.mix, 0);
    wheel(-100);
    const first = follow();
    assert.ok(first.mix > 0 && first.mix < 0.01, 'first notch past the stop starts the glide');
    assert.ok(Math.hypot(first.x - overhead.x, first.z - overhead.z) < 0.2);
    for (let i = 0; i < 16; i++) follow();
    const before = follow();
    const halfway = follow();
    wheel(100);
    const reverse = follow();
    assert.ok(reverse.mix > 0 && reverse.mix < halfway.mix);
    assert.ok(Math.hypot(reverse.x - before.x, reverse.z - before.z) < 1e-6, 'same aim ray on the way back');
    // A trackpad pinch crosses after a deliberate squeeze, not on one twitch.
    wheel(-10, true);
    follow();
    assert.ok(pose.viewMix < reverse.mix, 'one small pinch step does not re-enter chase');
    for (let i = 0; i < 3; i++) wheel(-10, true);
    for (let i = 0; i < 60; i++) follow();
    assert.equal(pose.viewMix, 1);
    assert.ok(Math.abs(pose.eyeX + 45) < 1e-6 && Math.abs(pose.eyeY - 18) < 1e-6);
    wheel(-100);
    wheel(100);
    assert.equal(pose.zoom, 45, 'rolling out returns to the last overhead stop');
    for (let i = 0; i < 60; i++) follow();
    assert.equal(pose.viewMix, 0);
    assert.deepEqual(state.settings.gameplay, { steeringView: 'auto' });
    assert.deepEqual(player.pos, { x: 0, z: 0 });
    assert.deepEqual(player.vel, { x: 0, z: 0 });
    assert.equal(player.rot, 0);
    wheel(100);
    assert.ok(pose.zoom > 45);
    wheel(-100);
    assert.equal(pose.zoom, 45, 'a reciprocal notch lands exactly on the stop');
    for (const preference of ['auto', 'overhead']) {
      assert.equal(state.settings.gameplay.steeringView, preference);
      wheel(-100);
      assert.equal(resolveSteeringView(state), 'racing');
      assert.ok(toggleSteeringView(state, bus));
      assert.equal(resolveSteeringView(state), 'overhead', 'the key works even when overhead was already saved');
    }
  });
}

for (const event of ['game:started', 'save:loaded']) {
  test(`${event} opens on the saved view, not the zoom-chosen chase`, () => {
    const { state } = flightState();
    state.settings.gameplay = { steeringView: 'auto' };
    const bus = createBus();
    const cam = createChaseCamera(state, { width: 1280, height: 720 }, null, bus);
    cam.applyZoomCommand({ level: 45 });
    cam.applyZoomCommand({ delta: 45 * (1 / 1.15 - 1) });
    assert.equal(resolveSteeringView(state), 'racing', 'one notch past the stop selects chase');
    bus.emit(event, {});
    assert.equal(resolveSteeringView(state), 'overhead');
    assert.deepEqual(state.settings.gameplay, { steeringView: 'auto' });
  });
}

test('a locked view toggle warns at warn kind so the flight glass admits it in combat', () => {
  const { state } = flightState();
  state.settings.gameplay = { steeringView: 'racing', steeringViewChosen: true };
  state.missions = { active: [{ status: 'active', params: { steerLock: 'racing' } }] };
  const bus = createBus();
  const toasts = [];
  bus.on('toast', (p) => toasts.push(p));
  assert.equal(toggleSteeringView(state, bus), false);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, 'warn');
  assert.match(toasts[0].text, /owns the chase view/);
  assert.equal(resolveSteeringView(state), 'racing', 'the lock still owns the view');
});

test('zooming out of saved chase preserves the overhead distance, rig and mission lock', () => {
  const { state, player } = flightState();
  player.prevRot = 0;
  player.rot = 0.4;
  const saved = { steeringView: 'racing', steeringViewChosen: true,
    racingRigCustom: true, racingDistance: 68, racingHeight: 24, racingLookAhead: 32 };
  state.settings.gameplay = { ...saved };
  state.camera.zoom = 217;
  const cam = createChaseCamera(state, { width: 1280, height: 720 });
  const follow = () => cam.follow({ gameDt: DT, steerDt: DT, wallDt: DT }, 0.5);
  for (let i = 0; i < 60; i++) follow();
  assert.equal(state.camera.eyeY, 24);
  assert.ok(Math.abs(state.camera.eyeZ + 68 * Math.sin(0.2)) < 1e-6, 'follows the displayed turn');
  state.missions = { active: [{ status: 'active', params: { steerLock: 'racing' } }] };
  cam.applyZoomCommand({ delta: 20 });
  state.missions.active.length = 0;
  assert.equal(resolveSteeringView(state), 'racing');
  cam.applyZoomCommand({ delta: 20 });
  follow();
  assert.ok(state.camera.viewMix < 1 && state.camera.viewMix > 0);
  assert.equal(state.camera.zoom, 217);
  assert.deepEqual(state.settings.gameplay, saved);
});

// Same headless feel harness the fragment storm tests use: init, listeners, and the frame loop
// run for real; only the DOM/canvas seams are stubbed.
function feelHost(state) {
  const bus = createBus();
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  host.init({ state, bus, timeEffects: createTimeEffects(state) });
  return { bus, host };
}

function rig(opts = {}) {
  const { state } = flightState(opts);
  const cam = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
  state.render.cameraCtrl = cam;
  const { bus, host } = feelHost(state);
  cam.snapToPlayer();
  for (let i = 0; i < 30; i += 1) cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  return { state, cam, bus, host };
}

// R10: camera shake is gone — the shared kick envelope no longer exists to integrate. "The
// frame must not move" reduces to: camera trauma stays 0 across the settle window (the
// solver-written chase pose has no offset channel; no-screen-shake.test.mjs proves it
// bit-identically against a quiet rig).
function settleKick(state, cam, frames = 60) {
  let peak = 0;
  for (let i = 0; i < frames; i += 1) {
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    peak = Math.max(peak, Number(state.camera.trauma) || 0);
  }
  return { peak, dir: { x: 0, z: 0 }, tail: 0 };
}

function assertDirection(dir, x, z, label) {
  const dot = dir.x * x + dir.z * z;
  assert.ok(dot > 0.98, `${label}: beat must point along (${x},${z}), got dir (${dir.x.toFixed(3)},${dir.z.toFixed(3)})`);
}

for (const door of ['adventure', 'swarm']) {
  test(`CX-019: a light kill asks the camera for nothing in ${door}`, () => {
    const { state, cam, bus } = rig({ swarm: door === 'swarm' });
    bus.emit('entity:killed', {
      id: 'w1', killerId: PLAYER_ID, type: 'ship', mass: 16,
      pos: { x: 60, z: 0 }, victimClass: 'wasp',
      presentation: { direction: { x: 0.6, z: 0.8 } },
    });
    // del-feel-zombie + R10: camera shake is gone — feel has no killCam to call at all; the
    // kill reads through wreckage, fire, light and audio, never through a camera beat.
    assert.equal(typeof cam.killBeatLog, 'undefined', 'R10: camera shake is gone — the kill-beat log is deleted with the husk');
    const { peak } = settleKick(state, cam);
    assert.ok(peak < 0.05, `the frame must not move, got peak ${peak.toFixed(3)}`);
  });
}

test('CX-019: a heavy kill asks the camera for nothing — no zoom, no kick, no hold request', () => {
  const { state, cam, bus } = rig();
  bus.emit('entity:killed', {
    id: 'h1', killerId: PLAYER_ID, type: 'ship', mass: 240,
    pos: { x: 60, z: 0 }, victimClass: 'frigate',
    presentation: { direction: { x: 1, z: 0 } },
  });
  assert.equal(typeof cam.killBeatLog, 'undefined', 'R10: camera shake is gone — no kill-beat request exists, capital or not');
  let sawZoom = false;
  for (let i = 0; i < 30; i += 1) {
    cam.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    if (cam.zoomDiagnostics().pushZoom < 0) sawZoom = true;
  }
  assert.equal(sawZoom, false, 'the frame must not tighten on a kill');
  assert.equal(state.camera.trauma, 0, 'R10: camera shake is gone — no translational kick channel exists');
});

for (const door of ['adventure', 'swarm']) {
  test(`CX-019: a slingshot release applies no pull in ${door}`, () => {
    const { state, cam } = rig({ swarm: door === 'swarm' });
    const exitAngle = Math.PI / 3;
    const receipt = applyMasslineReleaseCameraCue(cam, state, {
      releaseId: `massline:self-sling:${state.tick}:player_1`,
      source: 'massline',
      physicsEarned: true,
      targetId: null,
      anchorId: 'anchor_1',
      corrected: false,
      bonusDv: 0,
      selfSlingBonusDv: 0,
      load: 1,
      exitAngle,
      exitSpeed: 95,
      tick: state.tick,
      prediction: { valid: true },
      impulses: [],
      releasePosition: { x: 0, z: 0 },
    });
    assert.equal(receipt.physicsEarned, true);
    assert.equal(receipt.pullWu, 0, `${door}: CX-019 forbids the release pull`);
    // fh2-feel-frame-11 supersedes the shipped Adventure zoom: both doors apply no zoom here;
    // a thrown body becomes the framing second point instead (pinned live in cx-019).
    assert.equal(receipt.zoomFactor, 0, `${door}: no earned-release zoom in either door (fh2-feel-frame-11)`);
  });
}

test('G18-03: an unearned release stays silent', () => {
  const { state, cam } = rig();
  const receipt = applyMasslineReleaseCameraCue(cam, state, {
    releaseId: 'r2',
    source: 'massline',
    physicsEarned: false,
    exitSpeed: 95,
    bonusDv: 0,
    exitAngle: 0,
  });
  assert.equal(receipt.pullWu, 0);
  assert.equal(receipt.zoomFactor, 0);
  const { peak } = settleKick(state, cam);
  assert.ok(peak < 0.05, 'an unearned release must not move the frame');
});

test('G18-03: slow release (<= 60 wu/s) stays silent', () => {
  const { state, cam } = rig();
  const receipt = applyMasslineReleaseCameraCue(cam, state, {
    releaseId: 'r2b',
    source: 'massline',
    physicsEarned: true,
    exitSpeed: 45,
    bonusDv: 0,
    exitAngle: Math.PI / 4,
  });
  assert.equal(receipt.pullWu, 0);
  assert.equal(receipt.zoomFactor, 0);
  const { peak } = settleKick(state, cam);
  assert.ok(peak < 0.05, 'release <= 60 wu/s must not move the frame');
});

test('CX-019: swung-body release (massline:throw) keeps the frame still', () => {
  const { state, cam } = rig();
  const exitAngle = Math.PI / 6;
  const receipt = applyMasslineReleaseCameraCue(cam, state, {
    releaseId: 'massline:throw:100:payload_1',
    source: 'massline',
    physicsEarned: true,
    payloadId: 'payload_1',
    aimTargetId: null,
    aimSynthetic: true,
    errorRad: 0.01,
    payloadSpeed: 90,
    exitSpeed: 90,
    exitAngle,
    mode: 'snap',
    tick: state.tick,
    time: 1.66,
  });
  assert.equal(receipt.physicsEarned, true);
  assert.equal(receipt.pullWu, 0);
  const { peak } = settleKick(state, cam);
  assert.ok(peak < 0.05, 'no release pull or kick');
});

test('CX-019: reduced motion emits none of the moving beats', () => {
  const { state, cam, bus } = rig({ motionReduce: true });
  bus.emit('entity:killed', {
    id: 'w1', killerId: PLAYER_ID, type: 'ship', mass: 16,
    pos: { x: 60, z: 0 }, victimClass: 'wasp',
    presentation: { direction: { x: 1, z: 0 } },
  });
  assert.equal(typeof cam.killBeatLog, 'undefined', 'R10: camera shake is gone — no beat exists to reduce');
  const receipt = applyMasslineReleaseCameraCue(cam, state, {
    source: 'massline', physicsEarned: true, exitSpeed: 95, bonusDv: 0,
    exitAngle: Math.PI / 3, releaseId: 'r3',
  });
  assert.equal(receipt.pullWu, 0, 'reduced motion: no release pull');
  assert.equal(receipt.zoomFactor, 0, 'reduced motion: no release zoom');
  const { peak } = settleKick(state, cam);
  assert.ok(peak < 0.05, 'reduced motion: the frame never moves');
});

test('G18-03: the starter boost top speed is 2.0x its governed cruise', () => {
  const kestrel = SHIPS.find((s) => s.id === 'ship_kestrel');
  assert.ok(kestrel, 'starter ship exists');
  const profile = resolvePropulsionProfile(
    { id: 'p', type: 'ship', data: { defId: 'ship_kestrel', derived: getDerivedStats('ship_kestrel', [], null) } },
    {},
  );
  const cruise = profile.combatSpeed;
  const boostTop = cruise * (Number.isFinite(profile.boostSpeedMult) ? profile.boostSpeedMult : 1);
  const ratio = boostTop / cruise;
  assert.ok(Math.abs(ratio - 2.0) <= 0.05,
    `starter boost/cruise ratio ${ratio.toFixed(3)} must land at 2.0 ± 0.05`);
});

// ---- G18-04: the ignition cough and the turn puffs ------------------------------------
// Same headless shape as the feel harness: the vfx owner's update runs for real and only the
// pooled-sprite sink plus the two cosmetic seam reads are stubbed.

const SPR_PUFF_KIND = 2; // the pooled smoke/dust sprite the cough and side puffs ride (vfx.js)

function vfxHost(state) {
  const host = Object.create(vfx);
  host.state = state;
  host._scene = {}; // the only thing the update needs from init: a live scene
  const spawned = [];
  host._spawnSprite = (...args) => { spawned.push(args); return args; };
  host._trailSocketWorldPose = () => null; // bare test rig has no authored ship mesh
  host._engineColor = () => '#9fd0ff';
  host._actuatorScratch = { main: 0, reverse: 0, lateral: 0, yaw: 0 };
  host._mainDriveDemandScratch = { main: 0, reverse: 0, retroOnly: false };
  host._rcsScaleCache = new Map();
  host._rcsDefaultScale = resolveActuatorScale(null);
  return { host, spawned };
}

function enginePlayer(state) {
  const player = state.entities.get(PLAYER_ID);
  player.data.driveId = 'drive_reaction_m';
  player._flightFrame = { throttle: 0 };
  player.angVel = 0;
  return player;
}

test('G18-04: lighting the engine from rest emits one fading 0.4 s dark cough behind the ship', () => {
  const { state } = flightState();
  const player = enginePlayer(state);
  const { host, spawned } = vfxHost(state);
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 0, 'a resting engine stays silent');
  player._flightFrame.throttle = 0.9;
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 1, 'the 0→positive edge emits exactly one puff');
  const [kind, x, , , life, , , op0, op1, color] = spawned[0];
  assert.equal(kind, SPR_PUFF_KIND, 'the cough rides the pooled puff sprite');
  assert.equal(life, 0.4, 'the cough lasts the authored 0.4 s');
  assert.ok(op0 > 0 && op1 === 0, 'the cough fades out over its life');
  assert.equal(color, host._SMOKE_DARK, 'the cough is the dark-grey exhaust tone');
  assert.ok(x < -6, `rot 0 faces +x, so the cough lands behind the hull, got x ${x}`);
  host._updateEngineFeelPuffs(DT);
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 1, 'a held throttle never re-coughs');
  player._flightFrame.throttle = 0;
  host._updateEngineFeelPuffs(DT);
  player._flightFrame.throttle = 0.9;
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 2, 'killing and relighting the engine coughs again');
});

test('chase ignition and the outboard vent drift away from their tilted sockets', () => {
  const { state } = flightState();
  const player = enginePlayer(state);
  player.isPlayer = true;
  player.pos.y = 39;
  player.pitch = Math.PI / 6;
  player.bank = Math.PI / 4;
  const { host, spawned } = vfxHost(state);
  host._updateEngineFeelPuffs(DT);
  player._flightFrame.throttle = 1;
  player.angVel = .91 * resolvePropulsionProfile(player, state).maxYawRate;
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 2);
  const [cough, turn] = spawned;
  assert.ok(cough[2] < player.pos.y && Math.abs(cough[15] + 2.5) < 1e-5);
  assert.ok(turn[2] > player.pos.y && turn[15] > 3);
  assert.ok(Math.abs(Math.hypot(turn[10], turn[11], turn[15]) - 6) < 1e-5);
});

test('G18-04: lighting the engine while already rolling stays silent', () => {
  const { state } = flightState();
  const player = enginePlayer(state);
  player.vel.x = 20; // speed 20 is well past the < 5 gate
  const { host, spawned } = vfxHost(state);
  host._updateEngineFeelPuffs(DT);
  player._flightFrame.throttle = 1.0;
  host._updateEngineFeelPuffs(DT);
  assert.equal(spawned.length, 0, 'no cough once the ship is moving');
});

test('G18-04: a hard turn vents capped side-thruster puffs on the outside of the turn', () => {
  const { state } = flightState();
  const player = enginePlayer(state);
  const profile = resolvePropulsionProfile(player, state);
  assert.ok(profile.maxYawRate > 0, 'the hull publishes a finite max yaw rate');
  player.angVel = profile.maxYawRate * 0.9; // above the 70% hard-turn band
  const { host, spawned } = vfxHost(state);
  const dt = 1 / 60;
  for (let t = 0; t < 1.0; t += dt) {
    state.simTime = t;
    host._updateEngineFeelPuffs(dt);
  }
  assert.ok(spawned.length >= 3 && spawned.length <= 4,
    `a sustained hard turn vents at most 4 puffs a second, got ${spawned.length}`);
  const [, , , z, , , , , , , , vz] = spawned[0];
  assert.ok(z < -4 && vz < 0,
    `nose +x, spinning to starboard: the puff leaves the port side (z ${z.toFixed(2)}, vz ${vz.toFixed(2)})`);
  const before = spawned.length;
  player.angVel = -profile.maxYawRate * 0.9; // swing the turn the other way
  state.simTime += 0.3; // step past the 0.25 s cadence window so the reversal can vent
  host._updateEngineFeelPuffs(dt);
  const [, , , z2] = spawned[before];
  assert.ok(z2 > 4, 'reversing the turn puts the vent on the opposite (starboard) side');
  spawned.length = 0;
  player.angVel = profile.maxYawRate * 0.4; // ordinary helm, below the band
  state.simTime += 1;
  host._updateEngineFeelPuffs(dt);
  assert.equal(spawned.length, 0, 'an ordinary turn does not vent');
});

test('G18-04: reduced motion silences the cough and the turn puffs', () => {
  const { state } = flightState({ motionReduce: true });
  const player = enginePlayer(state);
  const profile = resolvePropulsionProfile(player, state);
  const { host, spawned } = vfxHost(state);
  player._flightFrame.throttle = 0.9;
  player.angVel = profile.maxYawRate * 0.95;
  for (let i = 0; i < 10; i += 1) {
    state.simTime = i / 60;
    host._updateEngineFeelPuffs(DT);
  }
  assert.equal(spawned.length, 0, 'reduced motion: neither effect emits');
});
