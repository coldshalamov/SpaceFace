import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { clearCrucibleSetup, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

test('survivors of the timed eighth round pay and count exactly once when shot in the ninth', t => {
  resetCrucibleMetaForTests();
  const setup = swarmPlaySetup({ hullId: 'ship_hornet', gunDefId: 'wpn_autocannon_s', arenaId: 'helios_core' });
  const sim = createSimulation({ seed: setup.seed,
    systems: [combat, spawnBudget, runSession, survivalRewards, survivalWave, survivalRun, survivalResults] });
  t.after(() => { sim.dispose(); clearCrucibleSetup(); resetCrucibleMetaForTests(); });
  const { state, bus, registry } = sim;
  const owner = registry.get('survivalWave'), machine = registry.get('survivalRun');
  state.mode = 'flight';
  state.settings.gameplay.lightSwarm = false;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 260, hullMax: 260,
    radius: 14, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  const awards = [], deaths = [], clears = [];
  let result;
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(e); });
  bus.on('entity:killed', e => deaths.push(e));
  bus.on('run:waveCleared', e => clears.push(e));
  bus.on('run:resultsReady', e => { result = e; });
  const shoot = e => {
    bus.emit('projectile:hit', { targetId: e.id, ownerId: pilot.id, pos: e.pos, weaponId: 'wpn_autocannon_s',
      damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} } });
    assert.equal(e.alive, false);
    return deaths.at(-1);
  };
  const fight = wave => {
    for (let i = 0; i < 300 && (state.run.phase !== 'active' || state.run.wave !== wave); i++) {
      const run = state.run;
      if (run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
      if (run.phase === 'draft') {
        if (run.pilot.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        else {
          bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
          bus.emit('run:draftResolved', {});
        }
      }
      machine.update(SIM_DT);
    }
    assert.equal(state.run.phase, 'active');
    assert.equal(state.run.wave, wave);
    noteSwarmPilotAction(state);
  };
  bus.emit('run:beginRequested', { ...setup, kind: 'survival', ruleset: 'swarm', startWave: 8 });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  fight(8);
  sim.runTicks(30);
  const [old, survivor] = [...owner._cohort.values()].map(m => m.entity);
  const threat = survivor.data.stuntThreat;
  assert.ok(threat?.lifeId);
  const oldReceipt = shoot(old);
  assert.equal(awards.length, 1);

  // Cross the timer and the real draft before the corpse sweep, so a delayed
  // copy of the first kill still finds the defeated body in the entity map.
  state.simTime += owner._durationSeconds();
  owner.update();
  assert.equal(clears[0]?.completionKind, 'duration');
  fight(9);
  assert.equal(state.entities.get(old.id), old);
  assert.equal(old.data.runWave, 8);
  assert.equal(owner._cohort.get(survivor.id)?.entity, survivor);
  assert.equal(survivor.data.stuntThreat, threat);
  assert.equal(survivor.data.runWave, 9);

  const count = () => ({ payments: awards.length, resolved: owner._resolved,
    credits: state.run.credits, xp: state.run.xp, score: state.run.score });
  const before = count();
  bus.emit('entity:killed', oldReceipt);
  bus.emit('entity:killed', { ...oldReceipt, id: survivor.id });
  assert.deepEqual(count(), before, 'a stale receipt or a live holder cannot pay or resolve');
  const receipt = shoot(survivor);
  const after = count();
  assert.equal(after.payments, 2);
  assert.ok(after.credits > before.credits && after.xp > before.xp && after.score > before.score);
  assert.equal(after.resolved, before.resolved + 1);
  bus.emit('entity:killed', receipt);
  assert.deepEqual(count(), after, 'repeating the genuine receipt is harmless');
  bus.emit('player:death', { attacker: 'Wasp', cause: 'rammed', vitalsPct: {} });
  state.simTime += 1.3;
  registry.get('survivalResults').update(SIM_DT, state);
  assert.equal(result?.kills, 2);
});
