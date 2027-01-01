import { resetCombatInputMode } from '../src/core/newGameBoot.js';
// CRU-002 — orthogonal run envelope contract (PQ-133 / §27.1–§27.4).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import {
  RUN_OUTCOMES,
  RUN_PHASES,
  RUN_PHASE_TRANSITIONS,
  canTransition,
  createRunState,
  validateRunState,
} from '../src/core/runState.js';
import {
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
} from '../src/runtime/authoritativeSystemManifest.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { runSession } from '../src/systems/runSession.js';
import { normalizeSwarmResume, recordRulesFor } from '../src/systems/survivalRecords.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createBus } from '../src/core/eventBus.js';

const EXPECTED_PHASES = Object.freeze([
  'inactive', 'loadout', 'arena_intro', 'wave_intro', 'active',
  'cleanup', 'draft', 'refit', 'victory', 'ended',
]);

const EXPECTED_RUN_KEYS = Object.freeze([
  'schemaVersion', 'kind', 'ruleset', 'seed', 'arenaId', 'phase', 'retireToken', 'wave', 'block', 'act',
  'wavePlanId', 'threatBudget', 'spawnedThreat', 'resolvedThreat', 'credits', 'xp', 'level',
  'score', 'style', 'modifiers', 'draftHistory', 'shopHistory', 'arenaMutators', 'buildCode',
  'result', 'practice', 'telemetry',
]);

const ILLEGAL_TRANSITIONS = Object.freeze([
  ['inactive', 'active'],
  ['active', 'refit'],
  ['ended', 'active'],
  ['victory', 'wave_intro'],
  ['loadout', 'cleanup'],
  ['draft', 'draft'],
]);

const FULL_DRIVE = Object.freeze([
  { expectedPhase: 'loadout', nextPhase: 'arena_intro', reason: 'ready', tick: 1 },
  { expectedPhase: 'arena_intro', nextPhase: 'wave_intro', reason: 'intro_done', tick: 2 },
  { expectedPhase: 'wave_intro', nextPhase: 'active', reason: 'wave_start', tick: 3 },
  { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 4 },
  { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 'draft_open', tick: 5 },
  { expectedPhase: 'draft', nextPhase: 'wave_intro', reason: 'pick_done', tick: 6 },
  { expectedPhase: 'wave_intro', nextPhase: 'active', reason: 'wave_start', tick: 7 },
  { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 8 },
  { expectedPhase: 'cleanup', nextPhase: 'refit', reason: 'refit_open', tick: 9 },
  { expectedPhase: 'refit', nextPhase: 'victory', reason: 'act_complete', tick: 10 },
]);

function jsonRoundTrip(value) {
  return JSON.parse(JSON.stringify(value));
}

function walkObjects(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  if (Array.isArray(value)) {
    for (const item of value) walkObjects(item, visit);
    return;
  }
  for (const key of Object.keys(value)) walkObjects(value[key], visit);
}

function bootSession(seed = 1) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, emitted };
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

test('createRunState() is inactive adventure JSON with schemaVersion 1', () => {
  const run = createRunState();
  assert.equal(run.schemaVersion, 1);
  assert.equal(run.kind, 'adventure');
  assert.equal(run.phase, 'inactive');
  assert.deepEqual(jsonRoundTrip(run), run);
});

test('createRunState({ kind, ruleset, seed }) carries those values', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  assert.equal(run.kind, 'survival');
  assert.equal(run.ruleset, 'scored');
  assert.equal(run.seed, 7);
  assert.equal(run.phase, 'inactive');
});

test('RUN_PHASES is frozen and matches §27.4 order', () => {
  assert.ok(Object.isFrozen(RUN_PHASES));
  assert.deepEqual([...RUN_PHASES], [...EXPECTED_PHASES]);
});

