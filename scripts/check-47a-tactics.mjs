#!/usr/bin/env node
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import {
  branchById, combatTraceHas, checkHandoffReload, runHandoffReload, TACTICS_47A as tactics, readScenarioContract, run47aTactic, TACTIC_END_TICK,
} from './lib/check-47a-common.mjs';

const scenario = readScenarioContract();
assert.equal(new Set(tactics.map(t => t.id)).size, tactics.length);
assert.deepEqual(tactics.map(t => t.branchId).sort(), scenario.branches.map(b => b.id).sort(),
  'each authored branch needs its own tactic');

const { values } = parseArgs({ options: {
  case: { type: 'string' }, ticks: { type: 'string' }, reload: { type: 'boolean' }, 'reload-only': { type: 'boolean' },
} });
const reloadOnly = values['reload-only'];
assert(!(reloadOnly && values.reload), 'choose --reload for both flights or --reload-only for one');
const selected = values.case == null ? tactics : tactics.filter(tactic => tactic.id === values.case);
assert(selected.length, `unknown --case ${values.case}`);
const ticks = Number(values.ticks ?? TACTIC_END_TICK);
assert(Number.isSafeInteger(ticks) && ticks >= 5400 && ticks <= TACTIC_END_TICK,
  `--ticks must include the 90-second encounter and end by tick ${TACTIC_END_TICK}`);
assert(ticks === TACTIC_END_TICK || values.case, 'a partial probe needs a specific --case');
if (values.reload || reloadOnly) assert(ticks === TACTIC_END_TICK && selected.every(t => t.predicateId),
  'a reload requires a full handoff case');
for (const tactic of selected) {
  const branch = branchById(scenario, tactic.branchId);
  const trace = reloadOnly ? runHandoffReload(tactic, branch) : run47aTactic(tactic, branch, null, ticks);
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
  if (values.reload) checkHandoffReload(tactic, branch, trace);
  const result = ticks === TACTIC_END_TICK ? tactic.branchId + (reloadOnly ? ' after reload only' : '') : `partial through tick ${ticks}`;
  console.log(`47-A ${tactic.id} ${result}: hostile shots=${metrics.hostileCombatFire} `
    + `first=${metrics.firstHostileShotTick} gunnerCone=${metrics.firstGunnerCone ?? 'none'} `
    + `breaks=${metrics.masslineBroken} warnings=${metrics.masslineNearBreak} path=[${metrics.towPath}]`);
}
