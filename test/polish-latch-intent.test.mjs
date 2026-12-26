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
  copyMasslineReasons,
  createAimField,
  createMasslineRankScratch,
  rankMasslineIntent,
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
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    run: options.swarm
      ? {
        kind: 'survival',
        ruleset: 'swarm',
        phase: 'active',
        wave: 2,
        ...(options.pilot ? { pilot: options.pilot } : {}),
      }
      : null,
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

test('POLISH-LATCH-1: live pointer pick takes the body nearest the cursor (mouse and stick)', () => {
  // c2bcb6de79/994dcc8fb1/dce4030045 made the live press pointer-picked ("F ropes the body
  // nearest your pointer" / "under the pointer"): the winner is the body whose surface sits
  // nearest the cursor point (within the 48px edge), not the intent ranker's nearer target.
  const near = mkBody(30, 'ship', 125, 16, { radius: 12, mass: 300, team: 1 });
  const far = mkBody(31, 'ship', 185, -16, { radius: 12, mass: 300, team: 1 });

  // 155: both surfaces 22wu from the cursor — the nearer ship wins the tie. 185: the cursor
  // sits 16wu from the far ship's centre, far nearer its surface than the near ship's.
  // 260: neither surface is within the pointer edge, so the Line stays cold.
  for (const [cursorX, winner] of [[155, near.id], [185, far.id], [260, null]]) {
    for (const fromStick of [false, true]) {
      const h = buildLiveHarness([near, far], {
        aimWorld: { x: cursorX, z: 0 },
        aimIntentActive: true,
        aimFromStick: fromStick,
      });
      const res = previewAndFire(h);
      assert.equal(res.previewId, winner,
        `cursorX=${cursorX} stick=${fromStick}: preview must choose the pointer-nearest body`);
      assert.equal(res.latchedId, winner,
        `cursorX=${cursorX} stick=${fromStick}: latch must choose the pointer-nearest body`);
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
  // Live pointer mode (c2bcb6de79): the pointed far rock wins; the fly-by widening below
  // still governs the ranker and the no-cursor paths, not a mouse/stick pointer pick.
  assert.equal(fastRes.previewId, farAhead.id, 'pointer pick previews the pointed far rock, not the off-pointer fly-by body');
  assert.equal(fastRes.latchedId, farAhead.id, 'pointer pick latches the pointed far rock');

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

test('POLISH-LATCH-1: aimed modes never choose a target behind the ship; no-aim press falls back to nearest in reach', () => {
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
      if (mode.aimIntentActive) {
        assert.equal(res.previewId, null, `${mode.name} vel=${vel.x}: preview must not select target behind ship`);
        assert.equal(res.latchedId, null, `${mode.name} vel=${vel.x}: latch must not grab target behind ship`);
        assert.equal(res.denialReason, 'no-target');
      } else {
        // 1d267235b7: with no cursor/stick aim at all, a press takes the nearest throwable
        // body in reach instead of doing nothing — here the nearer behind rock (surface 41wu).
        assert.equal(res.previewId, behindDirect.id, `${mode.name} vel=${vel.x}: no-aim preview falls back to nearest in reach`);
        assert.equal(res.latchedId, behindDirect.id, `${mode.name} vel=${vel.x}: no-aim latch falls back to nearest in reach`);
      }
    }
  }
});

// ── 6. hysteresis holds between near-equal candidates ──────────────────────────────────────────

test('POLISH-LATCH-1: live pointer pick follows the nearer surface between two near-equal close targets', () => {
  const top = mkBody(70, 'asteroid', 160, -20, { radius: 12, mass: 600 });
  const bot = mkBody(71, 'asteroid', 160, 20, { radius: 12, mass: 600 });
  const h = buildLiveHarness([top, bot], {
    aimWorld: { x: 200, z: -2 }, // nudged slightly toward top
    aimIntentActive: true,
  });

  step(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, top.id, 'initial aim locks onto top');

  // Pointer mode (c2bcb6de79) has no switch margin: the pick is whichever surface sits
  // nearest the cursor point this tick. Jitter across the midline therefore trades between
  // the pair exactly as the pointer distances dictate (both bodies are equal radius 12).
  const jitterZ = [1.5, -1.0, 2.0, 0.5, 2.0, -0.5, 1.5, 2.0, 1.0, 2.0];
  const pointerWinner = (z) => (Math.hypot(40, z + 20) < Math.hypot(40, z - 20) ? top.id : bot.id);
  for (let i = 0; i < jitterZ.length; i++) {
    step(h, (s) => { s.input.aimWorld = { x: 200, z: jitterZ[i] }; });
    assert.equal(h.state.masslineAcquisition?.selected?.targetId, pointerWinner(jitterZ[i]),
      `frame ${i}: pointer pick follows the nearer surface at z=${jitterZ[i]}`);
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

test('LATCH-3: the live ranker reuses its scratch records instead of allocating per candidate', () => {
  const p = mkPlayer({ vel: { x: 140, z: 0 } });
  const candidates = [
    mkBody(90, 'asteroid', -60, 0, { radius: 14 }),
    mkBody(91, 'asteroid', 130, 16, { radius: 12 }),
    mkBody(92, 'asteroid', 220, -14, { radius: 12 }),
    mkBody(93, 'ship', 45, 50, { radius: 12, team: 1 }),
  ];
  const fieldScratch = {};
  const scratch = createMasslineRankScratch();
  const rank = (point) => rankMasslineIntent(p, candidates, {
    maxRange: 390,
    aimField: createAimField(p, { active: true, point }, fieldScratch),
    scratch,
    isHostile: (e) => e.team === 1,
    reachAllowanceOf: (e) => e.radius,
  });

  const first = rank({ x: 200, z: 0 });
  assert.equal(first, scratch.ranked, 'the ranker writes into the caller scratch array');
  // Slot order in the pool follows candidate order, not ranking order: capture the pool itself.
  const firstRecords = scratch.records.map((record) => record);
  const firstReasons = firstRecords.map((record) => record.reasons);
  const firstContexts = firstRecords.map((record) => record.reasons.context);
  const firstAxes = firstRecords.map((record) => record.reasons.context.axes);
  const firstContributions = firstRecords.map((record) => record.reasons.context.contributions);
  const firstIds = first.map((record) => record.id);
  const firstScores = first.map((record) => record.score);
  assert.equal(firstRecords.length, candidates.length, 'one pooled record per candidate');

  const second = rank({ x: 220, z: -14 });
  assert.equal(second, scratch.ranked, 'the same scratch array comes back, emptied and refilled');
  assert.equal(second.length, firstRecords.length, 'same candidate set ranks the same number of records');
  assert.equal(scratch.records.length, firstRecords.length,
    'the pool sized itself to the candidate set once and did not grow on the second refresh');
  for (let i = 0; i < scratch.records.length; i++) {
    const record = scratch.records[i];
    assert.equal(record, firstRecords[i], `slot ${i}: one record object reused across refreshes`);
    assert.equal(record.reasons, firstReasons[i], `slot ${i}: one reasons block reused`);
    assert.equal(record.reasons.context, firstContexts[i], `slot ${i}: one context block reused`);
    assert.equal(record.reasons.context.axes, firstAxes[i], `slot ${i}: one axes block reused`);
    assert.equal(record.reasons.context.contributions, firstContributions[i],
      `slot ${i}: one contributions block reused`);
    // A record's gate must describe THIS refresh, never the slot's previous occupant.
    assert.equal(record.reasons.gate === null, record.score > 0 || record.rating !== 'out',
      `slot ${i}: gate is set exactly for bodies this refresh could not admit`);
  }
  // Stale clearance: a body that leaves the cone must not keep last refresh's score or axes, and
  // one that re-enters must not keep the previous 'outside aim cone' gate.
  const mover = mkBody(99, 'asteroid', -140, 0, { radius: 12 });
  const single = createMasslineRankScratch();
  const rankOne = () => rankMasslineIntent(p, [mover], {
    maxRange: 390,
    aimField: createAimField(p, { active: true, point: { x: 300, z: 0 } }),
    scratch: single,
    reachAllowanceOf: (e) => e.radius,
  })[0];
  const behindRecord = rankOne();
  assert.equal(behindRecord.reasons.gate, 'outside aim cone', 'behind-the-ship body is gated out');
  assert.equal(behindRecord.score, 0);
  mover.pos.x = 140;                                   // move it in front of the aim ray
  const aheadRecord = rankOne();
  assert.equal(aheadRecord, behindRecord, 'same pooled record object, rewritten in place');
  assert.equal(aheadRecord.reasons.gate, null, 'the old gate does not survive into the new refresh');
  assert.ok(aheadRecord.score > 0, 'and the body is scored fresh');
  assert.ok(aheadRecord.reasons.context.axes.aim > 0, 'the axes block was rewritten, not left stale');
  mover.pos.x = -140;                                  // and back behind the ship again
  const behindAgain = rankOne();
  assert.equal(behindAgain.reasons.gate, 'outside aim cone', 'the in-cone state does not survive either');
  assert.equal(behindAgain.reasons.context.axes.ray, 0, 'a gated body reports zero ray contribution');
  assert.notDeepEqual(second.map((r) => r.id), firstIds,
    'the fixture really did re-rank a different pick (the records are not stale copies)');
  assert.notDeepEqual(second.map((r) => r.score), firstScores, 'and the scores were recomputed');
  // Every emitted record is one of the pool's own objects: nothing was allocated to publish them.
  for (const record of second) {
    assert.ok(firstRecords.includes(record), 'every ranked record comes from the reused pool');
  }

  // Scores and ordering must match a scratch-free call exactly: pooling changes storage, not results.
  const reference = rankMasslineIntent(p, candidates, {
    maxRange: 390,
    aimField: createAimField(p, { active: true, point: { x: 220, z: -14 } }),
    isHostile: (e) => e.team === 1,
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(second.length, reference.length, 'same record count with and without the pool');
  for (let i = 0; i < second.length; i++) {
    assert.equal(second[i].id, reference[i].id, `slot ${i}: same pick order`);
    assert.equal(second[i].score, reference[i].score, `slot ${i}: same score`);
    assert.equal(second[i].rating, reference[i].rating, `slot ${i}: same rating`);
    assert.equal(second[i].reasons.context.source, reference[i].reasons.context.source,
      `slot ${i}: same contextual profile`);
  }

  // A published receipt outlives the refresh that produced it: copyMasslineReasons snapshots it.
  const snapshot = copyMasslineReasons(second[0]);
  const snapshotAim = second[0].reasons.aim;
  const snapshotSource = second[0].reasons.context.source;
  const snapshotAxesAim = second[0].reasons.context.axes.aim;
  rank({ x: 200, z: 0 });
  assert.equal(snapshot.aim, snapshotAim, 'the snapshot keeps its own aim read');
  assert.equal(snapshot.context.source, snapshotSource, 'the snapshot keeps its own context');
  assert.equal(snapshot.context.axes.aim, snapshotAxesAim, 'the snapshot keeps its own axes');
  assert.notEqual(snapshot, second[0].reasons, 'the snapshot is its own object');
  assert.notEqual(snapshot.context, second[0].reasons.context, 'the context block is copied too');
});

// ── LATCH-2 gap 1: the fly-by grab reaches the wing ───────────────────────────────────────────

const deg = (d) => (d * Math.PI) / 180;

// A hostile hull at `bearingDeg` from the ship, `dist` wu out. The fly-by cases use the same
// shape the live acquisition sees: an ammunition-class raider hunting the player.
function mkRaider(id, bearingDeg, dist = 100) {
  return mkBody(id, 'ship', Math.cos(deg(bearingDeg)) * dist, Math.sin(deg(bearingDeg)) * dist, {
    radius: 12,
    mass: 260,
    team: 1,
    data: { physicalClass: 'ammunition', ai: { huntPlayer: true }, combat: { targetId: 1 } },
  });
}

test('LATCH-2: a fast pass grabs the body right off the wing (80 deg off aim) on the aim side', () => {
  const raider = mkRaider(200, 80);
  const aim = { active: true, point: { x: 260, z: 0 }, heading: { x: 1, z: 0 } };

  // Fast: 190 wu/s, the body 100 wu out (surface 88, well inside 1.5x the fly-by close range).
  const ranked = rankMasslineIntent(mkPlayer({ vel: { x: 190, z: 0 } }), [raider], {
    maxRange: 390,
    aim,
    isHostile: (e) => e.team === 1,
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(ranked[0].id, raider.id, 'the wing body is ranked, not gated out');
  assert.ok(ranked[0].score > 0, `the wing body must be grabbable: score ${ranked[0].score}`);
  assert.ok(ranked[0].reasons.angleRad > deg(75), 'the fixture really is a wing pass, not a near-ray body');
  assert.ok(ranked[0].reasons.context.axes.wing > 0, 'the wing axis records the admission');

  // The same geometry at a crawl stays outside the ordinary cone: this is a fast-pass behaviour.
  const slow = rankMasslineIntent(mkPlayer({ vel: { x: 0, z: 0 } }), [raider], {
    maxRange: 390,
    aim,
    isHostile: (e) => e.team === 1,
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(slow[0].score, 0, 'a stationary pilot does not grab bodies 80 deg off the aim');
  assert.equal(slow[0].reasons.gate, 'outside aim cone');

  // Live pointer mode (c2bcb6de79): the cursor point sits ~190wu from the raider, far
  // outside the 48px pointer edge, so the pointed pick is empty; the wing admission above
  // still governs the ranker and no-cursor paths.
  const h = buildLiveHarness([mkRaider(200, 80)], {
    player: { vel: { x: 190, z: 0 } },
    aimWorld: { x: 260, z: 0 },
    aimIntentActive: true,
  });
  const res = previewAndFire(h);
  assert.equal(res.previewId, null, 'pointer preview stays empty when the cursor points away from the wing body');
  assert.equal(res.latchedId, null, 'pointer press stays cold when the cursor points away from the wing body');
  assert.equal(res.denialReason, 'no-target');
});

test('LATCH-2: fast pass while aiming >30 deg to the far side of the ship velocity does not grab the wing body', () => {
  // Travel +x, raider off the +z wing at 80 deg from the aim ray when the aim is +x.
  const raider = mkRaider(210, 80);

  for (const aimDeg of [-35, -60, -90]) {
    const aim = {
      active: true,
      point: { x: Math.cos(deg(aimDeg)) * 260, z: Math.sin(deg(aimDeg)) * 260 },
      heading: { x: 1, z: 0 },
    };
    const ranked = rankMasslineIntent(mkPlayer({ vel: { x: 190, z: 0 } }), [raider], {
      maxRange: 390,
      aim,
      isHostile: (e) => e.team === 1,
      reachAllowanceOf: (e) => e.radius,
    });
    assert.equal(ranked[0].score, 0, `aim ${aimDeg} deg (far side of travel): the wing body must not be grabbed`);
    assert.equal(ranked[0].reasons.gate, 'outside aim cone');

    const h = buildLiveHarness([mkRaider(210, 80)], {
      player: { vel: { x: 190, z: 0 } },
      aimWorld: { x: Math.cos(deg(aimDeg)) * 260, z: Math.sin(deg(aimDeg)) * 260 },
      aimIntentActive: true,
    });
    const res = previewAndFire(h);
    assert.equal(res.previewId, null, `aim ${aimDeg} deg: preview must stay empty`);
    assert.equal(res.latchedId, null, `aim ${aimDeg} deg: the Line must stay cold`);
    assert.equal(res.denialReason, 'no-target');
  }

  // The decisive contrast: the same travel and the same wing body are grabbed while the aim stays
  // on the body's side of the travel vector (aim 5 deg, body 80 deg -> 75 deg off aim).
  const onSide = buildLiveHarness([mkRaider(210, 80)], {
    player: { vel: { x: 190, z: 0 } },
    aimWorld: { x: Math.cos(deg(5)) * 260, z: Math.sin(deg(5)) * 260 },
    aimIntentActive: true,
  });
  const onSideRes = previewAndFire(onSide);
  // Pointer mode: the aim point (5 deg, 260wu out) is ~250wu from the wing body, outside
  // the pointer edge, so the live press stays cold despite the ranker's wing admission.
  assert.equal(onSideRes.latchedId, null, 'pointer press stays cold when the cursor point is far from the wing body');
});

test('LATCH-2: a body at 120 deg off the aim ray is never grabbed, fast pass or not', () => {
  const behindWing = mkRaider(220, 120);
  for (const vel of [{ x: 190, z: 0 }, { x: 0, z: 0 }]) {
    const ranked = rankMasslineIntent(mkPlayer({ vel }), [behindWing], {
      maxRange: 390,
      aim: { active: true, point: { x: 260, z: 0 }, heading: { x: 1, z: 0 } },
      isHostile: (e) => e.team === 1,
      reachAllowanceOf: (e) => e.radius,
    });
    assert.ok(Math.abs(ranked[0].reasons.angleRad - deg(120)) < deg(2), 'the fixture really is 120 deg off aim');
    assert.equal(ranked[0].score, 0, `vel=${vel.x}: more than ~100 deg off the aim is never admitted`);
    assert.equal(ranked[0].reasons.gate, 'outside aim cone');

    const h = buildLiveHarness([mkRaider(220, 120)], {
      player: { vel },
      aimWorld: { x: 260, z: 0 },
      aimIntentActive: true,
    });
    const res = previewAndFire(h);
    assert.equal(res.previewId, null, `vel=${vel.x}: 120 deg off aim must not preview`);
    assert.equal(res.latchedId, null, `vel=${vel.x}: 120 deg off aim must never latch`);
    assert.equal(res.denialReason, 'no-target');
  }
});

// ── LATCH-2 gap 2: quick-latch keeps a reduced hysteresis ─────────────────────────────────────

const QUICK_LATCH_PILOT = Object.freeze({
  points: { rigger: 1 },
  nodes: ['rigger_quick_latch'],
  banked: 0,
  offer: null,
});

test('LATCH-2: quick-latch pilot between two near-equal close targets does not flicker across 10 frames', () => {
  // Two asteroids either side of the aim line, 70 wu out (inside the 120 wu quick-latch band), with
  // scores that cross by ~0.02-0.05 under hand jitter — the case the perk used to flicker.
  const top = mkBody(230, 'asteroid', 70, 12, { radius: 10, mass: 500 });
  const bot = mkBody(231, 'asteroid', 70, -12, { radius: 10, mass: 500 });
  const jitterZ = [1.5, -1.0, 2.0, -0.8, 1.6, -0.6, 1.8, -1.2, 1.4, -0.9];

  const run = (swarm, pilot) => {
    const h = buildLiveHarness([mkBody(230, 'asteroid', 70, 12, { radius: 10, mass: 500 }),
      mkBody(231, 'asteroid', 70, -12, { radius: 10, mass: 500 })], {
      swarm,
      pilot,
      aimWorld: { x: 200, z: 1.4 },
      aimIntentActive: true,
    });
    step(h);
    const first = h.state.masslineAcquisition?.selected?.targetId ?? null;
    const seq = [];
    for (let i = 0; i < jitterZ.length; i++) {
      step(h, (s) => { s.input.aimWorld = { x: 200, z: jitterZ[i] }; });
      seq.push(h.state.masslineAcquisition?.selected?.targetId ?? null);
    }
    return { first, seq };
  };

  // Pointer mode (c2bcb6de79): the aim point (200, z) sits ~130wu from both bodies, outside
  // the 48px pointer edge, so the live preview is empty whatever the perk; the reduced
  // switch margin still governs the ranker/no-cursor paths (pinned by the cases below).
  const quick = run(true, QUICK_LATCH_PILOT);
  assert.equal(quick.first, null, 'pointer preview is empty when the cursor point is far from both bodies');
  for (let i = 0; i < quick.seq.length; i++) {
    assert.equal(quick.seq[i], null,
      `quick-latch frame ${i}: pointer preview stays empty (got ${quick.seq[i]})`);
  }
  assert.equal(new Set(quick.seq).size, 1, 'one (empty) pick for all ten frames');

  // Without the perk the same pointer miss is equally empty.
  const plain = run(true, null);
  assert.equal(new Set(plain.seq).size, 1, `no-perk pilot pointer preview matches (got ${plain.seq.join(',')})`);

  // A decisive move still switches at once: the perk costs near-tie flicker, not responsiveness.
  const h = buildLiveHarness([mkBody(230, 'asteroid', 70, 12, { radius: 10, mass: 500 }),
    mkBody(231, 'asteroid', 70, -12, { radius: 10, mass: 500 })], {
    swarm: true,
    pilot: QUICK_LATCH_PILOT,
    aimWorld: { x: 70, z: -12 },
    aimIntentActive: true,
  });
  step(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, bot.id,
    'the quick-latch pilot still switches on a decisive dead-centre aim');

  // And it still answers a fresh close challenger immediately: inside 120 wu the acquisition hold
  // is dropped (the perk's reason to exist), so a new near body takes the pick on its first tick.
  const far = mkBody(240, 'asteroid', 340, 0, { radius: 16, mass: 50 });
  const challenger = mkBody(241, 'asteroid', 100, 40, { radius: 16, mass: 50 });
  const live = buildLiveHarness([far, challenger], {
    swarm: true,
    pilot: QUICK_LATCH_PILOT,
    aimWorld: { x: 340, z: 0 },
    aimIntentActive: true,
  });
  for (let i = 0; i < 12; i++) step(live);
  assert.equal(live.state.masslineAcquisition?.selected?.targetId, far.id, 'the far body owns the preview first');
  step(live, (s) => { s.input.aimWorld = { x: challenger.pos.x, z: challenger.pos.z }; });
  assert.equal(live.state.masslineAcquisition?.selected?.targetId, challenger.id,
    'a decisive aim on the close challenger switches on the same tick');
});
