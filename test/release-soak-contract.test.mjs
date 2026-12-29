// Focused release-soak contract tests (Milestone 6 / SPEC2/08).
//
// Proves:
//   1. deterministic repeat (same seed → identical digest)
//   2. reload hash equality path
//   3. bounded growth guards
//   4. failure reporting (fail-closed injections)
//   5. --quick completion
//   6. no ambient process termination

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { factions } from '../src/systems/factions.js';
import { validateContextLoss } from '../scripts/lib/releaseSoakContracts.mjs';

import {
  RELEASE_SOAK_RECEIPT_SCHEMA,
  REQUIRED_PHASES,
  HEADLESS_BUDGETS,
  validateReceipt,
  detectMonotonicGrowth,
  watchListenerRegistrations,
  assertStaticLauncherContracts,
  assertStaticTimeEffectsContracts,
  sha256Hex,
} from '../scripts/lib/releaseSoakReceipts.mjs';
import {
  runReleaseSoakSession,
  runReleaseSoakCampaign,
  createProcessRegistry,
  compareSaveReloadPayloads,
  modeConfig,
  digestForCompare,
} from '../scripts/lib/releaseSoakSession.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CHECK = path.join(ROOT, 'scripts', 'check-release-soak.mjs');

test('soak distinguishes the faction kill reactions from a second live copy of each reaction', t => {
  const bus = createBus();
  const duplicates = watchListenerRegistrations(bus);
  const ctx = { bus, state: createGameState(47) };
  const a = Object.create(factions), b = Object.create(factions);
  t.after(() => { b.destroy(); a.destroy(); });
  a.init(ctx);
  a.init(ctx);
  const kills = bus._listeners.get('entity:killed');
  assert.equal(kills.size, 3);
  assert.deepEqual(duplicates(), []);
  b.init(ctx);
  const repeated = duplicates().filter(row => row.event === 'entity:killed');
  assert.deepEqual(repeated.map(row => row.count), [2, 2, 2]);
  b.destroy();
  assert.deepEqual(duplicates(), []);
  a.destroy();
  assert.equal(bus._listeners.size, 0);
});

test('context-loss contract rejects rAF and a static image without advancing world pixels', () => {
  const context = { available: true, lostEvent: true, restoredEvent: true, meshResourceReady: true,
    pixelProof: true, frameAdvanced: true, worldSubmissionAdvanced: true, recovered: true,
    meshRetained: true, before: false, after: false,
    pixelAdvancement: { pass: true, width: 1440, height: 900, sampleWidth: 96, sampleHeight: 54,
      firstWorldSubmittedFrames: 10, secondWorldSubmittedFrames: 12, worldFrameDelta: 2,
      firstNonblank: true, secondNonblank: true, changedPixels: 3 },
    tailAdvancement: { pass: true, start: { tick: 100, worldSubmittedFrames: 12 },
      end: { tick: 110, worldSubmittedFrames: 20 }, tickDelta: 10, worldFrameDelta: 8 } };
  const failures = [];
  validateContextLoss(context, failures);
  assert.deepEqual(failures, []);
  for (const pixelAdvancement of [null, { ...context.pixelAdvancement, changedPixels: 0 },
    { ...context.pixelAdvancement, worldFrameDelta: 0 }, { ...context.pixelAdvancement, secondNonblank: false }]) {
    const rejected = [];
    validateContextLoss({ ...context, pixelAdvancement }, rejected);
    assert.ok(rejected.length > 0);
  }
  const noTailProgress = [];
  validateContextLoss({ ...context, tailAdvancement: { ...context.tailAdvancement, worldFrameDelta: 0 } }, noTailProgress);
  assert.ok(noTailProgress.length > 0);
});

// ── schema / static ──────────────────────────────────────────────────────────

