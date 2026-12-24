// X21 (absorbs R199/R200/R081/R151): round-transition state across round end + immediate
// restart. Trace verdict: NO source change in any of the four owners — each already resets
// at its existing lifecycle boundary, and these tests pin that contract with exact counts:
//
//   * survivalMutators (R200): the module-level queue is single-slot overwrite
//     (queueSurvivalChallenge re-reads every stamp from its spec, L177-195) and
//     takeQueuedChallenge consumes it exactly once (L210-214). The only live launcher
//     (sandboxSetup L1417-1433) clears or overwrites before every begin, and a cancelled
//     launch clears through clearQueuedChallenge (L277-283). (a3) also pins the
//     queue-over-pending-stamps shape: a plain spec queued over still-pending A stamps
//     (no take/consume/clear between) re-reads every stamp from B alone. (a4)/(a5) drive
//     the REAL applySandboxSetup launcher (sandboxSetup.js L1417-1433) with a stranded A
//     queue: the plain else-branch (:1430) and the resume branch (:1418) each clear it
//     before run:beginRequested, so survivalRun's take-once at run:started finds null.
//   * survivalCircuit (R199): stateless/pure. Choice application lives in survivalRun and
//     matches the LIVE descriptor list; accepting bumps revision so the same id is stale
//     (survivalRun L621-630, L644-647). A fresh run object carries no telemetry.circuit.
//   * swarmLegendaries (R081): teardown on run:waveCleared/run:started/run:ended/game:new/
//     save:* (L180-187) clears pending facts + per-round ledgers + the Heart well
//     (L249-254, L553-568); queued facts also carry (lifetime, wave) stamps (L240).
//   * tensionDirector (R151): the ai class is a pure model; its lifecycle owner is the
//     systems adapter (game:new -> newGame, clock rewind -> _reset, save:loaded -> restore
//     or reset; systems/tensionDirector.js L195, L202-212, L237). Survival runs suspend it
//     (eligible=false), so no per-round accrual or residue exists to clear. (e2) drives
//     that adapter itself: game:new through the bus resets sequence/activeS, and a
//     survival run freezes decisions and kill facts arriving via _observe.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import {
  resetCrucibleMetaForTests, useCrucibleMetaClock, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';
import {
  SWARM_LEGENDARY_RECORD_KIND, ownedSwarmLegendaryIds, swarmLegendaryByOfferId,
} from '../src/data/swarmDraft.js';
import {
  clearQueuedChallenge, consumeQueuedDailyDateKey, consumeQueuedGhostHash,
  consumeQueuedPractice, consumeQueuedWeeklyMutatorId, lastQueuedDailyDateKey,
  lastQueuedGhostHash, lastQueuedPractice, lastQueuedWeeklyMutatorId,
  peekQueuedChallenge, queueSurvivalChallenge, takeQueuedChallenge,
} from '../src/systems/survivalMutators.js';
import {
  circuitChoicesFor, circuitRouteView, circuitTreasurePick, createCircuitState,
} from '../src/systems/survivalCircuit.js';
import { createSwarmLegendaryDirector, HEART_FIELD_ID } from '../src/systems/swarmLegendaries.js';
import { TensionDirector } from '../src/ai/tensionDirector.js';
import { createTensionDirectorSystem } from '../src/systems/tensionDirector.js';

// ---------------------------------------------------------------------------
// (a) Two successive runs, different seeds: run 2 sees exactly run 2's state.
// ---------------------------------------------------------------------------

test('(a) queued mutators: run1 take consumes once, run2 overwrites with no residue', () => {
  clearQueuedChallenge();
  // Run 1 (seed 4242): draftless + weekly reef, every stamp set.
  // compileChallenge sorts+dedupes (survivalMutators L59-71, L181): ['draftless','reef'].
  queueSurvivalChallenge({
    seed: 4242, mutators: ['draftless'], ruleset: 'swarm',
    dailyDateKey: '2026-12-19', ghostHash: 99, weeklyMutatorId: 'reef', practice: true,
  });
  assert.deepEqual(peekQueuedChallenge(), {
    mutators: ['draftless', 'reef'], ruleset: 'swarm', trialId: null,
    dailyDateKey: '2026-12-19', ghostHash: 99, weeklyMutatorId: 'reef',
  });
  const took1 = takeQueuedChallenge();
  assert.deepEqual(took1.mutators, ['draftless', 'reef']);
  assert.equal(took1.ruleset, 'swarm');
  assert.equal(peekQueuedChallenge(), null, 'take consumes the slot (L210-214)');
  assert.equal(takeQueuedChallenge(), null, 'second take applies nothing twice');

  // Stamps deliberately survive take (L216-275) and are consumed at start by the run owner
  // in ghost -> weekly -> practice order (survivalRun L447-450), daily at settlement.
  assert.deepEqual([
    consumeQueuedGhostHash(), consumeQueuedWeeklyMutatorId(),
    consumeQueuedPractice(), consumeQueuedDailyDateKey(),
  ], [99, 'reef', true, '2026-12-19']);
  assert.deepEqual([
    lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(), lastQueuedPractice(), lastQueuedDailyDateKey(),
  ], [null, null, false, null], 'consumed stamps do not re-fire');
  assert.deepEqual([
    consumeQueuedGhostHash(), consumeQueuedWeeklyMutatorId(),
    consumeQueuedPractice(), consumeQueuedDailyDateKey(),
  ], [null, null, false, null]);

  // Run 2 (seed 777, plain): queue overwrites every stamp from the new spec (L179-185).
  // Plain swarm has no trial and no implied mutators (data/survivalMutators L197-231).
  queueSurvivalChallenge({ seed: 777, mutators: [], ruleset: 'swarm' });
  const took2 = takeQueuedChallenge();
  assert.deepEqual(took2.mutators, [], 'run2 mutators are exactly run2\'s — no run1 residue');
  assert.equal(took2.ruleset, 'swarm');
  assert.deepEqual([
    lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
    lastQueuedPractice(), lastQueuedDailyDateKey(),
  ], [null, null, false, null]);

  // Weekly dedupe: named in mutators AND as weeklyMutatorId still lands exactly once.
  queueSurvivalChallenge({ seed: 5, mutators: ['reef', 'reef'], ruleset: 'swarm', weeklyMutatorId: 'reef' });
  assert.deepEqual(takeQueuedChallenge().mutators, ['reef']);
  clearQueuedChallenge();
});

