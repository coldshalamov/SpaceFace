import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmRunOverDomVerdict } from '../scripts/soak-runloop.mjs';

const runOver = (number, nodes) => ({
  step: `run${number}-runover`, runRuleset: 'swarm', runPhase: 'ended',
  screen: 'crucibleResults', runOverPlate: 'retired', dom: { nodes },
});
const compare = (samples, args = {}) => swarmRunOverDomVerdict({
  args: { runs: 5, route: 'full', ...args }, samples,
});

test('the soak compares exactly the first and fifth Swarm Run Over counts within 2 percent', () => {
  const first = runOver(1, 5_000);
  const samples = [first, runOver(2, 9_000), runOver(5, 5_100), runOver(6, 300)];
  assert.deepEqual(compare(samples), {
    verdict: 'PASS', run1Nodes: 5_000, run5Nodes: 5_100, changePct: 2, limitPct: 2, missingRuns: [],
  });
  assert.equal(compare([first, runOver(5, 4_900)]).verdict, 'PASS');
  assert.equal(compare([first, runOver(5, 5_101)]).verdict, 'FAIL');
  assert.equal(compare([first, runOver(5, 4_899)]).verdict, 'FAIL');
});

test('both samples must be valid counts on a settled Swarm Run Over screen', () => {
  const first = runOver(1, 5_000);
  const fifth = runOver(5, 5_000);
  for (const unusable of [
    { ...fifth, step: 'again4-after-60s' },
    { ...fifth, runOverPlate: 'reading' },
    { ...fifth, screen: 'mainMenu' },
    { ...fifth, runPhase: 'active' },
    { ...fifth, runRuleset: 'gauntlet' },
    { ...fifth, runOverPlate: null },
    { ...fifth, dom: { nodes: 0 } },
    { ...fifth, dom: null },
  ]) {
    assert.deepEqual(compare([first, unusable]), {
      verdict: 'FAIL', run1Nodes: 5_000, run5Nodes: null, changePct: null, limitPct: 2, missingRuns: [5],
    });
  }
  assert.deepEqual(compare([fifth]).missingRuns, [1]);
  assert.deepEqual(compare([]).missingRuns, [1, 5]);
});

test('short and Adventure-only routes do not claim a five-run DOM comparison', () => {
  assert.equal(compare([], { runs: 4 }), null);
  assert.equal(compare([], { route: 'adventure' }), null);
  assert.equal(compare([], { route: 'swarm' }).verdict, 'FAIL');
});
