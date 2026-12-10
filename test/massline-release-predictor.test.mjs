import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as fireControl from '../src/combat/tetherFireControl.js';
import { createGameState } from '../src/core/gameState.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { save } from '../src/save/saveSystem.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import * as cameraModule from '../src/render/camera.js';
import * as masslineHudModule from '../src/ui/masslineHud.js';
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

test('PQ-006 Arm, HUD mirror, and release validation consume the same current-contact decision', () => {
  withMasslineFlags(() => {
    const harness = makeThrowHarness({ assist: 'arm', aimAngle: 0.03, omega: 0.9 });
    masslineThrow.init(harness.ctx);

    masslineThrow.update(1 / 60, harness.state);
    assert.equal(harness.cuts.length, 0);
    assert.equal(harness.state.massline2.throw.solution.sampleTick, 100);
    assert.equal(harness.state.massline2.throw.solution.sampled, true);
    assert.equal(harness.state.massline2.throw.solution.onSolution, false,
      'off-vector: no release yet');

    // CADENCE semantic change: the old pin held that arm cut one tick LATER on the PROJECTED
    // window (extrapolated from the cached angular sample). Cadence authorizes on CURRENT
    // contact — a fresh held-button authorization plus this tick's honest geometry — so the
    // release fires as soon as the swung heading genuinely intersects the target.
    harness.advanceSwing(101, 0.015);
    masslineThrow.update(1 / 60, harness.state);
    assert.equal(harness.cuts.length, 1, 'Arm cuts on CURRENT contact with a held authorization');
    const lastThrow = harness.state.massline2.throw.lastThrow;
    assert.equal(lastThrow.mode, 'arm');
    assert.equal(lastThrow.prediction.sampleTick, 100, 'the 15 Hz metadata provenance is retained');
    assert.equal(lastThrow.prediction.sampleSequence, 1);
    assert.equal(lastThrow.prediction.onSolution, true,
      'the receipt records the CURRENT decision that authorized the cut');

    harness.state.tick = 103;
    harness.state.simTime = 103 / 60;
    masslineThrow.update(1 / 60, harness.state);
    const receipt = harness.state.massline2.throw.lastReleaseValidation;
    assert.equal(receipt.releaseId, lastThrow.releaseId);
    assert.equal(receipt.releaseTick, 101);
    assert.equal(receipt.validatedTick, 103);
    assert.equal(receipt.withinTolerance, true);
    // The validation is honest about the actual flight: the heading advanced 0.015 rad between
    // the decision sample and the release, and the receipt says exactly that.
    assert.ok(Math.abs(receipt.divergenceRad - 0.015) < 1e-9,
      'the receipt reports the real angular divergence, not a projected zero');
    assert.equal(receipt.trajectory.divergenceWU, 0,
      'CADENCE: the exact ballistic model means the earned exit reproduces the predicted point — no steering, no lying');
    assert.equal(harness.events.filter((event) => event.type === 'massline:releaseValidated').length, 1);

    masslineThrow.destroy();
  });
});

test('PQ-029 Snap may time the cut but never steers the payload exit', () => {
  withMasslineFlags(() => {
    const harness = makeThrowHarness({ assist: 'snap', aimAngle: -0.05, omega: 0.9 });
    const earnedExit = { ...harness.payload.vel };
    masslineThrow.init(harness.ctx);
    masslineThrow.update(1 / 60, harness.state);

    assert.equal(harness.cuts.length, 1);
    assert.equal(harness.impulses.length, 0, 'release assistance must not queue a steering impulse');
    assert.deepEqual(harness.payload.vel, earnedExit, 'the payload must keep its earned exit vector');
    const lastThrow = harness.state.massline2.throw.lastThrow;
    assert.equal(lastThrow.mode, 'snap-manual');
    assert.equal(lastThrow.correction, null);
    assert.deepEqual(lastThrow.impulses, []);

    harness.state.tick = 101;
    harness.state.simTime = 101 / 60;
    masslineThrow.update(1 / 60, harness.state);
    const receipt = harness.state.massline2.throw.lastReleaseValidation;
    assert.deepEqual(receipt.impulses, []);
    assert.ok(Math.abs(lastThrow.errorRad) > 0, "the receipt should retain the player's late release error");
    assert.ok(Math.abs(receipt.divergenceRad) > 0,
      'validation should report the uncorrected late-release divergence honestly');
    assert.equal(receipt.trajectory.divergenceWU, 0,
      // CADENCE semantic change: the old pin required divergenceWU > 0, which was an artifact of
      // the OLD predictor's moving-target iteration and angular extrapolation — its "predicted
      // point" did not even lie on the payload's earned ballistic path. The exact disk model
      // predicts exactly the earned trajectory, so the honest receipt shows ZERO position
      // divergence while the MISS stays honestly recorded in divergenceRad/withinTolerance.
      'the predicted point must lie on the earned ballistic path (zero invented steering)');
    assert.equal(receipt.withinTolerance, false,
      'the missed shot is still a miss: tolerance is not laundered after the fact');

    masslineThrow.destroy();
  });
});

