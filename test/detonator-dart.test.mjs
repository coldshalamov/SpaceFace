// detonator_dart — the kamikaze hull: fast, fragile, low-mass, and its ONLY weapon is the blast
// impulseCharges owns. These tests pin the physical contract: spawn spec, doctrine phases,
// fail-closed fire authority, the exactly-once blast, and its seat in the authored wave-2 route.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CombatDoctrineId,
  CombatDoctrineRuntime,
  DOCTRINE_TELEGRAPH_TICKS,
  normalizeCombatDoctrineId,
} from '../src/ai/combatDoctrine.js';
import { ContactKind, ManeuverKind, ObjectiveKind } from '../src/ai/contracts.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { ActivityKind, RulesOfEngagement } from '../src/ai/doctrine.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import {
  SURVIVAL_ENDLESS_OVERLAYS,
  SURVIVAL_WAVES,
  THROW_CLASS_MAX_MASS,
  catalogQuestionIssues,
  validateWaveRecipe,
} from '../src/data/survivalWaves.js';
import {
  SWARM_ROSTER,
  pickSwarmArchetype,
  swarmCatalogIssues,
  swarmEligibleEnemyIds,
} from '../src/data/swarmMode.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { lightCookoffEligible } from '../src/combat/lightCookoff.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { resolveBossSurfaceContact } from '../src/combat/bossSurface.js';
import { specialistPlanByEnemyId } from '../src/ai/specialistPlans.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { save } from '../src/save/saveSystem.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import {
  doctrinePhaseStage,
  grammarForDoctrine,
  isLiveDoctrineId,
} from '../src/presentation/combatChoreography.js';
import { leftoverTelegraphKind } from '../src/ui/threatHalo.js';

const DART_DEF = ENEMY_TYPES.find((e) => e.id === 'detonator_dart');

// ── enemy definition + spawn spec ──────────────────────────────────────────────

test('detonator_dart is fast, fragile, weaponless and inside the throw class', () => {
  assert.ok(DART_DEF, 'detonator_dart must exist on the roster');
  assert.ok(DART_DEF.mass <= THROW_CLASS_MAX_MASS,
    `a dart the player cannot shove or sling is not the physical problem (mass ${DART_DEF.mass})`);
  assert.ok(DART_DEF.maxSpeed >= 150, 'the dart must visibly be the fastest thing in the room');
  assert.ok(DART_DEF.hull <= 60, 'fragile hull: the fight is where it dies, not whether');
  assert.deepEqual(DART_DEF.weapons, [], 'a kamikaze mounts no guns');
  assert.equal(DART_DEF.combatDoctrineId, 'detonator_run');
  assert.equal(DART_DEF.telegraph.cue, 'detonator_fuse');
  assert.ok(Number.isFinite(DART_DEF.detonator.blastRadius)
    && Number.isFinite(DART_DEF.detonator.damage)
    && Number.isFinite(DART_DEF.detonator.impulse)
    && Number.isFinite(DART_DEF.detonator.triggerRange),
    'the fuse needs authored blast numbers, not a defaults guess');
  assert.ok(DART_DEF.detonator.triggerRange < DART_DEF.detonator.blastRadius,
    'the fuse must fire before the blast edge — it pops next to a hull, not on top of one');
});

test('makeEnemySpawnSpec carries the fuse and the doctrine through data', () => {
  const spec = makeEnemySpawnSpec('detonator_dart', 1, { x: 0, z: 0 }, { startedTick: 0 });
  assert.deepEqual(spec.data.detonator, DART_DEF.detonator);
  assert.equal(spec.data.ai.combatDoctrineId, 'detonator_run');
  assert.equal(spec.data.ai.approachTelegraph, 'detonator_fuse');
  assert.equal(spec.data.silhouette, 'detonator_dart');
  assert.equal(spec.mass, DART_DEF.mass);
  assert.equal(spec.data.weapons.length, 0, 'no mount resolves onto a kamikaze hull');
});

test('an unknown enemy id fails loudly and still returns a safe fallback', () => {
  const warnings = [];
  const prior = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const spec = makeEnemySpawnSpec('not_a_real_enemy', 1, { x: 0, z: 0 });
    assert.ok(spec, 'the fallback keeps the spawn slot filled rather than returning null');
    assert.equal(spec.data.lootTableId, ENEMY_TYPES[0].id, 'fallback is the canonical first type');
    assert.equal(spec.data.spawnFallbackFor, 'not_a_real_enemy',
      'the spec must carry the authored id so callers can distinguish fallback from intent');
  } finally {
    console.warn = prior;
  }
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('not_a_real_enemy'), 'the diagnostic names the bad id');
});

// ── doctrine runtime ──────────────────────────────────────────────────────────

function dartPerception(targetX, selfX = 0, selfOverrides = {}) {
  return {
    self: {
      id: 2,
      team: 1,
      pos: { x: selfX, z: 0 },
      vel: { x: selfOverrides.vx ?? 0, z: selfOverrides.vz ?? 0 },
      rot: selfOverrides.rot ?? 0,
      hullFraction: selfOverrides.hullFraction ?? 1,
      heatFraction: 0,
      combatDoctrineId: CombatDoctrineId.DETONATOR_RUN,
      activity: {
        kind: ActivityKind.ATTACK_RUN,
        reason: 'detonator_test',
        anchor: { x: 0, z: 0 },
        leashRadius: 2600,
        preferredRange: 60,
        startedTick: 0,
      },
      roe: RulesOfEngagement.WEAPONS_FREE,
    },
    contacts: [{
      id: 1,
      kind: ContactKind.SHIP,
      alive: true, valid: true, visible: true,
      hostile: true, confidence: 1, threat: 1,
      pos: { x: targetX, z: 0 },
      vel: { x: 0, z: 0 },
      mobilityBand: 'medium', operationalMassBand: 'medium',
      cargoBand: 'empty', tetherabilityBand: 'good',
      tags: [],
    }],
    events: [],
  };
}

function dartDirective() {
  return Object.freeze({
    tick: 0, squadId: 'fixture', memberId: 2, role: 'striker', tactic: 'standoff_focus',
    focusTargetId: 1,
    objective: Object.freeze({ kind: ObjectiveKind.FOCUS, targetId: 1, reason: 'fixture' }),
    formation: Object.freeze({
      kind: 'wedge', slot: Object.freeze({ x: 0, z: 0 }), velocity: Object.freeze({ x: 0, z: 0 }),
      bound: 170, breakFormation: false, breakReason: null,
    }),
  });
}

