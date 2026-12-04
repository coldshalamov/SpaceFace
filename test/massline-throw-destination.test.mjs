// W2-F regression: the Massline throw destination must survive the auto-target quiet refresh.
//
// THE DEFECT THIS PINS. `state.player.targetId` is two things at once: the gun/panel selection AND
// the aim point `masslineThrow._resolveThrowAim` throws the payload at. Auto-target republishes a
// quiet refresh every AUTO_TARGET_REFRESH_S (0.12s, src/combat/autoTargetMode.js:187-190). That
// refresh only ever protected a selection that was *itself* a valid scanner hostile lock, so the
// natural throw destination — the freighter, station or rock you deliberately clicked in the
// contact overview — was overwritten within 0.12s. With a hostile on the line it was overwritten by
// the tethered body itself, and `_resolveThrowAim` refuses the body already on the line
// (`selectedId !== payload.id`), so the throw silently degraded to a synthetic radius-2 cursor
// point. You grab a rock, you pick the ship you mean to hit, and an eighth of a second later the
// game has re-aimed you at your own catch.
//
// These are behavioural assertions: they drive the real uiRoot scan and the real masslineThrow
// system against real state and assert the outcome. No source-string scanning.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { targetNearestHostileToPlayer } from '../src/ui/uiRoot.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { resolvePlayerGunTarget } from '../src/combat/autoTargetMode.js';
import { SCANNER_CONTACT_RANGE } from '../src/systems/scanner.js';
import { applyFeatureConfigToMaps, PRODUCTION_FEATURES } from '../src/data/featureFlags.js';

applyFeatureConfigToMaps(PRODUCTION_FEATURES);

const PLAYER_ID = 8;

test('a deliberate non-hostile pick survives the 0.12s quiet refresh and stays the throw aim', () => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });      // on the line
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 }); // the destination
  h.add(held, freighter);
  h.latch(held.id);
  h.state.player.targetId = freighter.id;   // clicked in the contact overview (src/ui/hud.js:3180)

  // Before: the throw is already aimed at the freighter.
  assert.equal(h.throwAim().aimTargetId, freighter.id,
    'precondition: the selected freighter is the throw destination');

  // The quiet refresh fires whether or not the player did anything.
  targetNearestHostileToPlayer(h.state, null, { quiet: true });

  assert.equal(h.state.player.targetId, freighter.id,
    'the quiet refresh must not spend an explicit non-hostile selection on the body already on the line');

  const aim = h.throwAim();
  assert.equal(aim.aimTargetId, freighter.id,
    'masslineThrow must still accept the selection as the throw destination after the refresh');
  assert.equal(aim.aimSynthetic, false,
    'a real destination must not degrade to the synthetic radius-2 cursor point');
});

test('the refresh survives repetition — six ticks of auto-target do not erode the destination', () => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const rock = makeAsteroid(400, { x: -600, z: 300 });
  h.add(held, rock);
  h.latch(held.id);
  h.state.player.targetId = rock.id;

  for (let i = 0; i < 6; i += 1) targetNearestHostileToPlayer(h.state, null, { quiet: true });

  assert.equal(h.state.player.targetId, rock.id, 'six refreshes must be as harmless as one');
  assert.equal(h.throwAim().aimTargetId, rock.id, 'the rock is still the throw destination');
});

test('the guns stay reconciled with the tether even while the selection is elsewhere', () => {
  // Lane 3s reconciliation must NOT be undone by the fix above: the gun target is derived from the
  // tether, not from state.player.targetId, so preserving the selection costs the guns nothing.
  const h = createHarness();
  const near = makeHostile(100, { x: 60, z: 0 }, { x: 0, z: 0 });        // a nearer third ship
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 });
  h.add(near, held, freighter);
  h.latch(held.id);
  h.state.player.targetId = freighter.id;

  targetNearestHostileToPlayer(h.state, null, { quiet: true });

  assert.equal(h.state.player.targetId, freighter.id, 'the selection is the players');
  assert.equal(resolvePlayerGunTarget(h.state).id, held.id,
    'the guns must still be on the ship on the line, not the nearer third ship');
});