test('validateRunState rejects unknown phase, schema, kind, seed, and non-JSON', () => {
  const base = createRunState();

  const unknownPhase = validateRunState({ ...base, phase: 'combat' });
  assert.equal(unknownPhase.ok, false);
  assert.ok(unknownPhase.issues.some((issue) => issue.includes('phase')));

  const missingSchema = { ...base };
  delete missingSchema.schemaVersion;
  const missing = validateRunState(missingSchema);
  assert.equal(missing.ok, false);
  assert.ok(missing.issues.some((issue) => issue.includes('schemaVersion')));

  const wrongSchema = validateRunState({ ...base, schemaVersion: 2 });
  assert.equal(wrongSchema.ok, false);
  assert.ok(wrongSchema.issues.some((issue) => issue.includes('schemaVersion')));

  const unknownKind = validateRunState({ ...base, kind: 'raid' });
  assert.equal(unknownKind.ok, false);
  assert.ok(unknownKind.issues.some((issue) => issue.includes('kind')));

  const nonIntegerSeed = validateRunState({ ...base, seed: 1.5 });
  assert.equal(nonIntegerSeed.ok, false);
  assert.ok(nonIntegerSeed.issues.some((issue) => issue.includes('seed')));

  const nonJson = validateRunState({ ...base, telemetry: { fn: () => 1 } });
  assert.equal(nonJson.ok, false);
  assert.ok(nonJson.issues.some((issue) => issue.includes('telemetry')));
});

test('validateRunState rejects incomplete objects and names the missing path', () => {
  const incomplete = validateRunState({
    schemaVersion: 1, kind: 'survival', phase: 'active', seed: 0,
  });
  assert.equal(incomplete.ok, false);
  assert.ok(incomplete.issues.some((issue) => issue.includes('wave') && issue.includes('missing')));
});

test('validateRunState never throws and reports circular', () => {
  const cyclic = createRunState();
  cyclic.telemetry.self = cyclic;
  let result;
  assert.doesNotThrow(() => {
    result = validateRunState(cyclic);
  });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.includes('circular')));
  assert.doesNotThrow(() => validateRunState(undefined));
  assert.doesNotThrow(() => validateRunState(1));
  assert.equal(validateRunState(undefined).ok, false);
});

test('validateRunState accepts a shared JSON object referenced by two fields', () => {
  const run = createRunState();
  const shared = { source: 'same-record' };
  run.telemetry.first = shared;
  run.telemetry.second = shared;

  const result = validateRunState(run);
  assert.equal(result.ok, true, result.issues.join('; '));
});

test('every §27.4 legal transition is accepted and six illegal ones are rejected', () => {
  assert.ok(Object.isFrozen(RUN_PHASE_TRANSITIONS));
  for (const from of Object.keys(RUN_PHASE_TRANSITIONS)) {
    assert.ok(Object.isFrozen(RUN_PHASE_TRANSITIONS[from]), `${from} adjacency is frozen`);
    for (const to of RUN_PHASE_TRANSITIONS[from]) {
      assert.equal(canTransition(from, to), true, `${from} → ${to} must be legal`);
    }
  }
  assert.equal(canTransition('active', 'draft'), true);
  assert.equal(canTransition('active', 'cleanup'), true);
  for (const [from, to] of ILLEGAL_TRANSITIONS) {
    assert.equal(canTransition(from, to), false, `${from} → ${to} must be illegal`);
  }
});

test('legacy run envelopes remain valid without inventing a retirement identity', () => {
  const { state, bus } = bootSession();
  const legacy = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  legacy.phase = 'active';
  delete legacy.retireToken;
  assert.equal(validateRunState(legacy).ok, true);
  for (const bad of [undefined, 0, -1, 1.5, '1']) {
    assert.equal(validateRunState({ ...legacy, retireToken: bad }).ok, false);
  }
  const incomplete = { ...legacy }; delete incomplete.wave;
  assert.equal(validateRunState(incomplete).ok, false, 'other required fields stay required');
  state.run = legacy;
  assert.equal(runSession.retire({ token: 1 }), false);
  runSession.transition({ expectedPhase: 'active', nextPhase: 'cleanup' });
  assert.equal(state.run.phase, 'cleanup');
  assert.equal(Object.hasOwn(state.run, 'retireToken'), false, 'live legacy state is not assigned a new identity');
  bus.emit('save:restoring', {});
  assert.equal(state.run.kind, 'adventure');
  assert.equal(state.run.phase, 'inactive');
  assert.equal(state.run.retireToken, null, 'Continue resets to the canonical fresh envelope');
});

