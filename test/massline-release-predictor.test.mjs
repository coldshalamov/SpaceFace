import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as fireControl from '../src/combat/tetherFireControl.js';
import { createGameState } from '../src/core/gameState.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';
import { save } from '../src/save/saveSystem.js';
import * as cameraModule from '../src/render/camera.js';
import * as lineModel from '../src/ui/line/model.js';

test('PQ-006 release prediction samples at 15 Hz and recomputes contact honestly between samples', () => {
  assert.equal(typeof fireControl.sampleThrowSolution, 'function');
  assert.equal(fireControl.RELEASE_PREDICTOR_SAMPLE_TICKS, 4);

  const cache = {};
  const payload = {
    pos: { x: 0, z: 0 },
    vel: { x: 120, z: 0 },
  };
  const aimAngle = 0.03;
  const aim = {
    pos: { x: Math.cos(aimAngle) * 400, z: Math.sin(aimAngle) * 400 },
    vel: { x: 0, z: 0 },
    radius: 2,
  };

  const first = fireControl.sampleThrowSolution(cache, payload, aim, {
    tick: 100,
    omega: 0.9,
    identity: 'payload-2:aim-3',
  });
  assert.equal(first.sampled, true);
  assert.equal(first.sampleTick, 100);
  assert.equal(first.sampleSequence, 1);
  assert.equal(first.sampleAgeTicks, 0);
  assert.equal(first.onSolution, false);
  assert.equal(first.decisionTick, 100, 'the decision tick is the tick that decided');

  payload.vel.x = 0;
  payload.vel.z = 120;
  const between = fireControl.sampleThrowSolution(cache, payload, aim, {
    tick: 102,
    omega: 0.9,
    identity: 'payload-2:aim-3',
  });
  // CADENCE semantic change: the old pin asserted the cached ANGULAR error was extrapolated
  // across fixed ticks with omega (projected.errorRad ~ 0, onSolution opening between solves) —
  // the inflated-gate lie this delivery removes. The 15 Hz sample metadata persists, but the
  // DECISION is recomputed from CURRENT state every tick: a changed velocity is judged now.
  assert.equal(between.sampled, false, 'intervening fixed ticks consume the cached metadata sample');
  assert.equal(between.sampleTick, first.sampleTick);
  assert.equal(between.sampleSequence, first.sampleSequence);
  assert.equal(between.sampleAgeTicks, 2);
  assert.equal(between.decisionTick, 102, 'decisionTick identifies the CURRENT decision, not the 15 Hz sample');
  assert.equal(between.decisionStale, false, 'ballistic contact is cheap: it is never stale');
  assert.equal(between.onSolution, false,
    'a changed velocity is judged by current geometry NOW — a stale sample can never open the window');
  // payload now travels parallel to +z while the target sits at +x: an honest ~398 WU miss
  // (closest approach ~399.82 minus the target's 2 WU radius), not a projected near-zero error.
  assert.ok(Math.abs(between.clearance + 397.8200135) < 1e-4,
    'signed clearance reports the CURRENT miss distance in world units');
  assert.ok(Math.abs(between.errorRad) > 1,
    'the raw angular error is reported honestly instead of being extrapolated toward zero');

  const refreshed = fireControl.sampleThrowSolution(cache, payload, aim, {
    tick: 104,
    omega: 0.9,
    identity: 'payload-2:aim-3',
  });
  assert.equal(refreshed.sampled, true);
  assert.equal(refreshed.sampleTick, 104);
  assert.equal(refreshed.sampleSequence, 2);
});

test('PQ-006 predictor resamples immediately when the armed release identity changes', () => {
  const cache = {};
  const payload = { pos: { x: 0, z: 0 }, vel: { x: 90, z: 0 } };
  const aim = { pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, radius: 8 };

  const first = fireControl.sampleThrowSolution(cache, payload, aim, {
    tick: 20,
    omega: 0.5,
    identity: 'payload-2:aim-3',
  });
  const changed = fireControl.sampleThrowSolution(cache, payload, aim, {
    tick: 21,
    omega: 0.5,
    identity: 'payload-2:aim-waypoint',
  });

  assert.equal(first.sampleTick, 20);
  assert.equal(changed.sampled, true);
  assert.equal(changed.sampleTick, 21);
  assert.equal(changed.sampleSequence, 2);
});

