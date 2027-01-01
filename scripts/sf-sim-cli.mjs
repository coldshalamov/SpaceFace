#!/usr/bin/env node
// SpaceFace headless sim CLI seed. This is the first SG-01/SG-07 command surface:
// run a named scenario with an input tape, produce a canonical snapshot hash, and repeat-check it.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Stage-8 moved scenario reads behind the realm-fs seam (browser realms never
// touch disk); the node CLI is a disk host and installs it like the worker
// adapters do.
import { installRealmFs } from '../src/sim/runtime/simRealm.js';
installRealmFs({ readFileSync, resolve });

import { canonicalStringify, snapshotSimState } from '../src/core/simSnapshot.js';
import { DEFAULT_TRACE_EVENTS, createDeterministicEventTrace } from '../src/core/eventTrace.js';
import { readCombatTrace } from '../src/combat/trace.js';
import {
  TELEMETRY_ENVELOPE_SCHEMA,
  validateEvidenceDocument,
  formatEvidenceIssue,
} from '../src/contracts/evidenceSchemas.js';
import {
  hashSnapshot,
  loadScenarioContract,
  normalizePath,
  readJson,
  placeEntity,
  resolveScenarioEntity,
  update47aScenarioActorIntents,
} from '../src/sim/runtime/simScenarioDriver.js';
import { configure47aTacticalAI } from '../src/data/scenarios/47aLiveScene.js';
import { comparePersistentSnapshots, persistentSnapshot } from './lib/persistentSet.mjs';
import { watchReplayCaptures } from './lib/replayCapture.mjs';

const args = process.argv.slice(2);
const command = args[0] || 'help';
const scenario = args[1] || '';

if (command === 'help' || command === '--help' || command === '-h') usage(0);
if (!['run', 'inspect', 'compare', 'trace', 'profile'].includes(command)) usage(1, `Unknown command: ${command}`);
if (scenario !== '47a') usage(1, `Unknown scenario: ${scenario}`);

const inputPath = argValue('--inputs', 'test/47a.inputs.json');
const tape = readJson(inputPath);
assertEvidenceDocument(tape, inputPath);
const seed = readInt('--seed', tape.seed || 47);
const inspectTick = command === 'inspect' ? readRequiredInt('--tick') : null;
const ticks = inspectTick == null ? readInt('--ticks', Math.max(720, lastTapeTick(tape) + 360)) : inspectTick;
const repeat = command === 'run' ? readInt('--repeat', 1) : 1;
const reloadAt = readOptionalInt('--reload-at', null);
if (reloadAt != null && (reloadAt <= 0 || reloadAt >= ticks)) {
  throw new RangeError('--reload-at must be greater than 0 and less than --ticks');
}
const canonicalizeAt = readOptionalInt('--canonicalize-at', null);
const reloadTicks = readOptionalInt('--reload-ticks', null);
// Opt-in fork for checks that share a long deterministic prefix. Absent on every golden run.
const writeEnvelopePath = argValue('--write-envelope', null);
const loadEnvelopePath = argValue('--load-envelope', null);
const includeSnapshot = command === 'inspect' || hasFlag('--snapshot') || !hasFlag('--hash');
const expectPath = command === 'run' || command === 'compare' || command === 'profile' ? argValue('--expect', null) : null;
const expectedEnvelope = expectPath ? readJson(expectPath) : null;
if (expectedEnvelope) assertEvidenceDocument(expectedEnvelope, expectPath);
const traceEvents = command === 'trace' ? parseTraceEvents(argValue('--events', null)) : null;
const traceLimit = command === 'trace' ? readPositiveInt('--limit', 500) : null;
const physicsBackend = readPhysicsBackend('--physics-backend', 'rapier-dynamic');
const tacticalAI = true;
// Flight controller A/B: which production flight system drives the 47-A sim. The legacy controller
// pins the golden hash ca3eac66…; V3 writes force/torque through the physics authority via the
// generated propulsion kernel and produces a distinct hash (it stamps propulsionRuntime into data).
// Default 'legacy' keeps every existing check:sim* gate byte-identical.
const flightSystem = readFlightSystem('--flight-system', 'v3');
if (physicsBackend !== 'rapier-dynamic') usage(1, `production host requires --physics-backend rapier-dynamic (got ${physicsBackend})`);
if (flightSystem !== 'v3') usage(1, `production host requires --flight-system v3 or no --flight-system flag (got ${flightSystem})`);
const counterTetherProbe = readCounterTetherProbe('--counter-tether-probe', null);
const scenarioContractPath = argValue('--scenario-contract', 'src/data/scenarios/47a.scenario.json');
const scenarioContract = loadScenarioContract(scenarioContractPath);