test('PQ-006 coordinate waypoints retain a world target for the self-sling HUD', () => {
  withMasslineFlags(() => {
    const player = {
      id: 1, type: 'ship', alive: true, mass: 20, radius: 8,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 100 },
    };
    const anchor = {
      id: 2, type: 'asteroid', alive: true, mass: 2000, radius: 30,
      pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    };
    const state = {
      mode: 'flight', tick: 40, simTime: 40 / 60, playerId: 1,
      entities: new Map([[1, player], [2, anchor]]), entityList: [player, anchor],
      settings: { gameplay: { masslineReleaseAssist: 'arm' } },
      input: { actions: { throwArm: false } },
      player: {
        targetId: null,
        tether: { active: true, targetId: 2, attachmentId: 'att-waypoint', phase: 'loaded' },
        masslineTelemetry: { active: true, tangentialSpeed: 100 },
      },
      nav: { waypoint: { pos: { x: -500, z: 240 }, arrivalRadius: 18 } },
    };
    const bus = makeBus();
    masslineThrow.init({ state, bus, helpers: {}, registry: { get: () => null } });
    masslineThrow.update(1 / 60, state);

    assert.equal(state.massline2.throw.selfSolution.targetKind, 'waypoint');
    assert.equal(state.massline2.throw.selfSolution.targetId, null);
    assert.deepEqual(state.massline2.throw.selfSolution.targetPos, { x: -500, z: 240 });
    assert.equal(state.massline2.throw.selfSolution.sampleTick, 40);

    masslineThrow.destroy();
  });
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
    { x: -640, z: 220, targetKind: 'waypoint' },
    'fixed waypoints must not fall back to the payload intercept ray',
  );

  const entityThrow = {
    ...pointThrow,
    aimTargetId: movingTarget.id,
    releaseTarget: {
      kind: 'entity', source: 'pointer', targetId: movingTarget.id, pos: null, radius: 0,
    },
  };
  const entityPoint = lineModel.resolveThrowMarkWorldPoint(entityThrow, state);
  assert.equal(entityPoint.targetKind, 'entity');
  assert.ok(Math.abs(entityPoint.x - (movingTarget.pos.x + movingTarget.vel.x * (1 / 120))) < 1e-9);
  assert.ok(Math.abs(entityPoint.z - (movingTarget.pos.z + movingTarget.vel.z * (1 / 120))) < 1e-9);
});

test('PQ-006 HUD declares forced-color release states and a non-colour open window', () => {
  // Owner 2026-11-23: the throw aim is the 'RMB · THROW' words only — no pulsing diamond is left
  // for reduced-flash to calm. The open window still reads without colour: the tag gains a frame.
  assert.match(masslineHudModule.MASSLINE_HUD_CSS, /forced-colors:\s*active[\s\S]*ml2-mark/);
  assert.match(masslineHudModule.MASSLINE_HUD_CSS, /ml2-hot \.ml2-mark-label[^}]*outline/,
    'the open window keeps a shape boundary on the tag when colour is unavailable');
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
    save.init({ state: first, bus: firstBus, helpers: {}, registry: { get: () => null } });
    first.settings.gameplay.masslineReleaseAssist = 'off';
    assert.equal(save._writeProfileSettings(), true);
    const written = JSON.parse(storage.getItem(PROFILE_SETTINGS_KEY));
    assert.equal(written.settings.gameplay.masslineReleaseAssist, 'off');

    written.settings.gameplay.masslineReleaseAssist = 'snap';
    storage.setItem(PROFILE_SETTINGS_KEY, JSON.stringify(written));
    const fresh = createGameState(48);
    save.init({ state: fresh, bus: makeBus(), helpers: {}, registry: { get: () => null } });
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
    save.init({ state, bus: makeBus(), helpers: {}, registry: { get: () => null } });
    assert.equal(state.settings.gameplay.masslineReleaseAssist, 'snap');
  });
});