test('a stale hostile lock is still replaced — the refresh keeps doing its actual job', () => {
  const h = createHarness();
  const fled = makeHostile(100, { x: SCANNER_CONTACT_RANGE + 800, z: 0 }, { x: 400, z: 0 });
  const inRange = makeHostile(200, { x: 300, z: 0 }, { x: 0, z: 0 });
  h.add(fled, inRange);
  h.state.player.targetId = fled.id;   // hostile lock that has left scanner range

  targetNearestHostileToPlayer(h.state, null, { quiet: true });

  assert.equal(h.state.player.targetId, inRange.id,
    'an out-of-range HOSTILE lock must still be re-acquired; only non-hostile picks are held');
});

test('a dead non-hostile pick is released rather than held forever', () => {
  const h = createHarness();
  const wreckedTrader = makeTrader(300, { x: 900, z: 0 }, { x: 0, z: 0 });
  const hostile = makeHostile(200, { x: 300, z: 0 }, { x: 0, z: 0 });
  h.add(wreckedTrader, hostile);
  h.state.player.targetId = wreckedTrader.id;
  wreckedTrader.alive = false;

  targetNearestHostileToPlayer(h.state, null, { quiet: true });

  assert.equal(h.state.player.targetId, hostile.id,
    'a destroyed selection is not a destination — the refresh may re-acquire');
});

test('the explicit (non-quiet) call still prefers the hostile on the line', () => {
  const h = createHarness();
  const near = makeHostile(100, { x: 60, z: 0 }, { x: 0, z: 0 });
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: 0, z: 0 });
  h.add(near, held, freighter);
  h.latch(held.id);
  h.state.player.targetId = freighter.id;

  targetNearestHostileToPlayer(h.state, null, {});   // a deliberate Tab / auto-target toggle

  assert.equal(h.state.player.targetId, held.id,
    'an explicit re-target is the player asking; it may take the ship on the line');
});

test('a restored Raider line picks up its late marked rock once and keeps deliberate aim', () => {
  const h = createHarness();
  const held = makeHostile(676, { x: 0, z: 90 }, { x: 65, z: 0 });
  held.data.onboardingRaid = true;
  const rock = makeAsteroid(800, { x: 180, z: 90 });
  rock.occupantGeneration = 17;
  rock.data.raidRole = 'throwRock';
  const freighter = makeTrader(300, { x: 1200, z: 0 }, { x: 0, z: 0 });
  h.add(held, rock, freighter);
  const { state } = h;
  state.onboarding = { raid: { active: true, ids: { raider: held.id, throwRock: null } } };
  state.input.aimIntentActive = false;
  h.latch(held.id, { attachmentId: 'retained-raider-line', phase: 'loaded', restLength: 90 });
  const system = startThrowSystem(state);
  const step = () => {
    state.tick++;
    state.simTime = state.tick / 60;
    return stepThrowSystem(system, state, false);
  };
  try {
    assert.equal(step().releaseTarget, null);
    state.onboarding.raid.ids.throwRock = rock.id;
    state.nav.waypoint = { onboarding: true, markerId: 'onboarding:raid', pos: { ...rock.pos },
      presentationEntityId: rock.id, presentationEntityGeneration: 16 };
    assert.equal(step().aimTargetId, null, 'a stale presentation marker must not bind the matching id');
    state.nav.waypoint.presentationEntityGeneration = rock.occupantGeneration;
    const resolved = step();
    assert.equal(resolved.aimTargetId, rock.id);
    assert.equal(resolved.releaseTarget.stable.stamp.occupantGeneration, rock.occupantGeneration);
    assert.equal(resolved.solution.windowOpen, true, 'the real fast path lights without arming a throw');
    assert.equal(state.player.tether.attachmentId, 'retained-raider-line');

    state.input.aimWorld = { ...freighter.pos };
    state.input.aimIntentActive = true;
    assert.equal(step().aimTargetId, freighter.id);
    state.input.aimIntentActive = false;
    assert.equal(step().aimTargetId, freighter.id, 'deliberate aim stays after the pointer goes neutral');

    state.player.targetId = freighter.id;
    h.latch(held.id, { attachmentId: 'explicit-selection-line' });
    assert.equal(step().aimTargetId, freighter.id, 'a selected body still governs the new latch');

    state.player.targetId = null;
    h.latch(held.id, { attachmentId: 'marked-raider-line' });
    assert.equal(step().aimTargetId, rock.id, 'an already available mark seeds the fresh latch');
    rock.occupantGeneration++;
    assert.equal(step().aimTargetId, null, 'reusing the rock id does not redirect the existing bind');
  } finally {
    system.destroy();
  }
});

