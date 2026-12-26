#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  branchById, combatTraceHas, HANDOFF_TACTICS, readScenarioContract, run47aTactic,
} from './lib/check-47a-common.mjs';

const scenario = readScenarioContract();
const RELOAD_AFTER_LIVE_EVIDENCE_TICK = 12000;
for (const tactic of HANDOFF_TACTICS) {
  const branch = branchById(scenario, tactic.branchId);
  const trace = run47aTactic(tactic, branch);
  assertLivePredicateResolution(trace, tactic, false);
  const resumed = run47aTactic(tactic, branch, RELOAD_AFTER_LIVE_EVIDENCE_TICK);
  assert.equal(resumed.metrics.saveReloads, 1);
  assertLivePredicateResolution(resumed, tactic, true);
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