test('detonator_run telegraphs a fuse, then commits to one straight run', () => {
  const runtime = new CombatDoctrineRuntime({ seed: 11 });
  const directive = dartDirective();

  // Approach from beyond fuse range: ingress, no telegraph.
  let r = runtime.update({ tick: 0, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(800), directive });
  assert.equal(r.phase, 'ingress');
  assert.equal(r.telegraph, null);
  assert.equal(r.maneuverKind, ManeuverKind.INTERCEPT);

  // Inside fuse range: the wind-up lights and stays a full 30 ticks while the dart closes.
  r = runtime.update({ tick: 2, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(220), directive });
  assert.equal(r.phase, 'fuse_cue');
  assert.equal(r.telegraph.kind, 'detonator_fuse');
  assert.ok(r.telegraph.durationTicks >= DOCTRINE_TELEGRAPH_TICKS);
  assert.equal(r.telegraphStarted, true);
  assert.equal(r.faceTarget, true);
  assert.equal(r.allowedActionId, null, 'the fuse is not a weapon');

  // Still lit mid-cue — no early commit.
  r = runtime.update({ tick: 20, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(150), directive });
  assert.equal(r.phase, 'fuse_cue');

  // After the cue: committed terminal approach — nose on target, still no action id.
  // CW-TELLS: the fuse beat is the doctrine's tell clock (now the 0.6 s floor), so the commit
  // boundary is the cue tick plus the floor.
  r = runtime.update({ tick: 2 + DOCTRINE_TELEGRAPH_TICKS, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(90), directive });
  assert.equal(r.phase, 'commit');
  assert.equal(r.allowedActionId, null);
  assert.equal(r.maneuverKind, ManeuverKind.INTERCEPT);
  assert.equal(r.faceTarget, true);
});

test('a missed run egresses, reforms, and re-announces the next pass', () => {
  const runtime = new CombatDoctrineRuntime({ seed: 11 });
  const directive = dartDirective();
  // Commit, then fly PAST the target: heading +x with the target now astern (x decreasing).
  runtime.update({ tick: 0, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(800), directive });
  runtime.update({ tick: 2, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(220), directive });
  runtime.update({ tick: 2 + DOCTRINE_TELEGRAPH_TICKS, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN, perception: dartPerception(90), directive });
  // Overshot: target behind the dart's heading and distance growing again after a close pass.
  // Commit began at the fuse tick + the tell floor (2 + DOCTRINE_TELEGRAPH_TICKS); at tick 44 the
  // run has passed but the 20-tick commit minimum still holds it on target — the dart commits
  // to its own miss.
  let r = runtime.update({
    tick: 44, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN,
    perception: dartPerception(-160, 0, { vx: 150, vz: 0 }),
    directive,
  });
  assert.equal(r.phase, 'commit', 'commit survives a fresh overshoot until the minimum is lived');
  r = runtime.update({
    tick: 120, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN,
    perception: dartPerception(-160, 0, { vx: 150, vz: 0 }),
    directive,
  });
  assert.equal(r.phase, 'breakaway');
  assert.equal(r.outcome, 'detonator_missed');
  r = runtime.update({
    tick: 400, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN,
    perception: dartPerception(-160, 0, { vx: 150, vz: 0 }),
    directive,
  });
  assert.equal(r.phase, 'reform');
  r = runtime.update({
    tick: 452, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN,
    perception: dartPerception(-160, 0, { vx: 0, vz: 0 }),
    directive,
  });
  assert.equal(r.phase, 'ingress');
  assert.equal(r.cycle, 1);
  // The re-run lights the fuse again — every approach re-announces itself.
  r = runtime.update({
    tick: 460, entityId: 2, doctrineId: CombatDoctrineId.DETONATOR_RUN,
    perception: dartPerception(-160, 0),
    directive,
  });
  assert.equal(r.phase, 'fuse_cue');
  assert.equal(r.telegraph.kind, 'detonator_fuse');
});

test('a committed detonator run holds its straight final line through corridor traffic', () => {
  // The authored contract is one straight final approach: a pass-around point re-aims the run
  // ~1.85x clearance off a bystander hull and the dart sweeps wide of its own 56 WU fuse ring —
  // measured on the Ceres ambush, where a convoy body in the run corridor bent the lit commit
  // ~65 degrees and the dart missed at 167 WU. The exemption is scoped to the committed window:
  // ingress/breakaway legs still give traffic the shoulder like any other flight plan.
  const planner = new ManeuverPlanner({ seed: 7, config: { inputSlewPerTick: 1,
    emergencyInputSlewPerTick: 1, torqueSlewPerTick: 1, emergencyTorqueSlewPerTick: 1 } });
  const target = { id: 1, kind: 'ship', alive: true, pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, tags: [], confidence: 1 };
  const blocker = { id: 5, kind: 'ship', alive: true, pos: { x: 90, z: 8 }, vel: { x: 0, z: 0 },
    radius: 10, tags: [], confidence: 1 };
  const self = { id: 0, team: 1, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0,
    radius: 12, energyFraction: 1, heatFraction: 0 };
  const base = { kind: ManeuverKind.INTERCEPT, targetId: 1, lateralSign: 0,
    formationBound: 170, breakFormation: true, reason: 'combat_doctrine:detonator_run:commit' };
  const directive = { squadId: 'run', formation: { slot: { x: 600, z: 0 }, bound: 170,
    breakFormation: true } };
  const plan = (entityId, maneuver) => planner.plan({
    entityId, tick: 1,
    perception: { tick: 1, self: { ...self, id: entityId }, contacts: [target, blocker] },
    behavior: { maneuver }, directive,
  });

  const ordinary = plan(2, { ...base });
  assert.ok(Math.abs(ordinary.targetHeading) > 0.1,
    `an ordinary intercept still bends around the corridor ship, got ${ordinary.targetHeading}`);

  const lit = plan(3, { ...base, contactRun: true, committedRun: true });
  assert.ok(Math.abs(lit.targetHeading) < 0.1,
    `the lit final approach must hold the straight line, got ${lit.targetHeading}`);

  const egress = plan(4, { ...base, contactRun: true, committedRun: false });
  assert.ok(Math.abs(egress.targetHeading) > 0.1,
    `outside the committed window the dart still dodges traffic, got ${egress.targetHeading}`);
});

