// POLISH-LATCH-1 — intent model contract tests covering the owner's scenarios:
//   1. aim-left-never-right (mouse, stick, touch, slow and fast)
//   2. two close targets -> nearer wins
//   3. dead-centre on the farther -> farther wins
//   4. fast fly-by close target on the aim side -> close target (and never behind aim)
//   5. target behind the ship never chosen (cursor, stick, keyboard-only)
//   6. hysteresis holds between near-equal candidates without reticle flicker
//   7. apparent angular radius makes big rocks easier to point at; direct cursor silhouette
//      overrides the cone gate; preview (state.masslineAcquisition) matches latch 1:1.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AIM_CONE_MAX_RAD,
  createAimField,
  rankMasslineIntent,
  selectBestMasslineIntent,
  stabilizeMasslineSelection,
} from '../src/combat/masslineTargetScoring.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

const DT = 1 / 60;

function mkPlayer(overrides = {}) {
  return {
    id: 1,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    mass: 200,
    maxSpeed: 218,
    flags: {},
    data: { combat: {}, weapons: [] },
    ...overrides,
  };
}

function mkBody(id, type, x, z, overrides = {}) {
  return {
    id,
    type,
    alive: true,
    team: overrides.team ?? null,
    pos: { x, z },
    vel: { x: overrides.vx ?? 0, z: overrides.vz ?? 0 },
    radius: overrides.radius ?? 12,
    mass: overrides.mass ?? 500,
    collides: overrides.collides ?? true,
    flags: {},
    data: overrides.data || {},
  };
}

function buildLiveHarness(contacts, options = {}) {
  const player = mkPlayer(options.player);
  const entityList = [player, ...contacts];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight',
    simTime: options.simTime ?? 1,
    tick: options.tick ?? 60,
    playerId: player.id,
    player: {
      heat: 0,
      targetId: null,
      tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' },
      flybyFocus: { active: false, targetId: null },
    },
    entities,
    entityList,
    spatialHash: null,
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    run: options.swarm ? { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 2 } : null,
    input: {
      aimWorld: options.aimWorld || { x: 200, z: 0 },
      aimAngle: options.aimAngle ?? 0,
      aimIntentActive: options.aimIntentActive ?? true,
      aimFromStick: options.aimFromStick ?? false,
      pointerScreen: { active: options.aimIntentActive ?? true, x: 0, y: 0 },
      turnIntent: options.turnIntent ?? 0,
      turnIntentFromAim: options.turnIntentFromAim ?? false,
      moveX: options.moveX ?? 0,
      moveZ: options.moveZ ?? 0,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0 },
    },
    combat: null,
  };
  ensureCombatState(state);
  const bus = createBus();
  const latched = [];
  const denied = [];
  bus.on('tether:latched', (ev) => latched.push(ev));
  bus.on('tether:latchDenied', (ev) => denied.push(ev));
  const catalog = createCombatCatalog();
  const helpers = {
    combatPhysics: {
      createAttachment: (input) => ({ id: input.attachmentId, ...input }),
      cutAttachment: () => true,
      setAttachmentReel: () => true,
      getAttachmentTelemetry: () => null,
    },
  };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state,
    bus,
    helpers,
    registry: { get: (n) => (n === 'actions' || n === 'combat' ? { kernel } : null) },
  });
  return { state, player, system, latched, denied };
}

function step(h, mutate) {
  if (mutate) mutate(h.state);
  h.system.update(DT, h.state);
  h.state.tick += 1;
  h.state.simTime += DT;
}

function previewAndFire(h) {
  step(h);
  const previewId = h.state.masslineAcquisition?.selected?.targetId ?? null;
  step(h, (s) => { s.input.actions.tetherFire = true; });
  h.state.input.actions.tetherFire = false;
  const latchedId = h.latched.at(-1)?.targetId ?? null;
  const denialReason = h.denied.at(-1)?.reason ?? null;
  return { previewId, latchedId, denialReason };
}

// ── 1. aim-left-never-right ────────────────────────────────────────────────────────────────────

