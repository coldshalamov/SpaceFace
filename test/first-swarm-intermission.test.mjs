import test from 'node:test';
import assert from 'node:assert/strict';
import { swarmNextLine, swarmForecastForRun } from '../src/ui/screens/crucibleDraft.js';
import { createRunState } from '../src/core/runState.js';
function run() {
  return { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
    phase: 'draft', wave: 10, credits: 40, arenaId: 'helios_core', arenaMutators: [], modifiers: [] };
}
test('newer upstream specialist warning survives the candidate factual forecast renderer', () => {
  const forecast = swarmForecastForRun(run(), 2);
  assert.ok(forecast);
  assert.doesNotMatch(swarmNextLine({ ...forecast, specialistBrief: null }), /line of sight/);
  const brief = { threat: 'A specialist approaches.', counter: 'Break its line of sight.' };
  // The warning survives as its counter, in plain words (R18): no "prepare:" label, no design brief.
  const line = swarmNextLine({ ...forecast, specialistBrief: brief });
  assert.match(line, /Break its line of sight\./);
  assert.doesNotMatch(line, /prepare:/);
});
