// No flight boot. Drive the stock wave plan, real purse and pilot listeners
// with a controlled kill ledger, then vary the proof for the loaded throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { packedImpact } from './helpers/swarmHaulPilot.mjs';
import { packedWasp, waspWallResult, watchWallReceipts } from './helpers/swarmRound21.mjs';

const wave = 21, seed = 73311, arenaId = 'helios_core';
const wasp = 'wasp_swarmer';
const punch = { loot: 'bruiser_brawler', cls: 'room', by: 'rock', carried: wasp };
const award = { wave, line: 'Punched through with a Wasp.', credits: 105 };
const clear = { wave, runWave: wave, completionKind: 'cohort', admitted: 19, starved: false };
const release = { tick: 300, core: 46, gen: 7, cargo: ['patrol_lawman', wasp] };
const hit = { ...punch, launch: 300, tick: 305, core: 46, gen: 7 };
const row = { alive: true, phase: 'cleanup', clear, ledger: [punch], downed: [hit], releases: [release], bonuses: [award] };

test('the stock Wall pays the pilot 105 for a Wasp punch, independent of the Reef bounty', t => {
  const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
  assert.ok(plan.swarm.killTarget > 0, 'R21 clears by cohort');
  for (const id of [wasp, 'patrol_lawman', 'bruiser_brawler', 'field_anchor_controller']) {
    assert.ok(plan.schedule.some(e => e.enemyId === id && e.count > 0), id);
  }
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  const session = Object.create(runSession), rewards = Object.create(survivalRewards);
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  session.init(ctx);
  rewards.init(ctx);
  t.after(() => { rewards.destroy(); session.destroy(); });
  const result = { alive: true, phase: 'cleanup', bonuses: [], kills: 0 };
  watchWallReceipts(ctx, result);
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:awarded', { wave, reason: 'swarm:eventBounty', credits: 45 });
  bus.emit('swarm:roundFacts', { wave, arenaId, facts: { killOrder: [punch] } });
  assert.deepEqual(result.bonuses, []);
  bus.emit('run:waveCleared', { ...clear, admitted: plan.swarm.killTarget });
  bus.flush();
  assert.deepEqual(result.bonuses, [award]);
  assert.equal(waspWallResult(result), null);
});

test('a lethal delivery remains visible after death without claiming a payout', () => {
  const lost = { ...row, alive: false, phase: 'ended', ledger: undefined, bonuses: [] };
  const spec = { cargo: [wasp], target: loot => loot === punch.loot };
  assert.equal(packedImpact(lost, spec), true);
  assert.equal(packedWasp(lost), false);
  assert.equal(packedImpact({ ...lost, releases: [{ ...release, gen: 8 }] }, spec), false);
  assert.equal(packedImpact({ ...lost, downed: [{ ...hit, loot: 'patrol_lawman' }] }, spec), false);
});

test('direct Wasp hits and loaded releases both pay on either heavy, only one proves packed cargo', () => {
  for (const loot of ['bruiser_brawler', 'field_anchor_controller']) {
    const direct = { ...row, ledger: [{ loot, cls: 'room', by: wasp }] };
    assert.equal(waspWallResult(direct), null);
    assert.equal(packedWasp(direct), false);
    assert.equal(packedWasp({ ...row, ledger: [{ ...punch, loot }], downed: [{ ...hit, loot }] }), true);
  }
});

test('the Wasp must ride this release and break the same kind of heavy the ledger recorded', () => {
  for (const change of [{ tick: 298 }, { tick: 306 }, { core: 31 }, { gen: 6 }, { cargo: ['patrol_lawman'] }]) {
    assert.equal(packedWasp({ ...row, releases: [{ ...release, ...change }] }), false);
  }
  for (const change of [{ tick: 298 }, { carried: null }, { cls: 'gun' }, { loot: 'field_anchor_controller' }]) {
    assert.equal(packedWasp({ ...row, downed: [{ ...hit, ...change }] }), false);
  }
  assert.equal(packedWasp({ ...row, downed: [{ ...hit, core: 999 }, hit] }), true);
});

test('the pilot rejects gun kills, a stray receipt, a timed clear and incorrect payouts', () => {
  for (const change of [{ cls: 'gun' }, { cls: 'unowned' }, { carried: null }, { loot: 'patrol_lawman' }]) {
    const ledger = [{ ...punch, ...change }];
    assert.equal(waspWallResult({ ...row, ledger, bonuses: [] }), 'no heavy broken by a Wasp');
    assert.equal(waspWallResult({ ...row, ledger }), 'paid without a Wasp kill');
  }
  for (const change of [{ wave: 20 }, { runWave: 20 }, { completionKind: 'duration' }, { admitted: 0 }, { starved: true }]) {
    assert.ok(waspWallResult({ ...row, clear: { ...clear, ...change } }));
  }
  for (const change of [{ phase: 'active' }, { alive: false }, { ledger: null }, { clear: null }]) {
    assert.ok(waspWallResult({ ...row, ...change }));
  }
  for (const bonuses of [[], [award, award], [{ ...award, credits: 104 }], [{ ...award, wave: 22 }], [{ ...award, line: 'Other' }]]) {
    assert.equal(waspWallResult({ ...row, bonuses }), 'missing or incorrect payment');
    assert.equal(packedWasp({ ...row, bonuses }), false);
  }
});