test('POLISH-LATCH-1: aim-left-never-right — aiming clearly left never previews or latches a target on the right', () => {
  // Ship at origin facing +x. Aim clearly to the left (-z). Only target sits on the right (+z).
  const rightRock = mkBody(10, 'asteroid', 30, 80, { radius: 14, mass: 600 });
  const rightEnemy = mkBody(11, 'ship', 15, 65, {
    radius: 12, mass: 200, team: 1,
    data: { physicalClass: 'ammunition', ai: { huntPlayer: true }, combat: { targetId: 1 } },
  });

  // Pure scoring gate — both stationary and moving fast, mouse and gamepad/touch stick.
  for (const vel of [{ x: 0, z: 0 }, { x: 200, z: 0 }]) {
    for (const fromStick of [false, true]) {
      const p = mkPlayer({ vel });
      const aim = { active: true, fromStick, point: { x: 0, z: -220 }, heading: { x: 1, z: 0 } };
      const ranked = rankMasslineIntent(p, [rightRock, rightEnemy], {
        maxRange: 390,
        aim,
        isHostile: (e) => e.team === 1,
        reachAllowanceOf: (e) => e.radius,
      });
      for (const rec of ranked) {
        assert.equal(rec.score, 0, `vel=${vel.x} stick=${fromStick}: right target ${rec.id} must score 0`);
        assert.equal(rec.reasons.gate, 'outside aim cone');
      }
      const stabilized = stabilizeMasslineSelection(ranked, null, 1.0);
      assert.equal(stabilized.selected, null,
        `vel=${vel.x} stick=${fromStick}: stabilizer must return null when all targets are off-aim`);
    }
  }

  // Live preview + latch parity in both Adventure and Swarm (mouse and stick).
  for (const swarm of [false, true]) {
    for (const aimFromStick of [false, true]) {
      const h = buildLiveHarness([rightRock, rightEnemy], {
        player: { vel: { x: 180, z: 0 } },
        aimWorld: { x: 0, z: -220 },
        aimIntentActive: true,
        aimFromStick,
        swarm,
      });
      const res = previewAndFire(h);
      assert.equal(res.previewId, null, `swarm=${swarm} stick=${aimFromStick}: preview must stay empty`);
      assert.equal(res.latchedId, null, `swarm=${swarm} stick=${aimFromStick}: Line must not latch right target`);
      assert.equal(res.denialReason, 'no-target');
    }
  }
});

test('POLISH-LATCH-1: hard cone gate rejects targets past ~45 deg off aim unless cursor sits on their silhouette', () => {
  const p = mkPlayer();
  // Target at 52 deg off +x aim (distance 160, radius 12 -> edge ~47.7 deg > 38 deg cone).
  const offAngle = (52 * Math.PI) / 180;
  const offTarget = mkBody(20, 'asteroid', Math.cos(offAngle) * 160, Math.sin(offAngle) * 160, { radius: 12 });
  const rankedMiss = rankMasslineIntent(p, [offTarget], {
    maxRange: 390,
    aim: { active: true, point: { x: 200, z: 0 } },
  });
  assert.equal(rankedMiss[0].score, 0, '52 deg off aim with cursor elsewhere is hard-gated out');
  assert.equal(rankedMiss[0].reasons.gate, 'outside aim cone');
  assert.ok(AIM_CONE_MAX_RAD > (34 * Math.PI) / 180 && AIM_CONE_MAX_RAD < (46 * Math.PI) / 180,
    'base acceptance cone sits in the ~35-45 deg band');

  // Same body, but cursor sits directly inside its silhouette/radius while the ship's nose points +x:
  // even when aim ray matches or if cursor sits on a body right next to the ship at an extreme angle
  // from heading, direct silhouette hit is accepted.
  const closeSide = mkBody(21, 'asteroid', 0, 14, { radius: 12 }); // 90 deg from nose
  const onBody = rankMasslineIntent(p, [closeSide], {
    maxRange: 390,
    aim: { active: true, point: { x: 0, z: 5 }, heading: { x: 1, z: 0 } }, // cursor 5 wu from ship (<6) -> rayDir=heading, dc=9<=12!
  });
  assert.ok(onBody[0].score > 0.5, 'direct cursor inside candidate silhouette overrides the cone gate');
});