test('PQ-006 release cues clamp offscreen without visor arcs and keep a static non-color state', () => {
  assert.equal(typeof lineModel.resolveReleaseCue, 'function');

  const throwCue = lineModel.resolveReleaseCue({ x: -180, y: 450, onScreen: false }, {
    viewportWidth: 1440,
    viewportHeight: 900,
    kind: 'throw',
    onSolution: true,
    targetKind: 'entity',
  });
  assert.deepEqual(
    {
      visible: throwCue.visible,
      x: throwCue.x,
      y: throwCue.y,
      offscreen: throwCue.offscreen,
      direction: throwCue.direction,
      label: throwCue.label,
      state: throwCue.state,
    },
    { visible: true, x: 30, y: 450, offscreen: true, direction: 'left', label: '', state: 'open' },
  );
  assert.match(throwCue.ariaLabel, /Line throw window open/i);
  assert.doesNotMatch(throwCue.ariaLabel, /ALIGN|RELEASE|LET GO|SELF-SLING/i, 'the Line speaks one grammar, director 2026-11-23');
  assert.match(throwCue.ariaLabel, /offscreen left/i);

  const waypointCue = lineModel.resolveReleaseCue({ x: 1720, y: -80, onScreen: false }, {
    viewportWidth: 1440,
    viewportHeight: 900,
    kind: 'self',
    onSolution: false,
    targetKind: 'waypoint',
  });
  assert.deepEqual(
    { x: waypointCue.x, y: waypointCue.y, direction: waypointCue.direction, label: waypointCue.label },
    { x: 1410, y: 30, direction: 'upper right', label: '' },
  );
  assert.match(waypointCue.ariaLabel, /waypoint/i);
});

test('R3B HUD anchors fixed release targets at their captured world point', () => {
  assert.equal(typeof lineModel.resolveThrowMarkWorldPoint, 'function');
  const payload = { id: 2, pos: { x: 10, z: 20 }, vel: { x: 80, z: 0 } };
  const movingTarget = { id: 3, pos: { x: 300, z: -40 }, vel: { x: 12, z: 6 } };
  const state = { entities: new Map([[2, payload], [3, movingTarget]]) };
  const pointThrow = {
    payloadId: payload.id,
    aimTargetId: null,
    releaseTarget: {
      kind: 'waypoint', source: 'waypoint', targetId: null,
      pos: { x: -640, z: 220 }, radius: 24,
    },
    solution: { interceptAngle: Math.PI / 2 },
  };
  assert.deepEqual(
    lineModel.resolveThrowMarkWorldPoint(pointThrow, state),
    { x: -640, y: 0, z: 220, targetKind: 'waypoint' },
    'fixed waypoints must not fall back to the payload intercept ray',
  );

  const entityThrow = {
    ...pointThrow,
    aimTargetId: movingTarget.id,
    releaseTarget: {
      kind: 'entity', source: 'pointer', targetId: movingTarget.id, pos: null, radius: 0,
    },
  };
  movingTarget.pos.y = 18;
  movingTarget.vel.y = -60;
  const entityPoint = lineModel.resolveThrowMarkWorldPoint(entityThrow, state);
  assert.equal(entityPoint.y, 17.5);
  assert.equal(entityPoint.targetKind, 'entity');
  assert.ok(Math.abs(entityPoint.x - (movingTarget.pos.x + movingTarget.vel.x * (1 / 120))) < 1e-9);
  assert.ok(Math.abs(entityPoint.z - (movingTarget.pos.z + movingTarget.vel.z * (1 / 120))) < 1e-9);
});

test('PQ-006 new games declare Snap as the release-assist profile default', () => {
  // M5: the throw releases on the player's press (90 ms forgiveness), not on the first
  // solution frame — 'arm' remains an authored choice, never the default.
  const state = createGameState(47);
  assert.equal(state.settings.gameplay.masslineReleaseAssist, 'snap');
});

test('PQ-006 profile snapshots retain release assist across fresh runtime initialization', () => {
  withLocalStorage((storage) => {
    const first = createGameState(47);
    const firstBus = makeBus();
    // cdcb81d3ba moved the profile behind the player port: save.init reads
    // helpers.playerProfile, not localStorage directly.
    save.init({ state: first, bus: firstBus, helpers: { playerProfile: storage }, registry: { get: () => null } });
    first.settings.gameplay.masslineReleaseAssist = 'off';
    assert.equal(save._writeProfileSettings(), true);
    const written = JSON.parse(storage.getItem(PROFILE_SETTINGS_KEY));
    assert.equal(written.settings.gameplay.masslineReleaseAssist, 'off');

    written.settings.gameplay.masslineReleaseAssist = 'snap';
    storage.setItem(PROFILE_SETTINGS_KEY, JSON.stringify(written));
    const fresh = createGameState(48);
    save.init({ state: fresh, bus: makeBus(), helpers: { playerProfile: storage }, registry: { get: () => null } });
    assert.equal(fresh.settings.gameplay.masslineReleaseAssist, 'snap');
  });
});

test('PQ-006 corrupt release-assist profile values fail closed to Snap', () => {
  withLocalStorage((storage) => {
    storage.setItem(PROFILE_SETTINGS_KEY, JSON.stringify({
      version: 1,
      settings: { gameplay: { masslineReleaseAssist: 'destination-autopilot' } },
    }));
    const state = createGameState(49);
    save.init({ state, bus: makeBus(), helpers: { playerProfile: storage }, registry: { get: () => null } });
    assert.equal(state.settings.gameplay.masslineReleaseAssist, 'snap');
  });
});