test('detonator_run normalizes and presents like a first-class doctrine', () => {
  assert.equal(normalizeCombatDoctrineId('detonator_run'), 'detonator_run');
  assert.equal(isLiveDoctrineId('detonator_run'), true);
  const grammar = grammarForDoctrine('detonator_run');
  assert.equal(grammar.telegraphKind, 'detonator_fuse');
  assert.ok(grammar.telegraphTicks >= 30);
  assert.equal(doctrinePhaseStage('detonator_run', 'breakaway'), 'break');
  assert.equal(doctrinePhaseStage('detonator_run', 'reform'), 'withdraw');
  assert.equal(leftoverTelegraphKind({ kind: 'detonator_fuse' }), 'detonator_fuse');
  assert.equal(leftoverTelegraphKind({ doctrineId: 'detonator_run' }), 'detonator_fuse');
});

// ── the blast itself ──────────────────────────────────────────────────────────

function dart(id, x, z, extras = {}) {
  return {
    id, type: 'ship', alive: true, team: 1,
    mass: 20, radius: 10,
    pos: { x, z }, vel: { x: 0, z: 0 },
    hull: 34, hullMax: 34, armorHp: 4, shield: 0,
    data: { runCohort: 'survival', detonator: { ...DART_DEF.detonator } },
    ...extras,
  };
}

function blastHarness({ dartAlive = true, dartX = 40, wingman = null, sampleSolidContacts } = {}) {
  const player = {
    id: 1, occupantGeneration: 1, type: 'ship', alive: true, team: 0,
    mass: 40, radius: 12,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, shield: 0, armorHp: 0,
    data: {},
  };
  const d = dart(7, dartX, 0, { alive: dartAlive, occupantGeneration: 7 });
  const entityList = [player, d];
  if (wingman) entityList.push(wingman);
  const events = [];
  const handlers = new Map();
  const bus = {
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
  };
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: 1,
    entityList,
    entities: new Map(entityList.map((e) => [e.id, e])),
    input: { actions: {} },
    player: { cargo: { items: {}, capVolume: 0, usedVolume: 0, usedMass: 0 } },
  };
  const impulses = [];
  const damage = [];
  const system = Object.create(impulseCharges);
  const context = {
    state, bus,
    helpers: {
      combatPhysics: {
        applyImpulse(req) { impulses.push(req); return true; },
        createAttachment() { return 'fixture-line'; },
        cutAttachment() { return true; },
        sampleSolidContacts,
      },
      routeCombatDamage(req) {
        damage.push(req);
        const target = state.entities.get(req.targetId);
        const channels = req.packet && req.packet.channels;
        const amount = channels
          ? Object.values(channels).reduce((sum, v) => sum + (Number(v) || 0), 0)
          : (req.packet && Number.isFinite(req.packet.damage) ? req.packet.damage : 0);
        if (target && amount > 0) {
          const preHull = target.hull || 0;
          const preShield = target.shield || 0;
          target.shield = Math.max(0, preShield - amount);
          const rest = Math.max(0, amount - preShield);
          target.hull = preHull - rest;
          // The production router publishes combat:damage for every routed hit
          // (src/combat/damage.js) — doctrine cycles complete on this receipt.
          bus.emit('combat:damage', {
            targetId: req.targetId,
            attackerId: req.attackerId,
            amount,
            applied: rest,
            hullDamage: rest,
            shieldDamage: Math.min(preShield, amount),
            dominantLayer: rest > 0 ? 'hull' : 'shield',
            before: { hull: preHull, shield: preShield },
            after: { hull: target.hull, shield: target.shield },
          });
          if (target.hull <= 0 && target.alive !== false) {
            target.alive = false;
            bus.emit('entity:killed', { id: target.id, killerId: req.attackerId });
          }
        }
        return { ok: true };
      },
    },
    registry: { get() { return null; } },
  };
  system.init(context);
  return { events, impulses, damage, player, dart: d, state, bus, system, helpers: context.helpers };
}

function catchDart(h) {
  ensureCombatState(h.state);
  const lines = createAttachmentService({ ...h, catalog: createCombatCatalog() });
  const result = lines.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: h.dart.id });
  assert.equal(result.ok, true, result.reason);
  return () => assert.equal(lines.cut(result.attachment.id, h.player.id, 'tether_cut').ok, true);
}

function stepDart(h, tick) {
  h.state.tick = tick;
  h.state.simTime = tick / 60;
  h.system.update(1 / 60, h.state);
}

test('a throw into the formation blasts the new contact once and credits the pilot', () => {
  const wingman = dart(8, 500, 8, { data: {}, occupantGeneration: 8, hull: 200 });
  const h = blastHarness({ wingman });
  const release = catchDart(h);
  stepDart(h, 100);
  release();
  h.dart.pos.x = 500;
  const impact = { backend: 'rapier-dynamic', aId: 8, aGeneration: 8, bId: 7, bGeneration: 7,
    tick: 115, dp: 5, pos: { x: 498, z: 6 } };
  h.bus.emit('physics:impact', impact);
  stepDart(h, 115);
  h.bus.emit('physics:impact', { ...impact, tick: 116 });
  stepDart(h, 116);
  const hits = h.events.filter(e => e.name === 'detonator:detonated');
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].payload.pos, impact.pos);
  assert.ok(h.damage.some(d => d.targetId === wingman.id && d.attackerId === h.player.id));
  assert.ok(wingman.hull < 200);
  assert.ok(h.impulses.some(r => r.entityId === wingman.id));
  assert.equal(h.player.hull, 200);
});

test('the Coupler hands off a caught Dart and captures the second Dart on the same line', () => {
  const b = dart(8, 100, 0, { occupantGeneration: 8 });
  const h = blastHarness({ wingman: b });
  ensureCombatState(h.state);
  const lines = createAttachmentService({ ...h, catalog: createCombatCatalog() });
  const id = lines.create({ defId: 'tether_standard', ownerId: 1, targetId: 7 }).attachment.id;
  const link = lines.rebind(id, 1, { defId: 'attachment_snarl', ownerId: 7, targetId: 8,
    controllerId: 1, controlMode: 'coupler', sourceWorld: h.dart.pos, targetWorld: b.pos });
  assert.equal(link.ok, true, link.reason);
  const cues = () => h.events.filter(e => e.name === 'detonator:lineFuse').map(e => e.payload.armAtTick);
  assert.deepEqual(cues(), [null, null]);
  h.bus.emit('save:loaded', {});
  stepDart(h, 41);
  assert.ok(h.system.isLineDart(h.dart) && h.system.isLineDart(b));
  assert.ok(lines.cut(id, 1, 'tether_cut').ok);
  assert.deepEqual(cues().slice(-2), [56, 56]);
  assert.deepEqual(b.data.detonatorLineRelease, { armAtTick: 56, playerReleased: true });
  assert.deepEqual(h.dart.data.detonatorLineRelease, b.data.detonatorLineRelease);
});