test('modeConfig exposes quick and full budgets', () => {
  const quick = modeConfig('quick');
  const full = modeConfig('full');
  assert.equal(quick.mode, 'quick');
  assert.equal(full.mode, 'full');
  assert.ok(quick.totalSimSeconds < 120, 'quick must stay CI-short');
  assert.ok(full.totalSimSeconds >= 30 * 60, 'full must cover ≥30 sim-minutes');
  assert.ok(full.totalSimSeconds <= 60 * 60, 'full must stay within 60 sim-minutes');
  for (const phase of REQUIRED_PHASES) {
    assert.ok(quick.phaseTicks[phase] > 0, `quick missing ticks for ${phase}`);
    assert.ok(full.phaseTicks[phase] > 0, `full missing ticks for ${phase}`);
  }
});

test('static launcher contracts pass without spawning a browser', () => {
  const result = assertStaticLauncherContracts(ROOT);
  assert.equal(result.pass, true, result.failures.join('; '));
});

test('static time-effects contracts pass', () => {
  const result = assertStaticTimeEffectsContracts(ROOT);
  assert.equal(result.pass, true, result.failures.join('; '));
});

// ── deterministic repeat ─────────────────────────────────────────────────────

test('same seed produces identical session digests (deterministic repeat)', () => {
  const a = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT });
  const b = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT });
  assert.equal(a.schema, RELEASE_SOAK_RECEIPT_SCHEMA);
  assert.equal(a.hash, b.hash, `digest mismatch:\n${JSON.stringify(digestForCompare(a), null, 2)}\nvs\n${JSON.stringify(digestForCompare(b), null, 2)}`);
  assert.equal(a.ticks, b.ticks);
  assert.deepEqual(a.eventCounts.byType, b.eventCounts.byType);
  assert.equal(a.pass, true, a.failures.join('; '));
  assert.equal(b.pass, true, b.failures.join('; '));
});

// ── save/reload equality ─────────────────────────────────────────────────────

test('save/reload path reports hash equivalence', () => {
  const receipt = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT });
  assert.equal(receipt.saveReload.performed, true, 'save/reload phase must run');
  assert.equal(receipt.saveReload.equivalence, true, `save/reload failed: ${JSON.stringify(receipt.saveReload)}`);
  assert.ok(receipt.saveReload.beforeHash, 'beforeHash required');
  assert.ok(receipt.saveReload.afterHash, 'afterHash required');
  assert.match(receipt.saveReload.beforeHash, /^[a-f0-9]{64}$/i);
  assert.equal(receipt.saveReload.observedAfterHash, receipt.saveReload.beforeHash,
    'the semantic durable-state hash must match across restore');
  assert.equal(receipt.saveReload.comparison, 'durable_state_and_allocator_reconciliation');
  assert.equal(receipt.saveReload.reloadProof, 'stable_durable_state_allocator_reconciliation');
  assert.equal(receipt.saveReload.allocatorReconciliation.pass, true);
  assert.equal(receipt.saveReload.divergentPaths.length, 0, 'durable gameplay fields remain exact');
  assert.ok(receipt.saveReload.rawBeforeHash && receipt.saveReload.rawAfterHash,
    'raw serialized hashes remain available beside semantic equivalence');
  assert.ok(receipt.saveReload.rawDivergentPaths.length > 0,
    'raw allocator differences are retained as evidence');
  // Lifetime numbers, ids for re-minted bodies, first-load fills and seconds-long ecology alarms.
  const loadRewrites = /^\$\.(entities\.(freeIds|nextEntityId|nextOccupantGeneration|player\.occupantGeneration|persistent\.\d+\.(occupantGeneration|flags\.persistent))|settings\.controls\.oneSetOfKeysVersion|worldNews|world\.alienEcology\.sites\.\w+\.(signals|fleeWave))(\.|$)/;
  assert.deepEqual(receipt.saveReload.rawDivergentPaths.filter((path) => !loadRewrites.test(path)), [],
    'unexpected raw save drift');
});