// ── 2. two close targets -> nearer wins ────────────────────────────────────────────────────────

test('POLISH-LATCH-1: two close targets -> nearer wins when pointing between them (mouse and stick)', () => {
  const near = mkBody(30, 'ship', 125, 16, { radius: 12, mass: 300, team: 1 });
  const far = mkBody(31, 'ship', 185, -16, { radius: 12, mass: 300, team: 1 });

  // Cursor parked at several points along the ray between them (not inside either radius).
  for (const cursorX of [155, 185, 260]) {
    for (const fromStick of [false, true]) {
      const h = buildLiveHarness([near, far], {
        aimWorld: { x: cursorX, z: 0 },
        aimIntentActive: true,
        aimFromStick: fromStick,
      });
      const res = previewAndFire(h);
      assert.equal(res.previewId, near.id,
        `cursorX=${cursorX} stick=${fromStick}: preview must choose nearer target`);
      assert.equal(res.latchedId, near.id,
        `cursorX=${cursorX} stick=${fromStick}: latch must choose nearer target`);
      assert.equal(res.previewId, res.latchedId, 'preview and latch must match');
    }
  }
});

// ── 3. dead-centre on the farther -> farther wins ──────────────────────────────────────────────

test('POLISH-LATCH-1: dead-centre on the farther -> farther wins over a nearer target near or on the ray', () => {
  // Case A: nearer target is slightly off the ray, cursor is dead-centre on the farther target.
  const nearOff = mkBody(40, 'ship', 105, 14, { radius: 12, mass: 300, team: 1 });
  const far = mkBody(41, 'ship', 240, 0, { radius: 12, mass: 300, team: 1 });
  {
    const h = buildLiveHarness([nearOff, far], {
      aimWorld: { x: far.pos.x, z: far.pos.z },
      aimIntentActive: true,
    });
    const res = previewAndFire(h);
    assert.equal(res.previewId, far.id, 'dead-centre cursor on farther target previews farther');
    assert.equal(res.latchedId, far.id, 'dead-centre cursor on farther target latches farther');
  }

  // Case B: nearer target sits directly ON the ray in front of the farther target (collinear, non-blocking ship),
  // cursor is dead-centre inside the farther target's radius.
  const nearCollinear = mkBody(42, 'ship', 100, 0, { radius: 12, mass: 300, team: 1 });
  {
    const h = buildLiveHarness([nearCollinear, far], {
      aimWorld: { x: far.pos.x + 5, z: far.pos.z - 4 }, // dc = 6.4 <= 12 (within far's radius)
      aimIntentActive: true,
    });
    const res = previewAndFire(h);
    assert.equal(res.previewId, far.id, 'within farther radius beats collinear nearer target in preview');
    assert.equal(res.latchedId, far.id, 'within farther radius beats collinear nearer target on latch');
  }
});

// ── 4. fast fly-by close target on the aim side -> close target ────────────────────────────────