test('(a3) pending stamps: plain queue over still-pending stamped spec applies B alone', () => {
  clearQueuedChallenge();
  // Spec A stamped and NEVER taken/consumed/cleared: the still-pending shape a
  // settlement save-failure leaves behind (daily consumed only after the save lands,
  // survivalRecords.js L2452/L2455), after which lastQueuedDailyDateKey() is the
  // settlement fallback (L2126) and could file B on A's daily board.
  queueSurvivalChallenge({
    seed: 1111, mutators: ['draftless'], ruleset: 'swarm',
    dailyDateKey: '2026-12-19', ghostHash: 99, weeklyMutatorId: 'reef', practice: true,
  });
  assert.deepEqual([
    lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
    lastQueuedPractice(), lastQueuedDailyDateKey(),
  ], [99, 'reef', true, '2026-12-19'], 'A stamps are pending before B queues');

  // NO take/consume/clear between A and B: queueSurvivalChallenge re-reads every
  // stamp from its own spec unconditionally (survivalMutators.js L179/L183-L185),
  // so plain B overwrites all four stamps with null/null/false/null.
  queueSurvivalChallenge({ seed: 2222, mutators: [], ruleset: 'swarm' });
  assert.deepEqual(peekQueuedChallenge(), {
    mutators: [], ruleset: 'swarm', trialId: null,
  }, 'pending slot is exactly B — no A mutators or stamps peek through');
  assert.deepEqual([
    lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
    lastQueuedPractice(), lastQueuedDailyDateKey(),
  ], [null, null, false, null], 'B re-reads every stamp; pending A stamp never survives the queue');
  const tookB = takeQueuedChallenge();
  assert.deepEqual(tookB.mutators, [], 'B-only slot applied');
  assert.equal(tookB.ruleset, 'swarm');
  assert.deepEqual(
    { dailyDateKey: tookB.dailyDateKey, ghostHash: tookB.ghostHash, weeklyMutatorId: tookB.weeklyMutatorId },
    { dailyDateKey: null, ghostHash: null, weeklyMutatorId: null },
    'taken slot carries B stamps only',
  );
  assert.deepEqual([
    consumeQueuedGhostHash(), consumeQueuedWeeklyMutatorId(),
    consumeQueuedPractice(), consumeQueuedDailyDateKey(),
  ], [null, null, false, null], 'nothing left for a later run to inherit from A');
  clearQueuedChallenge();
});

test('(a2) circuit choices: start offered once per run at r1; replay is stale after accept', () => {
  const freshRun = () => ({
    ruleset: 'swarm', phase: 'draft', wave: 0, arenaId: 'helios_core', telemetry: {},
  });
  const run1 = freshRun();
  const offered1 = circuitChoicesFor(run1);
  assert.equal(offered1.length, 1);
  assert.deepEqual(
    { id: offered1[0].id, kind: offered1[0].kind, revision: offered1[0].revision },
    { id: 'circuit_start_w0_r1', kind: 'start', revision: 1 }, // survivalCircuit L601-610
  );
  assert.equal(circuitRouteView(run1), null, 'no circuit state yet (L744-746)');

  // Accept exactly as survivalRun stamps it (L644-647): create, revision = choice+1.
  run1.telemetry.circuit = { ...createCircuitState('helios_core', 'helios_core'), revision: 2 };
  assert.deepEqual(circuitChoicesFor(run1), [], 'status running offers nothing (L727)');
  assert.equal(
    circuitChoicesFor(run1).some((c) => c.id === 'circuit_start_w0_r1'), false,
    'replaying the accepted id matches no live descriptor — applied zero extra times',
  );
  const view1 = circuitRouteView(run1);
  assert.equal(view1.clearedStages, 0);
  assert.equal(view1.stages[0].status, 'current');
  assert.equal(view1.complete, false);

  // Run 2 is a fresh run object: the same r1 start is offered exactly once, route is null.
  const run2 = freshRun();
  const offered2 = circuitChoicesFor(run2);
  assert.equal(offered2.length, 1);
  assert.equal(offered2[0].id, 'circuit_start_w0_r1');
  assert.equal(circuitRouteView(run2), null, 'run1 circuit does not bleed into run2');

  // Treasure pick is pure per (seed, stage, wave, owned): deterministic, owned excluded,
  // and a later call with an empty owned set repeats run1 exactly (L504-514).
  const pick = circuitTreasurePick(4242, 2, 4, []);
  assert.ok(pick && pick.id, 'a legal fromWave<=4 legendary exists (domino debuts wave 3)');
  assert.deepEqual(circuitTreasurePick(4242, 2, 4, []), pick);
  const pickAfterOwned = circuitTreasurePick(4242, 2, 4, [pick.id]);
  assert.ok(!pickAfterOwned || pickAfterOwned.id !== pick.id, 'owned legendary never re-picked');
});

// ---------------------------------------------------------------------------
// (b) Cancelled choice: neither applied nor queued — no late application.
// ---------------------------------------------------------------------------

test('(b) cancelled launch queue clears everything; cancelled circuit choice mutates nothing', () => {
  clearQueuedChallenge();
  queueSurvivalChallenge({
    seed: 4242, mutators: ['draftless'], ruleset: 'swarm',
    dailyDateKey: '2026-12-19', ghostHash: 7, weeklyMutatorId: 'reef', practice: true,
  });
  clearQueuedChallenge(); // the cancel seam (survival-results-retry-cancel L93)
  assert.equal(takeQueuedChallenge(), null, 'cancelled queue never applies late');
  assert.equal(peekQueuedChallenge(), null);
  assert.deepEqual([
    lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
    lastQueuedPractice(), lastQueuedDailyDateKey(),
  ], [null, null, false, null]);

  // A later queue surfaces only itself: the cancelled spec applied zero times.
  queueSurvivalChallenge({ seed: 777, mutators: [], ruleset: 'swarm' });
  assert.deepEqual(takeQueuedChallenge().mutators, []);
  assert.equal(takeQueuedChallenge(), null);
  clearQueuedChallenge();

  // Circuit: merely offering choices queues nothing and mutates nothing (pure readers).
  const run = { ruleset: 'swarm', phase: 'draft', wave: 0, arenaId: 'helios_core', telemetry: {} };
  const before = structuredClone(run.telemetry);
  for (let i = 0; i < 3; i++) circuitChoicesFor(run);
  assert.deepEqual(run.telemetry, before, 'offering is not applying');
  assert.equal(circuitChoicesFor(run)[0].id, 'circuit_start_w0_r1', 'cancelled choice still offered, never stamped');
  assert.equal(Object.hasOwn(run.telemetry, 'circuit'), false);
});

