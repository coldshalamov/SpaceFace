// feel-flight-honesty — fh2-feel-verbs-flight-never-ignores.
// The ship shows its stun, its tow and its guns' weight: a blue spark pulse on the player hull
// every 0.2 s while a control-loss status is worn, a short streak glyph at the hitch while a
// tow line is latched taut, and a hull-model recoil nudge by gun family (thump 1.0, needle 0.5,
// boom 1.2, hose and the rest none). Every payload below is the real emitter's shape:
// combat:statusApplied/Expired from src/combat/statuses.js, combat:fire from
// src/systems/weapons.js, and the tether options the renderer passes micro-motion.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import {
  GUN_HULL_NUDGE_BY_FAMILY,
  STUN_SPARK_INTERVAL_S,
  feel,
  resolveGunHullNudge,
} from '../src/render/feel.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

const PLAYER_ID = 1;

// ---- feel host: real feel object, stubbed DOM seams (the feel-live-channels pattern) ----
function feelHost() {
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 10, z: -4 }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, mass: 40,
    flags: {}, data: {},
  };
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: PLAYER_ID,
    entities: new Map([[PLAYER_ID, player]]),
    player: { tether: null },
    settings: { video: { fov: 50, motionReduce: false }, accessibility: {} },
    ui: { screenStack: [], docked: false },
    render: {},
  };
  const bus = createBus();
  const vig = { style: { opacity: '0', display: 'none' }, className: '', isConnected: true };
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => vig;
  host._ensureEdge = () => ({ style: {}, isConnected: true });
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  host.init({ state, bus });
  return { state, bus, host, player };
}

test('stun spark: blue pulses on the player hull every 0.2 s while a control-loss status is worn', () => {
  const { state, bus, host } = feelHost();
  const cues = [];
  bus.on('presentation:vfxCue', (p) => cues.push({
    id: p.id, lane: p.lane, x: p.position && p.position.x, z: p.position && p.position.z,
    targetId: p.targetId, particles: p.particles,
  }));

  const step = (dt = 0.05) => {
    state.simTime += dt;
    state.tick = Math.round(state.simTime * 60);
    host.frame(dt, state, dt);
  };

  // A status that restricts nothing about flight (burning) never sparks.
  bus.emit('combat:statusApplied', {
    attackerId: 9, targetId: PLAYER_ID, statusId: 'status_burning',
    stacks: 1, expiresTick: 120, cueId: 'combat.status.burning',
  });
  for (let i = 0; i < 5; i++) step();
  assert.equal(cues.length, 0, 'burning does not stop free flight and does not spark');

  // A control-loss status the kernel applies to the player hull (pinned: thrust wallows).
  bus.emit('combat:statusApplied', {
    attackerId: 9, targetId: PLAYER_ID, statusId: 'status_pinned',
    stacks: 1, expiresTick: 90, cueId: 'combat.status.pinned',
  });
  const pulseFrames = [];
  for (let frame = 0; frame < 20; frame++) {
    const before = cues.length;
    step();
    if (cues.length > before) pulseFrames.push(frame);
  }
  assert.ok(pulseFrames.length >= 4, `sparks keep pulsing while pinned (got ${pulseFrames.length})`);
  for (let i = 1; i < pulseFrames.length; i++) {
    assert.equal(
      pulseFrames[i] - pulseFrames[i - 1], Math.round(STUN_SPARK_INTERVAL_S / 0.05),
      'pulses land on the 0.2 s cadence',
    );
  }
  const spark = cues[0];
  assert.equal(spark.id, 'ship.rcsDisrupt', 'the existing blue hull-spark cue');
  assert.equal(spark.targetId, PLAYER_ID);
  assert.equal(spark.x, 10, 'spark sits on the player hull');
  assert.equal(spark.z, -4);

  // Expiry (the kernel's own statusExpired shape) stops the pulses.
  bus.emit('combat:statusExpired', { targetId: PLAYER_ID, statusId: 'status_pinned', data: null });
  const settled = cues.length;
  for (let i = 0; i < 6; i++) step();
  assert.equal(cues.length, settled, 'no sparks once the stun clears');
});

test('stun spark: pause then resume keeps a worn status sparking (cadence resets, status stays)', () => {
  const { state, bus, host } = feelHost();
  const cues = [];
  bus.on('presentation:vfxCue', (p) => cues.push(p.id));

  const step = (dt = 0.05) => {
    state.simTime += dt;
    state.tick = Math.round(state.simTime * 60);
    host.frame(dt, state, dt);
  };

  // The kernel applies a control-loss status (pinned); the sim applies no expiry while paused.
  bus.emit('combat:statusApplied', {
    attackerId: 9, targetId: PLAYER_ID, statusId: 'status_pinned',
    stacks: 1, expiresTick: 90, cueId: 'combat.status.pinned',
  });
  for (let i = 0; i < 3; i++) step();
  assert.ok(cues.length >= 1, 'sparks pulse while pinned before the pause');

  // The real pause route: screenManager emits sim:pause with a pause screen up, then
  // clears the stack back to flight and emits sim:resume. No statusApplied re-fires.
  bus.emit('sim:pause', {});
  state.mode = 'paused';
  state.ui.screenStack = ['pause'];
  state.mode = 'flight';
  state.ui.screenStack = [];
  bus.emit('sim:resume', {});

  const beforeResume = cues.length;
  step();
  assert.equal(cues.length, beforeResume + 1, 'the reset cadence pulses at once on resume: the worn status was kept');
  for (let i = 0; i < 8; i++) step();
  assert.ok(cues.length >= beforeResume + 3, `sparks keep pulsing after resume (got ${cues.length - beforeResume})`);

  // And the kernel's later expiry still stops them.
  bus.emit('combat:statusExpired', { targetId: PLAYER_ID, statusId: 'status_pinned', data: null });
  const settled = cues.length;
  for (let i = 0; i < 6; i++) step();
  assert.equal(cues.length, settled, 'no sparks once the stun finally clears');
});

