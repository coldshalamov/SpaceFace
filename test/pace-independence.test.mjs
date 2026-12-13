import { createImpactHit } from '../src/combat/damage.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { partitionUpdateSystems, shouldSkipSystemThisStep, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { createSimulation } from '../src/core/sim.js';
import { advanceFixedTimestep } from '../src/core/simulationRunner.js';
import { getAuthoritativeInitOrder } from '../src/runtime/authoritativeSystemManifest.js';
import { PRODUCTION_UPDATE_ORDER, SYSTEM_CLOCK, getSystemClock } from '../src/sim/schedule.js';
import { combat } from '../src/systems/combat.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

test('every due Swarm owner keeps its slot on extra steps, with presentation omitted', () => {
  const partitions = partitionUpdateSystems(PRODUCTION_UPDATE_ORDER.map(name => ({ name, update() {} })));
  const { adventurePrimaryOnly } = read('../scripts/engine/ratchets.json');
  for (const mode of ['flight', 'swarm', 'shipbreakingYard']) {
    const state = { mode, runtime: { profileId: 'production' } };
    for (state.tick = 1; state.tick <= 32; state.tick++) {
      state.clockWake = { calendar: state.tick === 32 };
      state.simCatchupIndex = 0;
      const primary = updateQueueForThisStep(partitions, state);
      state.simCatchupIndex = 1;
      const extra = updateQueueForThisStep(partitions, state);
      const expected = primary.filter(({ name }) => {
        if (getSystemClock(name) === SYSTEM_CLOCK.GLASS) return false;
        return mode === 'swarm' || !adventurePrimaryOnly.includes(name) || extra.some(s => s.name === name);
      });
      assert.deepEqual(extra, expected, mode + ' tick ' + state.tick);
      assert.deepEqual(extra, partitions.all.filter(s => !shouldSkipSystemThisStep(s.name, state)));
    }
  }
});

// Play the two lock fixtures' seed and clear beats with the real run and combat
// owners. Supply impacts at physics and sample at save, without booting a driver,
// renderer, storage backend or a full replay host for every frame grouping.
function runAtPace(spec, frames, pace) {
  const hash = createHash('sha256');
  const record = (...row) => hash.update(JSON.stringify(row) + '\n');
  const clears = new Set((spec.script || []).filter(s => s.op === 'clearHostiles').map(s => s.tick));
  let hits = 0, awards = 0, saves = 0, waves = 0;
  const impact = { name: 'physics', update(_dt, state) {
    const clear = clears.has(state.tick);
    if (!clear && (clears.size || state.tick % 60 !== 0)) return;
    noteSwarmPilotAction(state);
    const owner = sim.registry.get('combat');
    for (const victim of state.entityList.slice()) {
      if (!victim.alive || victim.data?.runCohort !== 'survival'
        || (victim.type !== 'ship' && victim.type !== 'drone')) continue;
      if (clear) owner.kill(victim, state.playerId, { cause: 'behaviour-lock' });
      else {
        const receipt = owner.onHit(createImpactHit({ targetId: victim.id, ownerId: state.playerId,
          damage: 50000, damageType: 'kinetic', pos: victim.pos, origin: { kind: 'weapon', id: 'swarm-r1' } }));
        assert.equal(receipt.ok, true, receipt.reason);
      }
      if (!clear) break;
    }
  } };
  const outcome = { ...combatOutcome, update(dt, state) {
    combatOutcome.update.call(this, dt, state);
    record(state.tick, 'outcome', dt, state.combatOutcome?.outcomes.length);
  } };
  const checkpoint = { name: 'save', update(dt, state) {
    saves++;
    record(state.tick, 'save', dt, state.run.wave, state.run.phase, state.run.xp, state.run.credits);
  } };
  const systems = [spawnBudget, runSession, survivalWave, survivalRewards, survivalRun, impact, combat, outcome, checkpoint];
  const indexed = new Map(systems.map(s => [s.name, s]));
  const order = ids => ids.map(id => indexed.get(id)).filter(Boolean);
  const seed = spec.boot.seed;
  const sim = createSimulation({ seed, systems: order(getAuthoritativeInitOrder('production')),
    updateOrder: order(PRODUCTION_UPDATE_ORDER) });
  const { bus, state } = sim;
  try {
    state.runtime = { profileId: 'production' };
    state.playerId = sim.spawn({ type: 'ship', isPlayer: true, team: 0,
      pos: { x: 0, z: 0 }, hull: 100, hullMax: 100, mass: 40, radius: 12 }).id;
    bus.on('entity:killed', p => { hits++; record(state.tick, 'kill', p.id); });
    bus.on('run:awarded', p => { awards++; record(state.tick, 'reward', p.xp, p.credits); });
    bus.on('run:waveCleared', p => { waves++; record(state.tick, 'wave', p.wave); });
    state.mode = 'loading';
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', zeroScrapOpening: true });
    bus.emit('run:loadoutReady', {});
    bus.emit('run:openingPrepareRequested', { retryEquipmentReady: true });
    state.mode = 'flight';
    assert.equal(state.run.wave, spec.boot.wave);
    let bank = 0;
    for (let frame = 0; state.tick < spec.ticks && frame < spec.ticks * 2; ++frame) {
      state.simCatchupIndex = 0;
      const result = advanceFixedTimestep(bank, frames[frame % frames.length] / 60, pace, dt => {
        if (state.tick >= spec.ticks) return false;
        if (state.run.pilot.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        sim.step(dt);
        state.simCatchupIndex++;
      });
      assert.equal(result.shedSteps, 0);
      bank = result.accumulator;
    }
    assert.equal(state.tick, spec.ticks);
    assert.ok(hits && awards && saves > 1, JSON.stringify({ hits, awards, saves }));
    if (clears.size) assert.ok(waves, 'chain fixture cleared the opening wave');
    record(state.run.phase, state.run.wave, state.run.pilot.nodes, state.run.xp, state.run.credits,
      state.entityList.map(e => [e.id, e.alive, e.pos.x, e.pos.z, e.hull]));
    return hash.digest('hex');
  } finally { sim.dispose(); }
}

const { replays } = read('../design/program/engine/replays/manifest.json');
for (const id of ['swarm-r1', 'swarm-chain']) {
  test(id + ' resolves the same impacts, rewards and save samples at equal ticks', () => {
    const spec = replays.find(r => r.id === id);
    const normal = runAtPace(spec, [1], 1);
    for (const pace of [1, 0.88]) assert.equal(runAtPace(spec, [1, 2, 3], pace), normal);
  });
}