// ---------------------------------------------------------------------------
// (a4)/(a5) Launcher branches: REAL applySandboxSetup (sandboxSetup.js L1417-1433)
// with a stranded A queue. Harness mirrors the w3-fix launchCtx bare setup plus the
// swarm-checkpoint bootDoor owners (runSession + survivalRun answer the real
// run:beginRequested -> run:started take-once seam).
// ---------------------------------------------------------------------------

function launcherHarness(seed) {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-12-19T00:00:00.000Z');
  const store = new Map();
  useCrucibleMetaStorage({
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(String(key), String(value)),
    removeItem: (key) => store.delete(key),
  });
  clearQueuedChallenge();
  const state = createGameState(seed);
  state.player.ownedShips = [{ defId: 'ship_hornet', fittings: [] }];
  state.player.activeShipIndex = 0;
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const bus = createBus();
  const atBegin = [];
  // Registered BEFORE runSession.init: dispatch is subscription order, so this observer
  // sees the queue exactly as applySandboxSetup left it when run:beginRequested fires,
  // before runSession begins the run and survivalRun's take-once consumes anything.
  bus.on('run:beginRequested', () => {
    atBegin.push({
      slot: peekQueuedChallenge(),
      stamps: [
        lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
        lastQueuedPractice(), lastQueuedDailyDateKey(),
      ],
    });
  });
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  // No unlockTech: unlockAllTech early-returns without it. The player already sits on the setup
  // hull; a bare launch is handed that hull's starter gun, which this shipyard fits.
  const ships = { buyShip: () => true, grantModule: () => true, fitModule: () => true };
  const registry = { get: (name) => (name === 'ships' ? ships : null) };
  const ctx = { state, bus, helpers, registry };
  runSession.init(ctx);
  survivalRun.init(ctx);
  return { state, bus, ctx, atBegin };
}

function bareSurvivalSetup(seed) {
  return {
    schema: 'spaceface.combatLabSetup.v1',
    hullId: 'ship_hornet',
    loadout: [],
    enemyPackageId: 'wasp_flight',
    arenaId: 'helios_core',
    seed,
    wave: 1,
  };
}

const pendingStamps = () => [
  lastQueuedGhostHash(), lastQueuedWeeklyMutatorId(),
  lastQueuedPractice(), lastQueuedDailyDateKey(),
];

test('(a4) launcher plain branch (:1430): stranded A cleared before begin, B run carries B only', () => {
  const h = launcherHarness(9091);
  try {
    // Run A stranded its queue: slot + every stamp pending, never taken/consumed/cleared
    // (the refused-begin / settlement-failure shape (a3) seeds).
    queueSurvivalChallenge({
      seed: 1111, mutators: ['draftless'], ruleset: 'swarm',
      dailyDateKey: '2026-12-19', ghostHash: 99, weeklyMutatorId: 'reef', practice: true,
    });
    assert.deepEqual(pendingStamps(), [99, 'reef', true, '2026-12-19'],
      'control: A stamps are stranded pending before the plain launch');

    // Plain launch B: no swarmResume, no challengeMutators/daily/weekly — the else-branch.
    const result = applySandboxSetup(h.ctx, {
      survivalRuleset: 'swarm',
      survivalSetup: bareSurvivalSetup(2223),
    });
    assert.equal(result?.ok, true, JSON.stringify(result));

    // The launcher clear (:1430) runs before the emit, so the pre-begin observer already
    // sees an empty queue. Deleting :1430 alone leaves the A slot and all four stamps
    // here, failing this assert before any run-owner consumption could mask them.
    assert.deepEqual(h.atBegin, [{ slot: null, stamps: [null, null, false, null] }],
      'plain else-branch cleared slot + stamps before run:beginRequested');

    // End to end through the real owners: survivalRun take-once at run:started found
    // null, so B's arenaMutators are exactly B's (empty plain launch) and the stranded
    // practice flag never lands. The daily stamp is never consumed at start, so its
    // null here can only come from the launcher clear, not from consumption.
    assert.equal(h.state.run.kind, 'survival');
    assert.deepEqual(h.state.run.arenaMutators, [], 'B-only mutators: no A overwrite at take-once');
    assert.equal(h.state.run.practice, false, 'stranded A practice stamp never consumed');
    assert.deepEqual(pendingStamps(), [null, null, false, null]);
    assert.equal(peekQueuedChallenge(), null);
    // Mutant trace: deleting the plain clear (:1430) fails atBegin (A slot + stamps
    // present), arenaMutators (['draftless','reef'] stamped over []), practice (true)
    // and the daily stamp ('2026-12-19'). The resume test (a5) cannot see this mutant:
    // its config takes the resume branch, whose own clear still runs.
  } finally {
    survivalRun.destroy();
    runSession.destroy();
    clearQueuedChallenge();
  }
});

test('(a5) launcher resume branch (:1418): stranded A cleared before begin, checkpoint mutators win', () => {
  const h = launcherHarness(9092);
  try {
    queueSurvivalChallenge({
      seed: 5555, mutators: ['draftless'], ruleset: 'swarm',
      dailyDateKey: '2026-12-20', ghostHash: 7, weeklyMutatorId: 'reef', practice: true,
    });
    assert.deepEqual(pendingStamps(), [7, 'reef', true, '2026-12-20'],
      'control: A stamps are stranded pending before the resume launch');

    const checkpointMutators = ['wreck_ballast', 'weapons_cold'];
    const result = applySandboxSetup(h.ctx, {
      survivalRuleset: 'swarm',
      survivalSetup: bareSurvivalSetup(3334),
      swarmResume: { run: { wave: 3, arenaMutators: checkpointMutators } },
    });
    assert.equal(result?.ok, true, JSON.stringify(result));

    assert.deepEqual(h.atBegin, [{ slot: null, stamps: [null, null, false, null] }],
      'resume branch cleared slot + stamps before run:beginRequested (:1418)');

    // runSession restores resume.run.arenaMutators onto the fresh run; with the queue
    // cleared, survivalRun's take-once finds null and cannot overwrite them with A.
    assert.equal(h.state.run.kind, 'survival');
    assert.deepEqual(h.state.run.arenaMutators, checkpointMutators,
      'checkpoint mutators win over the stranded queue');
    assert.equal(h.state.run.practice, false, 'stranded A practice stamp never consumed');
    assert.deepEqual(pendingStamps(), [null, null, false, null]);
    assert.equal(peekQueuedChallenge(), null);
    // Mutant trace: deleting the resume clear (:1418) fails atBegin (A slot + stamps
    // present), arenaMutators (queued ['draftless','reef'] stamped over the checkpoint
    // list at run:started), practice (true) and the daily stamp ('2026-12-20'). The
    // plain test (a4) cannot see this mutant: its config takes the else-branch, whose
    // own clear still runs.
  } finally {
    survivalRun.destroy();
    runSession.destroy();
    clearQueuedChallenge();
  }
});

