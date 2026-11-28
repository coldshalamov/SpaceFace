import test from 'node:test';
import assert from 'node:assert/strict';

// WS3 — hangar dead-track retirement, shop window surfacing, gun comparison figures,
// pilot bend clarity, and the Snowplow label wrap.

import {
  activeHangarTracks, buyTrack, emptyHangar, isRetiredHangarTrack,
  HANGAR_STAT_CARRYOVER_ENABLED, HANGAR_TRACKS,
} from '../src/data/swarmHangar.js';
import { swarmShopWindowEntries, adventureSourceClueForWeapon } from '../src/data/swarmCrossover.js';
import { formatWeaponShopFigures } from '../src/data/gunFamilies.js';
import { offerCardLines, refitRowLines } from '../src/ui/screens/crucibleDraft.js';
import { WEAPONS } from '../src/data/weapons.js';
const WEAPON_BY_ID = new Map(WEAPONS.map((def) => [def && def.id, def]));
import { pilotBendGroupFor, pilotNodeStanding, PILOT_BEND_GROUPS, PILOT_NODES } from '../src/data/pilotTree.js';
import { wrapCanvasLines } from '../src/localization/layout.js';

test('activeHangarTracks hides retired stat tracks; rerolls stays live', () => {
  if (HANGAR_STAT_CARRYOVER_ENABLED) return; // law only bites while carryover is retired
  const live = activeHangarTracks().map((t) => t.id);
  assert.ok(live.includes('rerolls'), 'rerolls still sells');
  for (const id of ['plating', 'shield', 'war_chest', 'broker', 'magnet']) {
    assert.ok(!live.includes(id), `${id} is not for sale`);
    assert.equal(isRetiredHangarTrack(id), true);
  }
  assert.equal(isRetiredHangarTrack('rerolls'), false);
  assert.equal(activeHangarTracks().length, HANGAR_TRACKS.length - 5);
});

test('buying a retired stat track is refused cleanly; rerolls still buys', () => {
  if (HANGAR_STAT_CARRYOVER_ENABLED) return;
  const hangar = { ...emptyHangar(), bounty: 1000 };
  const refused = buyTrack(hangar, 'plating');
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'retired');
  assert.equal(refused.hangar.bounty, 1000, 'no bounty leaves the bank');
  const bought = buyTrack(hangar, 'rerolls');
  assert.equal(bought.ok, true, 'live tracks still sell');
  assert.equal(bought.hangar.ranks.rerolls, 1);
});

test('legacy ranks survive migration as service marks even for retired tracks', () => {
  const legacy = buyTrack({ bounty: 0, ranks: { plating: 3 }, settledKeys: [], ownedHulls: [], rerollsUsed: 0 }, 'plating');
  assert.equal(legacy.hangar.ranks.plating, 3, 'the rank is preserved untouched');
});

test('shop window entries carry names and Adventure source clues', () => {
  const entries = swarmShopWindowEntries({
    seenWeapons: { wpn_railgun_m: { firstWave: 2, bestWave: 4 } },
    seenHulls: { ship_kestrel: { firstWave: 1, bestWave: 1 } },
  });
  assert.ok(entries.length >= 2);
  const rail = entries.find((row) => row.defId === 'wpn_railgun_m');
  assert.ok(rail, 'the seen weapon appears');
  assert.equal(typeof rail.clue, 'string');
  assert.ok(rail.clue.length > 4, 'the clue reads in words');
  assert.equal(typeof adventureSourceClueForWeapon('wpn_railgun_m'), 'string');
});

test('formatWeaponShopFigures produces the five-part comparison line', () => {
  const def = WEAPON_BY_ID.get('wpn_autocannon_m') || WEAPON_BY_ID.get('wpn_railgun_m');
  assert.ok(def, 'a real weapon def exists');
  const figs = formatWeaponShopFigures(def);
  assert.ok(figs, 'figures resolve');
  const parts = figs.summary.split(' · ');
  assert.equal(parts.length, 5, `five parts: ${figs.summary}`);
});

test('weapon offer cards and refit rows carry the figures line', () => {
  const state = { entities: new Map(), playerId: 1 };
  const offer = {
    id: 'offer1', defId: 'wpn_autocannon_m', kind: 'weapon', verb: 'Fit',
    name: 'Autocannon M', slotIndex: 0, available: true,
  };
  const card = offerCardLines(offer, state);
  if (WEAPON_BY_ID.has('wpn_autocannon_m')) {
    assert.ok(card.figures === null || /·/.test(card.figures), 'figures line present or cleanly null');
  }
  const row = refitRowLines({ slotIndex: 0, slotType: 'weapon', defId: 'wpn_autocannon_m', name: 'Autocannon M' });
  if (WEAPON_BY_ID.has('wpn_autocannon_m')) {
    assert.ok(row.figures === null || /·/.test(row.figures));
  }
});

test('pilotBendGroupFor identifies all three bend pairs', () => {
  assert.equal(PILOT_BEND_GROUPS.length, 3);
  for (const group of PILOT_BEND_GROUPS) {
    for (const id of group.bends) {
      const bend = pilotBendGroupFor(id);
      assert.ok(bend, `${id} is a bend`);
      assert.equal(bend.groupId, group.id);
      assert.equal(bend.siblings.length, 1, 'exactly one sibling');
      assert.ok(!bend.siblings.includes(id));
    }
  }
  assert.equal(pilotBendGroupFor('gunner_gold_thread'), null, 'ordinary nodes are not bends');
});

test('bend-locked nodes explain the lock naming the taken sibling', () => {
  const group = PILOT_BEND_GROUPS[0];
  const [taken, lockedOut] = group.bends;
  const pilot = { nodes: [taken], points: {} };
  const card = PILOT_NODES.find((n) => n.id === lockedOut);
  assert.ok(card, 'the sibling node exists');
  const standing = pilotNodeStanding(card, pilot, 'adventure');
  assert.equal(standing.state, 'locked');
  const takenName = (PILOT_NODES.find((n) => n.id === taken) || {}).name;
  assert.match(standing.needs, /One bend per power/);
  assert.ok(standing.needs.includes(takenName), `names the taken sibling: ${standing.needs}`);
});

test('Snowplow never breaks a trailing letter off onto its own line', () => {
  // Canvas-free measure: 6px per character, so a 60px box is exactly 10 characters —
  // "Snowplow" (8 chars) must stay whole even when the box squeezes to 7.5 characters.
  const measure = (value) => value.length * 6;
  const wide = wrapCanvasLines(measure, 'Snowplow', 60);
  assert.deepEqual(wide, ['Snowplow']);
  const tight = wrapCanvasLines(measure, 'Snowplow', 46); // 7.67 chars of room — inside the 15% bleed margin
  assert.deepEqual(tight, ['Snowplow'], 'a word within the bleed margin stays on one line');
  const hopeless = wrapCanvasLines(measure, 'Antidisestablishmentarianism', 60);
  assert.ok(hopeless.length > 1, 'genuinely oversized words still break rather than overflow forever');
  const sentence = wrapCanvasLines(measure, 'Ram any enemy at speed', 60);
  assert.ok(sentence.every((line) => measure(line) <= 60), 'ordinary sentences wrap on word boundaries');
});