test('save/reload semantic comparison rejects allocator corruption and durable cargo/stat drift', () => {
  const entity = { id: 2, occupantGeneration: 8 };
  const state = {
    entities: new Map([[2, entity]]),
    entityList: [entity],
    world: {},
  };
  const before = {
    player: { credits: 500, cargo: { items: { cmdty_ore_iron: 1 } } },
    encounterDirector: { stats: { fired: 4 } },
    entities: { freeIds: [3, 2, 1], nextEntityId: 4, nextOccupantGeneration: 7 },
  };
  const after = {
    player: { credits: 500, cargo: { items: { cmdty_ore_iron: 1 } } },
    encounterDirector: { stats: { fired: 4 } },
    entities: { freeIds: [3, 1], nextEntityId: 4, nextOccupantGeneration: 9 },
  };
  assert.equal(compareSaveReloadPayloads(before, after, state).equivalence, true,
    'filtering the now-live id and advancing the lifetime fence is a valid restore');

  for (const freeIds of [[1], [3, 1, 9], [1, 3]]) {
    const result = compareSaveReloadPayloads(before, {
      ...after, entities: { ...after.entities, freeIds },
    }, state);
    assert.equal(result.allocatorReconciliation.pass, false, `invalid free list ${JSON.stringify(freeIds)}`);
    assert.equal(result.equivalence, false);
  }
  const duplicateKeptId = compareSaveReloadPayloads(before, {
    ...after, entities: { ...after.entities, freeIds: [3, 3, 1] },
  }, state);
  assert.equal(duplicateKeptId.allocatorReconciliation.freeIdsMatch, false);
  assert.equal(duplicateKeptId.allocatorReconciliation.afterFreeIdsValid, false);
  assert.equal(duplicateKeptId.equivalence, false);

  const duplicatePresentOnBothSides = compareSaveReloadPayloads({
    ...before, entities: { ...before.entities, freeIds: [3, 3, 2, 1] },
  }, {
    ...after, entities: { ...after.entities, freeIds: [3, 3, 1] },
  }, state);
  assert.equal(duplicatePresentOnBothSides.allocatorReconciliation.freeIdsMatch, true,
    'matching corrupt lists still fail allocator validity');
  assert.equal(duplicatePresentOnBothSides.allocatorReconciliation.freeIdsValid, false);
  assert.equal(duplicatePresentOnBothSides.equivalence, false);

  const invalidFreeId = compareSaveReloadPayloads({
    ...before, entities: { ...before.entities, freeIds: [3, 0, 2, 1] },
  }, {
    ...after, entities: { ...after.entities, freeIds: [3, 0, 1] },
  }, state);
  assert.equal(invalidFreeId.allocatorReconciliation.freeIdsMatch, true,
    'matching invalid ids still fail allocator validity');
  assert.equal(invalidFreeId.allocatorReconciliation.freeIdsValid, false);
  assert.equal(invalidFreeId.equivalence, false);

  const invalidAllocatorShape = compareSaveReloadPayloads(before, {
    ...after, entities: { ...after.entities, nextEntityId: 0, nextOccupantGeneration: 0 },
  }, state);
  assert.equal(invalidAllocatorShape.allocatorReconciliation.afterNextEntityIdValid, false);
  assert.equal(invalidAllocatorShape.allocatorReconciliation.afterGenerationValid, false);
  assert.equal(invalidAllocatorShape.equivalence, false);
  const cargoDrift = compareSaveReloadPayloads(before, {
    ...after, player: { credits: 500, cargo: { items: { cmdty_ore_iron: 2 } } },
  }, state);
  assert.equal(cargoDrift.equivalence, false, 'durable cargo changes remain a hard mismatch');
  const statsDrift = compareSaveReloadPayloads(before, {
    ...after, encounterDirector: { stats: { fired: 5 } },
  }, state);
  assert.equal(statsDrift.equivalence, false, 'durable encounter stats changes remain a hard mismatch');
  const allocatorCursorDrift = compareSaveReloadPayloads(before, {
    ...after, entities: { ...after.entities, nextEntityId: 5 },
  }, state);
  assert.equal(allocatorCursorDrift.allocatorReconciliation.nextEntityIdStable, false);
  assert.equal(allocatorCursorDrift.equivalence, false, 'the next numeric entity id must remain exact');
});

