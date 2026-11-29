import { summarizeRunBuild } from '../data/runModifiers.js';
import { actIndexForWave, difficultyForWave } from '../data/survivalActs.js';
import { circuitFor, circuitRoundFor, circuitStateError, isBossCircuitRuleset } from '../systems/survivalCircuit.js';
import { isEndlessRuleset } from '../systems/survivalEndless.js';
import { normalizeMutators } from '../systems/survivalMutators.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { planWave } from '../systems/survivalWavePlanner.js';

/** Compose a round from committed inputs. The planner owns a private seed stream. */
export function planSurvivalRound(run, nextWave, { playerOrigin = null, teachOpening = false } = {}) {
  const { ruleset, telemetry } = run;
  const swarm = isSwarmRuleset(ruleset);
  const endless = isEndlessRuleset(ruleset);
  const bossCircuit = isBossCircuitRuleset(ruleset);
  const circuitRound = swarm && !bossCircuit ? circuitRoundFor(run, nextWave, playerOrigin) : null;
  const act = bossCircuit || swarm ? 0 : actIndexForWave(nextWave);
  const plan = planWave({
    seed: run.seed,
    arenaId: run.arenaId,
    wave: nextWave,
    act,
    difficulty: endless ? 3 : difficultyForWave(nextWave),
    mutators: normalizeMutators(run.arenaMutators),
    buildSummary: summarizeRunBuild(run.modifiers),
    mode: swarm ? 'swarm' : endless ? 'endless' : bossCircuit ? 'boss_circuit' : undefined,
    ruleset,
    swarmStake: typeof telemetry?.swarmStake === 'string' ? telemetry.swarmStake : null,
    swarmThreats: swarm && Array.isArray(telemetry?.threats) ? telemetry.threats : null,
    circuitRound,
    teachOpening: swarm && !circuitRound && nextWave === 1 && teachOpening === true,
  });
  return { act, plan };
}

/** Forecast an ordinary round before play. Finite Circuit and opening lessons use authority. */
export function planOrdinarySwarmRound(run, nextWave) {
  if (run?.ruleset !== 'swarm' || !Number.isInteger(nextWave) || nextWave < 1 || circuitStateError(run)) return null;
  const circuit = circuitFor(run);
  if (circuit && circuit.status !== 'overtime') return null;
  return planSurvivalRound(run, nextWave).plan;
}
