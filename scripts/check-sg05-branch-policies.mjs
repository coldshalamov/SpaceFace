#!/usr/bin/env node
import assert from 'node:assert/strict';
import { SIM_DT, TICKS_PER_SECOND } from '../src/core/clock.js';
import { shouldRunSystemThisStep } from '../src/core/catchupPolicy.js';
import { createDeterministicEventTrace } from '../src/core/eventTrace.js';
import { validateEvidenceDocument, formatEvidenceIssue } from '../src/contracts/evidenceSchemas.js';
import { BASE_TAPE_PATH, beatById, readJson, readScenarioContract } from './lib/check-47a-common.mjs';
import { bootSimHost } from './test-kit/simHost.mjs';

const tape = readJson(BASE_TAPE_PATH);
const contract = readScenarioContract();
const policies = contract.branches;
const decision = tape.frames.find(frame => frame.commands?.some(c => c.kind === 'scenarioBranch'));
const opening = tape.frames.filter(frame => frame.tick < decision.tick);
const resolutionTick = beatById(contract, 'resolution_branch').timeStartS * TICKS_PER_SECOND;
const reloadTick = resolutionTick + TICKS_PER_SECOND;
const endTick = reloadTick + TICKS_PER_SECOND;
assert.equal(tape.tickRate, TICKS_PER_SECOND);
assert(decision.tick >= resolutionTick && decision.tick < reloadTick);

const h = await bootSimHost({ seed: tape.seed, boot: { kind: 'scenario47a' }, scenarioContract: contract });
const { state, registry } = h;
const save = registry.get('save');
const trace = createDeterministicEventTrace(h.bus, state, {
  events: ['scenario:branchResolved', 'scenario:factChanged', 'presentation:cue'],
});

async function flyUntil(until, frames = []) {
  const player = h.tape47a(frames);
  for (let tick = state.tick; tick < until; tick++) {
    await player.apply(tick);
    await h.step(1);
  }
  player.finish();
  assert.equal(state.tick, until);
}

async function restore(json, tick) {
  const loaded = await h.reload(JSON.parse(json), 'sg05-policy');
  assert(loaded.ok, 'the policy save must load');
  assert.equal(state.tick, tick);
}

function checkOutcome(branch) {
  const { active, resolution, facts } = state.scenario;
  assert.equal(active.activeBeatId, 'resolution_branch');
  assert.equal(resolution?.branchId, branch.id);
  assert.equal(resolution.source, branch.policyId);
  assert.deepEqual(resolution.lifecycle, branch.lifecycle);
  assert(branch.worldFactEffects.length > 0);
  for (const effect of branch.worldFactEffects) {
    assert.equal(facts[effect.factId].value, effect.value, effect.factId);
  }
}

try {
  await h.enterFlight();
  await flyUntil(opening.at(-1).tick + 1, opening);

  // The endurance flights exercise every physics step. This policy check
  // advances only the real clock and the scheduled scenario calendar across
  // the idle tape, then returns to full flight before the branch unlocks.
  const core = registry.get('core');
  const scenario = registry.get('scenarioRuntime');
  while (state.tick < resolutionTick - 2) {
    core.preStep(SIM_DT, state);
    if (shouldRunSystemThisStep(scenario.name, state)) scenario.update(SIM_DT, state);
  }
  await flyUntil(resolutionTick - 1);
  assert.deepEqual(state.scenario.enteredBeatIds,
    contract.beats.filter(beat => beat.timeStartS < resolutionTick / TICKS_PER_SECOND).map(beat => beat.id));
  const helpers = h.runtime.getHelpers();
  for (const branch of policies) {
    assert.equal(helpers.applyScenarioBranch(branch.id, { source: branch.policyId }).reason, 'branch_locked',
      branch.id + ' must still be locked before the resolution beat');
  }

  const prefix = JSON.stringify(save.serialize('sg05-before-resolution'));
  const completed = [];
  for (const branch of policies) {
    const frame = { ...decision, commands: [{ kind: 'scenarioBranch', branchId: branch.id, source: branch.policyId }] };
    const report = validateEvidenceDocument({ ...tape, frames: [...opening, frame] }, { file: BASE_TAPE_PATH });
    assert(report.ok, report.issues.map(formatEvidenceIssue).join('\n'));

    await restore(prefix, resolutionTick - 1);
    trace.clear();
    await flyUntil(reloadTick, [frame]);
    checkOutcome(branch);
    const resolved = JSON.stringify(save.serialize('sg05-after-resolution'));
    await flyUntil(endTick);
    checkOutcome(branch);

    const events = trace.snapshot();
    const receipts = events.filter(e => e.type === 'scenario:branchResolved');
    assert.equal(receipts.length, 1, branch.id + ' should resolve exactly once');
    const receipt = receipts[0].payload;
    assert.equal(receipt.branchId, branch.id);
    assert.equal(receipt.source, branch.policyId);
    assert.deepEqual(receipt.lifecycle, branch.lifecycle);
    const changes = events.filter(e => e.type === 'scenario:factChanged');
    assert.deepEqual(changes.map(e => [e.payload.branchId, e.payload.factId, e.payload.after]),
      branch.worldFactEffects.map(effect => [branch.id, effect.factId, effect.value]));
    assert(events.some(e => e.type === 'presentation:cue' && e.payload.id === 'scenario.branch.resolved'
      && e.payload.sourceEvent === 'scenario:branchResolved'), branch.id + ' should present the aftermath');

    trace.clear();
    await restore(resolved, reloadTick);
    await flyUntil(endTick);
    checkOutcome(branch);
    assert(!trace.snapshot().some(e => e.type === 'scenario:branchResolved' || e.type === 'scenario:factChanged'),
      branch.id + ' must not pay out twice after a reload');
    completed.push(branch.id);
  }
  const envelope = readJson('test/47a.telemetry.save-v27.expected.json');
  assert(completed.length >= envelope.acceptanceCriteria.policyCompletionCountMin);
  assert.deepEqual(completed, policies.map(branch => branch.id));
  console.log('SG-05 branch policy checks OK (' + completed.join(', ') + ')');
} finally {
  trace.dispose();
  h.dispose();
}