function createMockShipMesh() {
  const hull = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
  const barrel = { position: { x: 0.5, y: 0, z: 0 } };
  return {
    userData: {
      hull,
      weapons: [{ userData: { barrel, barrelBaseX: 0.5, barrelRecoilX: 0 } }],
    },
  };
}

test('gun hull nudge by family: boom > thump > needle, a hose only buzzes', () => {
  // Real weapon ids and their authored families (src/data/vfxProfiles.js via gunFamilies.js).
  const cases = [
    { weaponId: 'wpn_torpedo_l', nudge: 1.2 },
    { weaponId: 'wpn_concussion_cannon_m', nudge: 1.0 },
    { weaponId: 'wpn_railgun_m', nudge: 0.5 },
    { weaponId: 'wpn_bank_stream_m', nudge: 0.02 }, // hose
    { weaponId: 'wpn_pulse_laser_s', nudge: 0 }, // pew
  ];
  const peaks = new Map();
  for (const { weaponId, nudge } of cases) {
    assert.equal(resolveGunHullNudge(weaponId), nudge, `${weaponId} nudge`);
    assert.equal(GUN_HULL_NUDGE_BY_FAMILY.thump, 1.0);

    const tracker = createShipMicroMotionTracker();
    const bus = createBus();
    tracker.bindEvents(bus);
    try {
      const mesh = createMockShipMesh();
      const entity = { id: 42, vel: { x: 50, z: 0 }, flags: {} };
      tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
      // The live fire payload weapons.js emits (ownerId/ownerGeneration/tick/weaponId/
      // hardpointIdx/origin/dir), driven through the bound bus.
      bus.emit('combat:fire', {
        ownerId: 42, ownerGeneration: 1, tick: 60, weaponId,
        hardpointIdx: 0, origin: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
      });
      let peak = 0;
      for (let i = 0; i < 10; i++) {
        tracker.updateCraftMicroMotion(entity, mesh, 1.016 + i * 0.016, 0.016);
        peak = Math.min(peak, mesh.userData.hull.position.x);
      }
      peaks.set(weaponId, peak);
    } finally {
      tracker.unbindEvents();
    }
  }
  const boom = peaks.get('wpn_torpedo_l');
  const thump = peaks.get('wpn_concussion_cannon_m');
  const needle = peaks.get('wpn_railgun_m');
  const hose = peaks.get('wpn_bank_stream_m');
  assert.ok(boom < thump && thump < needle && needle < -0.03,
    `hull kicks order boom ${boom} < thump ${thump} < needle ${needle}`);
  assert.ok(hose > -0.01, `one hose round is only a buzz (peak ${hose})`);
  assert.equal(peaks.get('wpn_pulse_laser_s') > -0.01, true, 'pew leaves the hull still too');
});

test('tow lock: a short glyph pulses at the hitch while the line is latched taut, then stops', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  tracker.bindEvents(bus);
  try {
    const glyphs = [];
    bus.on('presentation:vfxCue', (p) => glyphs.push({
      id: p.id,
      x: p.position && p.position.x, z: p.position && p.position.z,
      dirX: p.direction && p.direction.x, dirZ: p.direction && p.direction.z,
      targetId: p.targetId,
    }));

    const player = {
      id: 1, mass: 280, pos: { x: 0, z: 0 }, rot: 0, radius: 12, vel: { x: 0, z: 0 }, flags: {},
    };
    const target = {
      id: 2, mass: 260, pos: { x: 80, z: 0 }, rot: Math.PI, radius: 12, vel: { x: 0, z: 0 }, flags: {},
    };
    const mesh = createMockShipMesh();
    // The exact options the renderer streams from state.player.tether each frame.
    const options = {
      playerId: 1, tetherActive: true, tetherTargetId: 2, tetherLoad: 0.9,
      tetherPhase: 'loaded', entities: new Map([[1, player], [2, target]]),
    };
    for (let i = 0; i < 63; i++) {
      tracker.updateCraftMicroMotion(player, mesh, 2 + i * 0.016, 0.016, options);
    }
    assert.ok(glyphs.length >= 2, `glyph pulses while tow-locked (got ${glyphs.length})`);
    const glyph = glyphs[0];
    assert.equal(glyph.id, 'tether.towLock');
    assert.equal(glyph.targetId, 1);
    assert.ok(glyph.x > 5 && glyph.x < 13, `glyph at the hitch edge facing the load (x ${glyph.x})`);
    assert.ok(Math.abs(glyph.z) < 1e-6, `glyph on the pull line (z ${glyph.z})`);
    assert.ok(Math.abs(glyph.dirX - 1) < 1e-6 && Math.abs(glyph.dirZ) < 1e-6,
      'glyph streaks along the tow pull');

    options.tetherActive = false;
    options.tetherPhase = 'slack';
    options.tetherLoad = 0;
    const settled = glyphs.length;
    for (let i = 0; i < 40; i++) {
      tracker.updateCraftMicroMotion(player, mesh, 4 + i * 0.016, 0.016, options);
    }
    assert.equal(glyphs.length, settled, 'no glyph once the tow lets go');
  } finally {
    tracker.unbindEvents();
  }
});
