// Massline target-scoring acceptance check: the live intent scorer, rankMasslineIntent.
//
// rankMasslineIntent(player, candidates, opts) is PURE: no state, no bus, no side effects,
// deterministic. It ranks candidate line anchors by where the player is pointing, with physical
// gates always enforced.
//
// Contract (src/combat/masslineTargetScoring.js):
//   - out of range            -> score 0, rating 'out'
//   - outside the aim cone    -> score 0, rating 'out' (aim decides what the pilot means)
//   - cursor-aimed target     -> outranks an identical target the cursor is not on
//   - obstruction             -> score 0, rating 'blocked'
//   - own / station           -> score 0, rating 'protected'
//   - ally                    -> eligible but damped below an identical neutral
//   - hostile                 -> never scores below an identical neutral
//   - ranking                 -> descending score, deterministic tiebreak by id
//   - purity                  -> candidates and aim never mutated; same args -> identical result
import assert from 'node:assert/strict';

import { rankMasslineIntent, createMasslineRankScratch } from '../src/combat/masslineTargetScoring.js';

const MAX_RANGE = 390;
const player = () => ({ pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
const body = (id, x, z) => ({ id, pos: { x, z }, vel: { x: 0, z: 60 }, mass: 500, radius: 12 });
const AIM = () => ({ active: true, point: { x: 200, z: 0 } });
const rank = (candidates, opts = {}) => rankMasslineIntent(player(), candidates, { maxRange: MAX_RANGE, aim: AIM(), ...opts });
const find = (ranked, id) => ranked.find((r) => r.id === id);

assertRangeAndConeGates();
assertAimedTargetWins();
assertObstructionAndOwnershipGates();
assertAllyDampedHostileNotWorse();
assertRankingSortedAndStable();
assertPurityNoMutation();
assertDeterministic();

console.log('Massline target-scoring checks OK');

function assertRangeAndConeGates() {
  const ranked = rank([body('far', 500, 0), body('side', 0, 200), body('on', 200, 0)]);
  assert.equal(find(ranked, 'far').score, 0, 'out-of-range target must score 0');
  assert.equal(find(ranked, 'far').rating, 'out', 'out-of-range rating must be out');
  assert.equal(find(ranked, 'side').score, 0, 'a target outside the aim cone must score 0');
  assert.equal(find(ranked, 'side').rating, 'out', 'outside-cone rating must be out');
  assert.ok(find(ranked, 'on').score > 0, 'the aimed target in range scores');
}

function assertAimedTargetWins() {
  const ranked = rank([body('off', 200, 90), body('on', 200, 0)]);
  assert.equal(ranked[0].id, 'on', 'the target under the cursor outranks one off to the side');
}

function assertObstructionAndOwnershipGates() {
  const ranked = rank([body('clear', 200, 0), body('walled', 200, 0)], { isObstructed: (t) => t.id === 'walled' });
  assert.equal(ranked[0].id, 'clear');
  assert.equal(find(ranked, 'walled').score, 0);
  assert.equal(find(ranked, 'walled').rating, 'blocked');
  for (const kind of ['own', 'station']) {
    const rec = find(rank([body('x', 200, 0)], { ownershipOf: () => kind }), 'x');
    assert.equal(rec.score, 0, `${kind} must gate`);
    assert.equal(rec.rating, 'protected', `${kind} rating`);
  }
  const both = find(rank([body('x', 200, 0)], { ownershipOf: () => 'station', isObstructed: () => true }), 'x');
  assert.equal(both.rating, 'protected', 'protected wins over obstruction in reporting');
}

function assertAllyDampedHostileNotWorse() {
  const ownership = { al: 'ally', h: 'hostile' };
  const ranked = rank([body('n', 200, 0), body('al', 200, 0), body('h', 200, 0)], {
    ownershipOf: (t) => ownership[t.id] || 'neutral',
    isHostile: (t) => t.id === 'h',
  });
  assert.ok(find(ranked, 'al').score > 0, 'an ally stays eligible');
  assert.ok(find(ranked, 'al').score < find(ranked, 'n').score, 'an ally is damped below a neutral');
  assert.ok(find(ranked, 'h').score >= find(ranked, 'n').score, 'a hostile never scores below a neutral');
}

function assertRankingSortedAndStable() {
  const ranked = rank([body(3, 200, 0), body(1, 200, 0), body(2, 200, 0), body(4, 200, 60)]);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score >= ranked[i].score, 'descending by score');
  const ties = ranked.filter((r) => r.score === ranked[0].score).map((r) => r.id);
  assert.deepEqual(ties, [...ties].sort((a, b) => a - b), 'equal scores break ties by id');
}

function assertPurityNoMutation() {
  const candidates = [body('a', 200, 0), body('b', 100, 40)];
  const aim = AIM();
  const p = player();
  const before = JSON.stringify({ candidates, aim, p });
  rankMasslineIntent(p, candidates, { maxRange: MAX_RANGE, aim, scratch: createMasslineRankScratch() });
  assert.equal(JSON.stringify({ candidates, aim, p }), before, 'inputs must not be mutated');
}

function assertDeterministic() {
  const candidates = [body('a', 200, 0), body('b', 150, 30), body('c', 300, -20)];
  const strip = (ranked) => JSON.stringify(ranked.map((r) => ({ id: r.id, score: r.score, rating: r.rating })));
  assert.equal(strip(rank(candidates)), strip(rank(candidates)), 'same args -> identical result');
}
