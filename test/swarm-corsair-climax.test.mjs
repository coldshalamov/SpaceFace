import assert from 'node:assert/strict';
import test from 'node:test';
import { installAchievements } from '../src/systems/achievements.js';
import { CORSAIR_WING_BREAK_TICKS } from '../src/data/swarmBossTricks.js';
import { corsairs } from './helpers/swarm-wing.mjs';
import { createSimulation } from '../src/core/sim.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { combat } from '../src/systems/combat.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

test('round ten transfers ordinary Corsair hits into one pooled bar until the last raider falls', t => {
  const seed = 4242;
  const sim = createSimulation({ seed, systems: [
    runSession, spawnBudget, combat, survivalWave, survivalRun, swarmBossTricks, swarmJuice,
  ] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 14 });
  state.playerId = pilot.id;
  const hp = [], down = [], clears = [];
  bus.on('swarm:bossHp', p => hp.push(p));
  bus.on('swarm:bossDown', p => down.push(p));
  bus.on('run:waveCleared', p => clears.push(p));
  state.mode = 'flight';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: FOUNDRY_ARENA_ID, startWave: 10 });
  bus.emit('run:loadoutReady', {});
  state.input.fire = true;
  for (let i = 0; i < 500 && hp.at(-1)?.total !== 5; i++) sim.step();
  const wing = state.entityList.filter(e => e.data?.swarmBossWing === 'corsair_wing');
  assert.equal(wing.length, 5);
  assert.equal(new Set(wing.map(e => e.data.ai.squadId)).size, 1);
  const max = wing.reduce((sum, e) => sum + e.hullMax, 0);
  for (const member of wing) {
    for (let shot = 0; member.alive && shot < 80; shot++) {
      const result = sim.helpers.routeCombatDamage({ attackerId: pilot.id, targetId: member.id,
        origin: { kind: 'weapon' }, packet: scalarHitToDamagePacket({ damage: 24, damageType: 'kinetic' }) });
      assert.ok(result.totalApplied > 0);
      sim.step();
      const live = wing.filter(e => e.alive);
      assert.equal(hp.at(-1).total, 5);
      assert.equal(hp.at(-1).alive, live.length);
      const fraction = live.reduce((sum, e) => sum + e.hull, 0) / max;
      assert.ok(Math.abs(hp.at(-1).frac - fraction) < 0.01);
      if (live.length) assert.equal(down.length, 0);
    }
    assert.equal(member.alive, false);
  }
  sim.runTicks(3);
  assert.equal(hp.at(-1).frac, 0);
  assert.deepEqual(down.map(p => p.wave), [10]);
  assert.deepEqual(clears.map(p => p.wave), [10]);
});

for (const broken of [false, true]) test(`Corsair clear ${broken ? 'after two scatters' : 'by guns'} pays only earned marks`, t => {
  const { state, bus, scatter, step } = corsairs(t);
  const ledger = installAchievements({ state, bus, shell: null, voice: false,
    storage: { getItem() { return null; }, setItem() {} } });
  t.after(() => ledger.dispose());
  const beats = [], words = [], lines = [], marks = [];
  bus.on('hero:beat', beat => beats.push(beat));
  bus.on('swarm:word', row => words.push(row.word));
  bus.on('toast', row => lines.push(row.text));
  bus.on('feat:earned', row => marks.push(row.id));
  if (broken) {
    scatter();
    step(CORSAIR_WING_BREAK_TICKS);
    scatter();
    step();
    assert.equal(beats.filter(row => row.cause === 'wingBreak').length, 1);
    assert.equal(lines.filter(line => line === 'Five minds. Now none.').length, 1);
    assert.deepEqual(words.filter(word => word === 'FORMATION BROKEN'), ['FORMATION BROKEN']);
  }
  assert.ok(!marks.includes('corsair_break'));
  bus.emit('run:waveCleared', { wave: 10 });
  assert.equal(marks.includes('corsair_break'), broken);
});