// ---------------------------------------------------------------------------
// Legendary harness (mirrors power-interaction-outcomes L600-664 light rig).
// ---------------------------------------------------------------------------

function legendaryHarness({ fieldsStub = null } = {}) {
  const bus = createBus();
  const state = {
    tick: 0, simTime: 0, mode: 'flight', playerId: 1,
    entities: new Map(), entityList: [], combat: {},
  };
  state.run = createRunState();
  const session = Object.create(runSession);
  session.init({ state, bus });
  const body = (id, type, pos) => ({
    id, type, alive: true, team: id === 1 ? 0 : 1, pos, radius: 8, mass: 20,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 8, shape: 'ball', revision: 0 },
  });
  const player = body(1, 'ship', { x: 0, z: 0 });
  const target = body(2, 'ship', { x: 0, z: 0 });
  const target2 = body(4, 'ship', { x: 0, z: 0 });
  const rock = { id: 3, type: 'asteroid', alive: true, pos: { x: 30, z: 10 }, radius: 6, mass: 8 };
  for (const e of [player, target, target2, rock]) { state.entities.set(e.id, e); state.entityList.push(e); }
  const impulses = [];
  const routed = [];
  const helpers = {
    combatPhysics: { applyImpulse(input) { impulses.push(input); return true; } },
    routeCombatDamage(request) { routed.push(request); return null; },
  };
  const registry = { get: (name) => (name === 'fields' ? fieldsStub : null) };
  const director = createSwarmLegendaryDirector({ state, bus, helpers, registry });
  director.init();
  const startRun = (seed, offerId) => {
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
    bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 'test', tick: 0 });
    const card = swarmLegendaryByOfferId(offerId);
    bus.emit('run:modifierRecordRequested', {
      record: { kind: SWARM_LEGENDARY_RECORD_KIND, offerId: card.offerId, legendaryId: card.id, name: card.name, wave: 1 },
      draft: { wave: 1, offered: [card.offerId], picked: card.offerId }, wave: 1,
    });
    const run = state.run;
    run.phase = 'active';
    run.wave = 1;
    return run;
  };
  const endRun = () => {
    bus.emit('run:endRequested', { outcome: 'defeat', reason: 'test', tick: 0 });
    bus.emit('run:transitionRequested', { expectedPhase: 'ended', nextPhase: 'inactive', reason: 'test', tick: 0 });
  };
  const bumperReceipt = (targetId) => bus.emit('combat:collisionConsequence', {
    targetHostile: true, otherType: 'asteroid', targetId, otherId: rock.id,
    provenance: { actorId: 1, tag: 'massline_throw' },
  });
  return {
    bus, state, session, director, impulses, routed, startRun, endRun, bumperReceipt,
    // Same receipt shape read as a thrown-body contact by volatile_hulls: actor is the
    // player, tag is massline_throw, otherId is the thrown rock (L440-442).
    volatileReceipt: bumperReceipt, target, target2,
  };
}

// ---------------------------------------------------------------------------
// (c) Immediate restart after round end (same synchronous turn, no tick between).
// (d) Legendary granted exactly once per run across the restart.
// (f) Queued-fact flush order/counts at the round boundary.
// (g) Exactly-once application counts (no duplication removed; counts pin the contract).
// ---------------------------------------------------------------------------

