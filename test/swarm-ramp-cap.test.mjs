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
  swarmBroodCohortCount,
  swarmBroodPlan,
  swarmBroodPopulation,
} from '../src/data/swarmBrood.js';
import { foldBroodLatePlan } from '../src/data/swarmBroodLate.js';
import { foldMachinePlan } from '../src/data/swarmMachine.js';
import { broodStreamSeed } from '../src/systems/swarmBrood.js';

const SEED = 4242;

function folded(wave, seed = SEED) {
  return foldMachinePlan(
    foldBroodLatePlan(swarmBroodPlan(wave, mulberry32(broodStreamSeed(seed, wave))), wave),
    wave,
  );
}

function total(plan) {
  return plan.reduce((sum, part) => sum + Math.max(0, part.count || 0), 0);
}

test('every round 1..120 fields at most 40 Brood bodies — the count never climbs back to a horde', () => {
  for (let wave = 1; wave <= 120; wave++) {
    const population = swarmBroodPopulation(wave);
    assert.ok(population <= 40, `round ${wave} plans ${population} bodies, over the forty ceiling`);
    assert.ok(population <= SWARM_BROOD_MAX,
      `round ${wave} plans ${population} bodies, over SWARM_BROOD_MAX ${SWARM_BROOD_MAX}`);
    // The whole folded room (base draw + late band + the Machine) holds the same line: the folds
    // may move bodies between kinds, never add one.
    const room = folded(wave);
    assert.equal(total(room), population,
      `round ${wave} folds to ${total(room)} bodies, off its authored ${population}`);
    assert.ok(total(room) <= 40, `round ${wave} fields ${total(room)} bodies after the folds`);
    for (const part of room) {
      assert.ok(Number.isInteger(part.count) && part.count > 0,
        `round ${wave} plans a ${part.id} row of ${part.count}`);
    }
  }
  // Deep into the wrapped champions the room is still dozens, never hundreds.
  for (const wave of [140, 200, 260, 400]) {
    assert.ok(swarmBroodPopulation(wave) <= 40, `round ${wave} is a horde again`);
  }
});

test('rounds 1-6 keep their authored opening body for body', () => {
  assert.deepEqual([...SWARM_BROOD_OPENING], [12, 14, 16, 18, 12, 26],
    'the authored opening moved');
  for (let wave = 1; wave <= SWARM_BROOD_OPENING.length; wave++) {
    const expected = SWARM_BROOD_OPENING[wave - 1];
    assert.equal(swarmBroodPopulation(wave), expected,
      `round ${wave} fields ${swarmBroodPopulation(wave)}, not its authored ${expected}`);
    // The folds never grow the opening: the late band opens at round 19 and the Machine at 26,
    // so rounds one to six are the base roster's own authored room.
    assert.equal(total(folded(wave)), expected, `round ${wave} folds off its authored room`);
  }
  // Round five is the first champion round; hers is the floor, not a discount below it.
  assert.equal(swarmBroodPopulation(5), SWARM_BROOD_MIN);
});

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

test('champion rounds keep the full room — a champion no longer empties the room around it', () => {
  // The old 0.4 boss discount existed so a champion stayed legible inside a four-hundred-body
  // flood. At dozens it only leaves a champion round with too few bodies to seat its cast.
  for (const wave of [25, 30, 40, 50, 60, 70, 80]) {
    assert.equal(swarmBroodPopulation(wave), SWARM_BROOD_MAX,
      `champion round ${wave} fields ${swarmBroodPopulation(wave)} of a possible ${SWARM_BROOD_MAX}`);
  }
  // Her flood is still every body a mite — the signature is unchanged, the size is not.
  const queen = folded(70);
  assert.deepEqual(queen.map((part) => part.id), ['mite'], 'the Queen\'s wave is still a flood');
  assert.equal(total(queen), SWARM_BROOD_MAX, 'her flood is the ceiling, not four hundred');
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

test('a deep room still shows the kinds that answer each other — the mites are not the whole plan', () => {
  // R19's difficulty axis for the deep game: more KINDS, not more bodies. A room of nothing but
  // mites would be the "more of the same ship" fight the ruling calls a failure.
  for (const wave of [26, 40, 55, 67, 75, 100]) {
    const room = folded(wave);
    const kinds = room.filter((part) => part.id !== 'mite');
    assert.ok(kinds.length >= 4,
      `round ${wave} seats only ${kinds.length} kinds beside the mites`);
    const mite = room.find((part) => part.id === 'mite');
    assert.ok(mite && mite.count >= 1, `round ${wave} folded every last mite away`);
  }
});

test('the plan is deterministic: the same seed and round seat the same room', () => {
  for (const wave of [1, 6, 20, 26, 40, 61, 75, 100]) {
    assert.deepEqual(folded(wave), folded(wave), `round ${wave} is not deterministic`);
    assert.deepEqual(folded(wave, 7), folded(wave, 7), `round ${wave} seed 7 is not deterministic`);
  }
});
