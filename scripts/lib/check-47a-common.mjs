import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateEvidenceDocument, formatEvidenceIssue } from '../../src/contracts/evidenceSchemas.js';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BASE_TAPE_PATH = 'test/47a.inputs.json';
export const SCENARIO_PATH = 'src/data/scenarios/47a.scenario.json';

// Enabled only by the paired aggregate child; independent check processes never share results.
let pairedInspectCache = null;
export function enablePairedInspectCache() { pairedInspectCache = new Map(); }

export function readJson(relPath) {
  return JSON.parse(readFileSync(join(ROOT, relPath), 'utf8'));
}

export function readScenarioContract() {
  return readJson(SCENARIO_PATH);
}

export function runJson(args) {
  const stdout = execFileSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  });
  return JSON.parse(stdout);
}

export function runSfSim(args) {
  return runJson(['scripts/sf-sim.mjs', ...args]);
}

export function runJsonAsync(args) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, args, {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 64,
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`sf-sim failed: ${error.message}${stderr ? `\n${stderr}` : ''}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (parseError) {
        reject(new Error(`sf-sim returned non-JSON output: ${parseError.message}`));
      }
    });
  });
}

export function runSfSimAsync(args) {
  return runJsonAsync(['scripts/sf-sim.mjs', ...args]);
}

export function runTrace({
  ticks,
  inputPath = BASE_TAPE_PATH,
  events = 'combat:actionStarted,combat.*,tether.*,scenario.*',
  limit = 400,
  physicsBackend = 'rapier-dynamic',
  tacticalAI = false,
  counterTetherProbe = null,
  reloadAt = null,
  encounter = false,
  towTarget = null,
} = {}) {
  const args = [
    'trace',
    '47a',
    '--seed',
    '47',
    '--ticks',
    String(ticks),
    '--inputs',
    inputPath,
    '--events',
    events,
    '--limit',
    String(limit),
    '--physics-backend',
    physicsBackend,
  ];
  if (tacticalAI) args.push('--tactical-ai');
  if (counterTetherProbe) args.push('--counter-tether-probe', counterTetherProbe);
  if (reloadAt != null) args.push('--reload-at', String(reloadAt));
  if (encounter) args.push('--scavenger-refusal');
  if (towTarget) args.push('--tow-target', towTarget);
  return runSfSim(args);
}

// Async twin of runTrace: same trace, same args, promise-based so a check that needs several
// long independent traces (one per branch) can overlap them instead of paying the sum serially.
// Each trace is an isolated sf-sim subprocess reading its own tape file, so concurrent runs of
// the same deterministic seed do not share state.
export function runTraceAsync(options = {}) {
  const {
    ticks,
    inputPath = BASE_TAPE_PATH,
    events = 'combat:actionStarted,combat.*,tether.*,scenario.*',
    limit = 400,
    physicsBackend = 'rapier-dynamic',
    tacticalAI = false,
    counterTetherProbe = null,
    reloadAt = null,
    loadEnvelope = null,
  } = options;
  const args = [
    'trace',
    '47a',
    '--seed',
    '47',
    '--ticks',
    String(ticks),
    '--inputs',
    inputPath,
    '--events',
    events,
    '--limit',
    String(limit),
    '--physics-backend',
    physicsBackend,
  ];
  if (tacticalAI) args.push('--tactical-ai');
  if (counterTetherProbe) args.push('--counter-tether-probe', counterTetherProbe);
  if (reloadAt != null) args.push('--reload-at', String(reloadAt));
  if (loadEnvelope) args.push('--load-envelope', loadEnvelope);
  return runSfSimAsync(args);
}

export function runInspect({
  tick,
  inputPath = BASE_TAPE_PATH,
  physicsBackend = 'rapier-dynamic',
  reloadAt = null,
} = {}) {
  const args = [
    'inspect',
    '47a',
    '--seed',
    '47',
    '--tick',
    String(tick),
    '--inputs',
    inputPath,
    '--physics-backend',
    physicsBackend,
  ];
  if (reloadAt != null) args.push('--reload-at', String(reloadAt));
  if (!pairedInspectCache) return runSfSim(args);
  const key = JSON.stringify(args);
  if (!pairedInspectCache.has(key)) pairedInspectCache.set(key, runSfSim(args));
  return structuredClone(pairedInspectCache.get(key));
}

export function execNodeScript(scriptPath) {
  return execFileSync(process.execPath, [scriptPath], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  });
}

export function actorById(contract, id) {
  const actor = (contract.actors || []).find((entry) => entry.id === id);
  assert(actor, `47-A contract should include actor ${id}`);
  return actor;
}

export function beatById(contract, id) {
  const beat = (contract.beats || []).find((entry) => entry.id === id);
  assert(beat, `47-A contract should include beat ${id}`);
  return beat;
}

export function branchById(contract, id) {
  const branch = (contract.branches || []).find((entry) => entry.id === id);
  assert(branch, `47-A contract should include branch ${id}`);
  return branch;
}

export function proofMetricById(contract, id) {
  const metric = (contract.proofMetrics || []).find((entry) => entry.id === id);
  assert(metric, `47-A contract should include proof metric ${id}`);
  return metric;
}

export function entityByActorId(result, actorId) {
  const entity = (result.snapshot?.entities || []).find((entry) => entry.data?.scenarioActorId === actorId);
  assert(entity, `47-A inspect snapshot should include actor entity ${actorId}`);
  return entity;
}

export function physicsBodyByEntityId(result, entityId) {
  const body = (result.snapshot?.physics?.bodies || []).find((entry) => entry.id === entityId);
  assert(body, `47-A inspect snapshot should include physics body ${entityId}`);
  return body;
}

export function assertIncludesAll(actual, expected, label) {
  const set = new Set(actual || []);
  for (const item of expected) {
    assert(set.has(item), `${label} should include ${item}`);
  }
}

export function assertBeatEntered(result, beatId) {
  assert((result.scenarioContract?.enteredBeatIds || []).includes(beatId),
    `47-A sim should enter beat ${beatId}`);
}

export function assertNoRejectedActions(result, label = '47-A trace') {
  const rejected = (result.combatTrace?.events || []).filter((event) => event.kind === 'action.rejected');
  assert.deepEqual(rejected, [], `${label} should not reject scripted combat actions`);
}

export function combatTraceHas(result, kind, fields = {}) {
  return (result.combatTrace?.events || []).some((event) => {
    if (event.kind !== kind) return false;
    return Object.entries(fields).every(([key, value]) => event[key] === value);
  });
}

export function traceHas(result, type, predicate = () => true) {
  return (result.trace?.records || []).some((record) => record.type === type && predicate(record));
}

export function makeCombatCommand({ actor = 'player_kestrel', actionId, source = 'player', target = null, attachment = null }) {
  return {
    kind: 'combatAction',
    actor,
    actionId,
    source,
    ...(target == null ? {} : { target }),
    ...(attachment == null ? {} : { attachment }),
  };
}

export function lineAction(tick, actionId) {
  return { tick, command: makeCombatCommand({ actionId, attachment: 'latestOwned' }) };
}

// The two checks exercise the identical live approaches. Only the delivery
// uses the sling. Neither asks the policy helper to choose its own result.
export const HANDOFF_TACTICS = [
  {
    id: 'control_specialist', branchId: 'surrender_evidence',
    predicateId: 'predicate.47a.surrender_evidence.live_state',
    distanceTargetActorId: 'official_recovery_tug',
    requiredActionId: 'action_reel', forbiddenActionIds: ['action_sling', 'action_cut'],
    commands: [720, 820, 920, 1020].map(tick => lineAction(tick, 'action_reel')),
  },
  {
    id: 'covert_courier', branchId: 'deliver_to_contact',
    predicateId: 'predicate.47a.deliver_to_contact.live_state',
    distanceTargetActorId: 'kessler_handoff_beacon',
    requiredActionId: 'action_sling', forbiddenActionIds: ['action_cut'], expectSlingImpulse: true,
    commands: [lineAction(720, 'action_reel'), lineAction(820, 'action_reel'),
      lineAction(900, 'action_sling'), lineAction(1020, 'action_reel')],
  },
];

export const TACTICS_47A = [
  { id: 'precision_pilot', branchId: 'escape_with_evidence', commands: [] },
  {
    id: 'momentum_predator', branchId: 'destroy_evidence',
    commands: [lineAction(720, 'action_reel'), lineAction(722, 'action_sling'), lineAction(726, 'action_cut')],
  },
  ...HANDOFF_TACTICS,
];

export const TACTIC_END_TICK = 36120;

export function run47aTactic(tactic, branch, reloadAt = null, ticks = TACTIC_END_TICK) {
  const commands = tactic.commands.slice();
  if (!tactic.predicateId) commands.push({
    tick: 36010, command: { kind: 'scenarioBranch', branchId: branch.id, source: branch.policyId },
  });
  const tape = writeTapeWithCommands({
    id: `47a-tactic-${tactic.id.replaceAll('_', '-')}`, commands, dropScenarioBranches: true,
  });
  try {
    if (tactic.predicateId) {
      const { frames } = JSON.parse(readFileSync(tape.path, 'utf8'));
      assert(!frames.some(f => f.commands?.some(c => c.kind === 'scenarioBranch')),
        'a live handoff cannot contain a branch command');
    }
    const result = runTrace({
      ticks, inputPath: tape.path, reloadAt, encounter: true, towTarget: tactic.distanceTargetActorId,
      events: 'combat:actionStarted,tether:attached,tether:broken,scenario.*', limit: 700,
    });
    const label = tactic.id;
    assert.equal(result.ticks, ticks, `${label} must run the requested encounter length`);
    assert.equal(result.metrics.firstMeaningfulSteeringTick, 1, `${label} must steer after connecting at rest`);
    const stick = result.metrics.firstAcceptedSteering;
    assert(stick?.moveZ > 0 && stick.moveX === 0 && stick.turnIntent === 0,
      `${label} must thrust toward the spindle without turning`);
    assertNoRejectedActions(result.opening, label);
    if (ticks < TACTIC_END_TICK) return result; // explicitly bounded encounter probe
    assert.equal(result.scenarioContract.activeBeatId, 'resolution_branch', `${label} should reach the resolution beat`);
    assert.equal(result.scenarioContract.resolvedBranchId, branch.id,
      `${label} should resolve ${branch.id} (${result.metrics.tow ?? 'no final approach'})`
      + ` blockers=${JSON.stringify(result.metrics.towBlockers ?? [])}`);
    assert.equal(result.metrics.scenarioBranchResolved, 1, `${label} should resolve once`);
    assert.equal(result.metrics.scenarioFactChanged, branch.worldFactEffects.length);
    const { resolution, factValues } = result.scenarioContract;
    assert.equal(resolution.source, tactic.predicateId ? 'live-state' : branch.policyId);
    if (tactic.predicateId) assert.equal(resolution.predicateId, tactic.predicateId);
    assert.deepEqual(resolution.lifecycle, branch.lifecycle);
    for (const effect of branch.worldFactEffects) assert.equal(factValues[effect.factId], effect.value);
    return result;
  } finally {
    tape.cleanup();
  }
}

export function writeTapeWithCommands({ id, notes = [], commands = [], dropScenarioBranches = false }) {
  const baseTape = readJson(BASE_TAPE_PATH);
  const byTick = new Map();
  for (const frame of baseTape.frames || []) {
    const frameCommands = (frame.commands || [])
      .filter((command) => !(dropScenarioBranches && command && command.kind === 'scenarioBranch'))
      .map((command) => ({ ...command }));
    byTick.set(frame.tick, {
      tick: frame.tick,
      input: { ...(frame.input || {}) },
      ...(frameCommands.length ? { commands: frameCommands } : {}),
    });
  }
  for (const item of commands) {
    const frame = frameAt(byTick, item.tick);
    frame.commands = [...(frame.commands || []), item.command];
  }
  const tape = {
    ...baseTape,
    id,
    notes: [...(baseTape.notes || []), ...notes],
    frames: [...byTick.values()].sort((a, b) => a.tick - b.tick),
  };
  const report = validateEvidenceDocument(tape, { file: `${id}.json` });
  assert(report.ok, report.issues.map(formatEvidenceIssue).join('\n'));
  const tempDir = mkdtempSync(join(tmpdir(), `${id}-`));
  const path = join(tempDir, `${id}.json`);
  writeFileSync(path, JSON.stringify(tape, null, 2));
  return {
    path,
    cleanup: () => rmSync(tempDir, { recursive: true, force: true }),
  };
}

function frameAt(byTick, tick) {
  if (byTick.has(tick)) return byTick.get(tick);
  const previous = [...byTick.values()]
    .filter((frame) => frame.tick < tick)
    .sort((a, b) => b.tick - a.tick)[0];
  const frame = {
    tick,
    input: { ...((previous && previous.input) || {}) },
  };
  byTick.set(tick, frame);
  return frame;
}

export function runHandoffReload(tactic, branch) {
  const RELOAD_AFTER_LIVE_EVIDENCE_TICK = 12000;
  const resumed = run47aTactic(tactic, branch, RELOAD_AFTER_LIVE_EVIDENCE_TICK);
  assert.equal(resumed.metrics.saveReloads, 1);
  assertLivePredicateResolution(resumed, tactic, true);
  return resumed;
}

export function checkHandoffReload(tactic, branch, trace) {
  assertLivePredicateResolution(trace, tactic, false);
  const resumed = runHandoffReload(tactic, branch);
  // Native contact warm-start state is transient. Compare the actual outcome.
  assert.equal(resumed.scenarioContract.resolvedBranchId, trace.scenarioContract.resolvedBranchId);
  assert.deepEqual(resumed.scenarioContract.factValues, trace.scenarioContract.factValues);
  assert.equal(resumed.scenarioContract.resolution.predicateId, trace.scenarioContract.resolution.predicateId);
  console.log(`47-A ${branch.id} resolved by ${tactic.predicateId} before and after reload`);
}

function assertLivePredicateResolution(trace, liveCase, afterReload) {
  const label = `${liveCase.id}:${afterReload ? 'reload' : 'uninterrupted'}`;
  assert.equal(trace.metrics.masslineBroken, 0, `${label} should keep the evidence tether intact`);
  assert.equal(trace.traceSummary.types['scenario:branchResolved'], 1,
    `${label} trace should include branch resolution evidence`);
  assert(trace.opening.records.some((record) => record.type === 'combat:actionStarted'
    && record.payload.actionId === liveCase.requiredActionId),
  `${label} trace should include the SG-03 action that unlocked ${liveCase.branchId}`);
  assert(trace.trace.records.some((record) => record.type === 'scenario:branchResolved'
    && record.payload.branchId === liveCase.branchId
    && record.payload.source === 'live-state'),
  `${label} trace should carry live-state branch payload`);

  const conditions = trace.scenarioContract.resolution.predicateEvidence.conditions || [];
  const actionCondition = conditions.find((condition) =>
    condition.kind === 'actionStarted' && condition.actionId === liveCase.requiredActionId);
  assert(actionCondition, `${label} predicate should require ${liveCase.requiredActionId}`);
  assert.equal(actionCondition.targetActorId, 'evidence_spindle_47a',
    `${label} predicate should target the evidence spindle`);
  const attachmentCondition = conditions.find((condition) =>
    condition.kind === 'attachmentActive' && condition.targetActorId === 'evidence_spindle_47a');
  assert(attachmentCondition, `${label} predicate should require an active Massline`);
  assert.equal(attachmentCondition.count, 1,
    `${label} predicate should require a final active player-owned Massline`);
  const distanceCondition = conditions.find((condition) =>
    condition.kind === 'actorDistance' && condition.targetActorId === liveCase.distanceTargetActorId);
  assert(distanceCondition, `${label} predicate should require ${liveCase.distanceTargetActorId} proximity`);
  assert(distanceCondition.distance <= distanceCondition.maxDistance,
    `${label} predicate should prove final handoff proximity`);
  const tetherBreakCondition = conditions.find((condition) =>
    condition.kind === 'eventCount' && condition.eventType === 'tether:broken');
  assert(tetherBreakCondition, `${label} predicate should include no-break evidence`);
  assert.equal(tetherBreakCondition.count, 0,
    `${label} predicate should prove no tether break occurred`);
  for (const actionId of liveCase.forbiddenActionIds || []) {
    const forbidden = conditions.find((condition) =>
      condition.kind === 'eventCount'
      && condition.eventType === 'combat:actionStarted'
      && condition.actionId === actionId
      && condition.count === 0
      && condition.latestTick == null);
    assert(forbidden, `${label} predicate should reject forbidden action ${actionId}`);
  }

  assert.equal(combatTraceHas(trace.opening, 'physics.impulse', { actionId: 'action_sling' }),
    !!liveCase.expectSlingImpulse, `${label} should match the actual opening sling impulse`);
  if (afterReload) {
    assert(!combatTraceHas(trace, 'physics.impulse', { actionId: 'action_sling' }),
      `${label} should not repeat the sling on load`);
  }
  assert(!combatTraceHas(trace.opening, 'attachment.broken', { reason: 'action_cut' }),
    `${label} should not convert live branch resolution into evidence destruction`);
}