test('POLISH-LATCH-1: fast fly-by widens acceptance for a close target on the aim side (and never behind aim)', () => {
  // Close enemy on the aim side at ~50 deg off aim (edge ~40 deg, just outside the 38 deg stationary cone).
  const closePass = mkBody(50, 'ship', 45, 53, { radius: 12, mass: 260, team: 1 });
  // Farther rock moderately off-ray ahead (not dead-centre under cursor).
  const farAhead = mkBody(51, 'asteroid', 270, -32, { radius: 14, mass: 600 });
  const cursor = { x: 260, z: 0 };

  // Fast fly-by (190 wu/s): close target on the aim side is admitted and wins over the off-ray far rock.
  const fastH = buildLiveHarness([closePass, farAhead], {
    player: { vel: { x: 190, z: 0 } },
    aimWorld: cursor,
    aimIntentActive: true,
  });
  const fastRes = previewAndFire(fastH);
  assert.equal(fastRes.previewId, closePass.id, 'fast fly-by previews the close target on the aim side');
  assert.equal(fastRes.latchedId, closePass.id, 'fast fly-by latches the close target on the aim side');

  // Stationary (0 wu/s): the same 50 deg off-aim close target stays outside the strict cone, so farAhead wins.
  const slowH = buildLiveHarness([closePass, farAhead], {
    player: { vel: { x: 0, z: 0 } },
    aimWorld: cursor,
    aimIntentActive: true,
  });
  const slowRes = previewAndFire(slowH);
  assert.equal(slowRes.previewId, farAhead.id, 'stationary aim does not widen the cone for off-axis targets');
  assert.equal(slowRes.latchedId, farAhead.id);

  // Fast fly-by STILL respects dead-centre on the farther target!
  const deadCentreFastH = buildLiveHarness([closePass, farAhead], {
    player: { vel: { x: 190, z: 0 } },
    aimWorld: { x: farAhead.pos.x, z: farAhead.pos.z },
    aimIntentActive: true,
  });
  const dcRes = previewAndFire(deadCentreFastH);
  assert.equal(dcRes.previewId, farAhead.id, 'dead-centre cursor on farther target still beats a fast fly-by');
  assert.equal(dcRes.latchedId, farAhead.id);

  // Fast fly-by NEVER grabs a close target BEHIND the aim ray.
  const behindAimClose = mkBody(52, 'ship', -30, 45, { radius: 12, mass: 260, team: 1 });
  const behindFastH = buildLiveHarness([behindAimClose], {
    player: { vel: { x: 200, z: 0 } },
    aimWorld: { x: 260, z: 0 },
    aimIntentActive: true,
  });
  const behindRes = previewAndFire(behindFastH);
  assert.equal(behindRes.previewId, null, 'fast fly-by must never preview a close target behind the aim');
  assert.equal(behindRes.latchedId, null, 'fast fly-by must never latch a close target behind the aim');
  assert.equal(behindRes.denialReason, 'no-target');
});

// ── 5. target behind the ship never chosen ─────────────────────────────────────────────────────

test('POLISH-LATCH-1: target behind the ship is never chosen (cursor, stick, or keyboard-only)', () => {
  const behindDirect = mkBody(60, 'asteroid', -55, 0, { radius: 14, mass: 800 });
  const behindQuarter = mkBody(61, 'ship', -45, 35, { radius: 12, mass: 250, team: 1 });

  const modes = [
    { name: 'mouse forward', aimIntentActive: true, aimFromStick: false, aimWorld: { x: 220, z: 0 } },
    { name: 'gamepad stick forward', aimIntentActive: true, aimFromStick: true, aimWorld: { x: 260, z: 0 } },
    { name: 'keyboard-only straight', aimIntentActive: false, aimFromStick: false, turnIntent: 0 },
    { name: 'keyboard-only turning hard', aimIntentActive: false, aimFromStick: false, turnIntent: 1 },
  ];

  for (const mode of modes) {
    for (const vel of [{ x: 0, z: 0 }, { x: 180, z: 0 }]) {
      const h = buildLiveHarness([behindDirect, behindQuarter], {
        player: { vel, rot: 0 },
        aimWorld: mode.aimWorld || { x: 200, z: 0 },
        aimIntentActive: mode.aimIntentActive,
        aimFromStick: mode.aimFromStick,
        turnIntent: mode.turnIntent ?? 0,
      });
      const res = previewAndFire(h);
      assert.equal(res.previewId, null, `${mode.name} vel=${vel.x}: preview must not select target behind ship`);
      assert.equal(res.latchedId, null, `${mode.name} vel=${vel.x}: latch must not grab target behind ship`);
      assert.equal(res.denialReason, 'no-target');
    }
  }
});

// ── 6. hysteresis holds between near-equal candidates ──────────────────────────────────────────