test('(c)+(d) same-turn restart: stale bumper receipt dropped at teardown, fresh one fires once', () => {
  const h = legendaryHarness();
  try {
    const run1 = h.startRun(4242, 'legendary_bumper_walls');
    assert.deepEqual(ownedSwarmLegendaryIds(run1), ['bumper_walls']);
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'receipt queued, not yet flushed');

    // Round end + immediate restart in one synchronous block — no director update between.
    h.endRun();
    assert.equal(h.director.legendaryState().pending, 0, 'run:ended teardown clears pending (L249-254)');
    const run2 = h.startRun(777, 'legendary_bumper_walls');
    assert.deepEqual(ownedSwarmLegendaryIds(run2), ['bumper_walls'], 'run2 ledger is its own one record');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 0, 'run1 queued receipt never fires in run2');

    // Granted once per its rules in run2: first receipt fires, cooldown blocks the repeat.
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1);
    assert.equal(h.impulses[0].entityId, h.target.id);
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'second receipt inside cooldown stays once (L443-445)');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(d) graviton heart: exactly one live well per run, released at round end, re-registered once', () => {
  const live = new Map();
  const registers = [];
  const fieldsStub = {
    registerExternal(rec) { registers.push(rec.id); live.set(rec.id, rec); return rec; },
    hasExternal(id) { return live.has(id); },
    updateExternal() {},
    unregisterExternal(id) { live.delete(id); },
  };
  const h = legendaryHarness({ fieldsStub });
  try {
    h.startRun(4242, 'legendary_graviton_heart');
    h.director.update(1 / 60, h.state);
    h.director.update(1 / 60, h.state);
    assert.deepEqual(registers, [HEART_FIELD_ID], 'one registration, second tick only moves it (L344-367)');
    assert.equal(live.size, 1);
    assert.equal(h.director.legendaryState().heart, true);

    h.endRun();
    assert.equal(live.size, 0, 'teardown releases the well (L581-586)');
    assert.equal(h.director.legendaryState().heart, false);

    h.startRun(777, 'legendary_graviton_heart');
    h.director.update(1 / 60, h.state);
    assert.deepEqual(registers, [HEART_FIELD_ID, HEART_FIELD_ID], 'run2 registers its own well exactly once');
    assert.equal(live.size, 1, 'never two live wells across the restart');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f)+(g) flush order and counts: queue order preserved, waveCleared drops queued work', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_bumper_walls');
    h.bumperReceipt(h.target.id);
    h.bumperReceipt(h.target2.id);
    assert.equal(h.director.legendaryState().pending, 2);
    h.director.update(1 / 60, h.state);
    assert.deepEqual(h.impulses.map((i) => i.entityId), [h.target.id, h.target2.id],
      'definition-major flush drains in queue order');
    assert.equal(h.director.legendaryState().pending, 0);

    // Same receipt three times before one flush: exactly one more impulse.
    // Derivation (base): the bumper dedup key is
    // legendary:tow:<wave>:<tick>:<epoch>:<target>:<other>:<targetGen>:<otherGen>:<tag>
    // (swarmLegendaries.js _factKey L575-578, receipt fact L448-456), and the pipeline
    // claims each key once per definition (runModifiers.js applyOne L442-443, set L456).
    // The live fixed step advances tick with simTime (60/s), so a receipt 10 s later
    // carries a NEW key; advancing simTime alone replayed the tick-0 key claimed by the
    // first flush above and emitted zero (the old total-2 failure). Cooldown from that
    // flush (simTime 0 + BUMPER_COOLDOWN_S 1.5, swarmLegendaries.js L116/L504) has expired
    // by simTime 10, so all three duplicates queue (queue() dedupes nothing,
    // runModifiers.js L480-488): the first claims the new key and fires, the other two are
    // identical-key duplicates and collapse. No-dedup mutant (claim + cooldown gates
    // removed) fires all three: total 5, not 3.
    h.state.simTime += 10;
    h.state.tick += 600;
    h.bumperReceipt(h.target.id);
    h.bumperReceipt(h.target.id);
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 3, 'queue holds all three; dedup is at flush, not enqueue');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 3, 'exactly one more impulse for three duplicate receipts');
    assert.equal(h.director.legendaryState().pending, 0);

    // Distinct key, same body, inside cooldown: tick+1 mints a new claim key, but the
    // queue-time cooldown gate (swarmLegendaries.js L445; expiry simTime 11.5) drops the
    // receipt before it queues. Removing the cooldown gates fires it: total 4, not 3.
    h.state.tick += 1;
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 0, 'cooldown receipt never queues');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 3, 'distinct-key receipt inside cooldown still fires nothing');

    // Claim ledger in isolation: simTime past cooldown expiry (11.5) and tick set back
    // to 600, so the dedup key is identical to the fact claimed by the duplicate batch
    // above (the tick-601 receipt never queued, so its key was never claimed) and
    // applyOne blocks it (runModifiers.js L443) even though cooldown now passes. Live
    // tick advance makes an exact-key replay unreachable; this pins once-per-key only.
    // Removing the claim check alone fires it: total 4, not 3.
    h.state.simTime += 10;
    h.state.tick = 600;
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'cooldown expired: receipt queues, claim must block it at flush');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 3, 'identical dedup key never applies twice');

    // Round boundary (cooldown-clear pin, :565 — isolated): flush a CLAIMED receipt for
    // a fresh tick first, so the target's cooldown entry is live (simTime 20 + 1.5 =
    // expiry 21.5; the prior entry from the duplicate batch expired at 11.5). Tick 700
    // mints a claim key no earlier segment claimed (600 was claimed above, which is why
    // the isolation segment had to stop at it). Then interleave ONLY the waveCleared
    // teardown and replay the SAME target/tick700/wave1 at the SAME simTime 20 — still
    // inside expiry. Wave must NOT change: wave 1->2 would mint a new key and confound
    // the reset with wave (the old boundary bug: simTime 30 was also past expiry 11.5,
    // so both outcomes passed with or without the clear). Deleting
    // _bumperCooldown.clear() (:565) leaves expiry 21.5 uncleared and the replay is
    // refused at the queue-time gate (L445): pending stays 0, total stays 4.
    h.state.tick = 700;
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'boundary claim receipt queues (prior cooldown expired at 11.5)');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 4, 'boundary claim fires and sets cooldown expiry 21.5');
    // Pre-reset control: the identical replay is refused by the live cooldown entry,
    // proving the entry exists before teardown (with no flush, nothing is claimed).
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 0, 'pre-reset replay refused by live cooldown (20 < 21.5)');
    // Queued-but-unflushed work for another body is dropped by the same teardown.
    h.bumperReceipt(h.target2.id);
    assert.equal(h.director.legendaryState().pending, 1, 'unflushed target2 receipt queued before the boundary');
    h.bus.emit('run:waveCleared', {});
    assert.equal(h.director.legendaryState().pending, 0, 'waveCleared teardown clears pending');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 4, 'dropped queued work does not fire after the boundary');
    // Replay identical target/tick700/wave1/simTime20 — only _resetRound intervened.
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'reset cleared the bumper cooldown (:565): replay queues before expiry 21.5');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 5, 'same target/tick/wave fires again after reset — only the reset separates the outcomes');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f2) apply-time bumper cooldown (:503): distinct-tick pair queued pre-flush fires once', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_bumper_walls');
    h.state.tick = 1000;
    h.state.simTime = 100;
    // Two receipts for the SAME target, queued back-to-back before any flush, with
    // tick advanced between them so their claim keys differ (tick is in _factKey,
    // swarmLegendaries.js L575-578). The queue-time gate (L445) sees no cooldown for
    // either — nothing has applied yet — so BOTH queue. Only the apply-time gate
    // (:503) can refuse the second: the first apply sets expiry 100+1.5 (:504) and
    // the second distinct-key apply must return null before it sets or fires.
    h.bumperReceipt(h.target.id);
    h.state.tick += 1;
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 2,
      'both receipts pass the queue-time gate: no flush yet, so no cooldown exists to refuse B');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1,
      'first receipt fires once; second distinct-key receipt is refused at apply time (:503)');
    // Control: past expiry with a fresh tick the same body fires again, so B was
    // cooldown-refused — not claim-blocked (its key was distinct) and not ineligible.
    // Deleting :503 alone fires B in the flush above: total 2 there, not 1.
    h.state.simTime += 2; // 102 > expiry 101.5
    h.state.tick += 1; // 1002: fresh claim key
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 2, 'same body fires again after cooldown expiry');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f3) volatile seen-set reset (:564): same thrown hull detonates again in run 2', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_volatile_hulls');
    // volatileReceipt is a thrown-body contact (player actor, massline_throw tag,
    // otherId = thrown rock): the volatile branch queues on it (L440-442).
    h.volatileReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'thrown-body receipt queues for volatile_hulls');
    h.director.update(1 / 60, h.state);
    const afterRun1 = h.impulses.length;
    assert.ok(afterRun1 >= 1, 'run1 blast delivers at least one impulse (bodies stand at the blast centre)');
    // Same-run control: applying added otherId to _volatileSeen (L467), so the
    // identical receipt is refused at the queue-time seen gate (L441) — the
    // seen-set is populated before teardown, which is what makes :564 load-bearing.
    h.volatileReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 0, 'same-run repeat suppressed by _volatileSeen');
    h.endRun();
    h.startRun(777, 'legendary_volatile_hulls');
    h.volatileReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1,
      'teardown cleared _volatileSeen (:564): the same otherId queues again in run 2');
    h.director.update(1 / 60, h.state);
    assert.ok(h.impulses.length > afterRun1, 'run2 blast fires again for the same thrown body');
    // Deleting _volatileSeen.clear() (:564) leaves otherId seen across the restart:
    // the run-2 receipt never queues (pending 0 above) and no run-2 blast fires.
    // The epoch increment still runs in that mutant, so the claim ledger is not
    // the separator here — the seen-set clear is.
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f4) epoch reset (:558): identical (wave,tick) fact applies again after reset, cooldown expired', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_bumper_walls');
    h.state.tick = 700;
    h.state.simTime = 0;
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'run-1 receipt claimed at (wave 1, tick 700) and fired');
    // Move past cooldown expiry (0 + 1.5) WITHOUT touching tick or wave, then replay
    // the identical receipt with no reset intervening: it queues (cooldown expired)
    // but the claim ledger refuses the identical key (wave:tick:epoch:target:...,
    // L578; runModifiers.js L443). This control proves the replayed fact is identical
    // and claim-blocked absent a reset.
    h.state.simTime += 10;
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'expired cooldown lets the identical receipt queue');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'control: identical key is claim-blocked with no reset intervening');
    // Reset only: waveCleared teardown increments _epoch (:558). Wave, tick, target
    // and simTime are all unchanged from the control replay, and cooldown is expired
    // in both worlds, so neither wave nor cooldown can separate the outcomes — the
    // epoch term in the key is the only difference. Deleting the increment (:558)
    // replays the identical claimed key and the claim ledger refuses it: total
    // stays 1, not 2.
    h.bus.emit('run:waveCleared', {});
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'identical receipt queues after reset (cooldown expired either way)');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 2, 'identical (wave,tick) fact applies after reset — only the epoch separates it from the blocked control');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f5) isCurrent lifetime term (:240): same-wave fresh-lifetime swap drops queued receipt, fresh receipt fires once', () => {
  const h = legendaryHarness();
  try {
    const run1 = h.startRun(4242, 'legendary_bumper_walls');
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'receipt queued pre-swap, stamped with run1 lifetime+wave (:457)');
    // Fresh run by direct replacement ONLY (companion style, power-interaction-outcomes
    // swarmPowers L202): a new run identity runSession has never stamped, so its lifetime
    // (runLifetime WeakMap, runSession.js L121) is null while run1's is the object stamped
    // at its commits (_commitRun L1743). Same wave 1, no bus event emitted — so no
    // teardown clears the queue and only the flush-time isCurrent filter can drop the
    // stale entry. (A bus-driven restart would clear pending at teardown instead, which
    // is what (c) already pins; that path cannot see this term.)
    const run2 = { ...run1, modifiers: structuredClone(run1.modifiers) };
    assert.equal(run2.wave, run1.wave, 'waves equal: the wave term alone cannot separate the outcomes');
    h.state.run = run2;
    assert.equal(h.director.legendaryState().pending, 1, 'swap alone clears nothing — no teardown was emitted');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 0, 'stale-lifetime receipt filtered at flush (:240), never applied');
    assert.equal(h.director.legendaryState().pending, 0, 'stale entry drained by the flush, not left queued');
    // Fresh receipt in the new run fires exactly once: same tick/wave/target/other/tag as
    // the stale entry (identical claim key), but the stale entry was filtered BEFORE
    // applyOne could claim it (runModifiers.js L509-512), so the key is still free, and
    // no cooldown was ever set for the target.
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'fresh receipt queues in the new lifetime');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'fresh receipt in the new lifetime fires once');
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'repeat inside the fresh cooldown stays once');
    // Mutant trace: deleting isCurrent (:240) — or dropping only its lifetime term and
    // keeping the wave term — leaves the wave-1 stale entry current at the first update
    // above: it applies (impulse 1, not 0) and sets the target cooldown, so the fresh
    // receipt then never queues. Both asserts fail under either mutant.
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f5w) isCurrent wave term (:240): same-lifetime wave mutation drops queued receipt, fresh wave-2 receipt fires once', () => {
  const h = legendaryHarness();
  try {
    const run = h.startRun(4242, 'legendary_bumper_walls');
    assert.equal(run.wave, 1, 'startRun stamps wave 1 through the real run path');
    assert.equal(h.state.run, run, 'the returned run is the live run receipts stamp from');
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'receipt queued pre-mutation, stamped meta.wave=1 + run lifetime (:457)');
    // Same-object wave mutation ONLY: no replacement object, so the runLifetime
    // WeakMap value is identical at queue and flush; no bus emit, so no
    // run:waveCleared/run:started teardown clears pending (teardown is what (c)/(f)
    // already pin, and that path cannot see the wave term). Only the flush-time
    // isCurrent wave comparison can drop the stale entry.
    run.wave = 2;
    assert.equal(h.state.run, run, 'still the same run object: lifetime term unchanged');
    assert.equal(run.wave, 2);
    assert.equal(h.director.legendaryState().pending, 1, 'mutation alone clears nothing — no teardown was emitted');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 0, 'stale-wave receipt filtered at flush (:240), never applied');
    assert.equal(h.director.legendaryState().pending, 0, 'stale entry drained by the flush, not left queued');
    // Fresh receipt in wave 2 fires exactly once: stamped meta.wave=2, and the stale
    // entry was filtered before applyOne could claim its key (runModifiers.js
    // L509-512) or set the target cooldown, so nothing blocks it.
    h.bumperReceipt(h.target.id);
    assert.equal(h.director.legendaryState().pending, 1, 'fresh receipt queues at wave 2');
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'fresh wave-2 receipt fires exactly once');
    assert.equal(h.impulses[0].entityId, h.target.id);
    h.bumperReceipt(h.target.id);
    h.director.update(1 / 60, h.state);
    assert.equal(h.impulses.length, 1, 'repeat inside the fresh cooldown stays once');
    // Mutant trace: deleting only `entry.meta.wave === wave` from isCurrent (:240)
    // leaves the lifetime term, which still matches (same run object mutated, entry
    // and flush read the same runLifetime(run)), so the wave-1 entry passes the
    // filter at the first update above, applies (impulse 1, not 0) and sets the
    // target cooldown (:504), after which the fresh receipt never queues.
    // Companions cannot see this mutant: (f5) holds wave equal and separates on
    // lifetime alone; (c)/(f)/(g) drop queued work through bus teardown
    // clearPending before any flush; (f2)/(f3)/(f4)/(f6) never change wave between
    // queue and flush, so the wave term is true with or without the mutant.
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(f6) volatile apply-time seen gate (:462): same thrown hull, two targets queued pre-flush — exactly one blast', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_volatile_hulls');
    // Stand the thrown rock (id 3) clear of the blast centre so the blast recipients are
    // exactly the two ships at {0,0}; the receipts are unaffected (their point comes from
    // the target bodies, :439).
    h.state.entities.get(3).pos = { x: 500, z: 0 };
    h.volatileReceipt(h.target.id);
    h.volatileReceipt(h.target2.id);
    // Derivation: both receipts name the SAME thrown hull (otherId = rock 3) against
    // DIFFERENT targets, at the same tick/wave/epoch. The queue-time gate (:441) tests
    // _volatileSeen, which is only populated at apply (:467) — nothing has applied yet, so
    // both queue. Their claim keys differ only by target (_factKey tow parts, :455-456:
    // target 2 vs 4), so the pipeline claims both at flush (runModifiers.js L442-456) and
    // only the apply-time seen check (:462) can refuse the second.
    assert.equal(h.director.legendaryState().pending, 2, 'both receipts queued pre-flush: seen set still empty, claim keys distinct by target');
    h.director.update(1 / 60, h.state);
    assert.equal(h.director.legendaryState().pending, 0);
    // First fact applies: :462 misses, :467 marks rock 3 seen, one blast at {0,0} routes
    // one kinetic packet to each ship standing there (the player is skipped in onBody,
    // :476). Second fact: claim passes on its distinct key, but :462 hits the seen hull
    // and returns null before any blast is scheduled.
    assert.deepEqual(h.routed.map((r) => r.targetId), [h.target.id, h.target2.id],
      'exactly one blast: one routed packet per ship and no second blast');
    assert.ok(h.routed.every((r) => r.attackerId === 1 && r.origin.id === 'swarm_volatile_hulls'
      && r.packet.channels.kinetic === 34), 'packets are the player-attributed volatile blast (VOLATILE_DAMAGE :112)');
    // Mutant trace: deleting :462 lets the second fact apply again — seen.add is idempotent
    // (:467) and a second blast routes [2,4] a second time, so routed is [2,4,2,4], not the
    // [2,4] above. (f3) cannot see this mutant: its same-run repeat dies at the queue gate
    // (:441) before queueing; the zc companion repeat collapses on an identical claim key.
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

