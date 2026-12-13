// Run Over (design/overhaul/04_SWARM.md §8): the Swarm death plate's six lines, as words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSwarmRunOver, runOverLine, runOverTime, runOverBuildLine, runOverFigures,
  runOverFigureDeltas, runOverKiller, damageBreakdown,
  runOverBuildPanelModel, runOverHitLine, runOverFeatTrackerFor,
} from '../src/ui/screens/crucible.js';
import { createBus } from '../src/core/eventBus.js';
import { bestMomentFor, hitSourceFallback } from '../src/systems/survivalResults.js';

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
  // New rule: second person, no clerk words, no shop pitch. A death reads round then verdict; an ended
  // run reads time and kills, then "You walked." and nothing else. The best chain moved to the quiet
  // best-moment line beside it, so the verdict stays four to six words.
  assert.equal(runOverLine(DEATH), 'Round 6. They got you.');
  assert.equal(runOverLine({ ...DEATH, wave: 7, defeat: { attacker: 'Unknown contact' }, damageTrail: [] }), 'Round 7. They got you.');
  assert.equal(runOverLine({ ...DEATH, durationS: 20, kills: 0, wave: 1 }, 'retired'), 'Twenty seconds. No kills. You walked.');
  assert.equal(runOverLine(DEATH, 'retired'), 'Four minutes. Thirty-one kills. You walked.');
  assert.equal(runOverLine({ ...DEATH, durationS: 61, kills: 1 }, 'retired'), 'One minute. One kill. You walked.');
  assert.equal(runOverLine({ ...DEATH, kills: 214 }, 'retired'), 'Four minutes. 214 kills. You walked.');
  assert.equal(runOverLine(DEATH, 'extracted'), 'Round 6. You took the money and ran.');
  assert.equal(runOverLine(DEATH, 'win'), 'Thirty rounds. Still standing.');
  for (const kind of ['defeat', 'retired', 'extracted', 'win']) {
    assert.doesNotMatch(runOverLine(DEATH, kind), /unknown|[?]|Kiln|unranked|ranked|Adventure|rigs/i);
  }
});

test('the death verdict reads the receipt and never blames a cause the receipt did not record', () => {
  const said = (defeat) => runOverLine({ ...DEATH, defeat });
  assert.equal(said({ physicalLabel: 'arena impact' }), 'Round 6. You hit the wall.');
  assert.equal(said({ physicalLabel: 'thrown mass' }), 'Round 6. They threw it back.');
  assert.equal(said({ physicalLabel: 'hull ram' }), 'Round 6. They rammed you.');
  assert.equal(said({ physicalLabel: 'crush' }), 'Round 6. You got crushed.');
  assert.equal(said({ weapon: 'Swarm Missile' }), 'Round 6. They blew you open.');
  assert.equal(said({ source: { kind: 'self' } }), 'Round 6. You did that yourself.');
  assert.equal(said({ weapon: 'Laser' }), 'Round 6. They got you.');
  assert.equal(said(null), said({ source: { kind: 'unknown' } }), 'a missing receipt is the plain verdict');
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

test('the build panel names the ranked commitment, pips its cards, stamps its feats, and reads the last five hits as one line', () => {
  const trail = [
    { causeLabel: 'Pulse Laser M', amount: 3 },
    { causeLabel: 'Heavy Autocannon M', amount: 7 },
    { causeLabel: 'Pulse Laser M', amount: 12 },
    { causeLabel: 'Heavy Autocannon M', amount: 18 },
    { causeLabel: 'Collision', amount: 9 },
    { causeLabel: 'Heavy Autocannon M', amount: 20 },
  ];
  const result = {
    ...DEATH, damageTrail: trail, buildName: 'Screen Flak Turret S',
    picks: [{ verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 }],
  };
  const run = { pilot: { nodes: ['gunner_plus_shot', 'gunner_plus_shot', 'gunner_bounce'] } };
  const model = runOverBuildPanelModel(result, {
    run,
    featsEarned: [
      { id: 'razor_release', wave: 4 }, { id: 'chain_25', wave: 6 },
      { id: 'razor_release', wave: 4 }, { id: 'not_a_feat', wave: 1 },
    ],
  });
  assert.equal(model.name, 'Gunline', 'the sayable ranked name beats the settled build name');
  assert.deepEqual(model.ranked.map((e) => [e.label, e.rank]), [['Shot', 2], ['Bounce', 1]]);
  assert.equal(model.placeholder, '', 'ranked cards held: no placeholder words');
  assert.deepEqual(model.feats, [
    { id: 'razor_release', name: 'First Razor Release', wave: 4 },
    { id: 'chain_25', name: 'Chain of 25', wave: 6 },
  ], 'each earned feat once, named from the mastery table, unknowns dropped');
  assert.equal(model.hitLine, 'Last 5 hits: Heavy Autocannon M 7 · Pulse Laser M 12 · Heavy Autocannon M 18 · Collision 9 · Heavy Autocannon M 20');
  assert.equal(runOverHitLine({ damageTrail: [] }), '');
  assert.equal(runOverHitLine({ damageTrail: [{ causeLabel: 'Collision', amount: 0 }] }), '',
    'a scratch that took nothing reads as no hits, never "Last 1 hits: Collision 0"');
});

test('without ranked cards the panel falls back to the run picks, and the feat tracker hears only this run', () => {
  const bus = createBus();
  const tracker = runOverFeatTrackerFor(bus);
  bus.emit('feat:earned', { id: 'first_rope', wave: 2 });
  bus.emit('feat:earned', { id: 'first_rope', wave: 2 });
  bus.emit('run:started', {});
  bus.emit('feat:earned', { id: 'clean_round', wave: 5 });
  assert.deepEqual(tracker.feats(), [{ id: 'clean_round', wave: 5 }],
    'a new run clears the shelf; duplicates stamp once');
  const model = runOverBuildPanelModel({
    ruleset: 'swarm', outcome: 'defeat', buildName: 'Pierce Railgun M',
    picks: [
      { verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 },
      { verb: 'Pierce', defId: 'wpn_railgun_m', wave: 4 },
    ],
    damageTrail: [],
  }, { featsEarned: tracker.feats() });
  assert.equal(model.name, 'Pierce Railgun M', 'no ranked commitment: the settled build name');
  assert.deepEqual(model.ranked, []);
  assert.equal(model.placeholder, 'Volume · Pierce', 'placeholder rows from the run card list');
  assert.deepEqual(model.feats, [{ id: 'clean_round', name: 'Clean Round', wave: 5 }]);
  assert.equal(model.hitLine, '');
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

test('run over groups a repeated burst while keeping breaks and different damage rolls in sequence', () => {
  const laser = { causeLabel: 'Pulse Laser S', amount: 3 };
  const burst = Array(5).fill(laser);
  const result = runOverBuildPanelModel({ damageTrail: burst });
  assert.equal(result.hitLine, 'Last 5 hits: Pulse Laser S ×5 (3 each)');
  assert.deepEqual(result.hitLabels, ['Pulse Laser S ×5 (3 each)']);
  assert.equal(result.hits.length, 5);
  assert.equal(runOverHitLine({ damageTrail: [
    laser, laser, { type: 'collision', amount: 7 }, laser, { ...laser, amount: 6 },
  ] }), 'Last 5 hits: Pulse Laser S ×2 (3 each) · Collision 7 · Pulse Laser S 3 · Pulse Laser S 6');
});
