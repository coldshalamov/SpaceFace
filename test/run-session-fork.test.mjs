// fh2-engine-sim-01 — a kill's counter paths fork the live run instead of serialising it.
//
// Before this job every award/spend/threat/pilot commit cloned the whole run through
// JSON.parse(JSON.stringify(run)) and then ran the full validator (schema pass plus the deep
// non-JSON walk). A kill pays award twice plus the chain and the threat counters, so the fight
// paid three to four full run serialisations per kill. The hot paths now share every untouched
// record by reference and copy only the sub-records they write (runSession.forkRun), and the
// commit validates the whole schema plus only those copies (runState.validateRunDelta).
//
// This file pins the proof the design rests on: the shared records are really shared (and never
// mutated), the burst pays the same wallet/level/picks/counters as the clone path did, the hot
// paths touch no JSON at all, and the delta validator refuses a dirty copied record while it
// never walks a shared one.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notePilotLaunch, pilotBowReady } from '../src/combat/pilotStrike.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import {
  createPilotProgress,
  createRunState,
  validateRunDelta,
  validateRunState,
} from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { runScrapEarned } from '../src/data/swarmScrap.js';

function boot() {
  const state = createGameState(7);
  state.run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  state.run.phase = 'loadout';
  state.run.pilot = createPilotProgress();
  state.tick = 0;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, emitted };
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

test('a paid kill mid-launch keeps the bow through the pack, but a new run cannot inherit it', () => {
  const { state } = boot();
  state.playerId = 7;
  state.simTime = 1;
  const ship = { id: 7, occupantGeneration: 1, vel: { x: 120, z: 0 } };
  notePilotLaunch(state, ship, 15);
  assert.equal(pilotBowReady(state, ship), true);
  const before = state.run;
  assert.equal(runSession.award({ credits: 3, reason: 'kill' }), true);
  assert.notEqual(state.run, before);
  state.simTime += 1 / 60;
  assert.equal(pilotBowReady(state, ship), true, 'paying the first kill leaves the second strike live');
  state.run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  assert.equal(pilotBowReady(state, ship), false);
});

test('a paid kill updates earned Scrap and keeps the same pilot and histories', () => {
  const { state } = boot();
  const before = state.run;
  const beforeTelemetry = before.telemetry;
  const beforePilot = before.pilot;
  assert.equal(runSession.award({ credits: 3, reason: 'kill' }), true);
  const after = state.run;

  assert.notEqual(after, before, 'the committed run is a new object');
  // Append-only histories and the phase-owned records keep their identity: the award path never
  // writes them, so the commit candidate can share them with the previous run.
  assert.equal(after.modifiers, before.modifiers);
  assert.equal(after.draftHistory, before.draftHistory);
  assert.equal(after.shopHistory, before.shopHistory);
  assert.equal(after.arenaMutators, before.arenaMutators);
  assert.equal(after.style, before.style);
  // The wallet buys a tool in this run. A separate total follows the pilot home.
  assert.notEqual(after.telemetry, before.telemetry);
  assert.deepEqual(after.telemetry, { scrapEarned: 3 });
  assert.equal(after.pilot, before.pilot);

  // The previous run object is untouched: nothing was written through the shared references.
  assert.equal(before.credits, 0);
  assert.equal(before.xp, 0);
  assert.equal(before.score, 0);
  assert.equal(before.level, 1);
  assert.equal(before.telemetry, beforeTelemetry);
  assert.deepEqual(before.telemetry, {});
  assert.equal(before.pilot, beforePilot);
  assert.equal(before.pilot.banked, 0);
  assert.deepEqual(before.pilot.nodes, []);

  assert.equal(after.credits, 3);
  assert.equal(runScrapEarned(after), 3);
  assert.equal(runSession.spend({ credits: 2, reason: 'shop' }), true);
  assert.equal(state.run.credits, 1);
  assert.equal(runScrapEarned(state.run), 3);
  assert.equal(runSession.award({ credits: 2, reason: 'crucible:purchaseRefund' }), true);
  assert.equal(state.run.credits, 3);
  assert.equal(state.run.telemetry, after.telemetry, 'the refund has no new earnings to record');
  assert.equal(runScrapEarned(state.run), 3);
});