// ── bounded growth ───────────────────────────────────────────────────────────

test('quick soak stays within entity/event ceilings', () => {
  const receipt = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT });
  assert.ok((receipt.eventCounts.total | 0) <= HEADLESS_BUDGETS.maxEventTotal);
  assert.ok((receipt.highWater.entityDrift | 0) <= HEADLESS_BUDGETS.maxEntitiesOverBaseline,
    `entity drift ${receipt.highWater.entityDrift}`);
  const mono = detectMonotonicGrowth(receipt.highWaterSamples || []);
  assert.equal(mono.length, 0, `unexpected monotonic growth: ${JSON.stringify(mono)}`);
  assert.equal(receipt.memory.claimsBrowserGpuFps, false);
  assert.equal(receipt.performance.claimsBrowserGpuFps, false);
});

test('detectMonotonicGrowth flags strictly rising series', () => {
  const samples = [
    { entities: 10, ships: 1, projectiles: 0, deferredEvents: 0 },
    { entities: 14, ships: 2, projectiles: 1, deferredEvents: 0 },
    { entities: 20, ships: 3, projectiles: 2, deferredEvents: 0 },
    { entities: 30, ships: 4, projectiles: 3, deferredEvents: 0 },
    { entities: 40, ships: 5, projectiles: 4, deferredEvents: 0 },
  ];
  const findings = detectMonotonicGrowth(samples);
  assert.ok(findings.some((f) => f.key === 'entities'), 'must flag entity ramp');
});

// ── failure reporting ────────────────────────────────────────────────────────

test('failure injection is fail-closed and reported', () => {
  const boom = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT, failInject: 'unhandled_error' });
  assert.equal(boom.pass, false, 'injected error must fail the receipt');
  assert.ok(boom.unhandledErrors.length >= 1);
  assert.ok(boom.failures.some((f) => /unhandled/i.test(f)));

  const saveFail = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT, failInject: 'save_divergence' });
  assert.equal(saveFail.pass, false);
  assert.equal(saveFail.saveReload.equivalence, false);
  assert.ok(saveFail.failures.some((f) => /save\/reload|divergence/i.test(f)));

  const growth = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT, failInject: 'growth' });
  assert.equal(growth.pass, false);
  assert.ok(growth.failures.some((f) => /entity|growth|monotonic/i.test(f)));

  for (const [failInject, pattern] of [
    ['non_finite_state', /non-finite/i],
    ['mission_deadlock', /mission.*deadlock/i],
    ['encounter_deadlock', /encounter.*deadlock/i],
    ['performance_drift', /performance.*drift/i],
  ]) {
    const receipt = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT, failInject });
    assert.equal(receipt.pass, false, `${failInject} must fail closed`);
    assert.ok(receipt.failures.some((failure) => pattern.test(failure)),
      `${failInject} must report its exact gate: ${JSON.stringify(receipt.failures)}`);
  }
});

test('validateReceipt rejects GPU FPS claims and missing phases', () => {
  const good = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT });
  const ok = validateReceipt(good, { mode: 'quick' });
  assert.equal(ok.pass, true, ok.failures.join('; '));

  const forged = {
    ...good,
    memory: { ...good.memory, claimsBrowserGpuFps: true },
    pass: true,
    failures: [],
  };
  const badGpu = validateReceipt(forged, { mode: 'quick' });
  assert.equal(badGpu.pass, false);
  assert.ok(badGpu.failures.some((f) => /GPU FPS/i.test(f)));

  const missingPhase = {
    ...good,
    phasesCompleted: REQUIRED_PHASES.filter((p) => p !== 'death_recovery'),
    pass: true,
    failures: [],
  };
  const badPhase = validateReceipt(missingPhase, { mode: 'quick' });
  assert.equal(badPhase.pass, false);
  assert.ok(badPhase.failures.some((f) => /death_recovery/.test(f)));
});

// ── phase coverage ───────────────────────────────────────────────────────────