test('POLISH-LATCH-1: hysteresis holds steady between two near-equal close targets with no reticle flicker', () => {
  const top = mkBody(70, 'asteroid', 160, -20, { radius: 12, mass: 600 });
  const bot = mkBody(71, 'asteroid', 160, 20, { radius: 12, mass: 600 });
  const h = buildLiveHarness([top, bot], {
    aimWorld: { x: 200, z: -2 }, // nudged slightly toward top
    aimIntentActive: true,
  });

  step(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, top.id, 'initial aim locks onto top');

  // Subtle hand jitter crosses the midline by +/-2 wu (margin < switchMargin 0.06): zero flicker!
  const jitterZ = [1.5, -1.0, 2.0, 0.5, 2.0, -0.5, 1.5, 2.0, 1.0, 2.0];
  for (let i = 0; i < jitterZ.length; i++) {
    step(h, (s) => { s.input.aimWorld = { x: 200, z: jitterZ[i] }; });
    assert.equal(h.state.masslineAcquisition?.selected?.targetId, top.id,
      `frame ${i}: tiny jitter z=${jitterZ[i]} must not flicker preview away from top`);
  }

  // Deliberately aiming clearly onto bottom (dead-centre) switches immediately without waiting!
  step(h, (s) => { s.input.aimWorld = { x: bot.pos.x, z: bot.pos.z }; });
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, bot.id,
    'decisive move dead-centre onto bottom switches immediately');

  // Aiming away into empty space clears the preview immediately instead of clinging to bottom!
  step(h, (s) => { s.input.aimWorld = { x: -200, z: 0 }; });
  assert.equal(h.state.masslineAcquisition?.selected ?? null, null,
    'swinging aim away from all candidates clears the preview immediately');
});

// ── 7. apparent angular radius + single-pass zero-alloc parity ─────────────────────────────────

test('POLISH-LATCH-1: bigger rock has smaller normalised angular error and is easier to be pointing at', () => {
  const p = mkPlayer();
  const smallRock = mkBody(80, 'asteroid', 200, -45, { radius: 10, mass: 500 });
  const bigRock = mkBody(81, 'asteroid', 200, 45, { radius: 38, mass: 500 });
  const ranked = rankMasslineIntent(p, [smallRock, bigRock], {
    maxRange: 390,
    aim: { active: true, point: { x: 220, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(ranked[0].id, bigRock.id, 'at equal angle and distance, the bigger rock is easier to be pointing at');
  assert.ok(ranked[0].reasons.normAngErr < ranked[1].reasons.normAngErr,
    'bigger apparent radius produces smaller normalised angular error');
});

test('POLISH-LATCH-1: zero-allocation selectBestMasslineIntent matches rankMasslineIntent deterministically', () => {
  const p = mkPlayer({ vel: { x: 140, z: 0 } });
  const candidates = [
    mkBody(90, 'asteroid', -60, 0, { radius: 14 }),
    mkBody(91, 'asteroid', 130, 16, { radius: 12 }),
    mkBody(92, 'asteroid', 220, -14, { radius: 12 }),
    mkBody(93, 'ship', 45, 50, { radius: 12, team: 1 }),
  ];
  const fieldScratch = {};
  const resultScratch = { best: null, bestId: null, bestScore: 0, secondScore: 0, countInCone: 0 };

  for (const point of [{ x: 200, z: 0 }, { x: 220, z: -14 }, { x: 0, z: -200 }]) {
    const field = createAimField(p, { active: true, point }, fieldScratch);
    assert.equal(field, fieldScratch, 'createAimField reuses caller scratch object');
    const ranked = rankMasslineIntent(p, candidates, {
      maxRange: 390,
      aimField: field,
      isHostile: (e) => e.team === 1,
      reachAllowanceOf: (e) => e.radius,
    });
    const best = selectBestMasslineIntent(p, candidates, {
      maxRange: 390,
      aimField: field,
      isHostile: (e) => e.team === 1,
      reachAllowanceOf: (e) => e.radius,
    }, resultScratch);
    assert.equal(best, resultScratch, 'selectBestMasslineIntent reuses caller scratch object');
    const rankedBest = ranked.find((r) => r.score > 0) || null;
    assert.equal(best.bestId, rankedBest ? rankedBest.id : null,
      `point (${point.x},${point.z}): zero-alloc selector must match rankMasslineIntent`);
    assert.equal(best.bestScore, rankedBest ? rankedBest.score : 0);
  }
});