test('(g) brood deaths dedupe per round: re-emitted batch queues once, teardown clears it', () => {
  const h = legendaryHarness();
  try {
    h.startRun(4242, 'legendary_domino');
    const batch = { deaths: [{ key: 'brood:k1', pos: { x: 10, z: 10 } }, { key: 'brood:k2', pos: { x: 20, z: 20 } }] };
    h.bus.emit('swarm:broodDeathPositions', batch);
    h.bus.emit('swarm:broodDeathPositions', batch);
    assert.equal(h.director.legendaryState().pending, 2, '_seenBrood dedupes the re-emit (L310-313)');
    h.endRun();
    assert.equal(h.director.legendaryState().pending, 0, 'round end clears queued brood facts');
    h.startRun(777, 'legendary_domino');
    h.director.update(1 / 60, h.state);
    // No death facts carried into run2: shove seam (arena stub is null) and impulses stay 0.
    assert.equal(h.impulses.length, 0);
    h.bus.emit('swarm:broodDeathPositions', batch);
    assert.equal(h.director.legendaryState().pending, 2, 'same keys are new deaths in the new round');
  } finally {
    h.director.destroy();
    h.session.destroy();
  }
});

// ---------------------------------------------------------------------------
// (e) Tension cadence: fresh-1600 pins, 1 Hz decision gate, suspension freeze,
//     restore continuation, and a fresh instance restarting the exact cadence.
//     Derivations: freshState L36-52 (quiet/goal 65 voyage L19, command 0.08),
//     decision gate L185, activeS accrual L203, suspension L168-172, reentry L174-200.
// ---------------------------------------------------------------------------