test('createGameState(1).run exists, is inactive, and is fresh per call', () => {
  const a = createGameState(1);
  const b = createGameState(1);
  assert.ok(a.run);
  assert.equal(a.run.phase, 'inactive');
  assert.equal(a.run.kind, 'adventure');
  assert.equal(a.run.retireToken, null);
  assert.notEqual(a.run, b.run);
  assert.deepEqual(Object.keys(a.run), [...EXPECTED_RUN_KEYS]);
  const aNodes = [];
  const bNodes = [];
  walkObjects(a.run, (node) => aNodes.push(node));
  walkObjects(b.run, (node) => bNodes.push(node));
  assert.ok(aNodes.length > 0);
  assert.equal(aNodes.length, bNodes.length);
  for (let i = 0; i < aNodes.length; i++) {
    assert.notEqual(aNodes[i], bNodes[i]);
  }
});

test('runSession is init-only: in PRODUCTION_INIT_ORDER, absent from UPDATE_ORDER', () => {
  assert.ok(PRODUCTION_INIT_ORDER.includes('runSession'));
  assert.ok(!PRODUCTION_UPDATE_ORDER.includes('runSession'));
  const initSet = new Set(PRODUCTION_INIT_ORDER);
  const missing = PRODUCTION_UPDATE_ORDER.filter((id) => !initSet.has(id));
  assert.deepEqual(missing, []);
});

test('runSession is event-only and has no update method', () => {
  assert.equal(runSession.name, 'runSession');
  assert.notEqual(typeof runSession.update, 'function');
});

test('production Node runtime constructs with runSession among its systems', () => {
  const runtime = createAuthoritativeRuntime({
    profileId: 'production',
    nodeSafeOnly: true,
    createSimulation: false,
  });
  assert.ok(runtime);
  assert.ok(runtime.manifest);
  const systems = runtime.manifest.authoritativeSystems || [];
  assert.ok(systems.some((system) => system && system.name === 'runSession'));
  assert.ok(runtime.manifest.authoritativeSystemIds.includes('runSession'));
});

test('transition compare-and-swap rejects mismatched expectedPhase without mutate or emit', () => {
  const { state, bus, emitted } = bootSession(11);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  const begun = state.run;
  assert.equal(begun.phase, 'loadout');
  const before = jsonRoundTrip(begun);
  bus.emit('run:transitionRequested', {
    expectedPhase: 'active',
    nextPhase: 'cleanup',
    reason: 'stale',
    tick: 4,
  });
  assert.equal(state.run, begun);
  assert.equal(state.run.phase, 'loadout');
  assert.deepEqual(jsonRoundTrip(state.run), before);
  assert.ok(!emitted.some((entry) => entry.event === 'run:transitioned'));
});

test('successful begin emits run:started with the loadout payload', () => {
  const { state, bus, emitted } = bootSession(12);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  assert.equal(state.run.phase, 'loadout');
  const started = named(emitted, 'run:started');
  assert.equal(started.length, 1);
  assert.deepEqual(started[0].payload, {
    runToken: state.run.retireToken,
    schemaVersion: 1,
    kind: 'survival',
    ruleset: 'scored',
    seed: 7,
    phase: 'loadout',
    // Carried for survivalRun's first-run teaching beat (survivalRun._onStarted); false
    // unless the begin request asked for the round-zero lesson.
    openingLesson: false,
    // 5d31935b76: a fresh launch reports whether it restored a checkpoint, so the
    // Resume slot clear spares a resumed run's own slot.
    swarmResumed: false,
  });
});

test('begin is a no-op unless the live phase is inactive', () => {
  const { state, bus, emitted } = bootSession(13);
  bus.emit('run:beginRequested', { kind: 'survival', seed: 3 });
  const first = state.run;
  const startedCount = named(emitted, 'run:started').length;
  bus.emit('run:beginRequested', { kind: 'adventure', seed: 9 });
  assert.equal(state.run, first);
  assert.equal(state.run.kind, 'survival');
  assert.equal(state.run.seed, 3);
  assert.equal(named(emitted, 'run:started').length, startedCount);
});