test('a caught Dart ignores proximity and contacts, then uses the first physical touch after 15 ticks', () => {
  let samples = 0;
  const h = blastHarness({ dartX: 30, sampleSolidContacts(id, { out }) {
    samples++;
    assert.equal(id, h.dart.id);
    // No force event is delivered for this low-force physical touch. A row from a previous
    // tick or a previous life must never be mistaken for the post-release contact.
    out.push({ tick: 114, sourceLife: 7, sourcePoint: { x: 99, z: 99 } });
    out.push({ tick: 116, sourceLife: 6, sourcePoint: { x: 99, z: 99 } });
    if (h.state.tick === 116) out.push({ tick: 116, sourceLife: 7, sourcePoint: { x: 29, z: 1 } });
    return out;
  } });
  const release = catchDart(h);
  const impact = {
    backend: 'rapier-dynamic', aId: 1, aGeneration: 1, bId: 7, bGeneration: 7,
    tick: 83, dp: 1, pos: { x: 29, z: 1 },
  };
  h.bus.emit('physics:impact', impact);
  stepDart(h, 83);
  stepDart(h, 100);
  assert.equal(h.dart.alive, true, 'hostile inside the proximity ring cannot fire a held fuse');
  release();
  h.bus.emit('physics:impact', { ...impact, tick: 114 });
  stepDart(h, 114);
  assert.equal(samples, 0, 'a grace-period contact does not queue a blast');
  stepDart(h, 115);
  assert.equal(samples, 1, 'the first armed tick is release + 15');
  assert.equal(h.dart.alive, true, 'proximity and stale contact facts cannot fire the contact fuse');
  stepDart(h, 116);
  stepDart(h, 117);
  const receipts = h.events.filter((e) => e.name === 'detonator:detonated');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].payload.trigger, 'line_contact');
  assert.equal(receipts[0].payload.killerId, h.player.id);
  assert.deepEqual(receipts[0].payload.pos, { x: 29, z: 1 });
  assert.equal(h.dart.alive, false);
});

test('first armed impact survives same-tick collision death and retains the first contact', () => {
  const h = blastHarness();
  const release = catchDart(h);
  release();
  h.state.tick = 15;
  const impact = {
    backend: 'rapier-dynamic', aId: 7, aGeneration: 7, bId: 55, bGeneration: 55,
    tick: 15, dp: 2, pos: { x: 42, z: 1 },
  };
  h.bus.emit('physics:impact', { ...impact, aGeneration: 6, pos: { x: 99, z: 99 } });
  h.bus.emit('physics:impact', impact);
  impact.pos.x = 90;
  h.bus.emit('physics:impact', impact);
  h.dart.alive = false;
  h.bus.emit('entity:killed', { id: h.dart.id, killerId: 55 });
  stepDart(h, 15);
  const receipts = h.events.filter((e) => e.name === 'detonator:detonated');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].payload.trigger, 'line_contact');
  assert.deepEqual(receipts[0].payload.pos, { x: 42, z: 1 });
});

test('an armed Dart bursts using the real solved contact manifold alone', async () => {
  const native = await createSg02DynamicBodyOwner({ fixedDt: 1 / 60, quantum: 1e-5, mode: 'rapier-dynamic' });
  try {
    const h = blastHarness({ dartX: 800, sampleSolidContacts: native.sampleSolidContacts.bind(native) });
    const ground = {
      id: 55, occupantGeneration: 55, type: 'debris', alive: true, collides: true,
      pos: { x: 835, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 10, mass: 1000,
      physicsBody: { schemaVersion: 1, radius: 10, mass: 1000, shape: 'ball', dynamic: false, revision: 0 },
    };
    Object.assign(h.dart, { collides: true, maxSpeed: 400, rot: 0, vel: { x: 40, z: 0 } });
    h.dart.physicsBody = { schemaVersion: 1, radius: 10, mass: 20, dynamic: true, ccd: true, revision: 0 };
    const release = catchDart(h);
    release();
    native.syncFromEntities([h.dart, ground]);
    let contactTick = null;
    for (let tick = 1; tick <= 60; tick++) {
      native.step(1 / 60, tick);
      const contacts = native.sampleSolidContacts(h.dart.id, { targetId: ground.id });
      if (contacts.length && contactTick == null) contactTick = tick;
      stepDart(h, tick);
      if (!h.dart.alive) break;
    }
    assert.ok(contactTick >= 15, 'the fixture enters the surface after arming');
    assert.equal(h.state.tick, contactTick);
    assert.equal(h.events.find((e) => e.name === 'detonator:detonated')?.payload.trigger, 'line_contact');
  } finally {
    native.dispose();
  }
});

test('destroying a held or rearming Dart is inert and cannot change the fuse on a recycled id', () => {
  for (const releaseFirst of [false, true]) {
    const h = blastHarness();
    const release = catchDart(h);
    if (releaseFirst) release();
    h.dart.alive = false;
    h.bus.emit('entity:killed', { id: h.dart.id, killerId: h.player.id });
    stepDart(h, 7);
    assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 0);
    const next = dart(h.dart.id, 35, 0, { occupantGeneration: 8 });
    h.state.entityList[1] = next;
    h.state.entities.set(next.id, next);
    stepDart(h, 8);
    const receipts = h.events.filter((e) => e.name === 'detonator:detonated');
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].payload.trigger, 'proximity');
  }
});

