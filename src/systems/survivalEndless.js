// Endless ruleset helpers (PQ-133.10b).
// Ruleset-only: never adds keys to run state. The endless arc was the folded Gauntlet's
// ('scored') wave-30 continue; the Gauntlet left with ruling 12-08 and its continue with it.
// The planner still reads the ruleset id so a run already flying it keeps its waves.

import { SURVIVAL_ENDLESS_START_WAVE, SURVIVAL_ENDLESS_WAVE_MAX } from '../data/survivalWaves.js';

export { SURVIVAL_ENDLESS_START_WAVE, SURVIVAL_ENDLESS_WAVE_MAX };

export function isEndlessRuleset(ruleset) {
  return ruleset === 'endless';
}
