import assert from 'node:assert/strict';
import { validateEvidenceCorpus, formatEvidenceIssue } from '../src/contracts/evidenceSchemas.js';
import { BASE_TAPE_PATH as INPUT_PATH, SCENARIO_PATH, readJson, runJson } from './lib/check-47a-common.mjs';

const ENVELOPE_PATH = 'test/47a.telemetry.save-v27.expected.json';
const envelope = readJson(ENVELOPE_PATH);
const scenario = readJson(SCENARIO_PATH);
const expectedActorCount = scenario.actors.length;

const evidence = validateEvidenceCorpus([
  { path: INPUT_PATH, data: readJson(INPUT_PATH) },
  { path: ENVELOPE_PATH, data: envelope },
  { path: SCENARIO_PATH, data: scenario },
]);
assert(evidence.ok, evidence.issues.map(formatEvidenceIssue).join('\n'));

function scenarioTrace(ticks, encounter = false) {
  const trace = runJson([
    'scripts/sf.mjs', 'trace', '47a', '--seed', '47', '--ticks', String(ticks),
    '--inputs', INPUT_PATH, '--physics-backend', 'rapier-dynamic',
    '--events', 'scenario.*,combat:actionStarted,tether:attached,presentation:cue', '--limit', '1500',
    ...(encounter ? ['--scavenger-refusal'] : []),
  ]);
  assert.equal(trace.schema, 'spaceface.sfCliResult.v1', 'sf trace should use the canonical CLI envelope');
  assert.equal(trace.ok, true);
  assert.equal(trace.result.schema, 'spaceface.sfSimTraceResult.v1');
  assert.equal(trace.result.trace.records[0]?.seq, 0, 'the trace must retain the opening commands');
  return trace.result;
}

function authoredCues({ trace, metrics }) {
  // Sector traffic can attach a different tow on the same flight. Match the
  // command, both endpoints and the presentation cue to the pilot's line.
  const request = trace.records.find(({ type, payload }) => type === 'combat:actionStarted'
    && payload.actionId === 'action_attach' && payload.source?.controllerId === 'golden-tape');
  assert(request?.payload.target?.entityId != null, 'the opening attach must name its target');
  const lines = trace.records.filter(({ type, payload }) => type === 'tether:attached'
    && payload.attachmentDefId === 'attachment_massline' && payload.actorId === request.payload.actorId
    && payload.targetId === request.payload.target.entityId);
  assert.equal(lines.length, 1, 'the pilot should attach one Massline to the spindle');
  assert.equal(metrics.masslineAttached, 1);
  assert.equal(lines[0].tick, metrics.firstTetherAttachTick);
  assert.equal(lines[0].tick, 4, 'the first Massline must attach at tick 4');
  return trace.records.filter(({ type, payload }) => type === 'presentation:cue'
    && (payload.id.startsWith('scenario.') || (payload.id.startsWith('tether.')
      && payload.payload?.attachmentId === lines[0].payload.attachmentId)));
}

const result = scenarioTrace(720);
assert.equal(result.scenarioContract.id, 'scenario.47a.mass-discrepancy', 'trace should load the canonical 47-A scenario contract');
assert.equal(result.scenarioContract.source, SCENARIO_PATH, 'trace should report the canonical scenario contract path');
assert.equal(result.scenarioContract.activeBeatId, 'drop_wreck_field', '720-tick smoke run should honestly enter only the first 47-A beat');
assert.deepEqual(result.scenarioContract.enteredBeatIds, ['drop_wreck_field'], 'smoke run should not claim later beats');
assert.equal(result.scenarioContract.factCount, 5, 'scenario runtime should initialize declared world facts');
assert.equal(result.scenarioContract.actorCount, expectedActorCount, 'scenario runtime should see every declared actor');
assert.equal(result.scenarioContract.boundActorCount, expectedActorCount, 'scenario runtime should bind the complete Phase 0 actor cast');
assert.deepEqual(result.scenarioContract.unresolvedActorIds, [], 'scenario runtime should have no unresolved required actors');

const counts = result.traceSummary.types || {};
assert.equal(counts['scenario:loaded'], 1, 'scenario trace should prove contract load');
assert.equal(counts['scenario:factsInitialized'], 1, 'scenario trace should prove fact initialization');
assert.equal(counts['scenario:actorBindings'], 1, 'scenario trace should prove actor binding audit');
assert.equal(counts['scenario:beatEntered'], 1, 'scenario trace should prove beat entry');
// Fair start: 47-A speaks on the beat a line describes (undock, first rope, first tow), never on the
// scenario clock. This tape starts in flight and never undocks, so Kessler stays quiet through it;
// test/fair-start.test.mjs drives the live cues.
assert.equal(counts['scenario:dialogueLine'] || 0, 0, 'the job does not talk on the clock: no undock on this tape, no Kessler line');
const smokeScenarioTetherCues = authoredCues(result);
// The spindle permits overload. The gentle opening should keep it below the warning.
assert.equal(result.metrics.masslineNearBreak, 0, 'ordinary scenario Massline towing must not invent impending breakage');
assert.equal(result.metrics.masslineBroken, 0, 'ordinary scenario Massline towing must retain its line');
assert.equal(smokeScenarioTetherCues.length, 2,
  'scenario trace should route the first beat and actual Massline attach through SG-08');