test('200 awards and 200 threat calls do no JSON work and commit through the delta path', () => {
  const { state } = boot();
  const realStringify = JSON.stringify;
  const realParse = JSON.parse;
  const realCommit = runSession._commitRun;
  let stringifyCalls = 0;
  let parseCalls = 0;
  const commits = [];
  runSession._commitRun = function commitSpy(next, event, payload, copiedKeys) {
    commits.push({ event, copiedKeys: Array.isArray(copiedKeys) ? copiedKeys.slice() : null });
    return realCommit.call(this, next, event, payload, copiedKeys);
  };
  JSON.stringify = function countedStringify(...args) {
    stringifyCalls += 1;
    return realStringify.apply(this, args);
  };
  JSON.parse = function countedParse(...args) {
    parseCalls += 1;
    return realParse.apply(this, args);
  };
  try {
    for (let i = 0; i < 200; i += 1) {
      assert.equal(runSession.award({ credits: 1, reason: 'counter' }), true);
      const requested = i % 2 === 0 ? { threatBudget: i + 1 } : { threatBudget: state.run.threatBudget };
      assert.equal(runSession.setThreat(requested), i % 2 === 0);
    }
  } finally {
    JSON.stringify = realStringify;
    JSON.parse = realParse;
    runSession._commitRun = realCommit;
  }

  assert.equal(stringifyCalls, 0, 'the hot paths never serialise a run');
  assert.equal(parseCalls, 0, 'the hot paths never parse a run back');
  assert.equal(state.run.credits, 200);
  assert.equal(state.run.threatBudget, 199);
  // The earned counter is a number. No nested structure needs a deep
  // validation pass and an unchanged threat never commits.
  assert.equal(commits.length, 200);
  for (const commit of commits) {
    assert.equal(commit.event, 'run:awarded');
    assert.deepEqual(commit.copiedKeys, []);
  }
});

test('the same burst leaves the same wallet, level, banked picks and threat counters', () => {
  const { state, emitted } = boot();
  // The baseline was recorded through runSession before the fork change; these are its exact
  // final numbers, so the hot path is behaviour-identical for values the player sees.
  for (let i = 0; i < 40; i += 1) {
    assert.equal(runSession.award({ credits: 10, xp: 5, score: 7 }), true);
  }
  for (let i = 0; i < 20; i += 1) {
    assert.equal(runSession.award({ credits: 1, xp: 0, score: 0, reason: 'crumb' }), true);
  }
  for (let i = 0; i < 5; i += 1) {
    assert.equal(runSession.spend({ credits: 4, reason: 'test' }), true);
  }
  assert.equal(runSession.setThreat({ threatBudget: 6, spawnedThreat: 2, resolvedThreat: 1 }), true);
  assert.equal(runSession.setThreat({ spawnedThreat: 4 }), true);
  assert.equal(runSession.setThreat({ resolvedThreat: 3 }), true);
  for (let i = 0; i < 7; i += 1) {
    assert.equal(runSession.setThreat({ threatBudget: 6, spawnedThreat: 4, resolvedThreat: 3 }), false);
  }

  const run = state.run;
  assert.equal(run.credits, 400);
  assert.equal(run.xp, 200);
  assert.equal(run.score, 280);
  assert.equal(run.level, 3);
  assert.deepEqual(run.telemetry, { scrapEarned: 420 });
  assert.equal(runScrapEarned(run) - run.credits, 20, 'spending does not erase earned Scrap');
  assert.equal(run.threatBudget, 6);
  assert.equal(run.spawnedThreat, 4);
  assert.equal(run.resolvedThreat, 3);
  assert.equal(run.pilot.banked, 2);
  assert.equal(named(emitted, 'run:levelUp').length, 2);
});

test('a level-up banks the pick on the copied pilot and emits run:levelUp once', () => {
  const { state, emitted } = boot();
  const before = state.run;
  assert.equal(runSession.award({ xp: 25, reason: 'wave_clear' }), true);
  const after = state.run;

  assert.equal(after.level, 2);
  assert.notEqual(after.pilot, before.pilot);
  assert.equal(after.pilot.banked, 1, 'the committed run banks the pick');
  assert.equal(before.pilot.banked, 0, 'the previous run keeps its own record');
  assert.deepEqual(before.pilot.nodes, []);

  const levelUps = named(emitted, 'run:levelUp');
  assert.equal(levelUps.length, 1);
  assert.deepEqual(levelUps[0].payload, { level: 2, previousLevel: 1, xp: 25, banked: 1 });
});