test('Adventure continues a saved Dart with the same arming tick and player credit on its new life', () => {
  for (const savedTick of [105, 117]) {
    const prior = blastHarness({ dartX: 30 });
    prior.dart.flags = { persistent: true };
    const release = catchDart(prior);
    stepDart(prior, 100);
    release();
    stepDart(prior, savedTick);
    const snapshot = JSON.parse(JSON.stringify(save._serializeEntities.call({ state: prior.state })));

    // The old numeric id is occupied on load. The fuse belongs to the restored hull's data.
    const h = blastHarness({ dartX: 900 });
    h.state.nextOccupantGeneration = 71;
    const remap = new Map();
    const restore = { state: h.state, helpers: { spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = 8;
      stampOccupantGeneration(h.state, entity);
      h.state.entities.set(entity.id, entity);
      h.state.entityList.push(entity);
      return entity;
    } } };
    save._restoreSimClock.call(restore, { entities: snapshot });
    save._spawnPersistentEntities.call(restore, snapshot.persistent, remap);
    const restored = h.state.entities.get(remap.get(String(prior.dart.id)));
    h.bus.emit('save:loaded', {});
    assert.equal(h.state.tick, savedTick);
    assert.notEqual(restored.occupantGeneration, prior.dart.occupantGeneration);

    const armedTick = Math.max(savedTick + 1, 115);
    const contact = {
      backend: 'rapier-dynamic', aId: restored.id, aGeneration: restored.occupantGeneration,
      bId: h.player.id, bGeneration: h.player.occupantGeneration, dp: 1, pos: { x: 27, z: 2 },
    };
    if (savedTick < 115) h.bus.emit('physics:impact', { ...contact, tick: 114 });
    stepDart(h, armedTick - 1);
    assert.equal(restored.alive, true, 'restore preserves grace and disables proximity');
    h.bus.emit('physics:impact', { ...contact, tick: armedTick });
    stepDart(h, armedTick);
    const receipt = h.events.find((e) => e.name === 'detonator:detonated');
    assert.equal(receipt?.payload.entityId, restored.id);
    assert.equal(receipt.payload.trigger, 'line_contact');
    assert.equal(receipt.payload.killerId, h.player.id);
    assert.equal(receipt.payload.tick, armedTick);
    assert.equal(h.dart.alive, true);
  }
});

test('proximity: a dart that reaches a hostile pops itself through the shared blast', () => {
  const h = blastHarness({ dartX: 30 });
  h.system.update(1 / 60, h.state);
  const receipt = h.events.find((e) => e.name === 'detonator:detonated');
  assert.ok(receipt, 'the pop is a named receipt, not invisible physics');
  assert.equal(receipt.payload.trigger, 'proximity');
  assert.equal(receipt.payload.entityId, 7);
  assert.ok(h.events.some((e) => e.name === 'charge:detonated' && e.payload.trigger === 'detonator_dart'),
    'shared blast receipt for VFX/audio/credit consumers');
  assert.ok(h.impulses.some((r) => r.entityId === 1), 'the blast physically shoves the player hull');
  const selfHit = h.damage.find((r) => r.targetId === 7);
  assert.ok(selfHit, 'the fuse kills the dart through the damage router');
  assert.equal(selfHit.attackerId, 7, 'a self-popped dart owns its own death');
  assert.equal(h.dart.alive, false);
});

test('death: a player kill pops the dart where it died and keeps player credit', () => {
  const wing = { id: 8, type: 'ship', alive: true, team: 1, mass: 60, radius: 12,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, shield: 0, armorHp: 0, data: {} };
  const h = blastHarness({ dartAlive: false, dartX: 40, wingman: wing });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.system.update(1 / 60, h.state);
  const receipt = h.events.find((e) => e.name === 'detonator:detonated');
  assert.ok(receipt);
  assert.equal(receipt.payload.trigger, 'death');
  assert.equal(receipt.payload.killerId, 1, 'a dart the player killed pops with player credit');
  const wingHit = h.damage.find((r) => r.targetId === 8);
  assert.ok(wingHit, 'the wingman in the blast eats real damage');
  assert.equal(wingHit.attackerId, 1, 'kill-chain credit survives the hop');
  assert.ok(h.impulses.some((r) => r.entityId === 8), 'the wingman is physically shoved');
});

test('an NPC kill does not steal the player chain', () => {
  const h = blastHarness({ dartAlive: false, dartX: 900 });
  h.bus.emit('entity:killed', { id: 7, killerId: 99 });
  h.system.update(1 / 60, h.state);
  const receipt = h.events.find((e) => e.name === 'detonator:detonated');
  assert.ok(receipt, 'the death pop still happens far from the player');
  assert.equal(receipt.payload.killerId, 7);
});

test('proximity: a doctrine-armed dart is fused for its named target, not the hull it brushes', () => {
  const namedPrey = {
    id: 99, type: 'ship', alive: true, team: 0,
    mass: 40, radius: 12,
    pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, shield: 0, armorHp: 0,
    data: {},
  };
  const h = blastHarness({ dartX: 30, wingman: namedPrey });
  h.dart.data.ai = { combatDoctrineId: 'detonator_run', activity: { targetId: 99 } };
  h.dart.data.combat = { targetId: 99 };
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 0,
    'a bystander inside the ring is not the authored fuse');
  namedPrey.pos.x = 40;
  h.system.update(1 / 60, h.state);
  const receipt = h.events.find((e) => e.name === 'detonator:detonated');
  assert.ok(receipt, 'the named prey inside the ring is still the fuse');
  assert.equal(receipt.payload.trigger, 'proximity');
});

test('the fuse is exactly-once: duplicated kill receipts and a spent proximity pop dedupe', () => {
  const h = blastHarness({ dartAlive: false, dartX: 40 });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 }); // sweep + kill path double receipt
  h.system.update(1 / 60, h.state);
  h.system.update(1 / 60, h.state);
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1,
    'three ticks and two receipts produce exactly one blast');
});

test('a recycled entity id keeps a live fuse — no permanent dud', () => {
  const h = blastHarness({ dartAlive: false, dartX: 900 });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1,
    'the first dart still death-pops');

  // Core hands the corpse's id to the next spawn: same id, NEW entity object.
  h.state.entities.delete(7);
  h.state.entityList.splice(h.state.entityList.findIndex((e) => e.id === 7), 1);
  const second = dart(7, 900, 0);
  h.state.entities.set(7, second);
  h.state.entityList.push(second);

  // A duplicated kill receipt arriving after the recycle resolves to the LIVE dart: refused.
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.system.update(1 / 60, h.state);
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1,
    'a stale receipt on the recycled id cannot pop the living dart');

  // And the recycled dart's own fuse still works — it reaches a hostile and pops.
  second.pos.x = 30;
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 2,
    'the recycled-id dart is not a permanent dud');
  assert.equal(second.alive, false);
});

