// fh2-feel-swarm-curve-06: Wide Mind, Long Reel and Rapid Fire as ranked cards; the old
// plated_hull / gun_cycler passive shelf leaves. Each rank reads its one existing reader:
// telekinesisMaxBoxes (+1 box per rank to the cast maximum), tetherReachScale (+25% reach
// per rank) and the weapons cooldown (Rapid Fire, +12% rate per rank). Adventure keeps its
// single-use nodes (conjurer_wide_mind +2 boxes, rigger_long_reel +50%) untouched.
import test from 'node:test';
import assert from 'node:assert/strict';

import { getPilotCard, isPilotCardEligible } from '../src/data/pilotTree.js';
import { createRunState } from '../src/core/runState.js';
import {
  SWARM_RANK_LONG_REEL_ID, SWARM_RANK_RAPID_ID, SWARM_RANK_WIDE_ID, SWARM_RANK_WIDE_MAX,
  canRank, swarmRankCapFor,
} from '../src/data/swarmRanks.js';
import { swarmReelRateScale } from '../src/systems/runModifierReads.js';
import { telekinesisBoxBudget, telekinesisMaxBoxes, TELEKINESIS_BASE_BOXES, TELEKINESIS_MAX_BOXES } from '../src/data/telekinesis.js';
import { tetherReachScale } from '../src/combat/attachments.js';
import { swarmRapidFireScale } from '../src/systems/weapons.js';
import { swarmPassiveHullBonus } from '../src/data/swarmDraft.js';
import * as swarmDraft from '../src/data/swarmDraft.js';

const pilotWith = (nodes) => ({ points: {}, nodes, banked: 1, offer: null, level: 5 });
const times = (id, n) => Array.from({ length: n }, () => id);
// The record runSession actually writes: a live Swarm run carrying its pilot picks.
const swarmState = (nodes) => ({
  playerId: 1,
  run: { kind: 'survival', ruleset: 'swarm', phase: 'active', modifiers: [], pilot: pilotWith(nodes) },
  player: {},
});

test('the three cards are ranked, Swarm-only, and dealt by the live draw', async () => {
  const wide = getPilotCard(SWARM_RANK_WIDE_ID);
  const reel = getPilotCard(SWARM_RANK_LONG_REEL_ID);
  const rapid = getPilotCard(SWARM_RANK_RAPID_ID);
  assert.ok(wide && reel && rapid, 'all three cards exist in the Pilot Tree');
  assert.equal(wide.maxRank, SWARM_RANK_WIDE_MAX, 'Wide Mind stops at the cast maximum');
  assert.equal(reel.maxRank, 3, 'Long Reel stops at rank 3 (dir.card-set.md Part A)');
  assert.equal(rapid.maxRank, 3, 'Rapid Fire stops at rank 3 (dir.card-set.md Part A)');
  for (const card of [wide, reel, rapid]) {
    assert.equal(card.swarmOnly, true, `${card.id} is a Swarm card`);
    assert.equal(isPilotCardEligible(card, pilotWith([]), 'adventure'), false, `${card.id} never deals in Adventure`);
    assert.equal(isPilotCardEligible(card, pilotWith(times(card.id, swarmRankCapFor(card.id))), 'swarm'), false, `${card.id} stops at its cap`);
    assert.equal(canRank({ pilot: pilotWith(times(card.id, swarmRankCapFor(card.id))) }, card.id), false);
  }
  // Adventure keeps its single-use nodes, adventure-only now.
  for (const id of ['conjurer_wide_mind', 'rigger_long_reel']) {
    assert.equal(getPilotCard(id).adventureOnly, true, `${id} stays for Adventure`);
  }
  assert.equal(
    isPilotCardEligible(getPilotCard('conjurer_wide_mind'), pilotWith(['conjurer_telekinesis']), 'adventure'),
    true,
    'Adventure still deals Wide Mind once the root is held',
  );

  const { runSession } = await import('../src/systems/runSession.js');
  const { createRunState } = await import('../src/core/runState.js');
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = seed * 7919;
    const state = {
      rng: () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; },
      player: { activeShipIndex: 0, ownedShips: [{ fittings: [] }] },
    };
    const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
    for (const c of runSession._drawPilotCards(state, run) || []) seen.add(typeof c === 'string' ? c : c.id);
  }
  for (const id of [SWARM_RANK_WIDE_ID, SWARM_RANK_LONG_REEL_ID, SWARM_RANK_RAPID_ID]) {
    assert.ok(seen.has(id), `the live Swarm draw deals ${id}`);
  }
  assert.ok(!seen.has('conjurer_wide_mind') && !seen.has('rigger_long_reel'),
    'the single-use nodes no longer deal in Swarm');
});

