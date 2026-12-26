#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  branchById, combatTraceHas, HANDOFF_TACTICS, lineAction, readScenarioContract, run47aTactic,
} from './lib/check-47a-common.mjs';

const scenario = readScenarioContract();
const tactics = [
  { id: 'precision_pilot', branchId: 'escape_with_evidence', commands: [] },
  {
    id: 'momentum_predator', branchId: 'destroy_evidence',
    commands: [lineAction(720, 'action_reel'), lineAction(722, 'action_sling'), lineAction(726, 'action_cut')],
  },
  ...HANDOFF_TACTICS,
];
assert.equal(new Set(tactics.map(t => t.id)).size, tactics.length);
assert.deepEqual(tactics.map(t => t.branchId).sort(), scenario.branches.map(b => b.id).sort(),
  'each authored branch needs its own tactic');

const completed = [];
for (const tactic of tactics) {
  const trace = run47aTactic(tactic, branchById(scenario, tactic.branchId));
  const { metrics } = trace;
  assert.equal(metrics.firstTetherAttachTick, 4, `${tactic.id} must keep the opening attach timing`);
  assert(metrics.combatDamage > 0, `${tactic.id} must deal damage`);
  assert(metrics.hostileCombatFire > 0, `${tactic.id} must face hostile fire`);
  assert.equal(metrics.masslineBroken, tactic.id === 'momentum_predator' ? 1 : 0,
    `${tactic.id} must preserve the line unless deliberately severing it`);
  if (tactic.id === 'precision_pilot') {
    assert.equal(metrics.masslineAttached, 1);
    assert(metrics.projectileHits > 0, 'precision pilot must land weapon hits');
  } else {
    const cut = tactic.id === 'momentum_predator';
    assert(metrics.tetherReel >= (cut ? 2 : 4), `${tactic.id} must tighten the tow`);
    assert.equal(combatTraceHas(trace.opening, 'physics.impulse', { actionId: 'action_sling' }),
      cut || !!tactic.expectSlingImpulse, `${tactic.id} must match its physical sling action`);
    assert.equal(combatTraceHas(trace.opening, 'attachment.broken', { reason: 'action_cut' }), cut,
      `${tactic.id} must match its deliberate cut`);
  }
  completed.push(`${tactic.id}:${tactic.branchId}`);
}
console.log(`47-A tactic checks OK (${completed.join(', ')})`);
