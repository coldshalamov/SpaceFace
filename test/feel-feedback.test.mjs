// G18-03 — the missing feedback packet.
// 1. A light kill (ship mass <= 32 t reads through the light tier) emits one camera beat of the
//    stated size — about 2 world units along the kill direction — in a Swarm AND an Adventure
//    state. It used to get nothing.
// 2. A heavy kill keeps today's authored beat (zoom kiss + hold) and is not doubled.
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
import { feel } from '../src/render/feel.js';
import { vfx } from '../src/render/vfx.js';
import { resolveActuatorScale } from '../src/render/rcsJets.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { getDerivedStats } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';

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
  for (let i = 0; i < 30; i += 1) cam.follow(DT);
  return { state, cam, bus, host };
}

// Integrate the shared kick envelope and report the peak displacement it carried plus the
// direction that peak pointed — the "size and line" of a camera beat.
function settleKick(state, cam, frames = 60) {
  let peak = 0;
  let dir = { x: 0, z: 0 };
  for (let i = 0; i < frames; i += 1) {
    cam.follow(DT);
    const k = state.camera.kickOffset;
    const mag = Math.hypot(k.x, k.z);
    if (mag > peak) {
      peak = mag;
      dir = { x: k.x / mag, z: k.z / mag };
    }
  }
  const k = state.camera.kickOffset;
  return { peak, dir, tail: Math.hypot(k.x, k.z) };
}

function assertDirection(dir, x, z, label) {
  const dot = dir.x * x + dir.z * z;
  assert.ok(dot > 0.98, `${label}: beat must point along (${x},${z}), got dir (${dir.x.toFixed(3)},${dir.z.toFixed(3)})`);
}

for (const door of ['adventure', 'swarm']) {
  test(`CX-019: a light kill emits no camera beat in ${door}`, () => {
    const { state, cam, bus } = rig({ swarm: door === 'swarm' });
    bus.emit('entity:killed', {
      id: 'w1', killerId: PLAYER_ID, type: 'ship', mass: 16,
      pos: { x: 60, z: 0 }, victimClass: 'wasp',
      presentation: { direction: { x: 0.6, z: 0.8 } },
    });
    const log = cam.killBeatLog();
    assert.equal(log.length, 1, 'the kill is still recorded for diagnostics');
    assert.equal(log[0].tier, 'light');
    // CX-019 hard law: zero impact offsets. The authored beat is recorded, never applied.
    assert.equal(log[0].kick, false, 'no directed camera kick');
    assert.equal(log[0].zoom, false, 'no zoom kiss');
    const { peak } = settleKick(state, cam);
    assert.ok(peak < 0.05, `the frame must not move, got peak ${peak.toFixed(3)} wu`);
  });
}

test('CX-019: a heavy kill records its beat but applies no camera zoom or kick', () => {
  const { state, cam, bus } = rig();
  bus.emit('entity:killed', {
    id: 'h1', killerId: PLAYER_ID, type: 'ship', mass: 240,
    pos: { x: 60, z: 0 }, victimClass: 'frigate',
    presentation: { direction: { x: 1, z: 0 } },
  });
  const log = cam.killBeatLog();
  assert.equal(log.length, 1, 'the heavy kill is still recorded for diagnostics');
  assert.equal(log[0].tier, 'heavy');
  assert.equal(log[0].zoom, false, 'CX-019: no punch zoom on a hit');
  assert.equal(log[0].kick, false, 'CX-019: no directed kick');
  let sawZoom = false;
  for (let i = 0; i < 30; i += 1) {
    cam.follow(DT);
    if (cam.zoomDiagnostics().pushZoom < 0) sawZoom = true;
  }
  assert.equal(sawZoom, false, 'the frame must not tighten on a kill');
  const k = state.camera.kickOffset;
  assert.ok(Math.hypot(k.x, k.z) < 0.05, 'no translational kick');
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
    if (door === 'adventure') {
      assert.ok(receipt.zoomFactor >= 0.06 && receipt.zoomFactor <= 0.14,
        'Adventure keeps the shipped earned-release zoom');
    } else {
      assert.equal(receipt.zoomFactor, 0, 'Swarm keeps its frame still on a release');
    }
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
  for (const beat of cam.killBeatLog()) {
    assert.equal(beat.kick, false, 'reduced motion: no kick');
    assert.equal(beat.zoom, false, 'reduced motion: no zoom');
  }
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
    { runtime: { features: PRODUCTION_FEATURES } },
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