test('PQ-006 earned Massline release applies no camera push (fh2-feel-frame-11: the throw tail owns the frame)', () => {
  assert.equal(typeof cameraModule.applyMasslineReleaseCameraCue, 'function');
  const calls = [];
  const cam = {
    pushZoom(factor, durationS) { calls.push({ type: 'push', factor, durationS }); },
    easeRecenter(durationS) { calls.push({ type: 'recenter', durationS }); },
  };
  const state = {
    tick: 301,
    settings: { video: { motionReduce: false }, accessibility: { motionPreference: 'full' } },
    render: {},
  };
  const payload = {
    releaseId: 'massline:self-sling:300:1',
    source: 'massline',
    physicsEarned: true,
    bonusDv: 110,
    exitSpeed: 210,
  };
  // fh2-feel-frame-11 deletes the Adventure earned-release zoom: a thrown body becomes the
  // framing second point through the camera's throw tail instead (pinned live in cx-019);
  // a self-sling throws no body and moves nothing, reduced motion or not.
  const cue = cameraModule.applyMasslineReleaseCameraCue(cam, state, payload);
  assert.equal(cue.source, 'massline');
  assert.equal(cue.zoomFactor, 0, 'the earned-release zoom is deleted (fh2-feel-frame-11)');
  assert.equal(calls.filter((call) => call.type === 'push').length, 0);
  assert.equal(calls.filter((call) => call.type === 'recenter').length, 0);
  assert.equal(state.render.lastMasslineReleaseCue.releaseId, payload.releaseId);

  const reducedCalls = [];
  const reducedState = {
    tick: 302,
    settings: { video: { motionReduce: false }, accessibility: { motionPreference: 'reduce' } },
    render: {},
  };
  const reducedCue = cameraModule.applyMasslineReleaseCameraCue({
    pushZoom(...args) { reducedCalls.push(['push', ...args]); },
    easeRecenter(...args) { reducedCalls.push(['recenter', ...args]); },
  }, reducedState, payload);
  assert.equal(reducedCue.zoomFactor, 0);
  assert.equal(reducedCalls.some(([type]) => type === 'push'), false);
  assert.equal(reducedCalls.some(([type]) => type === 'recenter'), false);

  const unearnedCalls = [];
  const unearnedCue = cameraModule.applyMasslineReleaseCameraCue({
    pushZoom(...args) { unearnedCalls.push(['push', ...args]); },
    easeRecenter(...args) { unearnedCalls.push(['recenter', ...args]); },
  }, state, { ...payload, physicsEarned: false, bonusDv: 0 });
  assert.equal(unearnedCue.physicsEarned, false);
  assert.deepEqual(unearnedCalls, [], 'correction-only releases do not borrow earned-speed camera language');

  // The real self-sling receipt spends its earned Δv on `selfSlingBonusDv` — `bonusDv: 0` is
  // authored (the free-release bonus is zero by decision), so the receipt must still read the
  // channel that actually carries the kick as earned, even though it applies no zoom.
  const selfCalls = [];
  const selfCue = cameraModule.applyMasslineReleaseCameraCue({
    pushZoom(...args) { selfCalls.push(['push', ...args]); },
    easeRecenter(...args) { selfCalls.push(['recenter', ...args]); },
  }, state, { ...payload, bonusDv: 0, selfSlingBonusDv: 110 });
  assert.equal(selfCue.physicsEarned, true);
  assert.equal(selfCue.zoomFactor, 0, 'the self-sling fires no earned-release zoom (fh2-feel-frame-11)');
  assert.equal(selfCalls.filter((call) => call[0] === 'push').length, 0);

  const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  // Pin repair (predates the Cadence overlay): renderer.js renamed its bus handle `bus` -> `onBus`
  // (commit c11d40af3 line of work), so the old literal `bus\.on\('massline:selfSling'` matched
  // nothing and this assertion failed against HEAD before the overlay landed. The wiring itself is
  // unchanged; pin the registration against the cue call, whichever handle name owns the bus.
  assert.match(rendererSource, /onBus\('massline:selfSling',[\s\S]{0,80}applyMasslineReleaseCameraCue/);
});

function makeBus() {
  const handlers = new Map();
  return {
    on(type, fn) {
      const list = handlers.get(type) || [];
      list.push(fn);
      handlers.set(type, list);
      return () => handlers.set(type, (handlers.get(type) || []).filter((candidate) => candidate !== fn));
    },
    emit(type, payload) {
      for (const fn of handlers.get(type) || []) fn(payload, type);
    },
  };
}

function withLocalStorage(fn) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  try {
    fn(storage);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
}