test('each successful transition mutates phase and emits one matching run:transitioned', () => {
  const { state, bus, emitted } = bootSession(14);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  const beforeCount = named(emitted, 'run:transitioned').length;
  bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'arena_intro', reason: 'ready', tick: 1,
  });
  assert.equal(state.run.phase, 'arena_intro');
  const transitioned = named(emitted, 'run:transitioned');
  assert.equal(transitioned.length, beforeCount + 1);
  assert.deepEqual(transitioned[transitioned.length - 1].payload, {
    runToken: state.run.retireToken,
    previousPhase: 'loadout',
    phase: 'arena_intro',
    reason: 'ready',
    tick: 1,
  });
});

test('full drive emits the ordered run:transitioned pair sequence', () => {
  const { state, bus, emitted } = bootSession(15);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  for (const step of FULL_DRIVE) {
    bus.emit('run:transitionRequested', step);
  }
  assert.equal(state.run.phase, 'victory');
  const pairs = named(emitted, 'run:transitioned').map((entry) => [
    entry.payload.previousPhase, entry.payload.phase,
  ]);
  assert.deepEqual(pairs, FULL_DRIVE.map((step) => [step.expectedPhase, step.nextPhase]));
  for (let i = 0; i < FULL_DRIVE.length; i++) {
    const step = FULL_DRIVE[i];
    assert.deepEqual(named(emitted, 'run:transitioned')[i].payload, {
      runToken: state.run.retireToken,
      previousPhase: step.expectedPhase,
      phase: step.nextPhase,
      reason: step.reason,
      tick: step.tick,
    });
  }
});

test('end-from-inactive is a no-op', () => {
  const { state, bus, emitted } = bootSession(16);
  const before = jsonRoundTrip(state.run);
  bus.emit('run:endRequested', { outcome: 'victory', reason: 'premature', tick: 1 });
  assert.equal(state.run.phase, 'inactive');
  assert.deepEqual(jsonRoundTrip(state.run), before);
  assert.equal(named(emitted, 'run:ended').length, 0);
});

test('end twice emits run:ended once and unknown outcome is a no-op', () => {
  const { state, bus, emitted } = bootSession(17);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'arena_intro', reason: 'ready', tick: 1,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'arena_intro', nextPhase: 'wave_intro', reason: 'intro_done', tick: 2,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'wave_intro', nextPhase: 'active', reason: 'wave_start', tick: 3,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 4,
  });
  bus.emit('run:endRequested', { outcome: 'not-a-real-outcome', reason: 'nope', tick: 5 });
  assert.equal(state.run.phase, 'cleanup');
  assert.equal(named(emitted, 'run:ended').length, 0);

  bus.emit('run:endRequested', { outcome: 'victory', reason: 'act_complete', tick: 5 });
  assert.equal(state.run.phase, 'victory');
  const ended = named(emitted, 'run:ended');
  assert.equal(ended.length, 1);
  assert.deepEqual(ended[0].payload, {
    runToken: state.run.retireToken,
    tick: 5, wave: 0,
    outcome: 'victory',
    reason: 'act_complete',
    seed: 7,
    phase: 'victory',
    previousPhase: 'cleanup',
  });
  assert.ok(validateRunState(state.run).ok);

  bus.emit('run:endRequested', { outcome: 'victory', reason: 'again', tick: 6 });
  assert.equal(named(emitted, 'run:ended').length, 1);
  assert.equal(state.run.phase, 'victory');
  assert.ok(Object.isFrozen(RUN_OUTCOMES));
});

test('end coerces a function reason and NaN tick and the run still validates', () => {
  const { state, bus } = bootSession(18);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'arena_intro', reason: 'ready', tick: 1,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'arena_intro', nextPhase: 'wave_intro', reason: 'intro_done', tick: 2,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'wave_intro', nextPhase: 'active', reason: 'wave_start', tick: 3,
  });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 4,
  });
  bus.emit('run:endRequested', { outcome: 'victory', reason: () => {}, tick: Number.NaN });
  assert.equal(state.run.phase, 'victory');
  assert.equal(state.run.result.reason, null);
  assert.equal(state.run.result.tick, 0);
  assert.equal(validateRunState(state.run).ok, true);
});

