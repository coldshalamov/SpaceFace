// PQ-146 supersedes forced kit ranking: tools are neutral, earned physical acts add style.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards, estimateBoardScore, SWARM_CHAMPION_PURSE } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createComboState, recordTrick, bankActive } from '../src/systems/stuntCombo.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
function boot() {
  const state = createGameState(17402); const bus = createBus(); const drops = [], paid = [];
  bus.on('combat:rewardPaid', p => paid.push(p));
  state.playerId = 0;
  runSession.init({ state, bus }); survivalRewards.init({ state, bus });
  bus.on('loot:drop', p => drops.push(p));
  const setup = { kind: 'survival', ruleset: 'swarm', seed: 17402, arenaId: 'helios_core' };
  bus.emit('run:beginRequested', setup);
  let phase = 'loadout';
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: phase, nextPhase }); phase = nextPhase;
  }
  state.stunts.combo = createComboState();
  state.run.wave = 1;
  noteSwarmPilotAction(state);
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ ...setup, wave: 1 }) });
  let nextId = 1;
  function clear() {
    const killed = nextId - 1;
    bus.emit('run:waveCleared', { wave: 1, runWave: 1, completionKind: 'cohort',
      requested: killed, admitted: killed, killed, starved: false });
  }
  return { state, bus, drops, paid, clear, kill({ weaponId = 'wpn_pulse_laser_s', playerOwned = true, threatClass = 'fodder' } = {}) {
    const victim = { id: nextId++, alive: true, type: 'ship', pos: { x: 40, z: 0 }, data: { runCohort: 'survival', runWave: 1, threatClass } };
    state.entities.set(victim.id, victim); bus.emit('entity:spawned', { entity: victim }); victim.alive = false;
    const receipt = { id: victim.id, killerId: playerOwned ? 0 : 999, tick: state.tick, weaponId };
    bus.emit('entity:killed', receipt); bus.emit('combat:kill', receipt);
    return victim;
  }, close() { survivalRewards.destroy(); runSession.destroy(); } };
}
test('live kill producers pay every gun and player-owned collision the same immutable threat base', () => {
  const h = boot();
  try {
    for (const weaponId of ['wpn_pulse_laser_s', 'wpn_autocannon_m', 'wpn_concussion_cannon_m', null, 'future_tool']) h.kill({ weaponId });
    assert.equal(h.state.run.score, 500);
    assert.equal(h.state.run.credits, 50);
    assert.equal(h.drops.length, 0);
    assert.equal(h.paid.length, 5);
    assert.ok(h.paid.every(p => p.credits === 10 && p.wallet === 'run'));
    h.clear();
    assert.equal(h.state.run.credits, 100, 'five payments plus 50 Scrap for a full round-one clear');
    assert.equal(h.state.run.score, 500, 'clearing grants no unrelated score');
    h.clear();
    assert.equal(h.state.run.credits, 100, 'a duplicate pays neither kills nor clear Scrap twice');
  } finally { h.close(); }
});
test('an unowned kill earns nothing and halves the clear pay alongside a credited boss kill', () => {
  const h = boot();
  try {
    h.kill({ playerOwned: false }); h.kill({ threatClass: 'boss' });
    assert.equal(h.state.run.score, 2000);
    // A boss round holds one 300 Scrap champion purse, shared by however many champions it brings.
    h.clear();
    assert.equal(h.state.run.credits, SWARM_CHAMPION_PURSE + 25, 'the boss pays the purse and one of two kills earns 25 clear Scrap');
  } finally { h.close(); }
});
test('kills pay once across repeated death routing, a stale pickup, a load and a round clear', () => {
  const h = boot();
  try {
    const victim = h.kill();
    assert.equal(h.state.run.credits, 10);
    const saved = survivalRewards.serialize();
    assert.deepEqual(saved.entitlements, {});
    assert.deepEqual(saved.chips, {});
    survivalRewards.deserialize(saved);
    h.bus.emit('entity:killed', { id: victim.id, killerId: 0 });
    h.bus.emit('pickup:collected', { pickupId: 50, collectorId: 0 });
    assert.equal(h.state.run.credits, 10);
    h.kill(); h.kill();
    assert.equal(h.state.run.credits, 30);
    h.clear();
    assert.equal(h.state.run.credits, 80);
    assert.equal(h.paid.length, 3);
  } finally { h.close(); }
});
test('a kill immediately preceding defeat settles into the run once without entering Adventure', () => {
  const h = boot();
  try {
    const before = h.state.player.credits;
    h.kill();
    assert.equal(h.state.run.credits, 10);
    h.bus.emit('player:death', {});
    h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_death' });
    h.clear();
    assert.equal(h.state.run.credits, 10);
    assert.equal(h.paid.length, 1);
    assert.equal(h.state.player.credits, before);
  } finally { h.close(); }
});
test('worked A bank pays actual run score once and cumulative stipend caps at twenty percent', () => {
  const h = boot();
  try {
    const ids = ['rock_discovery', 'bolas', 'bank_job'];
    for (let i = 0; i < 3; i++) {
      const victim = h.kill(); const budget = victim.data.stuntThreat;
      recordTrick(h.state.stunts.combo, { trickId: ids[i], episodeId: `p${i}`, tick: i * 180, rootTick: i * 180,
        victimLives: [{ lifeId: budget.lifeId, threatClass: budget.threatClass, dead: true }] });
    }
    assert.equal(h.state.run.score, 300, 'pending raw does not pay score');
    bankActive(h.state.stunts.combo); h.bus.emit('stunt:styleBanked', {});
    assert.equal(h.state.run.score, 760); assert.equal(h.state.run.credits, 36);
    h.bus.emit('stunt:styleBanked', {}); assert.equal(h.state.run.score, 760);
    h.clear();
    assert.equal(h.state.run.credits, 86, 'the stipend and three kills stack with 50 clear Scrap');
    survivalRewards.init({ state: h.state, bus: h.bus }); h.bus.emit('stunt:styleBanked', {});
    assert.equal(h.state.run.score, 760); assert.equal(h.state.run.credits, 86);
  } finally { h.close(); }
});
test('stipend uses cumulative floor across banks, not independent per-bank rounding', () => {
  const h = boot();
  try {
    for (let i = 0; i < 3; i++) h.kill();
    const combo = h.state.stunts.combo;
    const cash = h.state.run.credits;
    assert.equal(cash, 30);
    combo.banks = [{ bankId: 1, points: 49 }]; h.bus.emit('stunt:styleBanked', {}); assert.equal(h.state.run.credits - cash, 0);
    combo.banks.push({ bankId: 2, points: 49 }); h.bus.emit('stunt:styleBanked', {}); assert.equal(h.state.run.credits - cash, 1);
    combo.banks.push({ bankId: 3, points: 10000 }); h.bus.emit('stunt:styleBanked', {}); assert.equal(h.state.run.credits - cash, 6);
  } finally { h.close(); }
});
test('board estimate never awards a force coefficient or a mandatory winner', () => {
  assert.equal(estimateBoardScore({ gunKills: 3 }), 300);
  assert.equal(estimateBoardScore({ physicsKills: 3 }), 300);
  assert.equal(estimateBoardScore({ physicsKills: 3, playerPhysics: false }), 0);
  assert.equal(estimateBoardScore({ physicsKills: 3, stuntPoints: 460 }), 760);
});
