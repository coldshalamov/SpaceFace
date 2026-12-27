// SWARM-RAMP-1 — the Brood count never climbs back to a horde.
//
// SWARM-TRUTH-1 cut rounds 1-6 to 12/14/16/18/12/26 bodies arriving in composed packs, but the
// ramp behind them still eased to a four-hundred-body room by round 21. The owner's ruling R19
// withdrew that target: a fight is a composed episode of DISTINCT kinds — "dozens, not hundreds" —
// and the laptop cannot draw hundreds. Past the ramp a round gets harder by fielding other KINDS,
// never more Brood bodies.
//
// These tests pin the three things that makes true: the ceiling itself, the authored opening, and
// the folds that spend the room (they must never invent or drop a body on the way).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mulberry32 } from '../src/core/rng.js';
import {
  SWARM_BROOD_MAX,
  SWARM_BROOD_MIN,
  SWARM_BROOD_FULL_WAVE,
  SWARM_BROOD_OPENING,
  SWARM_BROOD_COHORT_ROOM,
  SWARM_BROOD_QUEEN_ID,
  swarmBroodBossFor,
  swarmBroodCohortCount,
  swarmBroodPlan,
  swarmBroodPopulation,
} from '../src/data/swarmBrood.js';
import { foldBroodLatePlan } from '../src/data/swarmBroodLate.js';
import { foldMachinePlan } from '../src/data/swarmMachine.js';
const SEED = 4242;

function total(plan) {
  return plan.reduce((sum, part) => sum + Math.max(0, part.count || 0), 0);
}

test('the ramp grows to the ceiling by round 20 and holds there, one body a round', () => {
  let previous = swarmBroodPopulation(SWARM_BROOD_OPENING.length);
  for (let wave = SWARM_BROOD_OPENING.length + 1; wave <= SWARM_BROOD_FULL_WAVE; wave++) {
    const population = swarmBroodPopulation(wave);
    assert.ok(population >= previous,
      `round ${wave} fields ${population}, less than round ${wave - 1}'s ${previous}`);
    assert.ok(population - previous <= 1,
      `round ${wave} jumped ${population - previous} bodies — the ramp is one a round`);
    previous = population;
  }
  assert.equal(swarmBroodPopulation(SWARM_BROOD_FULL_WAVE), SWARM_BROOD_MAX,
    'the ceiling is reached exactly at SWARM_BROOD_FULL_WAVE');
  for (let wave = SWARM_BROOD_FULL_WAVE; wave <= 120; wave++) {
    assert.equal(swarmBroodPopulation(wave), SWARM_BROOD_MAX,
      `round ${wave} left the ceiling — past the ramp the difficulty axis is composition`);
  }
});

test('a cohort authored against the old horde scales to the room it lands in', () => {
  // The late and machine families were authored as shares of a 400-body room. Read as absolutes
  // at a forty-body ceiling they spend the whole room on the first few and leave a single mite.
  assert.equal(SWARM_BROOD_COHORT_ROOM, 400, 'the authored room moved');
  assert.equal(swarmBroodCohortCount(12, 400), 12, 'a full room keeps the authored number');
  const scaled = swarmBroodCohortCount(12, 40);
  assert.ok(scaled >= 1 && scaled <= 12, `a share of a forty-body room is not a body count (${scaled})`);
  assert.ok(scaled < 12, `the share did not shrink with the room (${scaled})`);
  assert.equal(swarmBroodCohortCount(12, 0), 0, 'an empty room seats nothing');
  // An authored single body stays a single body: a mother is one body, never two.
  assert.equal(swarmBroodCohortCount(1, 40), 1, 'a one-body family doubled');
  // A minimum group is honoured where the room can pay it, and never invents a body it cannot.
  assert.ok(swarmBroodCohortCount(1, 40, 6) >= 1, 'a group floor must not drop the family entirely');
  assert.equal(swarmBroodCohortCount(0, 40, 6), 0, 'no authored body is still no body');
});