test('PQ-006/CADENCE self-sling keeps earned-speed provenance with an EMPTY impulse ledger', () => {
  withMasslineFlags(() => {
    const player = {
      id: 1, type: 'ship', alive: true, mass: 20, radius: 8,
      pos: { x: 0, z: 0 }, vel: { x: 100, z: 0 },
    };
    const anchor = {
      id: 2, type: 'asteroid', alive: true, mass: 20_000, radius: 40,
      pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    };
    const state = {
      mode: 'flight', tick: 300, simTime: 5, playerId: 1,
      entities: new Map([[1, player], [2, anchor]]), entityList: [player, anchor],
      settings: { gameplay: { masslineReleaseAssist: 'arm' } },
      input: { actions: { throwArm: false } },
      player: {
        targetId: null,
        tether: { active: true, targetId: 2, attachmentId: 'att-sling', phase: 'loaded', load: 1 },
        masslineTelemetry: { active: true, tangentialSpeed: 100 },
      },
      nav: { waypoint: { pos: { x: 500, z: 0 }, arrivalRadius: 18 } },
    };
    const bus = makeRecordingBus();
    const queued = [];
    const helpers = {
      combatPhysics: {
        applyImpulse(command) {
          queued.push(structuredClone(command));
          player.vel.x += command.impulse.x / player.mass;
          player.vel.z += command.impulse.z / player.mass;
          return true;
        },
      },
    };
    masslineThrow.init({ state, bus, helpers, registry: { get: () => null } });
    masslineThrow.update(1 / 60, state);
    bus.emit('tether:cut', { targetId: anchor.id, slingshot: true });

    const sling = bus.events.find((event) => event.type === 'massline:selfSling')?.payload;
    assert.equal(sling.source, 'massline');
    assert.equal(sling.physicsEarned, true);
    assert.match(sling.releaseId, /^massline:self-sling:/);
    assert.equal(sling.prediction.sampleTick, 300);
    assert.ok(Math.abs(sling.prediction.payloadSpeed - sling.exitSpeed) < 1e-9,
      'the shared self-sling predictor reports the earned exit speed');
    // CADENCE authored change (the old pins asserted a granted 'massline_sling_bonus' impulse and
    // a one-command ledger): a cut removes a constraint and adds ZERO momentum. The event stays as
    // feedback with physicsEarned: true, bonusDv: 0 and an empty impulses array — no energy is
    // granted on release, so no authority command is queued at all.
    assert.equal(sling.bonusDv, 0, 'the free release bonus is zero by authored decision');
    assert.deepEqual(sling.impulses, [], 'the ledger is empty: no impulse is granted or queued');
    assert.equal(queued.length, 0, 'combat physics never sees a sling command');
    assert.equal(state.massline2.throw.lastSelfSling.releaseId, sling.releaseId);

    state.player.tether.active = false;
    state.tick = 301;
    state.simTime = 301 / 60;
    masslineThrow.update(1 / 60, state);
    const validated = state.massline2.throw.lastReleaseValidation;
    assert.equal(validated.releaseId, sling.releaseId);
    assert.equal(validated.source, 'massline');
    assert.deepEqual(validated.impulses, [],
      'validation confirms the same empty ledger: earned momentum only');
    assert.equal(validated.actual.speed, sling.exitSpeed);
    assert.ok(validated.trajectory.divergenceWU < 1e-9,
      'earned speed follows the course presented before release');

    masslineThrow.destroy();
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

function makeThrowHarness({ assist, aimAngle, omega }) {
  const speed = 120;
  const payload = {
    id: 2,
    type: 'asteroid',
    alive: true,
    pos: { x: 100, z: 0 },
    vel: { x: speed, z: 0 },
    radius: 8,
    mass: 640,
  };
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: speed, z: -omega * 100 },
    radius: 8,
    mass: 20,
  };
  const aim = {
    id: 3,
    type: 'ship',
    alive: true,
    pos: {
      x: payload.pos.x + Math.cos(aimAngle) * 400,
      z: payload.pos.z + Math.sin(aimAngle) * 400,
    },
    vel: { x: 0, z: 0 },
    radius: 2,
    mass: 20,
  };
  const entities = new Map([[1, player], [2, payload], [3, aim]]);
  const state = {
    mode: 'flight',
    tick: 100,
    simTime: 100 / 60,
    playerId: 1,
    entities,
    entityList: [player, payload, aim],
    settings: { gameplay: { masslineReleaseAssist: assist } },
    input: { actions: { throwArm: true } },
    player: {
      targetId: 3,
      tether: { active: true, targetId: 2, attachmentId: 'att-2', phase: 'loaded' },
      masslineTelemetry: { active: true, tangentialSpeed: speed },
    },
    nav: {},
  };
  const handlers = new Map();
  const events = [];
  const cuts = [];
  const impulses = [];
  const bus = {
    on(type, fn) {
      const list = handlers.get(type) || [];
      list.push(fn);
      handlers.set(type, list);
      return () => handlers.set(type, (handlers.get(type) || []).filter((candidate) => candidate !== fn));
    },
    emit(type, payloadValue) {
      events.push({ type, payload: payloadValue });
      for (const fn of handlers.get(type) || []) fn(payloadValue, type);
    },
  };
  const attachments = {
    cut(...args) {
      cuts.push(args);
      state.player.tether.active = false;
      return { ok: true, attachmentId: 'att-2', reason: 'tether_cut' };
    },
  };
  const helpers = {
    combatPhysics: {
      applyImpulse(command) {
        impulses.push(structuredClone(command));
        const entity = entities.get(command.entityId);
        entity.vel.x += command.impulse.x / entity.mass;
        entity.vel.z += command.impulse.z / entity.mass;
        return true;
      },
    },
  };
  const registry = {
    get(name) {
      return name === 'actions' ? { kernel: { attachments } } : null;
    },
  };
  return {
    state,
    payload,
    player,
    events,
    cuts,
    impulses,
    ctx: { state, bus, helpers, registry },
    advanceSwing(tick, heading) {
      state.tick = tick;
      state.simTime = tick / 60;
      payload.vel.x = Math.cos(heading) * speed;
      payload.vel.z = Math.sin(heading) * speed;
      player.vel.x = payload.vel.x;
      player.vel.z = payload.vel.z - omega * 100;
    },
  };
}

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

function makeRecordingBus() {
  const bus = makeBus();
  const emit = bus.emit.bind(bus);
  bus.events = [];
  bus.emit = (type, payload) => {
    bus.events.push({ type, payload });
    emit(type, payload);
  };
  return bus;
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

function withMasslineFlags(fn) {
  const saved = { ...MASSLINE2_FLAGS };
  for (const key of Object.keys(MASSLINE2_FLAGS)) MASSLINE2_FLAGS[key] = true;
  try {
    fn();
  } finally {
    Object.assign(MASSLINE2_FLAGS, saved);
    masslineThrow.destroy();
  }
}

// ── RELEASE-TRUTH C1 — the producer receipt must keep aimed misses and untargeted neutral ──────
// The presentation gate reads prediction.valid + prediction.onSolution straight off the
// validation receipt, so the producer's shape IS the contract: a lawful untargeted release
// reports valid:false (no attempted solution), while a deliberately aimed off-window throw
// reports valid:true + onSolution:false (the aimed miss the missed-window cue may speak).

test('RELEASE-TRUTH: an untargeted RMB throw reports a neutral receipt (valid:false)', () => {
  withMasslineFlags(() => {
    const h = makeThrowHarness({ assist: 'snap', aimAngle: Math.PI / 2, omega: 0.4 });
    h.state.player.targetId = null; // no selection, no waypoint, no pointer aim -> untargeted
    masslineThrow.init(h.ctx);
    masslineThrow.update(1 / 60, h.state); // throwArm already held -> press edge -> execute

    const thrown = h.events.find((e) => e.type === 'massline:throw');
    assert.ok(thrown, 'the untargeted cut is still a legal throw, not a swallowed input');
    assert.equal(thrown.payload.prediction.valid, false,
      'no aim -> no attempted solution -> the receipt is neutral');
    assert.equal(thrown.payload.prediction.onSolution, false);

    h.state.tick += 1;
    h.state.simTime += 1 / 60;
    masslineThrow.update(1 / 60, h.state);
    const validated = h.events.find((e) => e.type === 'massline:releaseValidated');
    assert.ok(validated, 'the validation receipt still arrives — neutral is not silent');
    assert.equal(validated.payload.prediction.valid, false,
      'the receipt the presentation gate reads keeps valid:false for a lawful untargeted release');
    assert.equal(validated.payload.prediction.onSolution, false);
  });
});

test('RELEASE-TRUTH: a taut untargeted F-cut reports a neutral self-sling receipt', () => {
  withMasslineFlags(() => {
    const player = {
      id: 1, type: 'ship', alive: true, mass: 20, radius: 8,
      pos: { x: 0, z: 0 }, vel: { x: 100, z: 0 },
    };
    const anchor = {
      id: 2, type: 'asteroid', alive: true, mass: 20_000, radius: 40,
      pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    };
    const state = {
      mode: 'flight', tick: 300, simTime: 5, playerId: 1,
      entities: new Map([[1, player], [2, anchor]]), entityList: [player, anchor],
      settings: { gameplay: { masslineReleaseAssist: 'snap' } },
      input: { actions: { throwArm: false } },
      player: {
        targetId: null, // no selected sling target
        tether: { active: true, targetId: 2, attachmentId: 'att-sling', phase: 'loaded', load: 1 },
        masslineTelemetry: { active: true, tangentialSpeed: 100 },
      },
      nav: {}, // no waypoint either: the cut is lawful and untargeted
    };
    const bus = makeRecordingBus();
    masslineThrow.init({ state, bus, helpers: {}, registry: { get: () => null } });
    masslineThrow.update(1 / 60, state); // settle the swing mirror
    bus.emit('tether:cut', { targetId: anchor.id });

    const sling = bus.events.find((e) => e.type === 'massline:selfSling')?.payload;
    assert.ok(sling, 'the taut untargeted cut still releases');
    assert.equal(sling.prediction.valid, false,
      'no sling target -> no attempted solution -> neutral, not a missed window');
    assert.equal(sling.prediction.onSolution, false);

    state.player.tether.active = false;
    state.tick = 301;
    state.simTime = 301 / 60;
    masslineThrow.update(1 / 60, state);
    const validated = bus.events.find((e) => e.type === 'massline:releaseValidated')?.payload;
    assert.ok(validated, 'the self-sling validation receipt still arrives');
    assert.equal(validated.prediction.valid, false, 'untargeted cut stays neutral downstream');
    assert.equal(validated.prediction.onSolution, false);
  });
});

test('RELEASE-TRUTH: an aimed off-window throw keeps the valid aimed-miss receipt', () => {
  withMasslineFlags(() => {
    // Aim 90° off the throw heading: a real, valid solution exists but the release is not on
    // it — the aimed miss the missed-window cue is FOR.
    const h = makeThrowHarness({ assist: 'snap', aimAngle: Math.PI / 2, omega: 0.4 });
    masslineThrow.init(h.ctx);
    masslineThrow.update(1 / 60, h.state);

    const thrown = h.events.find((e) => e.type === 'massline:throw');
    assert.ok(thrown, 'the aimed release executes');
    assert.equal(thrown.payload.prediction.valid, true,
      'an aimed miss carries a valid attempted solution — the cue may speak');
    assert.equal(thrown.payload.prediction.onSolution, false);

    h.state.tick += 1;
    h.state.simTime += 1 / 60;
    masslineThrow.update(1 / 60, h.state);
    const validated = h.events.find((e) => e.type === 'massline:releaseValidated');
    assert.ok(validated);
    assert.equal(validated.payload.prediction.valid, true);
    assert.equal(validated.payload.prediction.onSolution, false,
      'the deliberate aimed miss keeps its missed-window truth');
  });
});
