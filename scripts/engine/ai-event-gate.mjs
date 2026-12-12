// Computed during the existing replay. No second sim, temporary event stream or background rerun.
import { AI_BUDGET_US } from '../lib/bench-rows/ai.mjs';

const fields = ['telegraphs', 'phases', 'flees', 'damage', 'clearTick'];

export function createAIEvents() {
  let damage = 0, clearTick = null;
  return {
    observe(event, hit, tick) {
      if (event === 'run:waveCleared') clearTick ??= tick;
      else if (event === 'combat:damage' && hit?.isPlayer === true) {
        if (!Number.isFinite(hit.applied)) throw new Error('Missing applied damage on player hit');
        damage += hit.applied;
      }
    },
    finish(counts) {
      return {
        telegraphs: counts['ai:telegraph'] || 0,
        phases: counts['ai:doctrinePhase'] || 0,
        flees: counts['ai:flee'] || 0,
        damage: Number(damage.toFixed(6)), clearTick,
      };
    },
  };
}

export function compareAIEvents(baseline, actual) {
  const failures = [];
  for (const id of new Set([...Object.keys(baseline), ...Object.keys(actual)])) {
    if (!baseline[id] || !actual[id]) {
      failures.push(id + ' missing from ' + (baseline[id] ? 'candidate' : 'baseline'));
      continue;
    }
    for (const key of fields) {
      const a = baseline[id][key];
      const b = actual[id][key];
      if (key === 'clearTick' && a === null && b === null) continue;
      if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || Math.abs(b - a) > a * 0.25) {
        failures.push(id + ' ' + key + ' ' + a + ' → ' + b);
      }
    }
  }
  return failures;
}

export function checkAICost(bench) {
  const arms = bench.filter(row => row.scene === 'swarm12');
  if (!arms.length) return ['Missing swarm12 profile'];
  const failures = [];
  for (const { label, aiDiag } of arms) {
    const cost = aiDiag?.coreUsPerShip;
    if (!(Number.isFinite(cost) && cost > 0 && cost <= AI_BUDGET_US)) {
      failures.push((label || 'swarm12') + ' coreUsPerShip ' + (cost ?? 'missing') + ' (limit ' + AI_BUDGET_US + ')');
    }
  }
  return failures;
}