test('a dart does not cook off alone, and a wingman on its own team is not a fuse', () => {
  const wing = { id: 9, type: 'ship', alive: true, team: 1, mass: 60, radius: 12,
    pos: { x: 70, z: 0 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, data: {} };
  const h = blastHarness({ dartX: 900, wingman: wing });
  // Dart at x=900, wingman at x=70 — far apart; nothing hostile within the fuse ring.
  h.state.entities.get(1).pos.x = 3000;
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 0);
  // Same-team hull parked inside the trigger ring: still quiet.
  h.dart.pos.x = 40;
  h.system.update(1 / 60, h.state);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 0,
    'a wingman inside the ring never triggers it — the fuse only knows hostile hulls');
});

// ── the choreography commit beat (PIC-17) ─────────────────────────────────────
// The dart mounts no weapon, so nothing ever emitted combat:fire for it — the authored
// detonator_run grammar reached its 'commit' action row only by comment. impulseCharges
// now publishes the detonation itself as the doctrine's action through that same channel.

function doctrineHarness(opts = {}) {
  const h = blastHarness(opts);
  // Doctrine darts carry their row through data.ai (makeEnemySpawnSpec pins it).
  h.dart.data.ai = { combatDoctrineId: 'detonator_run' };
  const orchestrator = Object.create(presentationOrchestrator);
  orchestrator.init({ state: h.state, bus: h.bus });
  h.orchestrator = orchestrator;
  h.bus.emit('ai:telegraph', {
    entityId: 7, targetId: 1,
    doctrineId: 'detonator_run', phase: 'fuse_cue',
    kind: 'detonator_fuse', durationTicks: 30, tick: h.state.tick,
  });
  // The fuse telegraph precedes the pop by ~30 ticks in production; letting the tick roll
  // keeps the pop's commit+aftermath+damage receipts from sharing a lane budget with the
  // setup/telegraph pair, which is arbitration pressure the live game never creates.
  h.state.tick += 30;
  h.state.simTime += 0.5;
  return h;
}

const cuesOf = (h, id) =>
  h.events.filter((e) => e.name === 'presentation:cue' && e.payload && e.payload.id === id);
const cueIndex = (h, id) =>
  h.events.findIndex((e) => e.name === 'presentation:cue' && e.payload && e.payload.id === id);
const commitFires = (h) => h.events.filter((e) => e.name === 'combat:fire');

test('proximity: the detonation IS the detonator_run commit beat — once, in order', () => {
  const h = doctrineHarness({ dartX: 30 });
  assert.equal(cuesOf(h, 'combat.doctrine.setup').length, 1, 'the telegraph staged the row');
  assert.equal(cuesOf(h, 'combat.doctrine.telegraph').length, 1);

  h.system.update(1 / 60, h.state);

  const fires = commitFires(h);
  assert.equal(fires.length, 1, 'one detonation publishes exactly one commit receipt');
  assert.equal(fires[0].payload.ownerId, 7);
  assert.equal(fires[0].payload.sourceId, 7);
  assert.equal(fires[0].payload.doctrineId, 'detonator_run');
  assert.equal(fires[0].payload.actionId, 'commit');
  assert.equal(fires[0].payload.trigger, 'proximity');
  assert.equal(fires[0].payload.detonation, true);

  const actions = cuesOf(h, 'combat.doctrine.action');
  assert.equal(actions.length, 1, 'the commit beat lands once');
  const action = actions[0].payload;
  assert.equal(action.sourceId, 7);
  assert.equal(action.targetId, 1);
  assert.equal(action.sourceEvent, 'combat:fire');
  for (const tag of ['detonator_run', 'wedge', 'commit', 'action']) {
    assert.ok(action.tags.includes(tag), `commit cue carries '${tag}'`);
  }

  // The blast still reads as ONE pop, and the four-beat row lands in authored order:
  // setup -> telegraph -> action(commit) -> aftermath (the player's combat:damage completes
  // the cycle). Commit must precede the receipts that resolve it.
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1);
  assert.equal(h.events.filter((e) => e.name === 'charge:detonated').length, 1);
  const order = ['combat.doctrine.setup', 'combat.doctrine.telegraph',
    'combat.doctrine.action', 'combat.doctrine.aftermath'].map((id) => cueIndex(h, id));
  assert.ok(order.every((i) => i >= 0), `all four beats emitted: ${order}`);
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(order[i] > order[i - 1], `beat ${i} follows beat ${i - 1}: ${order}`);
  }
});

test('death: a killed dart commits at queue time, before its cycle can be cleared', () => {
  const h = doctrineHarness({ dartAlive: false, dartX: 40 });
  // The kill dispatch runs impulseCharges' handler first (registry order): the commit must
  // already be out before the orchestrator's own entity:killed listener clears the cycle.
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  assert.equal(commitFires(h).length, 1, 'the commit published inside the kill dispatch');
  assert.equal(commitFires(h)[0].payload.trigger, 'death');
  assert.equal(cuesOf(h, 'combat.doctrine.action').length, 1,
    'the action cue beat the entity:killed cycle clear');

  h.system.update(1 / 60, h.state);
  const receipt = h.events.find((e) => e.name === 'detonator:detonated');
  assert.ok(receipt, 'the queued blast still resolves on the next tick');
  assert.equal(receipt.payload.trigger, 'death');
  assert.equal(commitFires(h).length, 1, 'the blast does not publish a second commit');
  assert.equal(cuesOf(h, 'combat.doctrine.action').length, 1);
});

test('duplicated kill receipts publish exactly one commit and one pop', () => {
  const h = doctrineHarness({ dartAlive: false, dartX: 40 });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.bus.emit('entity:killed', { id: 7, killerId: 1 });
  h.system.update(1 / 60, h.state);
  h.system.update(1 / 60, h.state);
  assert.equal(commitFires(h).length, 1, 'the once-gate lives at queue time, not only blast time');
  assert.equal(cuesOf(h, 'combat.doctrine.action').length, 1);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1);
});

test('a doctrineless dart stays a plain detonation — no commit, no doctrine cue', () => {
  const h = blastHarness({ dartX: 30 });
  const orchestrator = Object.create(presentationOrchestrator);
  orchestrator.init({ state: h.state, bus: h.bus });
  // A player-dropped/ordinary dart carries data.detonator but no doctrine row. Even with the
  // orchestrator live, its pop must not manufacture a doctrine action.
  h.system.update(1 / 60, h.state);
  assert.equal(commitFires(h).length, 0, 'no combat:fire without a detonator_run doctrine');
  assert.equal(cuesOf(h, 'combat.doctrine.action').length, 0);
  assert.equal(h.events.filter((e) => e.name === 'detonator:detonated').length, 1,
    'the blast itself is unchanged');
});

// ── the authored route ────────────────────────────────────────────────────────