test('release target is captured once per latch and only precise live aim intent may replace it', () => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 });
  const patrol = makeHostile(500, { x: -420, z: 80 }, { x: 0, z: 12 });
  h.add(held, freighter, patrol);
  h.state.player.targetId = freighter.id;
  h.state.input.aimWorld = { x: patrol.pos.x, z: patrol.pos.z };
  h.state.input.aimIntentActive = false;
  h.latch(held.id, { attachmentId: 'release-target-a' });

  const system = startThrowSystem(h.state);
  let runtime = stepThrowSystem(system, h.state);
  assert.deepEqual(runtime.releaseTarget, {
    kind: 'entity',
    source: 'selection',
    targetId: freighter.id,
    pos: null,
    radius: 0,
    // The seeded bind is stamped at capture — a despawn+recycle mid-swing resolves closed
    // through the stamp instead of redirecting the release onto the slot's new occupant.
    stable: {
      key: `entity:${freighter.id}`,
      durable: false,
      entityId: freighter.id,
      stamp: { type: 'ship' },
    },
  });
  assert.equal(runtime.aimTargetId, freighter.id);

  h.state.player.targetId = patrol.id;
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.equal(runtime.aimTargetId, freighter.id,
    'auto-target churn and a stale aimWorld cannot continuously retarget a held throw');
  assert.equal(runtime.releaseTarget.source, 'selection');

  h.state.input.aimIntentActive = true;
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.equal(runtime.aimTargetId, patrol.id,
    'an active precise pointer may deliberately paint a new release target');
  assert.equal(runtime.releaseTarget.source, 'pointer');

  h.state.input.aimIntentActive = false;
  h.state.input.aimWorld = { x: 1700, z: -900 };
  h.state.player.targetId = freighter.id;
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.equal(runtime.aimTargetId, patrol.id,
    'the deliberate paint remains authoritative after analog/mouse aim returns neutral');
  system.destroy();
});

test('latched precision intent paints the release target before throw-arm is held', () => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 });
  h.add(held, freighter);
  h.state.player.targetId = freighter.id;
  h.state.input.aimIntentActive = false;
  h.latch(held.id, { attachmentId: 'release-target-unarmed' });

  const system = startThrowSystem(h.state);
  let runtime = stepThrowSystem(system, h.state, false);
  assert.equal(runtime.releaseTarget.targetId, freighter.id, 'the latch captures selection truth');
  // CADENCE semantic change: the old pin held that an unarmed tether never wakes the release
  // solver (solution === null until armed). Cadence's point is a readable PRE-release instrument:
  // the solution mirror is now populated whenever a release target exists, unarmed or not. What
  // is unchanged — and pinned below — is that an unarmed preview authorizes NOTHING.
  assert.equal(runtime.armed, false, 'unarmed input must not present as armed');
  assert.ok(runtime.solution, 'the pre-release read is live for a latched target (Cadence)');
  assert.equal(runtime.solution.decisionTick, h.state.tick,
    'the unarmed read is a current decision, not a cached sample');

  h.state.input.aimIntentActive = true;
  h.state.input.aimWorld = { x: 460, z: -340 };
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state, false);
  assert.deepEqual(runtime.releaseTarget, {
    kind: 'point', source: 'pointer', targetId: null,
    pos: { x: 460, z: -340 }, radius: 2,
  });
  assert.equal(runtime.armed, false, 'painting alone never arms a throw');
  assert.ok(runtime.solution, 'painting keeps the (non-authorizing) preview alive');
  assert.equal(runtime.solution.decisionTick, h.state.tick);
  const retainedTarget = runtime.releaseTarget;
  const retainedPoint = runtime.releaseTarget.pos;

  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state, false);
  assert.equal(runtime.releaseTarget, retainedTarget,
    'persistent pointer authority reuses its transient release-target record');
  assert.equal(runtime.releaseTarget.pos, retainedPoint,
    'persistent point aim reuses its nested point rather than allocating every fixed tick');

  h.state.input.aimIntentActive = false;
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state, true);
  assert.equal(runtime.aimSynthetic, true);
  // CADENCE semantic change: the old pin required the FIRST solve to happen at the arming tick
  // (sampleTick === tick), because unarmed input never woke the solver. The unarmed previews now
  // run, and the pointer-paint at tick 101 re-identified the target, so the 15 Hz metadata sample
  // already consumed the painted destination THEN. The armed tick still decides on CURRENT
  // geometry — decisionTick names that decision — and the destination is the painted one.
  assert.equal(runtime.solution.sampleTick, 101,
    'the sample was taken when the pointer painted the destination, not before it');
  assert.ok(runtime.solution.sampleTick > 100, 'arming never consumes the pre-paint selection sample');
  assert.equal(runtime.solution.decisionTick, h.state.tick, 'the armed decision is a current decision');
  system.destroy();
});

