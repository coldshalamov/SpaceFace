// Run Over (design/overhaul/04_SWARM.md §8): the Swarm death plate's six lines, as words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSwarmRunOver, runOverLine, runOverTime, runOverBuildLine, runOverFigures,
  runOverFigureDeltas, runOverKiller, damageBreakdown,
  runOverBuildPanelModel, runOverFeatTrackerFor,
} from '../src/ui/screens/crucible.js';
import { createBus } from '../src/core/eventBus.js';
import { bestMomentFor, hitSourceFallback } from '../src/systems/survivalResults.js';
import { RUN_OVER_VERDICTS } from '../src/data/runOverVerdicts.js';

const DEATH = Object.freeze({
  ruleset: 'swarm', outcome: 'defeat', wave: 6, kills: 31, bestChain: 24, durationS: 252,
  defeat: { attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M', direction: 'AFT', dominantLayer: 'hull' },
  damageTrail: [{ weaponId: null, type: 'collision', amount: 7 }, { weaponId: null, amount: 3 }],
});

test('only a Swarm death gets the six-line plate', () => {
  assert.equal(isSwarmRunOver(DEATH), true);
  assert.equal(isSwarmRunOver({ ...DEATH, ruleset: 'scored' }), false);
  assert.equal(isSwarmRunOver({ ...DEATH, outcome: 'victory' }), false);
  assert.equal(isSwarmRunOver({ ...DEATH, stopReason: 'player_retired' }), false);
});

test('the plate says the ending to the pilot in one punk line: facts, then the verdict (fh2-x-title-and-run-over)', () => {
  // New rule: second person, no clerk words, no shop pitch. The round is the plate's big figure, so
  // the line never says it again (fh2-x-title-and-run-over: one round number per plate). A death
  // reads the verdict; an ended run reads time and kills, then "You walked." and nothing else. The
  // best chain moved to the quiet best-moment line beside it.
  // Membership, not one line: the verdict is picked from the run's seed, so any line in the
  // cause's list is the right answer for this run.
  assert.ok(RUN_OVER_VERDICTS.other.includes(runOverLine(DEATH)), 'the death verdict is a member of the other list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.other.includes(runOverLine({ ...DEATH, wave: 7, defeat: { attacker: 'Unknown contact' }, damageTrail: [] })), 'an unrecorded cause is a member of the other list, not one pinned line');
  assert.equal(runOverLine({ ...DEATH, durationS: 20, kills: 0, wave: 1 }, 'retired'), 'Twenty seconds. No kills. You walked.');
  assert.equal(runOverLine(DEATH, 'retired'), 'Four minutes. Thirty-one kills. You walked.');
  assert.equal(runOverLine({ ...DEATH, durationS: 61, kills: 1 }, 'retired'), 'One minute. One kill. You walked.');
  assert.equal(runOverLine({ ...DEATH, kills: 214 }, 'retired'), 'Four minutes. 214 kills. You walked.');
  // A run with no clock, or under a second of one, says nothing about time: never "Zero seconds".
  for (const durationS of [null, undefined, 0, 0.6]) {
    assert.equal(runOverLine({ ...DEATH, durationS, kills: 0 }, 'retired'), 'No kills. You walked.', String(durationS));
  }
  assert.ok(RUN_OVER_VERDICTS.extracted.includes(runOverLine(DEATH, 'extracted')), 'the extracted verdict is a member of the extracted list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.win.includes(runOverLine(DEATH, 'win')), 'the win verdict is a member of the win list, not one pinned line');
  for (const kind of ['defeat', 'extracted', 'win']) {
    assert.doesNotMatch(runOverLine(DEATH, kind), /\bround|thirty|\b6\b/i, `${kind}: the line never restates the round`);
  }
  for (const kind of ['defeat', 'retired', 'extracted', 'win']) {
    assert.doesNotMatch(runOverLine(DEATH, kind), /unknown|[?]|Kiln|unranked|ranked|Adventure|rigs/i);
  }
});

test('the death verdict reads the receipt and never blames a cause the receipt did not record', () => {
  const said = (defeat) => runOverLine({ ...DEATH, defeat });
  // Membership, not one line: each cause's verdict is a member of its own list.
  assert.ok(RUN_OVER_VERDICTS.wall.includes(said({ physicalLabel: 'arena impact' })), 'wall death: a member of the wall list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.thrown.includes(said({ physicalLabel: 'thrown mass' })), 'thrown death: a member of the thrown list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.rammed.includes(said({ physicalLabel: 'hull ram' })), 'ram death: a member of the rammed list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.crush.includes(said({ physicalLabel: 'crush' })), 'crush death: a member of the crush list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.blast.includes(said({ weapon: 'Swarm Missile' })), 'blast death: a member of the blast list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.self.includes(said({ source: { kind: 'self' } })), 'self death: a member of the self list, not one pinned line');
  assert.ok(RUN_OVER_VERDICTS.other.includes(said({ weapon: 'Laser' })), 'unlisted death: a member of the other list, not one pinned line');
  assert.equal(said(null), said({ source: { kind: 'unknown' } }), 'a missing receipt is the plain verdict');
});

test('a death inside 45 seconds gets the brief list, the same run repeats its line and other seeds vary', () => {
  assert.ok(RUN_OVER_VERDICTS.brief.includes(runOverLine({ ...DEATH, durationS: 20 })),
    'a 20-second death is a member of the brief list, not the cause list');
  assert.equal(runOverLine({ ...DEATH, seed: 7 }), runOverLine({ ...DEATH, seed: 7 }),
    'the same run always shows the same line');
  const wallLines = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    wallLines.add(runOverLine({ ...DEATH, seed, defeat: { physicalLabel: 'arena impact' } }));
  }
  assert.ok(wallLines.size >= 3, `seeds 1..40 against the wall show at least 3 distinct lines, saw ${wallLines.size}`);
});

test('every verdict is at most eight words and none restates the round or uses a banned word', () => {
  for (const [key, list] of Object.entries(RUN_OVER_VERDICTS)) {
    for (const line of list) {
      assert.ok(line.split(/\s+/).length <= 8, `${key}: ${line}`);
      assert.doesNotMatch(line, /\bround|Kiln|unknown|[?]|ranked|Adventure|rigs|!/i, `${key}: ${line}`);
    }
  }
});

test('what killed you is always named, without a faction, a "?" or "unknown"', () => {
  const named = runOverKiller(DEATH);
  assert.equal(named.name, 'Reaver Corsair');
  assert.equal(named.detail, 'Heavy Autocannon M · from behind · through the hull');
  const room = runOverKiller({ ...DEATH, defeat: { attacker: 'Unknown contact', physicalLabel: 'arena impact', direction: 'PORT' } });
  assert.equal(room.name, 'The wall');
  const bare = runOverKiller({ ...DEATH, defeat: null, death: { causeText: '?' } });
  for (const text of [named.name, named.detail, room.name, room.detail, bare.name, bare.detail]) {
    assert.doesNotMatch(text, /\?|unknown|unidentified|Crimson Reach/i, text);
  }
  const rows = damageBreakdown(DEATH.damageTrail).rows.map((r) => r.weapon);
  assert.deepEqual(rows, ['Collision', 'Impact'], 'weaponless hits name what they did');
});

test('the recorder names every hit and keeps the best moment structured', () => {
  assert.equal(hitSourceFallback({ origin: { kind: 'hazard_radiation' } }), 'radiation');
  assert.equal(hitSourceFallback({ origin: { kind: 'furnace_mouth_hazard' } }), 'the room');
  assert.equal(hitSourceFallback({ type: 'kinetic' }, 'Wasp'), 'ram');
  assert.equal(hitSourceFallback({ type: 'thermal' }), 'heat');
  assert.equal(hitSourceFallback({}), 'impact');
  const stunt = bestMomentFor({ stuntKills: [{ name: 'Rock Discovery', trickId: 'rock_discovery', points: 50, victim: 'Wasp', wave: 4 }], bestChain: 30 });
  assert.deepEqual(stunt, { kind: 'stunt', trickId: 'rock_discovery', name: 'Rock Discovery', victim: 'Wasp', wave: 4 });
  assert.deepEqual(bestMomentFor({ bestChain: 12, chainWave: 3 }), { kind: 'chain', count: 12, wave: 3 });
});

test('figures and build read as a player says them', () => {
  // Round, Kills, Time (lead, 2026-12-07). The best chain moved into the plate's one short line.
  assert.deepEqual(runOverFigures(DEATH), [['Round', '6'], ['Kills', '31'], ['Time', '4:12']]);
  assert.deepEqual(runOverFigures({ ...DEATH, durationS: null }), [['Round', '6'], ['Kills', '31']],
    'a record without a clock reads two figures, never a fake 0:00');
  assert.deepEqual(runOverFigures({ ...DEATH, durationS: 0.4 }), [['Round', '6'], ['Kills', '31']],
    'under a second of clock is no clock either');
  assert.equal(runOverTime(3725), '1:02:05');
  assert.equal(runOverTime(-1), null);
  assert.equal(runOverBuildLine({ points: { rigger: 9, gunner: 4 }, nodes: [] }, 'Hornet', 'Autocannon S'),
    'Hornet + Autocannon S — Line 9 · Guns 4');
  assert.equal(runOverBuildLine({ points: { rigger: 5, gunner: 5 }, nodes: ['evolution_orbital_saw'] }, 'Wasp'),
    'Orbital Saw · Wasp — Guns 5 · Line 5');
  // A pilot who took no branches reads the hull (and gun) alone: no "no cards taken" clause.
  assert.equal(runOverBuildLine(null, 'Hornet'), 'Hornet');
  assert.equal(runOverBuildLine(null, 'Hornet', 'Autocannon S'), 'Hornet + Autocannon S');
  assert.equal(runOverBuildLine({ points: {}, nodes: [] }, 'Hornet'), 'Hornet');
});

test('the build row names the ranked commitment once and stamps the feats this run earned', () => {
  const run = { pilot: { nodes: ['gunner_plus_shot', 'gunner_plus_shot', 'gunner_bounce'] } };
  const model = runOverBuildPanelModel({
    run,
    featsEarned: [
      { id: 'razor_release', wave: 4 }, { id: 'chain_25', wave: 6 },
      { id: 'razor_release', wave: 4 }, { id: 'not_a_feat', wave: 1 },
    ],
  });
  assert.equal(model.name, 'Gunline', 'the sayable ranked name leads the build line');
  assert.deepEqual(model.feats, [
    { id: 'razor_release', name: 'First Razor Release', wave: 4 },
    { id: 'chain_25', name: 'Chain of 25', wave: 6 },
  ], 'each earned feat once, named from the mastery table, unknowns dropped');
  assert.deepEqual(Object.keys(model).sort(), ['feats', 'name'],
    'the row prints a name and feats; the hits taken are not the build (the Killed-by row names the killer)');
});

test('without a ranked commitment the build line names no second gun, and the feat tracker hears only this run', () => {
  const bus = createBus();
  const tracker = runOverFeatTrackerFor(bus);
  bus.emit('feat:earned', { id: 'first_rope', wave: 2 });
  bus.emit('feat:earned', { id: 'first_rope', wave: 2 });
  bus.emit('run:started', {});
  bus.emit('feat:earned', { id: 'clean_round', wave: 5 });
  assert.deepEqual(tracker.feats(), [{ id: 'clean_round', wave: 5 }],
    'a new run clears the shelf; duplicates stamp once');
  // The draft's build name ('Pierce Railgun M', or the bare 'Autocannon S' of the starting gun) always
  // ends in a gun, and the build line already names the gun on the hull: no name, no repeat.
  const model = runOverBuildPanelModel({ run: { pilot: { nodes: [] } }, featsEarned: tracker.feats() });
  assert.equal(model.name, null, 'no ranked commitment: the hull and its gun say the build');
  assert.deepEqual(model.feats, [{ id: 'clean_round', name: 'Clean Round', wave: 5 }]);
  tracker.dispose();
  bus.emit('feat:earned', { id: 'razor_release', wave: 1 });
  assert.deepEqual(tracker.feats(), [{ id: 'clean_round', wave: 5 }], 'disposed: the shelf stops growing');
});

test('each figure carries ▲/▼ against the player’s own prior best', () => {
  const run = { ...DEATH, seed: 4242 };
  const prior = {
    ruleset: 'swarm', outcome: 'defeat', seed: 9001, wave: 4, deepestWave: 4, kills: 18,
    bestChain: 30, recordRules: { mode: 'swarm' },
  };
  assert.deepEqual(runOverFigureDeltas(run, { history: [prior] }), {
    Round: { dir: 'up', amount: 2 },
    Kills: { dir: 'up', amount: 13 },
    'Best chain': { dir: 'down', amount: 6 },
  }, 'the death beat round and kills, fell six short on chain');
  // A first run has no bar to read: no arrow, never a fake ▲0.
  assert.deepEqual(runOverFigureDeltas(run, { history: [] }), {});
  assert.deepEqual(runOverFigureDeltas(run, null), {});
  // Level with the best carries no mark either.
  assert.deepEqual(runOverFigureDeltas(run, { history: [{ ...prior, wave: 6, deepestWave: 6, kills: 31, bestChain: 24 }] }), {});
  // Settlement appends this run's row before the plate mounts; it is the run, not the bar.
  const self = { ...prior, seed: 4242, wave: 6, deepestWave: 6, kills: 31, bestChain: 24 };
  assert.deepEqual(runOverFigureDeltas(run, { history: [prior, self] }), {
    Round: { dir: 'up', amount: 2 },
    Kills: { dir: 'up', amount: 13 },
    'Best chain': { dir: 'down', amount: 6 },
  }, 'the run just settled never counts as its own best');
  // A drill and a Circuit journey are different contracts and never set the bar.
  assert.deepEqual(runOverFigureDeltas(run, { history: [{ ...prior, recordRules: { mode: 'practice' } }] }), {});
  assert.deepEqual(runOverFigureDeltas(run, { history: [{ ...prior, recordRules: { mode: 'swarm_circuit' } }] }), {});
  assert.deepEqual(runOverFigureDeltas({ ...run, recordRules: { mode: 'practice' } }, { history: [prior] }), {},
    'a practice run is not measured against the ranked line');
});

test('an ended run, a cash-out and the round-30 win read on the same plate, with their own titles and short lines', async () => {
  const { swarmPlateKind, runOverLine: plateLine, RUN_OVER_TITLES } = await import('../src/ui/screens/crucible.js');
  assert.equal(swarmPlateKind(DEATH), 'defeat');
  assert.equal(swarmPlateKind({ ...DEATH, outcome: 'aborted', stopReason: 'player_retired' }), 'retired');
  assert.equal(swarmPlateKind({ ...DEATH, outcome: 'extracted', defeat: null }), 'extracted');
  assert.equal(swarmPlateKind({ ...DEATH, outcome: 'victory', wave: 30, deepestWave: 30, defeat: null }), 'win');
  assert.equal(swarmPlateKind({ ...DEATH, ruleset: 'scored' }), null, 'a Gauntlet run keeps its own record');
  assert.equal(swarmPlateKind({ ...DEATH, outcome: 'aborted', stopReason: 'wave_plan_failed' }), null,
    'a failed room build keeps the loud record');
  for (const kind of ['defeat', 'retired', 'extracted', 'win']) {
    assert.ok(RUN_OVER_TITLES[kind], kind);
    for (const shape of [{ wave: 1, kills: 0 }, { wave: 7, kills: 40, bestChain: 30 }, { wave: 30, kills: 400 }]) {
      const line = plateLine({ ...DEATH, ...shape }, kind);
      assert.ok(line.split(/\s+/).length <= 14, `${kind}: ${line}`);
      assert.doesNotMatch(line, /Crucible|unknown|\?$/i);
    }
  }
});