test('each rank moves its one reader: boxes, reach and gun rate', () => {
  // Wide Mind: +1 box per rank from the base of four, capped at the existing maximum of six.
  assert.equal(telekinesisMaxBoxes(swarmState([])), TELEKINESIS_BASE_BOXES);
  assert.equal(telekinesisMaxBoxes(swarmState(times(SWARM_RANK_WIDE_ID, 1))), TELEKINESIS_BASE_BOXES + 1);
  assert.equal(telekinesisMaxBoxes(swarmState(times(SWARM_RANK_WIDE_ID, 2))), TELEKINESIS_MAX_BOXES);
  assert.equal(telekinesisMaxBoxes(swarmState(['conjurer_wide_mind'])), TELEKINESIS_MAX_BOXES,
    'the Adventure node still promises its two boxes');

  // Long Reel: +25% Line reach per rank, player only; the Adventure node keeps +50%.
  const owner = { id: 1 };
  assert.equal(tetherReachScale(swarmState([]), owner), 1);
  assert.equal(tetherReachScale(swarmState(times(SWARM_RANK_LONG_REEL_ID, 1)), owner), 1.25);
  assert.equal(tetherReachScale(swarmState(times(SWARM_RANK_LONG_REEL_ID, 2)), owner), 1.5);
  assert.equal(tetherReachScale(swarmState(times(SWARM_RANK_LONG_REEL_ID, 3)), owner), 1.75);
  assert.equal(tetherReachScale(swarmState(times(SWARM_RANK_LONG_REEL_ID, 9)), owner), 1.75,
    'Long Reel ranks clamp at the rank-3 cap: +25% a rank, three times');
  assert.equal(tetherReachScale(swarmState(['rigger_long_reel']), owner), 1.5,
    'the Adventure node still reaches half again as far');
  assert.equal(tetherReachScale(swarmState(times(SWARM_RANK_LONG_REEL_ID, 3)), { id: 2 }), 1,
    'an NPC owner never reads the player record');

  // Rapid Fire: +12% gun rate per rank on the cooldown scale weapons multiplies in.
  assert.equal(swarmRapidFireScale(swarmState([])), 1);
  assert.ok(Math.abs(swarmRapidFireScale(swarmState(times(SWARM_RANK_RAPID_ID, 1))) - 1.12) < 1e-9);
  assert.ok(Math.abs(swarmRapidFireScale(swarmState(times(SWARM_RANK_RAPID_ID, 3))) - 1.36) < 1e-9);
  assert.ok(Math.abs(swarmRapidFireScale(swarmState(times(SWARM_RANK_RAPID_ID, 9))) - 1.36) < 1e-9,
    'Rapid Fire ranks clamp at the rank-3 cap: +12% a rank, three times');
});

test('the winch and box budget scale in Swarm only and preserve the separate shop trade', () => {
  for (const n of [0, 1, 2, 3, 9]) {
    const state = swarmState([...times(SWARM_RANK_LONG_REEL_ID, n), ...times(SWARM_RANK_WIDE_ID, n)]);
    assert.equal(telekinesisBoxBudget(state), 1 + Math.min(n, 2) / 4);
    assert.equal(swarmReelRateScale(state), 1 + Math.min(n, 3) / 4);
    const outside = { ...state, run: { ...state.run, ruleset: 'scored' } };
    const adventure = { player: { pilot: state.run.pilot }, run: { kind: 'adventure', phase: 'inactive' } };
    for (const other of [outside, adventure]) {
      assert.equal(swarmReelRateScale(other), 1);
      assert.equal(telekinesisBoxBudget(other), 1);
    }
  }
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 });
  run.phase = 'active';
  run.pilot = { points: { rigger: 1 }, nodes: [SWARM_RANK_LONG_REEL_ID], banked: 0, offer: null };
  run.modifiers = [{ kind: 'swarm_tap', offerId: 'long_reel' }];
  assert.equal(swarmReelRateScale({ run, tick: 1 }), 0.7 * 1.25);
});

test('the passive shelf is gone: Plating ranks are the hull bonus, old copies grant nothing', () => {
  assert.equal(swarmDraft.SWARM_PASSIVE_CATALOG, undefined, 'no passive catalog remains');
  assert.equal(swarmDraft.swarmPassiveFireRateScale, undefined, 'no gun-cycler reader remains');
  assert.equal(swarmDraft.swarmPassiveCount, undefined, 'no passive ledger read remains');
  const run = swarmState([
    'juggernaut_plating', 'juggernaut_plating',
  ]).run;
  run.modifiers = [{ kind: 'swarm_passive', passiveId: 'plated_hull', count: 5 },
    { kind: 'swarm_passive', passiveId: 'gun_cycler', count: 5 }];
  assert.equal(swarmPassiveHullBonus(run), 80, 'two Plating ranks weld 80 hull; legacy passive copies add nothing');
});