test('wave 2 of SURVIVAL_WAVES is now the strafer_lead lock lesson; the dart validates in endless overlays and debuts on Swarm round 3', () => {
  const arenaId = COMBAT_LAB_ARENAS[0].id;
  const recipe = SURVIVAL_WAVES.find((r) => r.arenaId === arenaId && r.wave === 2);
  assert.equal(recipe.questionId, 'strafer_lead');
  assert.equal(recipe.answerVerb, 'lock');
  assert.deepEqual(recipe.packages.map((p) => p.enemyId), ['wasp_swarmer', 'lancer_sniper'],
    'wave 2 is the lock lesson: closing wasps plus fast ranged strafers');
  assert.ok(!recipe.packages.some((p) => p.enemyId === 'detonator_dart'),
    'the dart no longer rides the authored wave-2 route');
  assert.ok(validateWaveRecipe(recipe).ok);
  assert.equal(catalogQuestionIssues().length, 0, 'the wave-2 question still names bodies that ship');

  const overlay = SURVIVAL_ENDLESS_OVERLAYS.find((row) => row.pressureEnemyId === 'detonator_dart'
    || row.massEnemyId === 'detonator_dart' || row.controlEnemyId === 'detonator_dart');
  assert.ok(overlay, 'the dart still validates into an endless overlay composition');
  assert.equal(overlay.id, 'fuse_runners');
  assert.equal(swarmCastFor(3).packages[0].enemyId, 'detonator_dart',
    'the dart debuts on Swarm course round 3');

  const plan = planWave({ seed: 47, arenaId, wave: 2, act: 0, difficulty: 1, mutators: [], buildSummary: null });
  assert.ok(!plan.packages.some((p) => p.enemyId === 'detonator_dart'),
    'the planner carries the strafer lesson, not the old dart package');
});

test('the authored round-three Dart debut and the weighted roster unlock agree', () => {
  const row = SWARM_ROSTER.find((entry) => entry.enemyId === 'detonator_dart');
  assert.ok(row, 'the endless ruleset must field the dart');
  assert.equal(row.role, 'pressure');
  assert.equal(row.fromWave, 3, 'the weighted survival roster takes its unlock from the course');
  assert.ok(!swarmEligibleEnemyIds(2).has('detonator_dart'));
  const debut = swarmCastFor(3).packages[0];
  assert.equal(debut.enemyId, 'detonator_dart');
  assert.equal(debut.count, 1);
  assert.equal(debut.debut, true);
  assert.equal(debut.formation, 'solo');
  for (const wave of [3, 4, 5]) assert.ok(swarmEligibleEnemyIds(wave).has('detonator_dart'));
  assert.ok([0, 0.25, 0.5, 0.75, 0.99].some(roll => pickSwarmArchetype(row.fromWave, roll).enemyId === row.enemyId),
    'the unlock wave actually fields it');
  assert.equal(swarmCatalogIssues().length, 0,
    'every roster and boss-rotation id is a live catalog member');
});

test('endless overlays field the dart and the catalog gate proves every named id', () => {
  const overlay = SURVIVAL_ENDLESS_OVERLAYS.find((row) => row.pressureEnemyId === 'detonator_dart'
    || row.massEnemyId === 'detonator_dart' || row.controlEnemyId === 'detonator_dart');
  assert.ok(overlay, 'an endless overlay carries the dart into deep-run compositions');
  assert.equal(catalogQuestionIssues().length, 0,
    'question props, role problems and overlays all name live catalog ids');
  // The package gate still fails bad ids the moment a recipe ships one.
  const recipe = SURVIVAL_WAVES.find((r) => r.arenaId === COMBAT_LAB_ARENAS[0].id && r.wave === 2);
  const bad = { ...recipe, packages: [...recipe.packages, { ...recipe.packages[0], enemyId: 'wasp_typo' }] };
  const result = validateWaveRecipe(bad);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.path.endsWith('.enemyId')), 'the failure names the bad id');
});

// ── one blast per hull: no generic cookoff under the fuse ──────────────────────

test('a dart does not ALSO light-cook-off — its authored pop is the whole blast', () => {
  const state = { run: { kind: 'survival' } };
  const dartHull = {
    type: 'ship', alive: false, mass: 20,
    data: { runCohort: 'survival', shipClass: 'drone', detonator: { ...DART_DEF.detonator } },
  };
  // Throw-class survival hull — would cook off if not for the detonator exclusion.
  assert.equal(lightCookoffEligible(state, dartHull), false,
    'the fuse pop is the dart\'s death blast; a second small burst would be double-dipping');
  const plainWasp = {
    type: 'ship', alive: false, mass: 16,
    data: { runCohort: 'survival', shipClass: 'drone' },
  };
  assert.equal(lightCookoffEligible(state, plainWasp), true, 'ordinary lights still cook off');
});

// ── plan-level integration ────────────────────────────────────────────────────

test('the dart is a doctrine hull, not a counterplay-verb specialist', () => {
  // specialistPlans are applySpecialistCounterplay verbs (cut/disrupt/snare/ward). A kamikaze
  // has no verb to dispatch — its counterplay is physical, and impulseCharges owns the fuse.
  // The absence is deliberate; the doctrine below is its plan integration.
  assert.equal(specialistPlanByEnemyId('detonator_dart'), null);
  assert.equal(DART_DEF.combatDoctrineId, 'detonator_run');
  assert.ok(isLiveDoctrineId('detonator_run'));
  assert.ok(String(DART_DEF.counterHint).includes('shove'),
    'the counter hint names the physical answer');
});

// ── survival cohort bookkeeping ───────────────────────────────────────────────

const WAVE_DT = 1 / 60;
const WAVE_SEED = 7;

function waveBoot() {
  const state = createGameState(WAVE_SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 400, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id, p && p.entity));
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  return { state, bus, emitted, helpers, budget, spawned, player };
}

function waveTick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    survivalWave.update(WAVE_DT);
    survivalRun.update(WAVE_DT);
  }
}

function reachActive(h) {
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: WAVE_SEED, arenaId: 'helios_core' });
  h.bus.emit('run:loadoutReady', {});
  waveTick(h, 1);
  waveTick(h, SURVIVAL_ARENA_INTRO_TICKS);
  waveTick(h, SURVIVAL_WAVE_INTRO_TICKS);
  return h.state.run;
}