test('newGame repairs {run:null} and no-ops when the run key is absent', () => {
  const { state } = bootSession(19);
  state.run = null;
  runSession.newGame();
  assert.equal(state.run.kind, 'adventure');
  assert.equal(state.run.phase, 'inactive');

  const empty = {};
  runSession.state = empty;
  runSession.newGame();
  assert.equal(Object.prototype.hasOwnProperty.call(empty, 'run'), false);
});

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('a fresh New Game boot clears a live survival run back to the adventure envelope', async () => {
  const host = await createSimTestHost({ seed: 20 });
  try {
    const { state, bus } = host;
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: 7 });
    assert.equal(state.run.kind, 'survival');
    await bootNewGame(host, 20, 'crucible-run-state-new-game');
    assert.equal(state.run.kind, 'adventure');
    assert.equal(state.run.phase, 'inactive');
  } finally { host.dispose(); }
});

test('a new-game boot resets combat input and calls the auto-target owner public reset seam', async () => {
  const host = await createSimTestHost({ seed: 47 });
  try {
    const { state } = host;
    const assist = host.registry.get('autoTargetAssist');
    assert.ok(assist && typeof assist.reset === 'function', 'production host owns the assist reset seam');
    let resetCalls = 0;
    const originalReset = assist.reset.bind(assist);
    assist.reset = () => { resetCalls += 1; return originalReset(); };
    // Stage into 'loading' first: that emits mode:changed, which the assist
    // owner also answers with a reset — scope the count to the boot rpc that
    // follows. Seed the dirty combat input after staging so the boot itself
    // (not the staging reset) is what clears it.
    await host.send(0, { kind: 'mode', mode: 'loading' });
    resetCalls = 0;
    state.input.autoFire = true;
    const reply = await host.send(0,
      { kind: 'rpc', id: 'crucible-input-reset-new-game', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    const ack = reply.rpcAcks?.find(row => row.id === 'crucible-input-reset-new-game');
    assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
    await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(resetCalls, 1, 'exactly one assist reset per new-game boot');
    assert.equal(state.input.autoFire, false);
  } finally { host.dispose(); }
});

test('worker input resets without looking up the main-side assist facade', () => {
  const workerState = {
    tick: 13,
    input: { autoFire: true },
  };
  let workerGetCalls = 0;
  resetCombatInputMode(workerState, {
    ctx: { simLane: 'worker' },
    get() { workerGetCalls += 1; return null; },
  });
  assert.equal(workerGetCalls, 0, 'main-side worker resets do not probe for a missing assist facade');
  assert.equal(workerState.input.autoFire, false);
});

test('PLAY-PRACTICE-STAYS-PRACTICE: a practice run saved through the live producer resumes as practice; an old save without the flag resumes as a normal run', () => {
  const practiceSlot = {
    wave: 3, seed: 1234, arenaId: 'helios_core', ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] },
    run: { wave: 2, practice: true },
  };
  const resume = normalizeSwarmResume(practiceSlot);
  assert.ok(resume, 'the practice slot normalizes');
  assert.equal(resume.practice, true, 'the producer lifts practice to the resume top level');
  const { state } = bootSession(1234);
  runSession.begin({ kind: 'survival', ruleset: SWARM_RULESET, seed: 1234, resume });
  assert.equal(state.run.practice, true, 'the resumed run is still practice');
  assert.equal(recordRulesFor({}, state.run).mode, 'practice', 'and it records as practice');

  const oldSlot = { ...practiceSlot, run: { wave: 2 } };
  const oldResume = normalizeSwarmResume(oldSlot);
  assert.ok(oldResume, 'the old slot normalizes');
  assert.equal(oldResume.practice, false, 'no flag on an old save');
  const again = bootSession(1234);
  runSession.begin({ kind: 'survival', ruleset: SWARM_RULESET, seed: 1234, resume: oldResume });
  assert.equal(again.state.run.practice, false, 'an old save resumes as a normal run');
  assert.notEqual(recordRulesFor({}, again.state.run).mode, 'practice');
});