test('recordModifier replaces the histories instead of pushing into the live run', () => {
  const { state } = boot();
  const before = state.run;
  const record = { id: 'mod_test', label: 'Test pick' };
  const draft = { cards: ['gunner_steady_hands'] };
  assert.equal(runSession.recordModifier({ record, draft, wave: 1 }), true);
  const after = state.run;

  assert.notEqual(after.modifiers, before.modifiers);
  assert.notEqual(after.draftHistory, before.draftHistory);
  assert.equal(before.modifiers.length, 0);
  assert.equal(before.draftHistory.length, 0);
  assert.equal(after.modifiers.length, 1);
  assert.equal(after.draftHistory.length, 1);
  assert.deepEqual(after.modifiers, [record]);
  assert.deepEqual(after.draftHistory, [draft]);
  // The request object was frozen into a copy, not aliased into the committed run.
  assert.notEqual(after.modifiers[0], record);
  assert.notEqual(after.draftHistory[0], draft);
  // Untouched records still ride the previous arrays.
  assert.equal(after.shopHistory, before.shopHistory);
  assert.equal(after.telemetry, before.telemetry);
});

test('the pilot seam writes the copied pilot and leaves the previous run record alone', () => {
  const { state } = boot();
  const before = state.run;
  const cards = runSession.drawPilotOffer(state);
  assert.ok(Array.isArray(cards) && cards.length > 0, 'the seeded rng deals a hand');
  const offered = state.run;
  assert.notEqual(offered.pilot, before.pilot);
  assert.equal(before.pilot.offer, null);
  assert.deepEqual(offered.pilot.offer.cards, cards);

  const beforeChoice = offered;
  assert.equal(runSession.choosePilotCard(state, 0), true);
  const chosen = state.run;
  assert.notEqual(chosen.pilot, beforeChoice.pilot);
  assert.equal(beforeChoice.pilot.banked, 0);
  assert.equal(beforeChoice.pilot.nodes.length, 0);
  assert.deepEqual(chosen.pilot.nodes, [cards[0]]);
  assert.equal(chosen.pilot.offer, null);
  // The histories are still shared: the pilot path never writes them.
  assert.equal(chosen.modifiers, before.modifiers);
  assert.equal(chosen.shopHistory, before.shopHistory);
});

test('setThreat with no counter change returns false and keeps the run object', () => {
  const { state } = boot();
  const before = state.run;
  assert.equal(runSession.setThreat({ threatBudget: 0, spawnedThreat: 0, resolvedThreat: 0 }), false);
  assert.equal(state.run, before, 'an unchanged request takes no candidate and no commit');
  assert.equal(runSession.setThreat({ spawnedThreat: 0 }), false);
  assert.equal(state.run, before);

  assert.equal(runSession.setThreat({ spawnedThreat: 2 }), true);
  const changed = state.run;
  assert.notEqual(changed, before);
  assert.equal(before.spawnedThreat, 0, 'the previous run keeps its counters');
  assert.equal(changed.spawnedThreat, 2);

  assert.equal(runSession.setThreat({ spawnedThreat: 2 }), false);
  assert.equal(state.run, changed, 'the repeat leaves the committed object in place');
});

test('validateRunDelta: the schema runs everywhere, the deep walk only on copied keys', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  run.phase = 'loadout';
  run.pilot = createPilotProgress();
  assert.equal(validateRunDelta(run, ['telemetry', 'pilot']).ok, true);
  assert.equal(validateRunDelta(run, ['pilot']).ok, true);

  // The optional pilot record may be absent: forkRun did not copy it, so the delta skips it.
  const noPilot = createRunState();
  assert.equal(Object.hasOwn(noPilot, 'pilot'), false);
  assert.equal(validateRunDelta(noPilot, ['pilot']).ok, true);

  // A non-JSON value inside a copied record is refused and named.
  const dirty = { ...run, telemetry: { ...run.telemetry, bad: undefined } };
  const dirtyVerdict = validateRunDelta(dirty, ['telemetry']);
  assert.equal(dirtyVerdict.ok, false);
  assert.ok(dirtyVerdict.issues.includes('telemetry.bad: undefined'));

  // A bad schema key anywhere is refused even though it is not a copied record.
  const unknown = { ...run, bogus: true };
  const unknownVerdict = validateRunDelta(unknown, ['telemetry']);
  assert.equal(unknownVerdict.ok, false);
  assert.ok(unknownVerdict.issues.includes('bogus: unknown'));

  // A shared record is not walked: the delta passes where the full validator refuses...
  const shared = { ...run, shopHistory: [new Map([['x', 1]])] };
  assert.equal(validateRunDelta(shared, ['telemetry', 'pilot']).ok, true);
  assert.equal(validateRunState(shared).ok, false);
  // ...and the same record is refused the moment a path actually copies and commits it.
  const copied = validateRunDelta(shared, ['shopHistory']);
  assert.equal(copied.ok, false);
  assert.ok(copied.issues.includes('shopHistory[0]: Map'));

  assert.doesNotThrow(() => validateRunDelta(undefined, ['telemetry']));
  assert.equal(validateRunDelta(undefined, ['telemetry']).ok, false);
});