test('waypoint and pointer-point release targets are transient and reset on latch lifecycle', () => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 });
  h.add(held, freighter);
  h.state.player.targetId = null;
  h.state.nav.waypoint = { pos: { x: -640, z: 220 }, arrivalRadius: 24 };
  h.state.input.aimIntentActive = false;
  h.latch(held.id, { attachmentId: 'release-target-waypoint' });

  const system = startThrowSystem(h.state);
  let runtime = stepThrowSystem(system, h.state);
  assert.deepEqual(runtime.releaseTarget, {
    kind: 'waypoint',
    source: 'waypoint',
    targetId: null,
    pos: { x: -640, z: 220 },
    radius: 24,
  });
  assert.equal(runtime.aimTargetId, null);
  assert.equal(runtime.aimSynthetic, true);
  const waypointSampleTick = runtime.solution.sampleTick;
  const waypointSampleSequence = runtime.solution.sampleSequence;
  const waypointInterceptAngle = runtime.solution.interceptAngle;

  h.state.input.aimIntentActive = true;
  h.state.input.aimWorld = { x: 420, z: -310 };
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.deepEqual(runtime.releaseTarget, {
    kind: 'point',
    source: 'pointer',
    targetId: null,
    pos: { x: 420, z: -310 },
    radius: 2,
  });
  assert.equal(runtime.solution.sampleTick, h.state.tick,
    'a fixed-point repaint resamples on the repaint tick instead of retaining the 15 Hz cache');
  assert.equal(runtime.solution.sampleSequence, waypointSampleSequence + 1);
  assert.notEqual(runtime.solution.sampleTick, waypointSampleTick);
  assert.notEqual(runtime.solution.interceptAngle, waypointInterceptAngle,
    'solver/HUD truth changes with the painted destination on the same tick');

  h.state.player.tether.active = false;
  h.state.input.aimIntentActive = false;
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.equal(runtime.releaseTarget, null, 'release targets never survive a released line');

  h.state.player.targetId = freighter.id;
  h.latch(held.id, { attachmentId: 'release-target-b' });
  h.state.tick += 1;
  h.state.simTime = h.state.tick / 60;
  runtime = stepThrowSystem(system, h.state);
  assert.equal(runtime.releaseTarget.targetId, freighter.id,
    'a fresh latch may seed from the player selection again');
  assert.equal(runtime.releaseTarget.source, 'selection');
  system.destroy();
});

test('a touch flick aims the held body and releases through the attachment owner', (t) => {
  const h = createHarness();
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  h.add(held);
  h.latch(held.id, { attachmentId: 'the-line' });
  const { state } = h;
  state.settings.gameplay.masslineReleaseAssist = 'off';
  state.input.aimIntentActive = true;
  state.input.aimWorld = { x: -140, z: -100 };
  const cuts = [];
  const receipts = [];
  const system = Object.create(masslineThrow);
  system.init({
    state, helpers: {}, bus: { on: () => () => {}, emit: (...args) => receipts.push(args) },
    registry: { get: (id) => id === 'actions' ? { kernel: { attachments: {
      cut: (...args) => { cuts.push(args); return { ok: true }; },
    } } } : null },
  });
  t.after(() => system.destroy());
  state.input.actions.touchThrow = { targetId: held.id, attachmentId: 'old-line', x: 1, z: 0 };
  stepThrowSystem(system, state, false);
  assert.equal(cuts.length, 0, 'a previous latch cannot throw a replacement body');
  state.tick++;
  state.input.actions.touchThrow.attachmentId = 'the-line';
  const runtime = stepThrowSystem(system, state, false);
  assert.deepEqual(runtime.releaseTarget.pos, { x: 240, z: 140 });
  assert.equal(runtime.releaseTarget.source, 'touch-flick');
  assert.deepEqual(cuts, [['the-line', PLAYER_ID, 'tether_cut', null]]);
  assert.deepEqual(runtime.lastThrow.impulses, [], 'release does not inject motion');
  assert.equal(receipts.filter(([event]) => event === 'massline:throw').length, 1);
  delete state.input.actions.touchThrow;
  state.tick++;
  stepThrowSystem(system, state, false);
  assert.equal(cuts.length, 1);
});