assert.deepEqual([...new Set(smokeScenarioTetherCues.map((record) => record.payload.id))].sort(), [
  'scenario.signal.pulse',
  'tether.attach',
], 'smoke scenario/tether cue family should remain exact while combat adds its own cues');
assert(result.trace.records.some((record) => record.type === 'scenario:beatEntered'
  && record.payload.beatId === 'drop_wreck_field'), 'trace records should name the first beat');
assert(result.trace.records.some((record) => record.type === 'tether:attached'
  && record.payload.targetId != null), 'trace records should include the tether target payload');
assert(result.trace.records.some((record) => record.type === 'presentation:cue'
  && record.payload.id === 'scenario.signal.pulse'), 'trace records should include the first scenario presentation cue');
assert(result.trace.records.some((record) => record.type === 'presentation:cue'
  && record.payload.id === 'tether.attach'), 'trace records should include the Massline attach presentation cue');
assert(!result.trace.records.some((record) => record.type === 'scenario:dialogueLine'),
  'the first Kessler line waits for the undock it describes, not the first beat\'s clock');

// The protected tutorial does not authorize scavenger fire. Fly the refusal
// through its full warning window and require the shot by the authored deadline.
const progressed = scenarioTrace(envelope.acceptanceCriteria.firstHostileShotTickMax, true);
assert.equal(progressed.scenarioContract.activeBeatId, 'scavenger_arrival',
  'refusal run should enter the third 47-A beat');
assert.deepEqual(progressed.scenarioContract.enteredBeatIds,
  ['drop_wreck_field', 'stabilize_spindle', 'scavenger_arrival'],
  'progressed run should honestly report every entered beat through scavenger arrival');
assert.equal(progressed.scenarioContract.boundActorCount, expectedActorCount, 'progressed run should keep every actor bound');
assert.deepEqual(progressed.scenarioContract.unresolvedActorIds, [], 'progressed run should not lose actor bindings');
assert((progressed.traceSummary.types['scenario:beatEntered'] || 0) >= 3,
  'progressed trace should prove the first three beat entries');
assert.equal(progressed.traceSummary.types['scenario:dialogueLine'] || 0, 0,
  'entering a beat no longer speaks its line: the undock, rope and tow lines wait for the pilot to do those things');
const progressedScenarioTetherCues = authoredCues(progressed);
assert.equal(progressed.metrics.masslineNearBreak, 0,
  'the ordinary scenario Massline must not acquire a false overload warning in later beats');
assert.equal(progressed.metrics.masslineBroken, 0,
  'the ordinary scenario Massline must remain attached through scavenger arrival');
assert.equal(progressedScenarioTetherCues.length, 4,
  'progressed run should route the three entered beats and actual Massline attach through SG-08');
assert.deepEqual([...new Set(progressedScenarioTetherCues.map((record) => record.payload.id))].sort(), [
  'scenario.comms.denial',
  'scenario.comms.kessler',
  'scenario.signal.pulse',
  'tether.attach',
], 'progressed scenario/tether cue family should remain exact while combat adds its own cues');
assert(progressed.metrics.presentationCue >= progressedScenarioTetherCues.length,
  'progressed presentation metric should include the authored scenario/tether cues');
assert(progressed.trace.records.some((record) => record.type === 'scenario:beatEntered'
  && record.payload.beatId === 'scavenger_arrival'), 'trace records should name scavenger_arrival');
assert(progressed.trace.records.some((record) => record.type === 'presentation:cue'
  && record.payload.id === 'scenario.comms.kessler'), 'progressed trace should include Kessler comms as a semantic cue');
assert(!progressed.trace.records.some((record) => record.type === 'scenario:dialogueLine'
  && record.payload.lineId === 'dialogue.47a.kessler.scavengers'), 'the scavenger line waits for the first tow after the rope line, not the beat clock');
assert(progressed.metrics.firstHostileShotTick != null
  && progressed.metrics.firstHostileShotTick <= envelope.acceptanceCriteria.firstHostileShotTickMax,
  'progressed run should prove first hostile fire inside the authored 90s window');
assert(progressed.metrics.hostileCombatFire > 0, 'progressed run should count hostile scenario fire');

const compare = runJson([
  'scripts/sf-sim.mjs',
  'compare',
  '47a',
  '--seed',
  '47',
  '--ticks',
  '720',
  '--inputs',
  INPUT_PATH,
  '--expect',
  ENVELOPE_PATH,
  '--reload-at',
  '600',
  '--physics-backend',
  'rapier-dynamic',
]);
assert.equal(compare.schema, 'spaceface.sfSimCompareResult.v1', 'compare should emit a versioned result');
assert.equal(compare.ok, true, 'scenario runtime should preserve reload parity');
assert.equal(compare.baseline.scenarioContract.activeBeatId, 'drop_wreck_field', 'baseline should preserve active beat');
assert.equal(compare.candidate.scenarioContract.activeBeatId, 'drop_wreck_field', 'reload candidate should preserve active beat');
assert.equal(compare.baseline.scenarioContract.boundActorCount, expectedActorCount, 'baseline should preserve complete actor binding');
assert.equal(compare.candidate.scenarioContract.boundActorCount, expectedActorCount, 'reload candidate should preserve complete actor binding');
assert.equal(compare.comparison.ok, true, 'scenario runtime should not introduce replay diffs');
assert.deepEqual(compare.comparison.diffs, [], 'scenario runtime should preserve every strict envelope check');

console.log('SG-05 scenario runtime bridge checks OK');