test('a cohort member resolves on its kill receipt — a corpse that lingers cannot hold the wave', () => {
  const h = waveBoot();
  reachActive(h);
  assert.equal(h.state.run.phase, 'active');
  assert.equal(h.spawned.length, 6);
  // Kill every member WITHOUT any entity:destroyed receipt — the hulls stay in the entity map
  // as dead corpses, the way a wreck lingers. The wave must still resolve.
  for (const body of [...h.spawned]) {
    body.alive = false;
    h.bus.emit('entity:killed', { id: body.id, killerId: h.player.id });
  }
  assert.equal(survivalWave._cohort.size, 0, 'kill receipts resolved every member');
  assert.equal(survivalWave._resolved, 6);
  waveTick(h, 1);
  const cleared = h.emitted.filter((e) => e.event === 'run:waveCleared');
  assert.equal(cleared.length, 1, 'the wave cleared on kills alone — no destroy receipts needed');
  // A destroy receipt that arrives after the kill resolution does not double-count the body.
  const resolvedBefore = survivalWave._resolved;
  for (const body of h.spawned) {
    h.state.entities.delete(body.id);
    h.bus.emit('entity:destroyed', { id: body.id, entity: body });
  }
  assert.equal(survivalWave._resolved, resolvedBefore, 'late destroy receipts are deduped');
});

test('a stale destroy receipt cannot drop a live cohort member that recycled its id', () => {
  const h = waveBoot();
  reachActive(h);
  const victim = h.spawned[0];
  const recycledId = victim.id;
  victim.alive = false;
  h.bus.emit('entity:killed', { id: recycledId, killerId: h.player.id });
  assert.equal(survivalWave._cohort.has(recycledId), false, 'the kill resolved the slot');
  h.state.entities.delete(recycledId);
  // The id is recycled into a NEW live cohort body (the wave's own respawn path hands ids out
  // of freeIds inside one step). Then the predecessor's queued destroy receipt finally lands.
  const recycled = {
    id: recycledId, type: 'ship', alive: true, team: 1,
    pos: { x: 10, z: 0 }, data: { runCohort: 'survival', runWave: 1, runRole: 'mass' },
  };
  h.state.entities.set(recycledId, recycled);
  survivalWave._cohort.set(recycledId, { role: 'mass', entity: recycled });
  const sizeBefore = survivalWave._cohort.size;
  h.bus.emit('entity:destroyed', { id: recycledId, entity: victim });
  assert.equal(survivalWave._cohort.size, sizeBefore,
    'the predecessor corpse receipt does not drop the recycled live member');
  assert.equal(survivalWave._cohort.get(recycledId).entity, recycled);
  // The live member's own destroy receipt resolves it.
  h.state.entities.delete(recycledId);
  h.bus.emit('entity:destroyed', { id: recycledId, entity: recycled });
  assert.equal(survivalWave._cohort.has(recycledId), false, 'the live member resolves on its own receipt');
});

// ── determinism ───────────────────────────────────────────────────────────────

test('the same seed plans and materializes the identical wave, darts included', () => {
  const arenaId = COMBAT_LAB_ARENAS[0].id;
  const args = { seed: 47, arenaId, wave: 2, act: 0, difficulty: 1, mutators: [], buildSummary: null };
  assert.deepEqual(planWave(args), planWave({ ...args }), 'same seed -> identical plan');
  // Two boots of the run place every hull at the same point. The wave systems are module
  // singletons — each boot re-binds them, so drive each run to active before the next boot.
  const a = waveBoot();
  reachActive(a);
  const b = waveBoot();
  reachActive(b);
  assert.deepEqual(
    a.spawned.map((e) => ({ t: e.data.lootTableId, x: e.pos.x, z: e.pos.z })),
    b.spawned.map((e) => ({ t: e.data.lootTableId, x: e.pos.x, z: e.pos.z })),
    'same seed -> identical placement stream',
  );
});

// Patrol and customs share the Hornet hull. Directional armor and the boarding prow produce
// distinct contact responses, independent of how each ship's silhouette is rendered.

function routeHitOnLaw(target, hitPos) {
  const bus = { on() { return () => {}; }, emit() {} };
  const state = {
    tick: 300, simTime: 5, playerId: 9,
    meta: { seed: 47 },
    settings: { gameplay: { difficulty: 'standard' } },
    input: { actions: {} }, player: { credits: 0 },
    entities: new Map([[target.id, target]]),
    entityList: [target],
    world: {},
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  return combat.ensureKernel().routeDamage({
    attackerId: 9,
    targetId: target.id,
    packet: scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic', pos: hitPos, subsystemShare: 0 }),
    origin: { kind: 'test', id: 'skin-diff' },
  });
}

test('the interceptor reads as a plated prow: face-tanking sheds, the stern pays', () => {
  const spec = makeEnemySpawnSpec('patrol_lawman', 3, { x: 0, z: 0 });
  assert.ok(spec.data.directionalArmor, 'the interceptor carries authored directional armor');
  const target = {
    id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 0, z: 0 }, rot: 0,
    hull: 1000, hullMax: 1000, armorHp: 0, armorMax: 0, shield: 0, shieldMax: 0,
    data: { lootTableId: 'patrol_lawman', directionalArmor: spec.data.directionalArmor },
  };
  const front = routeHitOnLaw(target, { x: 100, z: 0 });
  const rear = routeHitOnLaw({ ...target, hull: 1000, pos: { x: 0, z: 0 }, rot: 0 }, { x: -100, z: 0 });
  assert.equal(front.directionalArc, 'front');
  assert.equal(rear.directionalArc, 'rear');
  assert.ok(rear.totalApplied > front.totalApplied, 'crossing the pass to the stern beats the prow');
});

test('the cutter reads as a plated boarding prow: nose contacts bank, flanks eat', () => {
  const cutter = ENEMY_TYPES.find((e) => e.id === 'customs_cutter');
  assert.ok(cutter.prowSurface, 'the cutter carries authored prow surface');
  const target = {
    pos: { x: 0, z: 0 }, rot: 0,
    data: { lootTableId: 'customs_cutter' },
  };
  const nose = resolveBossSurfaceContact({
    surface: target,
    receipt: { point: { x: 50, z: 0 } },
  });
  assert.equal(nose.ok, true);
  assert.equal(nose.response, 'reflect', 'a ricochet shot at the boarding prow banks');
  const flank = resolveBossSurfaceContact({
    surface: target,
    receipt: { point: { x: 0, z: 50 } },
  });
  assert.equal(flank.response, 'damage', 'outside the prow arc the contact is ordinary armor');
});