// ---- harness ----------------------------------------------------------------------------------

function createHarness() {
  const state = createGameState(0x5a);
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 100 / 60;
  state.playerId = PLAYER_ID;
  state.entities.clear();
  state.entityList = state.entityList || [];
  state.entityList.length = 0;

  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, maxSpeed: 120, radius: 8, mass: 200,
    flags: {}, cap: 100,
    data: { weapons: [], combat: {}, derived: { cap: 100 } },
  };
  state.entities.set(PLAYER_ID, player);
  state.entityList.push(player);

  state.player.tether = { active: false, targetId: null, phase: 'slack', restLength: 0 };
  state.player.targetId = null;
  state.input.autoFire = true;
  state.input.actions = state.input.actions || {};
  // Cursor parked on the ship: no entity is inside CURSOR_AIM_GRACE, so the aim resolver falls
  // through to the SELECTION branch — the one this regression is about.
  state.input.aimWorld = { x: 0, z: 0 };

  const harness = { state };
  harness.add = (...entities) => {
    for (const e of entities) {
      state.entities.set(e.id, e);
      state.entityList.push(e);
    }
  };
  harness.latch = (targetId, extra = {}) => {
    state.player.tether = {
      active: true, targetId, phase: 'slack', restLength: 0, strain: 0, attachmentId: null, ...extra,
    };
  };
  // Drive the real masslineThrow system for one tick with the throw armed, and hand back its
  // published aim. `attachmentId: null` means _executeThrow can never fire, so this reads the aim
  // without cutting the line.
  harness.throwAim = () => {
    const bus = { on: () => () => {}, emit: () => {} };
    const system = Object.create(masslineThrow);
    system.init({ state, bus, helpers: {}, registry: { get: () => null } });
    state.input.actions.throwArm = true;
    system.update(1 / 60, state);
    system.destroy();
    return state.massline2.throw;
  };
  return harness;
}

function startThrowSystem(state) {
  const system = Object.create(masslineThrow);
  system.init({
    state,
    bus: { on: () => () => {}, emit: () => {} },
    helpers: {},
    registry: { get: () => null },
  });
  return system;
}

function stepThrowSystem(system, state, armed = true) {
  state.input.actions.throwArm = armed;
  system.update(1 / 60, state);
  return state.massline2.throw;
}

// scanner.isHostileToPlayer flags hostility via ai.huntPlayer / forcePlayerTarget / encounter.
function makeHostile(id, pos, vel) {
  return {
    id, type: 'ship', alive: true, team: 1,
    pos: { ...pos }, vel: { ...vel }, rot: 0, angVel: 0, maxSpeed: 120, radius: 10, mass: 500,
    data: { combat: {}, ai: { huntPlayer: true } },
  };
}

// A neutral hauler: the classic throw destination, and something the hostile scan will never pick.
function makeTrader(id, pos, vel) {
  return {
    id, type: 'ship', alive: true, team: 3,
    pos: { ...pos }, vel: { ...vel }, rot: 0, angVel: 0, maxSpeed: 60, radius: 16, mass: 4200,
    data: { combat: {}, ai: { archetype: 'trader', passive: true } },
  };
}

function makeAsteroid(id, pos) {
  return {
    id, type: 'asteroid', alive: true, team: 0,
    pos: { ...pos }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 22, mass: 1800,
    data: {},
  };
}
