// What one real Swarm round pays: the shipped planner, wave owner, reward owner and run wallet,
// with a pilot who is given every kill. The chain meter is not running, so this is pay at x1.
import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { FOUNDRY_ARENA_ID } from '../../src/data/survivalArenas.js';
import { swarmBroodFamily, swarmBroodPlan } from '../../src/data/swarmBrood.js';
import { foldBroodLatePlan, swarmBroodLateFamily } from '../../src/data/swarmBroodLate.js';
import { swarmDepthPay } from '../../src/data/swarmScrap.js';
import { mulberry32 } from '../../src/core/rng.js';
import { combat } from '../../src/systems/combat.js';
import { runSession } from '../../src/systems/runSession.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';
import { survivalRun } from '../../src/systems/survivalRun.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { broodStreamSeed } from '../../src/systems/swarmBroodWaves.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { SURVIVAL_COHORT_TAG } from '../../src/systems/waveMaterialization.js';

const SEED = 73311;

/**
 * Fly one round. `maxKills` stops shooting after that many. A clocked round ends on its clock, so
 * there the pilot shoots a ship every 100 ticks, about 36 in the round.
 */
export function flyRound(wave, { maxKills = Infinity, bossFirst = false, arenaId = FOUNDRY_ARENA_ID, stake, circuit } = {}) {
  const sim = createSimulation({ seed: SEED, systems: [combat, spawnBudget, runSession, survivalRewards, survivalWave, survivalRun] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
      radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
    state.playerId = pilot.id;
    let clear = null, plan = null, kills = 0;
    const awards = [];
    bus.on('run:wavePlanned', (p) => { plan = p.plan; });
    bus.on('run:waveCleared', (p) => { clear = p; });
    bus.on('run:awarded', (p) => awards.push(p));
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', arenaId, startWave: wave, seed: SEED,
      zeroScrapOpening: true, swarmStake: stake });
    if (circuit) state.run.telemetry.circuit = circuit;
    bus.emit('run:loadoutReady', {});
    for (let i = 0; i < 9000 && !clear; i += 1) {
      sim.step();
      if (!plan || kills >= maxKills || i % (plan.completionRules.kind === 'duration' ? 100 : 6)) continue;
      const alive = [...state.entities.values()].filter((e) => e.id !== pilot.id && e.alive
        && e.data?.runCohort === SURVIVAL_COHORT_TAG);
      // Champions last by default: the rest of the round runs for it once they are gone.
      const due = plan.swarm.killTarget - kills;
      const victim = alive.find((e) => (e.data.boss != null) === bossFirst) ?? (alive.length >= due ? alive[0] : null);
      if (!victim) continue;
      kills += 1;
      noteSwarmPilotAction(state);
      bus.emit('projectile:hit', { targetId: victim.id, ownerId: pilot.id, pos: victim.pos, weaponId: 'wpn_pulse_laser_s',
        damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} } });
    }
    assert.ok(clear, `round ${wave} ends`);
    const paid = (reason) => awards.filter((a) => a.reason === reason).map((a) => a.credits);
    return { plan, clear, awards, run: state.run, kills: paid('kill'), clearPay: paid('wave_cleared').reduce((n, c) => n + c, 0) };
  } finally { sim.dispose(); }
}

/** The small stuff in one round: what its planned bodies are worth. The chain never multiplies it. */
export function broodPay(wave) {
  const plan = foldBroodLatePlan(swarmBroodPlan(wave, mulberry32(broodStreamSeed(SEED, wave))), wave);
  const coins = plan.reduce((n, part) => n + part.count
    * ((swarmBroodFamily(part.id) ?? swarmBroodLateFamily(part.id))?.credits ?? 0), 0);
  return coins * swarmDepthPay({ kind: 'survival', ruleset: 'swarm', wave });
}

const flown = new Map();
/** Scrap one whole round pays when the chain meter averages `mult`. */
export function roundPay(wave, mult = 1) {
  if (!flown.has(wave)) flown.set(wave, flyRound(wave));
  const { kills, clearPay } = flown.get(wave);
  return kills.reduce((n, c) => n + c, 0) * mult + clearPay + broodPay(wave);
}

export function paidThrough(wave, mult = 1) {
  let total = 0;
  for (let w = 1; w <= wave; w += 1) total += roundPay(w, mult);
  return Math.round(total);
}