test('quick session completes all required phases and mode transitions', () => {
  const receipt = runReleaseSoakSession({ seed: 109, mode: 'quick', root: ROOT });
  for (const phase of REQUIRED_PHASES) {
    assert.ok(receipt.phasesCompleted.includes(phase), `missing phase ${phase}`);
  }
  assert.ok(receipt.modeTransitions.length >= 2, 'must record mode transitions');
  assert.ok(receipt.modeTransitions.some((m) => m.reason === 'new_game'));
  assert.ok(receipt.modeTransitions.some((m) => m.reason === 'dock' || m.to === 'docked'));
  assert.ok(receipt.ticks > 100);
  assert.equal(receipt.stateIntegrity?.nonFinite?.length, 0, 'healthy soak has only finite numeric state');
  assert.ok(receipt.stateIntegrity?.samplesChecked > 0, 'finite-state scan must run during the route');
  assert.equal(receipt.liveness?.mission?.started, true, 'canonical mission authority must start a contract');
  assert.equal(receipt.liveness?.mission?.progressed, true, 'the contract must receive objective progress');
  assert.equal(receipt.liveness?.mission?.resolved, true, 'the contract must resolve');
  assert.equal(receipt.liveness?.mission?.deadlocked, false);
  assert.equal(receipt.liveness?.encounter?.started, true, 'encounter director must leave its pending state');
  assert.equal(receipt.liveness?.encounter?.progressed, true, 'encounter phase/stats must advance');
  assert.equal(receipt.liveness?.encounter?.deadlocked, false);
  assert.equal(receipt.performance?.catastrophicDrift, false);
  assert.ok(receipt.performance?.ticksPerSecond >= receipt.performance?.minimumTicksPerSecond,
    `headless throughput ${receipt.performance?.ticksPerSecond} below catastrophic floor ${receipt.performance?.minimumTicksPerSecond}`);
});

// ── process ownership ────────────────────────────────────────────────────────

test('session does not spawn children or kill ambient processes', () => {
  const registry = createProcessRegistry();
  // Simulate an ambient foreign PID the soak must never claim.
  registry.recordKill(999001);
  assert.equal(registry.foreignKills, 1);

  const clean = createProcessRegistry();
  const receipt = runReleaseSoakSession({ seed: 47, mode: 'quick', root: ROOT, processRegistry: clean });
  assert.equal(clean.spawned.length, 0, 'headless soak must not spawn OS children');
  assert.equal(clean.foreignKills, 0, 'must not terminate ambient processes');
  assert.equal(receipt.processOwnership.foreignKills, 0);
  assert.equal(receipt.pass, true, receipt.failures.join('; '));
});

// ── campaign + CLI --quick ───────────────────────────────────────────────────

test('runReleaseSoakCampaign quick is deterministic across dual runs', () => {
  const campaign = runReleaseSoakCampaign({ mode: 'quick', root: ROOT, seeds: [47] });
  assert.equal(campaign.pass, true, campaign.failures.join('; '));
  assert.equal(campaign.runs.length, 1);
  assert.equal(campaign.runs[0].deterministic, true);
});

test('--quick CLI completes with exit 0 and writes a receipt', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'sf-release-soak-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const receiptOut = path.join(folder, 'receipt.json');
  const child = spawn(process.execPath, [CHECK, '--quick', '--seed', '47', '--receipt', receiptOut], {
    cwd: ROOT,
    env: { ...process.env, NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, `CLI failed:\nstdout=${stdout}\nstderr=${stderr}`);
  assert.match(stdout, /PASS in quick mode/);
  assert.doesNotMatch(stdout + stderr, /browser GPU FPS|claimsBrowserGpuFps.:true/i);

  const receipt = JSON.parse(await readFile(receiptOut, 'utf8'));
  assert.equal(receipt.schema, RELEASE_SOAK_RECEIPT_SCHEMA);
  assert.equal(receipt.pass, true, (receipt.failures || []).join('; '));
  assert.equal(receipt.mode, 'quick');
  assert.ok(sha256Hex('x').length === 64);
});