test('(e) tension cadence pins: decision period, suspension freeze, restore, fresh restart', () => {
  const d = new TensionDirector({ now: 100 });
  const s0 = d.inspect({ includeTrace: false });
  assert.equal(s0.phase, 'quiet');
  assert.equal(s0.phaseGoalS, 65, 'voyage quiet goal (MOTIFS L19, freshState L40)');
  assert.equal(s0.activeS, 0);
  assert.equal(s0.policy, null);
  assert.deepEqual(s0.counters, { decisions: 0, facts: 0, ignoredFacts: 0, clockGaps: 0, skippedClockS: 0 });

  // First advance at construction time decides immediately (lastDecisionAt = now-1, L39):
  // sequence 0->1, activeS stays 0 (accrual only when sequence>0, L203).
  const r1 = d.advance(100, {});
  assert.equal(r1.policy.sequence, 1);
  assert.equal(r1.policy.phase, 'quiet');
  assert.equal(r1.policy.requested, 0.08, 'quiet target 0.08 clamped, command starts 0.08 (L24, L42)');
  assert.equal(r1.policy.combatRate, 0.15, 'quiet allows no combat (L287)');
  assert.equal(r1.policy.allowCombat, false);
  assert.equal(r1.policy.minGapS, 60);
  assert.equal(r1.policy.validUntil, 103, 'lease = issuedAt + policyLeaseS 3 (L14, L294)');
  assert.equal(d.inspect({ includeTrace: false }).activeS, 0);

  // Sub-second advance mints no decision (1 Hz cadence, L185).
  assert.equal(d.advance(100.5, {}), null);
  assert.equal(d.inspect({ includeTrace: false }).counters.decisions, 1);

  // Next decision at +1s: activeS 1, sequence 2, exactly one accrual.
  const r2 = d.advance(101, {});
  assert.equal(r2.policy.sequence, 2);
  assert.equal(d.inspect({ includeTrace: false }).activeS, 1);
  const snap = d.snapshot();

  // Suspension (survival round): no decisions, no active-time accrual (L168-172).
  assert.equal(d.advance(102, { eligible: false, suspension: 'survival' }), null);
  const suspended = d.inspect({ includeTrace: false });
  assert.equal(suspended.activeS, 1);
  assert.equal(suspended.counters.decisions, 2);
  assert.deepEqual(
    { enabled: suspended.policy.enabled, reason: suspended.policy.reason, validUntil: suspended.policy.validUntil },
    { enabled: false, reason: 'survival', validUntil: 102 },
  );

  // Reentry inside the same second: protective lease, still no minted decision (L190-198).
  assert.equal(d.advance(102.5, {}), null);
  const lease = d.inspect({ includeTrace: false }).policy;
  assert.equal(lease.enabled, true);
  assert.equal(lease.reason, 'reentry_grace');
  assert.equal(lease.sequence, 2);
  assert.equal(lease.validUntil, 105.5);
  assert.equal(d.inspect({ includeTrace: false }).counters.decisions, 2);

  // First full decision after the boundary: exactly +1 sequence, +1 activeS.
  const r3 = d.advance(103, {});
  assert.equal(r3.policy.sequence, 3);
  assert.equal(d.inspect({ includeTrace: false }).activeS, 2);

  // Restore continues the cadence exactly once — no replayed or skipped decision.
  const restored = new TensionDirector({ now: 101, snapshot: snap });
  assert.equal(restored.inspect({ includeTrace: false }).counters.decisions, 2);
  assert.equal(restored.inspect({ includeTrace: false }).activeS, 1);
  assert.equal(restored.advance(102, {}).policy.sequence, 3);
  assert.equal(restored.inspect({ includeTrace: false }).activeS, 2);

  // A fresh instance (the adapter's newGame/reset owner) restarts the identical cadence:
  // run2 at t=500 matches run1's first decision at t=100 values exactly.
  const fresh = new TensionDirector({ now: 500 });
  const f1 = fresh.advance(500, {});
  assert.equal(f1.policy.sequence, 1);
  assert.equal(f1.policy.requested, 0.08);
  assert.equal(f1.policy.combatRate, 0.15);
  assert.equal(fresh.inspect({ includeTrace: false }).activeS, 0);
});