if (command === 'inspect') {
  const inspected = await run47a({ seed, ticks, tape, reloadAt, canonicalizeAt, physicsBackend, tacticalAI, counterTetherProbe, flightSystem });
  const result = {
    schema: 'spaceface.sfSimInspectResult.v1',
    deterministic: true,
    command: 'inspect',
    scenario,
    seed,
    tick: ticks,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
    inputTape: inputPath.replace(/\\/g, '/'),
    reloadAt,
    scenarioContract: inspected.scenarioContract,
    sha256: inspected.sha256,
    metrics: inspected.metrics,
    traceSummary: inspected.traceSummary,
    snapshot: inspected.snapshot,
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else if (command === 'trace') {
  const traced = await run47a({
    seed, ticks, tape, reloadAt, canonicalizeAt: canonicalizeAt ?? reloadAt, traceEvents, traceLimit, includeTrace: true,
    physicsBackend, tacticalAI, counterTetherProbe, flightSystem,
    writeEnvelopePath, loadEnvelopePath,
    encounter: hasFlag('--scavenger-refusal'), towTarget: argValue('--tow-target', null),
  });
  // A resumed tail did not replay the opening tape, so the phase-0 counters stay at zero.
  if (!loadEnvelopePath) {
    assert47aPhase0Metrics(traced.metrics, { physicsBackend, counterTetherProbe, ...(reloadAt == null ? {} : { reloadAt }) });
  }
  const result = {
    schema: 'spaceface.sfSimTraceResult.v1',
    deterministic: true,
    command: 'trace',
    scenario,
    seed,
    ticks,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
    inputTape: inputPath.replace(/\\/g, '/'),
    reloadAt,
    scenarioContract: traced.scenarioContract,
    sha256: traced.sha256,
    metrics: traced.metrics,
    traceSummary: traced.traceSummary,
    trace: traced.trace,
    ...(traced.opening && { opening: traced.opening }),
    combatTraceSummary: summarizeCombatTrace(traced.combatTrace),
    combatTrace: traced.combatTrace,
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else if (command === 'profile') {
  const profiled = await profile47a({ seed, ticks, tape, reloadAt, canonicalizeAt: canonicalizeAt ?? reloadAt, physicsBackend, tacticalAI, counterTetherProbe, flightSystem });
  const run = profiled.run;
  assert47aPhase0Metrics(run.metrics, { physicsBackend, counterTetherProbe, ...(reloadAt == null ? {} : { reloadAt }) });
  if (expectedEnvelope) assertExpectedEnvelope(expectedEnvelope, run, { inputPath, seed, reloadAt });
  const result = {
    schema: 'spaceface.sfSimProfileResult.v1',
    deterministic: true,
    timingAuthoritative: false,
    command: 'profile',
    scenario,
    seed,
    ticks,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
    inputTape: inputPath.replace(/\\/g, '/'),
    expectedTelemetry: expectPath ? expectPath.replace(/\\/g, '/') : null,
    reloadAt,
    scenarioContract: run.scenarioContract,
    sha256: run.sha256,
    metrics: run.metrics,
    traceSummary: run.traceSummary,
    profile: profiled.profile,
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else if (command === 'compare') {
  if (reloadAt == null) usage(1, 'compare requires --reload-at');
  const baseline = await run47a({ seed, ticks, tape, canonicalizeAt: canonicalizeAt ?? reloadAt, physicsBackend, tacticalAI, counterTetherProbe, flightSystem });
  assert47aPhase0Metrics(baseline.metrics, { physicsBackend, counterTetherProbe });
  const candidate = await run47a({ seed, ticks, tape, reloadAt, physicsBackend, tacticalAI, counterTetherProbe, flightSystem });
  assert47aPhase0Metrics(candidate.metrics, { physicsBackend, reloadAt, counterTetherProbe });
  const comparison = await compareRuns(baseline, candidate, {
    expectedEnvelope,
    inputPath,
    seed,
    tape,
    ticks,
    reloadAt,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
  });
  const result = {
    schema: 'spaceface.sfSimCompareResult.v1',
    ok: comparison.ok,
    deterministic: true,
    command: 'compare',
    scenario,
    seed,
    ticks,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
    inputTape: inputPath.replace(/\\/g, '/'),
    expectedTelemetry: expectPath ? expectPath.replace(/\\/g, '/') : null,
    baseline: runSummary('uninterrupted', baseline),
    candidate: runSummary(`reload@${reloadAt}`, candidate),
    comparison,
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exitCode = comparison.ok ? 0 : 1;
} else {
  const runOptions = {
    seed, ticks, tape, physicsBackend, tacticalAI, counterTetherProbe, flightSystem,
    writeEnvelopePath, loadEnvelopePath,
  };
  const baseline = await run47a({ ...runOptions, canonicalizeAt: canonicalizeAt ?? reloadAt });
  if (!loadEnvelopePath) assert47aPhase0Metrics(baseline.metrics, { physicsBackend, counterTetherProbe });
  const first = reloadAt == null ? baseline : await run47a({ ...runOptions, reloadAt });
  if (!loadEnvelopePath) assert47aPhase0Metrics(first.metrics, { physicsBackend, reloadAt, counterTetherProbe });
  if (reloadAt != null) {
    const persistent = comparePersistentSnapshots(baseline.persistentAtCanonical, first.persistentAtReload);
    assert.equal(persistent.identical, true,
      `reload-at ${reloadAt} persistent set diverged: ${persistent.differences.join('; ')}`);
  }
  for (let i = 1; i < repeat; i++) {
    const next = await run47a({ ...runOptions, reloadAt });
    if (!loadEnvelopePath) assert47aPhase0Metrics(next.metrics, { physicsBackend, reloadAt, counterTetherProbe });
    assert.equal(next.sha256, first.sha256, `repeat ${i + 1} hash diverged`);
  }
  if (expectedEnvelope) assertExpectedEnvelope(expectedEnvelope, first, { inputPath, seed, repeat, reloadAt });

  const result = {
    schema: 'spaceface.sfSimResult.v1',
    deterministic: true,
    command: 'run',
    scenario,
    seed,
    ticks,
    physicsBackend,
    tacticalAI,
    counterTetherProbe,
    flightSystem,
    inputTape: inputPath.replace(/\\/g, '/'),
    expectedTelemetry: expectPath ? expectPath.replace(/\\/g, '/') : null,
    repeat,
    reloadAt,
    scenarioContract: first.scenarioContract,
    sha256: first.sha256,
    baselineSha256: reloadAt == null ? undefined : baseline.sha256,
    persistentAtCanonical: baseline.persistentAtCanonical,
    persistentAtReload: first.persistentAtReload,
    window: first.window,
    metrics: first.metrics,
    traceSummary: first.traceSummary,
  };
  if (includeSnapshot) result.snapshot = first.snapshot;
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

async function profile47a(options) {
  const started = process.hrtime.bigint();
  const run = await run47a(options);
  const elapsedNs = process.hrtime.bigint() - started;
  const elapsedMs = Number(elapsedNs) / 1e6;
  const ticks = Math.max(0, options.ticks || 0);
  return {
    run,
    profile: {
      schema: 'spaceface.simProfile.v1',
      profileSource: 'node-process-hrtime',
      timingAuthoritative: false,
      replayHashAuthoritative: true,
      elapsedMs,
      ticksPerSecond: elapsedMs > 0 ? ticks / (elapsedMs / 1000) : null,
      simMsPerTick: ticks > 0 ? elapsedMs / ticks : null,
      systems: run.metrics.systems,
      eventCount: run.traceSummary.total,
      entityCount: run.metrics.finalEntityCount,
    },
  };
}

async function run47a({
  seed,
  ticks,
  tape,
  reloadAt = null,
  canonicalizeAt = null,
  traceEvents = null,
  traceLimit = null,
  includeTrace = false,
  physicsBackend = 'rapier-dynamic',
  tacticalAI = false,
  counterTetherProbe = null,
  flightSystem = 'legacy',
  writeEnvelopePath = null,
  loadEnvelopePath = null,
  encounter = false,
  towTarget = null,
}) {
  const { bootSimHost } = await import('./test-kit/simHost.mjs');
  const h = await bootSimHost({
    seed,
    boot: { kind: 'scenario47a' },
    scenarioContract: scenarioContract.document,
  });
  const { state, bus, registry } = h;
  const captures = watchReplayCaptures(h, 'adv-47a');
  await h.enterFlight({ steps: 0 });
  state.player.credits = 5000;
  if (counterTetherProbe) setup47aCounterTetherProbe(state, counterTetherProbe);
  const eventTrace = createDeterministicEventTrace(bus, state, {
    events: traceEvents || undefined,
    cap: traceLimit || undefined,
  });
  const metrics = {
    combatFire: 0,
    hostileCombatFire: 0,
    projectileHits: 0,
    combatDamage: 0,
    entityKilled: 0,
    tetherAttached: 0,
    masslineAttached: 0,
    tetherReel: 0,
    tetherBroken: 0,
    masslineBroken: 0,
    masslineNearBreak: 0,
    firstTetherAttachTick: null,
    economyTicks: 0,
    saveReloads: 0,
    firstMeaningfulSteeringTick: null,
    scenarioLoaded: 0,
    scenarioBeatEntered: 0,
    scenarioFactsInitialized: 0,
    scenarioActorBindings: 0,
    scenarioFactChanged: 0,
    scenarioBranchResolved: 0,
    firstHostileShotTick: null,
    presentationCue: 0,
    presentationCueSuppressed: 0,
    enemyCounterTetherBehavior: 0,
    enemyPayloadContest: 0,
    enemyActionAttach: 0,
    enemyActionDash: 0,
    enemyActionCut: 0,
    officialRecoveryAction: 0,
  };
  // Compare only. Identify a reload fire storm without retaining every shot or
  // inflating the ordinary replay payload. Numeric entity IDs can change on load.
  const fireSources = command === 'compare' ? new Map() : null;
  const volleys = new Map(), impacts = new Map();
  const identify = actor => {
    const d = actor?.data, ai = d?.ai;
    return actor && [actor.id, d?.scenarioActorId || d?.worldRecordId || d?.defId || actor.type,
      d?.enemyTypeId || d?.lootTableId, actor.factionId, ai?.spawnContext, ai?.role].filter(Boolean).join('/');
  };
  // Count actual projectile recipients separately. A patrol's intended target
  // and the body catching its rounds can be entirely different.
  function recordPair(rows, owner, targetId) {
    if (!owner || owner.id === state.playerId) return;
    const ai = owner.data?.ai;
    const key = [metrics.saveReloads, owner.id, owner.occupantGeneration, targetId].join(':');
    let row = rows.get(key);
    if (!row) {
      row = { owner: identify(owner), target: identify(state.entities.get(targetId)) ?? targetId,
        first: state.tick, count: 0, trigger: ai?.engagementTrigger,
        security: ai?.securityTargetId, retaliation: ai?.retaliationTargetId, heat: state.player.heat };
      rows.set(key, row);
    }
    row.last = state.tick;
    row.count++;
  }
  bus.on('combat:fire', (event) => {
    metrics.combatFire++;
    const owner = event && event.ownerId != null ? state.entities.get(event.ownerId) : null;
    if (fireSources) {
      const source = owner?.isPlayer ? 'player' : owner?.data?.scenarioActorId || owner?.data?.trafficRole
        || owner?.data?.defId || owner?.type || 'unbound';
      const key = source + '/' + (event?.weaponId ?? 'unknown');
      fireSources.set(key, (fireSources.get(key) || 0) + 1);
      recordPair(volleys, owner, owner?.data?.combat?.targetId ?? owner?.data?.ai?.securityTargetId
        ?? owner?.data?.ai?.retaliationTargetId);
    }
    const isHostileScenarioActor = owner?.team === 1 && owner.data?.scenarioActorId?.startsWith('scavenger_');
    if (isHostileScenarioActor) {
      metrics.hostileCombatFire++;
      if (metrics.firstHostileShotTick == null) metrics.firstHostileShotTick = state.tick;
    }
  });
  bus.on('projectile:hit', event => {
    metrics.projectileHits++;
    if (fireSources) recordPair(impacts, state.entities.get(event.ownerId), event.targetId);
  });
  bus.on('combat:damage', () => { metrics.combatDamage++; });
  bus.on('entity:killed', () => { metrics.entityKilled++; });
  bus.on('tether:attached', (event) => {
    metrics.tetherAttached++;
    if (event?.attachmentDefId === 'attachment_massline' && event.actorId === state.playerId) {
      metrics.masslineAttached++;
      if (metrics.firstTetherAttachTick == null) metrics.firstTetherAttachTick = state.tick;
    }
  });
  bus.on('tether:reel', event => { if (event?.actorId === state.playerId) metrics.tetherReel++; });
  bus.on('tether:broken', (event) => {
    metrics.tetherBroken++;
    const line = state.combat?.attachments?.byId?.[event?.attachmentId];
    if ((event?.attachmentDefId ?? line?.defId) === 'attachment_massline'
      && (event.ownerId ?? line?.ownerId ?? event.actorId) === state.playerId) {
      metrics.masslineBroken++;
      if (fireSources) metrics.firstLineLoss ??= { tick: state.tick, reason: event.reason, tension: event.tension };
    }
  });
  bus.on('tether:nearBreak', (event) => {
    if (event?.attachmentDefId === 'attachment_massline' && event.actorId === state.playerId) metrics.masslineNearBreak++;
  });
  bus.on('economy:tick', () => { metrics.economyTicks++; });
  bus.on('scenario:loaded', () => { metrics.scenarioLoaded++; });
  bus.on('scenario:beatEntered', () => { metrics.scenarioBeatEntered++; });
  bus.on('scenario:factsInitialized', () => { metrics.scenarioFactsInitialized++; });
  bus.on('scenario:actorBindings', () => { metrics.scenarioActorBindings++; });
  bus.on('scenario:factChanged', () => { metrics.scenarioFactChanged++; });
  bus.on('scenario:branchResolved', () => { metrics.scenarioBranchResolved++; });
  bus.on('presentation:cue', () => { metrics.presentationCue++; });
  bus.on('presentation:cueSuppressed', () => { metrics.presentationCueSuppressed++; });
  bus.on('combat:actionStarted', (event) => {
    const actor = event && event.actorId != null ? state.entities.get(event.actorId) : null;
    if (!actor || actor.id === state.playerId || actor.team === 0 || !(actor.data && actor.data.scenarioActorId)) return;
    const actionId = String(event.actionId || '');
    const target = event.target || {};
    const source = event.source || {};
    const isSg06Action = source.kind === 'ai' && source.controllerId === 'sg06';
    const targetEntity = target.kind === 'entity' && target.entityId != null ? state.entities.get(target.entityId) : null;
    const targetScenarioActorId = targetEntity && targetEntity.data && targetEntity.data.scenarioActorId || null;
    if (actionId === 'action_attach') {
      if (isSg06Action) metrics.enemyActionAttach++;
      if (isSg06Action && targetScenarioActorId === 'evidence_spindle_47a') {
        metrics.enemyPayloadContest++;
        metrics.enemyCounterTetherBehavior++;
        bus.emit('ai:payloadContest', {
          actorId: actor.id,
          actor: actor.data.scenarioActorId,
          actionId,
          target: targetScenarioActorId,
        });
      }
    } else if (isSg06Action && actionId === 'action_dash') {
      metrics.enemyActionDash++;
      metrics.enemyCounterTetherBehavior++;
    } else if (isSg06Action && actionId === 'action_cut') {
      metrics.enemyActionCut++;
      metrics.enemyCounterTetherBehavior++;
    } else if (isSg06Action && actor.data.scenarioActorId === 'official_recovery_tug' && (actionId === 'action_burst' || actionId === 'action_reel')) {
      metrics.officialRecoveryAction++;
    }
  });


  const frames = tape.frames;
  let frameIndex = 0;
  if (loadEnvelopePath) {
    const saveSys = registry.get('save');
    assert(saveSys && typeof saveSys.loadEnvelope === 'function', 'load-envelope requires the save system');
    const envelope = JSON.parse(readFileSync(loadEnvelopePath, 'utf8'));
    assert.equal((await h.reload(envelope, 'sf-sim-resume')).ok, true, 'load-envelope should restore the prefix save');
    assert(state.tick > 0 && state.tick < ticks,
      `resumed tick ${state.tick} must sit inside the run (ticks ${ticks})`);
    while (frameIndex < frames.length && frames[frameIndex].tick < state.tick) frameIndex++;
    for (const key of Object.keys(metrics)) {
      metrics[key] = typeof metrics[key] === 'number' ? 0 : null;
    }
    eventTrace.clear();
  }
  const pilot = encounter
    ? (await import('./lib/47a-handoff.mjs')).create47aEncounter(h, towTarget, metrics, eventTrace)
    : null;
  const stageActors = pilot?.stage ?? (() => update47aScenarioActorIntents(state, { counterTetherProbe }));
  const tapePlayer = h.tape47a(frames.slice(frameIndex), pilot?.steer);
  const tickStart = loadEnvelopePath ? state.tick : 0;
  let persistentAtCanonical = null;
  let persistentAtReload = null;
  let continuation;
  const forkTick = reloadAt ?? canonicalizeAt;
  const beginWindow = reloadTicks ? (await import('./engine/behaviour-lock.mjs')).beginReloadWindow : null;

  for (let tick = tickStart; tick < ticks; tick++) {
    if (beginWindow && tick === forkTick) continuation = beginWindow(h, forkTick, reloadTicks, { end: ticks });
    await tapePlayer.apply(tick);
    stageActors();
    await h.step(1);
    // Count the vector accepted by the live input owner. A held stick
    // fenced after New Game or restore is not a steering sample.
    if (metrics.firstMeaningfulSteeringTick == null && isMeaningfulSteering(state.input)) {
      const { moveX, moveZ, turnIntent } = state.input;
      metrics.firstMeaningfulSteeringTick = tick;
      metrics.firstAcceptedSteering = { moveX, moveZ, turnIntent };
    }
    // The production scenario calendar can settle its safe-opening posture after the harness
    // has staged the scripted cast. Reassert the harness-owned activation after the step so
    // snapshots and the next tick see the same live combat handoff.
    stageActors();
    continuation?.sample(tick + 1);
    if (canonicalizeAt != null && state.tick === canonicalizeAt && persistentAtCanonical == null) {
      captures.serialize('sf-sim-canonicalize');
      persistentAtCanonical = persistentSnapshot(state);
    }
    if (reloadAt != null && state.tick === reloadAt) {
      const envelope = captures.serialize('sf-sim-reload');
      assert.equal((await h.reload(envelope, 'sf-sim-reload')).ok, true, 'save/load reload should restore the run');
      tapePlayer.releaseControls();
      persistentAtReload = persistentSnapshot(state);
      metrics.saveReloads++;
    }
  }

  tapePlayer.finish();
  if (fireSources) metrics.leadingFireSources = [...fireSources].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const leading = rows => [...rows.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  const fireTrace = fireSources && { volleys: leading(volleys), impacts: leading(impacts),
    unresolved: state.scenario?.unresolvedActorIds };
  metrics.finalPlayerCredits = state.player.credits;
  metrics.finalEntityCount = state.entityList.length;
  metrics.systems = typeof h.runtime.debugSystemNames === 'function' ? h.runtime.debugSystemNames() : [];
  const aiPortsSys = registry.get('aiPorts');
  if (aiPortsSys && typeof aiPortsSys.inspect === 'function') {
    metrics.aiPorts = aiPortsSys.inspect();
  }
  const tacticalAISys = registry.get('tacticalAI');
  if (counterTetherProbe && tacticalAISys && typeof tacticalAISys.inspect === 'function') {
    metrics.tacticalAI = summarizeTacticalAIInspection(tacticalAISys.inspect({ trace: { limit: 80 } }));
  }
  const traceRecords = eventTrace.snapshot();
  const traceSummary = summarizeTrace(traceRecords);
  const snapshot = snapshotSimState(state);
  const sha256 = hashSnapshot(snapshot);
  const scenarioContractSummary = summarizeScenarioContract(state);
  if (towTarget && !scenarioContractSummary.resolvedBranchId && scenarioContractSummary.activeBeatId === 'resolution_branch') {
    const branch = scenarioContract.document.branches.find(b => b.resolutionPredicate?.all.some(
      c => c.kind === 'actorDistance' && c.targetActorId === towTarget));
    if (branch) {
      const { scenarioBranchBlockers } = await import('../src/systems/scenarioRuntime.js');
      metrics.towBlockers = scenarioBranchBlockers(state, branch);
    }
  }
  let trace = null;
  let combatTrace = null;
  if (includeTrace) {
    trace = {
      schema: 'spaceface.eventTrace.v1',
      subscribedEvents: eventTrace.events,
      cap: traceLimit,
      records: traceRecords,
    };
    combatTrace = readCombatTrace(state.combat, traceLimit == null ? {} : { limit: traceLimit });
  }
  if (writeEnvelopePath) {
    writeFileSync(writeEnvelopePath, JSON.stringify(captures.serialize('sf-sim-prefix')));
  }
  captures.finish();
  eventTrace.dispose();
  h.dispose();
  return includeTrace
    ? { snapshot, sha256, metrics, traceSummary, trace, combatTrace, opening: pilot?.opening, physicsBackend, scenarioContract: scenarioContractSummary }
    : { snapshot, sha256, metrics, traceSummary, fireTrace, physicsBackend, scenarioContract: scenarioContractSummary, persistentAtCanonical, persistentAtReload, window: continuation?.window };
}

function assertEvidenceDocument(doc, rel) {
  const report = validateEvidenceDocument(doc, { file: rel });
  assert(report.ok, `evidence schema invalid:\n${report.issues.map(formatEvidenceIssue).join('\n')}`);
}

function assertExpectedEnvelope(envelope, run, options) {
  assert.equal(envelope.schema, TELEMETRY_ENVELOPE_SCHEMA, '--expect must point to a telemetry envelope');
  assert.equal(envelope.seed, options.seed, 'expected telemetry seed must match run seed');
  assert.equal(normalizePath(envelope.sourceInputTape), normalizePath(options.inputPath), 'expected telemetry sourceInputTape must match --inputs');
  assert.equal(normalizePath(envelope.sourceScenarioContract), normalizePath(scenarioContract.path),
    'expected telemetry sourceScenarioContract must match the loaded scenario contract');
  assert(run.scenarioContract && run.scenarioContract.sha256 === scenarioContract.sha256,
    'loaded scenario contract hash must match the canonical scenario contract');
  const criteria = envelope.acceptanceCriteria || {};
  const perReload = (options.reloadAt != null && criteria.authoritativeHashByReloadAt)
    ? criteria.authoritativeHashByReloadAt[String(options.reloadAt)] : null;
  const expectedHash = perReload != null ? perReload : criteria.authoritativeHash;
  if (expectedHash != null) {
    assert.equal(run.sha256, expectedHash, '47-A authoritative hash drifted from expected telemetry envelope');
  }
  if (criteria.firstMeaningfulSteeringTickMax != null) {
    assert(run.metrics.firstMeaningfulSteeringTick <= criteria.firstMeaningfulSteeringTickMax,
      'first meaningful steering tick exceeded expected telemetry ceiling');
  }
  if (criteria.firstTetherAttachTickMax != null) {
    assert(run.metrics.firstTetherAttachTick != null && run.metrics.firstTetherAttachTick <= criteria.firstTetherAttachTickMax,
      'first tether attach tick exceeded expected telemetry ceiling');
  }
  if (criteria.cleanRunCountRequired != null && options.repeat != null) {
    assert(options.repeat >= criteria.cleanRunCountRequired, 'repeat count is below expected clean run requirement');
  }
  const observedCounts = envelope.phase0ObservedTraceCounts || {};
  for (const [type, expectedCount] of Object.entries(observedCounts)) {
    const actualCount = run.traceSummary.types[type] || 0;
    assert.equal(actualCount, expectedCount, `47-A observed trace count drifted for ${type}`);
  }
}

// One full campaign comparison owns both the authored resolution and the save boundary.
function assertLongBranch(run) {
  const envelope = readJson("test/47a.telemetry.save-v27.expected.json");
  const canonicalLongBranch = scenarioContract.document.branches.find(b => b.id === envelope.acceptanceCriteria.canonicalLongBranchId);
  assert(canonicalLongBranch, "missing canonical branch");
  assert.equal(run.scenarioContract.activeBeatId, 'resolution_branch',
    'canonical long run should reach the 47-A resolution beat');
  assert.equal(run.scenarioContract.resolvedBranchId, canonicalLongBranch.id,
    'canonical long run should resolve the pinned branch');
  assert.equal(run.metrics.scenarioBranchResolved, 1,
    'canonical long run should emit one branch resolution');
  assert.equal(run.metrics.scenarioFactChanged, envelope.acceptanceCriteria.canonicalLongBranchFactChanges,
    'canonical long run should emit the pinned branch fact-change count');
  assert.equal(run.traceSummary.types['scenario:branchResolved'], 1,
    'canonical long run should trace branch resolution evidence');
  assert.deepEqual(run.scenarioContract.resolution.lifecycle, canonicalLongBranch.lifecycle,
    'canonical long run should preserve authored branch lifecycle text');
  for (const effect of canonicalLongBranch.worldFactEffects) {
    assert.equal(run.scenarioContract.factValues[effect.factId], effect.value,
      `canonical long run should set ${effect.factId} to ${effect.value}`);
  }
}

async function compareRuns(baseline, candidate, options) {
  if (options.ticks === 36120 && options.seed === 47 && normalizePath(options.inputPath) === "test/47a.inputs.json") {
    assertLongBranch(baseline);
    assertLongBranch(candidate);
  }
  const diffs = [];
  const hashEqual = baseline.sha256 === candidate.sha256;
  const persistent = comparePersistentSnapshots(baseline.persistentAtCanonical, candidate.persistentAtReload);
  if (!persistent.identical) {
    diffs.push({
      kind: 'persistentSet',
      path: '$.persistentAtReload',
      expected: 'stable persistent set',
      actual: persistent.differences.join('; '),
    });
  }

  // Ambient traffic, AI sensor batches and presentation cascades are regenerated after a
  // reload by design. They are useful diagnostics but are not the reload correctness oracle;
  // the stable persistent set is. The repeat-driving `run --reload-at` path proves the
  // post-reload continuation deterministic.
  const expectedEnvelopeDiffs = options.expectedEnvelope
    ? compareExpectedEnvelope(options.expectedEnvelope, candidate, options) : [];
  diffs.push(...expectedEnvelopeDiffs);
  const regeneratedWorldDiagnostics = [
    ...compareMetrics(baseline.metrics, candidate.metrics),
    ...compareTraceCounts(baseline.traceSummary, candidate.traceSummary),
  ];

  return {
    schema: 'spaceface.sfSimComparison.v1',
    ok: diffs.length === 0,
    mode: 'persistent-set-vs-reload',
    reloadAt: options.reloadAt,
    hashEqual,
    firstDivergentTick: null,
    diffs,
    regeneratedWorldDiagnostics,
  };
}


function runSummary(label, run) {
  return {
    label,
    physicsBackend: run.physicsBackend || 'rapier-dynamic',
    scenarioContract: run.scenarioContract,
    sha256: run.sha256,
    metrics: run.metrics,
    fireTrace: run.fireTrace,
    traceSummary: run.traceSummary,
  };
}

function compareMetrics(expected, actual) {
  const diffs = [];
  const keys = new Set([...Object.keys(expected || {}), ...Object.keys(actual || {})]);
  keys.delete('saveReloads');
  for (const key of [...keys].sort()) {
    const a = expected[key];
    const b = actual[key];
    if (canonicalStringify(a) !== canonicalStringify(b)) {
      diffs.push({ kind: 'metric', path: `$.metrics.${key}`, expected: a, actual: b });
    }
  }
  return diffs;
}

function compareTraceCounts(expected, actual) {
  const diffs = [];
  const expectedTypes = (expected && expected.types) || {};
  const actualTypes = (actual && actual.types) || {};
  const keys = new Set([...Object.keys(expectedTypes), ...Object.keys(actualTypes)]);
  for (const type of [...keys].sort()) {
    const a = expectedTypes[type] || 0;
    const b = actualTypes[type] || 0;
    if (a !== b) diffs.push({ kind: 'traceCount', path: `$.traceSummary.types.${type}`, expected: a, actual: b });
  }
  return diffs;
}

function compareExpectedEnvelope(envelope, run, options) {
  const diffs = [];
  if (envelope.schema !== TELEMETRY_ENVELOPE_SCHEMA) {
    diffs.push({ kind: 'expectedEnvelope', path: '$.schema', expected: TELEMETRY_ENVELOPE_SCHEMA, actual: envelope.schema });
  }
  if (envelope.seed !== options.seed) {
    diffs.push({ kind: 'expectedEnvelope', path: '$.seed', expected: options.seed, actual: envelope.seed });
  }
  if (normalizePath(envelope.sourceInputTape) !== normalizePath(options.inputPath)) {
    diffs.push({
      kind: 'expectedEnvelope',
      path: '$.sourceInputTape',
      expected: normalizePath(options.inputPath),
      actual: normalizePath(envelope.sourceInputTape),
    });
  }
  const criteria = envelope.acceptanceCriteria || {};
  // Same per-reload-point resolution as assertExpectedEnvelope: a compare at a reload point
  // with a per-point pin must measure that pin, not the top-level (different-point) hash.
  const perReload = (options.reloadAt != null && criteria.authoritativeHashByReloadAt)
    ? criteria.authoritativeHashByReloadAt[String(options.reloadAt)] : null;
  const expectedHash = perReload != null ? perReload : criteria.authoritativeHash;
  if (expectedHash != null && run.sha256 !== expectedHash) {
    diffs.push({
      kind: 'expectedHash',
      path: '$.acceptanceCriteria.authoritativeHash',
      expected: expectedHash,
      actual: run.sha256,
    });
  }
  if (criteria.firstMeaningfulSteeringTickMax != null
    && run.metrics.firstMeaningfulSteeringTick > criteria.firstMeaningfulSteeringTickMax) {
    diffs.push({
      kind: 'expectedMetric',
      path: '$.acceptanceCriteria.firstMeaningfulSteeringTickMax',
      expected: `<=${criteria.firstMeaningfulSteeringTickMax}`,
      actual: run.metrics.firstMeaningfulSteeringTick,
    });
  }
  if (criteria.firstTetherAttachTickMax != null
    && !(run.metrics.firstTetherAttachTick != null && run.metrics.firstTetherAttachTick <= criteria.firstTetherAttachTickMax)) {
    diffs.push({
      kind: 'expectedMetric',
      path: '$.acceptanceCriteria.firstTetherAttachTickMax',
      expected: `<=${criteria.firstTetherAttachTickMax}`,
      actual: run.metrics.firstTetherAttachTick,
    });
  }
  const observedCounts = envelope.phase0ObservedTraceCounts || {};
  for (const [type, expectedCount] of Object.entries(observedCounts)) {
    const actualCount = run.traceSummary.types[type] || 0;
    if (actualCount !== expectedCount) {
      diffs.push({ kind: 'expectedTraceCount', path: `$.phase0ObservedTraceCounts.${type}`, expected: expectedCount, actual: actualCount });
    }
  }
  return diffs;
}

async function findFirstDivergentTick(options) {
  let lo = 0;
  let hi = options.ticks;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const baseline = await run47a({
      seed: options.seed,
      ticks: mid,
      tape: options.tape,
      canonicalizeAt: options.reloadAt <= mid ? options.reloadAt : null,
      physicsBackend: options.physicsBackend,
      tacticalAI: options.tacticalAI,
      counterTetherProbe: options.counterTetherProbe,
      flightSystem: options.flightSystem,
    });
    const reloadAt = options.reloadAt <= mid ? options.reloadAt : null;
    const candidate = await run47a({
      seed: options.seed,
      ticks: mid,
      tape: options.tape,
      reloadAt,
      physicsBackend: options.physicsBackend,
      tacticalAI: options.tacticalAI,
      counterTetherProbe: options.counterTetherProbe,
      flightSystem: options.flightSystem,
    });
    if (baseline.sha256 === candidate.sha256) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function setup47aCounterTetherProbe(state, mode) {
  const player = state.entities.get(state.playerId);
  const spindle = resolveScenarioEntity(state, 'evidence_spindle_47a');
  const harasser = resolveScenarioEntity(state, 'scavenger_harasser');
  const thief = resolveScenarioEntity(state, 'scavenger_thief');
  const recoveryTug = resolveScenarioEntity(state, 'official_recovery_tug');
  const targetDummy = (state.entityList || []).find((entity) =>
    entity && entity.data && entity.data.ai && entity.data.ai.role === 'target_dummy');
  if (!player || !spindle || !harasser || !thief) return;
  state._sfSimCounterTetherProbe = mode;
  if (targetDummy) {
    targetDummy.data.ai = Object.assign({}, targetDummy.data.ai, { passive: true });
  }
  const placeProbeEntity = (entity, x, z, rot) => {
    placeEntity(entity, x, z, rot);
    entity.vel.x = 0;
    entity.vel.z = 0;
    entity.flags = Object.assign({}, entity.flags, { noInterp: true });
    entity.physicsSleeping = false;
  };
  placeProbeEntity(player, 0, 0, 0);
  placeProbeEntity(spindle, 92, 0, 0);
  if (mode === 'dash') {
    // Ordinary ship endpoints cannot snap a standard Massline with thrust at master. The dash
    // probe therefore marks its target as the explicit extreme-load endpoint that keeps the
    // overload counterplay path reachable instead of pinning the retired break contract.
    thief.data.masslineExtremeLoad = true;
    placeProbeEntity(thief, 118, 0, 0);
    placeProbeEntity(harasser, 620, 180, Math.PI);
    if (recoveryTug) placeProbeEntity(recoveryTug, 500, -100, -0.35);
  } else if (mode === 'cut') {
    placeProbeEntity(harasser, 132, 60, Math.PI);
    placeProbeEntity(thief, 128, 0, Math.PI);
    configure47aTacticalAI(thief, {
      squadId: '47a_scavenger_wing',
      doctrine: 'scavenger',
      preferredRole: 'support',
      capabilities: ['drive', 'sensor', 'weapon', 'tether', 'ranged', 'counter_tether_cut'],
    });
    thief.data.ai.role = '47a_counter_tether_support';
    if (recoveryTug) placeProbeEntity(recoveryTug, 500, -100, -0.35);
  }
}

function summarizeTrace(trace) {
  const types = {};
  const firstTick = {};
  const lastTick = {};
  for (const event of trace) {
    types[event.type] = (types[event.type] || 0) + 1;
    if (!(event.type in firstTick)) firstTick[event.type] = event.tick;
    lastTick[event.type] = event.tick;
  }
  return {
    schema: 'spaceface.traceSummary.v1',
    total: trace.length,
    types,
    firstTick,
    lastTick,
  };
}

function summarizeCombatTrace(trace) {
  const kinds = {};
  for (const event of (trace && trace.events) || []) {
    kinds[event.kind] = (kinds[event.kind] || 0) + 1;
  }
  return {
    schema: 'spaceface.combatTraceSummary.v1',
    digest: trace && trace.digest,
    nextSeq: trace && trace.nextSeq,
    dropped: trace && trace.dropped,
    total: trace && Array.isArray(trace.events) ? trace.events.length : 0,
    kinds,
  };
}

function summarizeTacticalAIInspection(inspection) {
  if (!inspection) return null;
  const last = inspection.lastResult || {};
  return clonePlain({
    tick: inspection.tick,
    director: inspection.director,
    squads: (last.squads || []).map((squad) => ({
      squadId: squad.squadId,
      tactic: squad.tactic,
      focusTargetId: squad.focusTargetId,
      directives: (squad.directives || []).map((directive) => ({
        memberId: directive.memberId,
        role: directive.role,
        tactic: directive.tactic,
        focusTargetId: directive.focusTargetId,
        objective: directive.objective,
        breakFormation: directive.formation && directive.formation.breakFormation,
        breakReason: directive.formation && directive.formation.breakReason,
      })),
    })),
    decisions: (last.decisions || []).map((decision) => ({
      entityId: decision.entityId,
      squadId: decision.squadId,
      objective: decision.directive && decision.directive.objective,
      action: decision.action && {
        actionId: decision.action.actionId,
        decision: decision.action.decision,
        reason: decision.action.reason,
        status: decision.action.status,
        targetId: decision.action.targetId,
      },
      maneuver: decision.maneuver && {
        kind: decision.maneuver.kind,
        targetId: decision.maneuver.targetId,
        reason: decision.maneuver.reason,
      },
    })),
    behavior: inspection.behavior,
    trace: inspection.trace || [],
  });
}

function summarizeScenarioContract(state) {
  const scenario = state && state.scenario || {};
  const active = scenario.active || {};
  const factValues = {};
  for (const [id, fact] of Object.entries(scenario.facts || {}).sort(([a], [b]) => a.localeCompare(b))) {
    factValues[id] = fact && Object.prototype.hasOwnProperty.call(fact, 'value') ? clonePlain(fact.value) : null;
  }
  return {
    schema: 'spaceface.scenarioRuntimeSummary.v1',
    id: active.id || null,
    name: active.name || null,
    source: active.contractPath || scenarioContract.path,
    sha256: active.contractHash || scenarioContract.sha256,
    status: active.status || null,
    activeBeatId: active.activeBeatId || null,
    activeBeatOrder: active.activeBeatOrder == null ? null : active.activeBeatOrder,
    enteredBeatIds: Array.isArray(scenario.enteredBeatIds) ? scenario.enteredBeatIds.slice() : [],
    factCount: active.factCount || 0,
    actorCount: active.actorCount || 0,
    boundActorCount: Object.values(scenario.actorBindings || {}).filter((binding) => binding && binding.status === 'bound').length,
    unresolvedActorIds: Array.isArray(scenario.unresolvedActorIds) ? scenario.unresolvedActorIds.slice() : [],
    resolvedBranchId: scenario.resolution && scenario.resolution.branchId || null,
    resolution: scenario.resolution ? clonePlain(scenario.resolution) : null,
    factValues,
  };
}

function parseTraceEvents(raw) {
  if (!raw) return null;
  const requested = new Set();
  for (const item of String(raw).split(',')) {
    const token = item.trim();
    if (!token) continue;
    if (token.endsWith('.*') || token.endsWith(':*')) {
      const family = token.slice(0, -2).replace(/[.:]$/, '');
      const prefix = family + ':';
      for (const type of DEFAULT_TRACE_EVENTS) {
        if (type.startsWith(prefix)) requested.add(type);
      }
    } else {
      requested.add(token.includes(':') ? token : token.replace('.', ':'));
    }
  }
  if (!requested.size) usage(1, '--events did not resolve any event types');
  const ordered = DEFAULT_TRACE_EVENTS.filter((type) => requested.has(type));
  const custom = [...requested].filter((type) => !DEFAULT_TRACE_EVENTS.includes(type)).sort();
  return [...ordered, ...custom];
}

function argValue(name, fallback) {
  const eq = name + '=';
  const ix = args.findIndex((arg) => arg === name || arg.startsWith(eq));
  if (ix < 0) return fallback;
  if (args[ix].startsWith(eq)) return args[ix].slice(eq.length);
  return args[ix + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function readInt(name, fallback) {
  const raw = argValue(name, String(fallback));
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative integer`);
  return value;
}

function readRequiredInt(name) {
  const raw = argValue(name, null);
  if (raw == null) usage(1, `${name} is required`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative integer`);
  return value;
}

function readPositiveInt(name, fallback) {
  const value = readInt(name, fallback);
  if (value <= 0) throw new RangeError(`${name} must be a positive integer`);
  return value;
}

function readOptionalInt(name, fallback) {
  const raw = argValue(name, null);
  if (raw == null) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative integer`);
  return value;
}

function readPhysicsBackend(name, fallback) {
  const value = argValue(name, fallback);
  if (!['custom', 'rapier', 'rapier-dynamic'].includes(value)) {
    throw new RangeError(`${name} must be one of custom, rapier, rapier-dynamic`);
  }
  return value;
}

function readFlightSystem(name, fallback) {
  const value = argValue(name, fallback);
  if (!['legacy', 'v3'].includes(value)) {
    throw new RangeError(`${name} must be one of legacy, v3`);
  }
  return value;
}

function readCounterTetherProbe(name, fallback) {
  const value = argValue(name, fallback);
  if (value == null || value === '') return null;
  if (!['dash', 'cut'].includes(value)) throw new RangeError(`${name} must be one of dash, cut`);
  return value;
}

function lastTapeTick(tape) {
  return Array.isArray(tape.frames) ? Math.max(0, ...tape.frames.map((f) => f.tick || 0)) : 0;
}

function clonePlain(value) {
  if (value == null) return value;
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? value : 0;
  if (t === 'string' || t === 'boolean') return value;
  if (Array.isArray(value)) return value.map(clonePlain);
  if (t === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const cloned = clonePlain(value[key]);
      if (cloned !== undefined) out[key] = cloned;
    }
    return out;
  }
  return undefined;
}

function isMeaningfulSteering(input) {
  return Math.abs(input.moveX || 0) > 0.01 || Math.abs(input.moveZ || 0) > 0.01 || Math.abs(input.turnIntent || 0) > 0.01;
}

function assert47aPhase0Metrics(metrics, options = {}) {
  if (options.counterTetherProbe) {
    assert(metrics.tetherAttached > 0, '47-A counter-tether probe should create a real Massline attachment');
    return;
  }
  assert(metrics.firstMeaningfulSteeringTick != null && metrics.firstMeaningfulSteeringTick <= 300,
    '47-A Phase 0 tape should produce meaningful steering within 5s');
  assert(metrics.combatFire > 0, '47-A Phase 0 tape should exercise weapon fire');
  assert(metrics.projectileHits > 0, '47-A Phase 0 tape should land at least one projectile hit');
  assert(metrics.combatDamage > 0, '47-A Phase 0 tape should exercise the combat damage path');
  assert(metrics.economyTicks > 0, '47-A Phase 0 tape should advance economy cadence');
  if (options.physicsBackend === 'rapier-dynamic') {
    assert(metrics.firstTetherAttachTick != null && metrics.firstTetherAttachTick <= 3600,
      '47-A dynamic Phase 0 tape should attach the Massline within 60s');
    assert(metrics.tetherAttached > 0, '47-A dynamic Phase 0 tape should emit real tether attachment evidence');
  }
  if (options.reloadAt != null) {
    assert.equal(metrics.saveReloads, 1, '47-A reload check should perform exactly one save/load cycle');
  }
}

function usage(code, message) {
  if (message) process.stderr.write(message + '\n');
  process.stderr.write('Usage:\n');
  process.stderr.write('  node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --expect test/47a.telemetry.save-v27.expected.json --hash --repeat 20 [--reload-at 600] [--physics-backend custom|rapier|rapier-dynamic]\n');
  process.stderr.write('  node scripts/sf-sim.mjs inspect 47a --seed 47 --tick 360 --inputs test/47a.inputs.json [--reload-at 600] [--physics-backend custom|rapier|rapier-dynamic]\n');
  process.stderr.write('  node scripts/sf-sim.mjs compare 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --expect test/47a.telemetry.save-v27.expected.json --reload-at 600 [--physics-backend custom|rapier|rapier-dynamic]\n');
  process.stderr.write('  node scripts/sf-sim.mjs trace 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json [--events combat.*,story.*] [--limit 500] [--physics-backend rapier-dynamic] [--load-envelope path] [--write-envelope path] [--scavenger-refusal [--tow-target actor]]\n');
  process.stderr.write('  node scripts/sf-sim.mjs profile 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json [--expect test/47a.telemetry.save-v27.expected.json] [--reload-at 600] [--physics-backend custom|rapier|rapier-dynamic]\n');
  process.stderr.write('  default physics backend: rapier-dynamic\n');
  process.stderr.write('  Optional: --scenario-contract src/data/scenarios/47a.scenario.json, --tactical-ai, --counter-tether-probe dash|cut\n');
  process.exit(code);
}