// (e2) The adapter seam itself, through the real system: (e) above hand-passes
// {eligible:false} and hand-constructs fresh classes, so it never drives
// game:new -> newGame (systems/tensionDirector.js L195/L273) nor the survival
// suspension in tensionSuspensionReason (L19) that gates _observe (L222) and
// the entity:killed handler (L152). Both deletions must fail below.
test('(e2) tension adapter seam: game:new resets cadence; survival freezes decisions and kill facts', () => {
  const bus = createBus();
  const player = {
    id: 1, alive: true, hull: 100, hullMax: 100, shield: 0, shieldMax: 0, pos: { x: 0, z: 0 },
  };
  const state = {
    tick: 100, simTime: 100, mode: 'flight', playerId: 1,
    entities: new Map([[1, player]]),
    run: { kind: 'voyage', phase: 'active' },
  };
  const helpers = {};
  const sys = createTensionDirectorSystem();
  try {
    sys.init({ state, bus, helpers });
    const inspect = () => helpers.tensionDirector.inspect({ includeTrace: false });

    // Eligible flight through the adapter update(): seq1 at t=100, seq2/activeS1 at t=101.
    sys.update(1 / 60);
    assert.equal(inspect().counters.decisions, 1);
    state.simTime = 101;
    state.tick = 101;
    sys.update(1 / 60);
    assert.equal(inspect().counters.decisions, 2);
    assert.equal(inspect().activeS, 1);

    // Control: an eligible kill reaches _observe via the entity:killed handler and counts.
    bus.emit('entity:killed', { id: 2, killerId: 1 });
    assert.equal(inspect().counters.facts, 1, 'eligible kill fact counted before reset');

    // Ordinary New Game through the real seam, same synchronous turn (no tick between):
    // game:new -> newGame -> _reset must mint a fresh engine at the current simTime.
    // Deleting the handler (L195) or no-oping newGame (L273) leaves decisions 2,
    // facts 1, activeS 1 and the old policy in place — every field below differs.
    bus.emit('game:new', {});
    const reset = inspect();
    assert.deepEqual(
      {
        decisions: reset.counters.decisions, facts: reset.counters.facts,
        activeS: reset.activeS, phase: reset.phase, phaseGoalS: reset.phaseGoalS, policy: reset.policy,
      },
      { decisions: 0, facts: 0, activeS: 0, phase: 'quiet', phaseGoalS: 65, policy: null },
      'game:new resets sequence/activeS/phase to fresh rather than inheriting the prior run',
    );

    // Cadence restarts exactly: update at the reset instant mints seq1/activeS0,
    // the next second seq2/activeS1 (a no-reset mutant sits at seq2/activeS1 then seq3/activeS2).
    sys.update(1 / 60);
    assert.equal(inspect().counters.decisions, 1, 'first decision after newGame restarts at sequence 1');
    assert.equal(inspect().activeS, 0);
    assert.equal(inspect().policy.sequence, 1);
    state.simTime = 102;
    state.tick = 102;
    sys.update(1 / 60);
    assert.equal(inspect().counters.decisions, 2);
    assert.equal(inspect().activeS, 1);
    bus.emit('entity:killed', { id: 2, killerId: 1 });
    assert.equal(inspect().counters.facts, 1, 'fresh dedupe window counts the new run kill once');

    // Survival state through the same adapter: tensionSuspensionReason returns
    // 'survival' (L19), so update() advances ineligible (no decision, no activeS
    // accrual) and _observe drops kill facts before they reach the engine.
    // Removing the survival line makes t=103 mint seq3/activeS2 and both kills count.
    state.run = { kind: 'survival', phase: 'active' };
    state.simTime = 103;
    state.tick = 103;
    sys.update(1 / 60);
    bus.emit('entity:killed', { id: 3, killerId: 1 });
    bus.emit('entity:killed', { id: 4, killerId: 1 });
    state.simTime = 104;
    state.tick = 104;
    sys.update(1 / 60);
    const frozen = inspect();
    assert.deepEqual(
      {
        decisions: frozen.counters.decisions, facts: frozen.counters.facts,
        ignoredFacts: frozen.counters.ignoredFacts, activeS: frozen.activeS,
      },
      { decisions: 2, facts: 1, ignoredFacts: 0, activeS: 1 },
      'survival freezes decisions and kill facts — nothing accrues across the round',
    );
    assert.deepEqual(
      {
        enabled: frozen.policy.enabled, reason: frozen.policy.reason, validUntil: frozen.policy.validUntil,
      },
      { enabled: false, reason: 'survival', validUntil: 104 },
      'survival publishes a disabled survival policy, not an eligible one',
    );
  } finally {
    sys.destroy();
  }
});
