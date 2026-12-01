// TRAITS-UI-1 continue #2 — the two doors that compare the starter trio draw the six bars on
// ONE band spanning the offered set, so the same fixed-roster anchors do not flatten the three
// hulls into near-identical rows. These tests pin the promises the screen makes:
//   * every bar still reads the raw `tenths` shipStats.js derived — no second calculator;
//   * the set's lowest reading draws 2 and its highest draws 9, on one shared band;
//   * a higher raw reading never draws a lower bar, and a flat set draws level bars;
//   * the caption and the starter's strength/weakness line are printed under the bars;
//   * both doors carry the same trio, role word and strength line from NEW_GAME_STARTERS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { starterAirCard } from '../src/ui/starterAirCard.js';
import {
  COMPARISON_FLAT_SPREAD, COMPARISON_SCALE, shipSheetComparedWith,
} from '../src/ui/ship/shipStats.js';
import { shipSheetHtml } from '../src/ui/ship/shipSheet.js';
import { swarmDoorComparisonSheets, swarmDoorStarterCards } from '../src/ui/swarmDoorTraits.js';

const ADVENTURE_SHEETS = NEW_GAME_STARTERS.map((starter) => starterAirCard(starter).sheet);

const tenthsOf = (sheet) => sheet.stats.map((stat) => [stat.id, stat.tenths]);

test('the comparing doors keep the raw readings and add only a presentation value', () => {
  for (const sheet of ADVENTURE_SHEETS) {
    const view = shipSheetComparedWith(sheet, ADVENTURE_SHEETS);
    assert.deepEqual(view.stats.map((stat) => [stat.id, stat.absoluteTenths]), tenthsOf(sheet),
      `${sheet.hullName}: the comparison copy carries the same raw tenths`);
    assert.deepEqual(view.stats.map((stat) => stat.absoluteValue), sheet.stats.map((stat) => stat.value));
    assert.equal(view.scale.comparedWith, 2);
    assert.equal(view.scale.note, 'Compared with the other two.');
  }
  // The Swarm door's set is the same model at the mode's own gun/profile.
  const swarm = swarmDoorComparisonSheets();
  assert.equal(swarm.length, 3);
  for (const sheet of swarm) {
    const view = shipSheetComparedWith(sheet, swarm);
    assert.deepEqual(view.stats.map((stat) => [stat.id, stat.absoluteTenths]), tenthsOf(sheet));
  }
});

test('one shared band spans all six stats of all three ships, min 2 and max 9', () => {
  const views = ADVENTURE_SHEETS.map((sheet) => shipSheetComparedWith(sheet, ADVENTURE_SHEETS));
  const allTenths = views.flatMap((view) => view.stats.map((stat) => stat.absoluteTenths));
  const low = Math.min(...allTenths);
  const high = Math.max(...allTenths);
  assert.ok(high - low >= COMPARISON_FLAT_SPREAD, 'the fixture trio has a shape worth drawing');
  for (const view of views) {
    for (const stat of view.stats) {
      assert.ok(stat.tenths >= COMPARISON_SCALE.min * 10 && stat.tenths <= COMPARISON_SCALE.max * 10,
        `${view.hullName} ${stat.id}: stays inside the 2–9 band`);
      if (stat.absoluteTenths === low) assert.equal(stat.tenths, COMPARISON_SCALE.min * 10,
        `${view.hullName} ${stat.id}: the offered set's floor draws 2`);
      if (stat.absoluteTenths === high) assert.equal(stat.tenths, COMPARISON_SCALE.max * 10,
        `${view.hullName} ${stat.id}: the offered set's ceiling draws 9`);
    }
  }
  // The archetype contrast the owner asked to see: the Wasp's thin plating is the floor of the
  // trio, while the top handling reads the ceiling instead of both looking like a 4 and a 7.
  const wasp = views.find((view) => view.shipId === 'ship_wasp');
  const hitch = views.find((view) => view.shipId === 'ship_kestrel');
  assert.equal(wasp.stats.find((stat) => stat.id === 'toughness').value, COMPARISON_SCALE.min);
  assert.equal(hitch.stats.find((stat) => stat.id === 'handling').value, COMPARISON_SCALE.max);
});

test('a higher raw reading never draws a lower bar', () => {
  const views = ADVENTURE_SHEETS.map((sheet) => shipSheetComparedWith(sheet, ADVENTURE_SHEETS));
  for (const id of views[0].stats.map((stat) => stat.id)) {
    const rows = views.map((view) => view.stats.find((stat) => stat.id === id));
    for (const a of rows) {
      for (const b of rows) {
        assert.ok((a.absoluteTenths - b.absoluteTenths) * (a.tenths - b.tenths) >= 0,
          `${id}: ${a.hullName} ${a.absoluteTenths} vs ${b.hullName} ${b.absoluteTenths} keeps its order`);
      }
    }
  }
});

test('a set with no real spread draws level bars instead of inventing a canyon', () => {
  const stats = () => ['firepower', 'toughness', 'speed', 'handling', 'power', 'muscle']
    .map((id) => ({ id, label: id, value: 5, tenths: 50, meaning: '', note: null }));
  const offered = ['flat_a', 'flat_b', 'flat_c'].map((shipId) => ({ shipId, stats: stats() }));
  const views = offered.map((entry) => shipSheetComparedWith(entry, offered));
  assert.ok(views[0].scale.flat);
  for (const view of views) {
    assert.ok(view.stats.every((stat) => stat.tenths === 55), 'flat set sits at the middle of the band');
  }
});

test('the rendered sheet prints the comparison caption and the strength line under the bars', () => {
  const sheet = ADVENTURE_SHEETS[0];
  const view = shipSheetComparedWith(sheet, ADVENTURE_SHEETS);
  const summary = NEW_GAME_STARTERS[0].summary;
  const html = shipSheetHtml(sheet, { compact: true, comparison: ADVENTURE_SHEETS, verdict: summary });
  assert.match(html, /data-sfs-compared="1"/);
  assert.match(html, /Compared with the other two\./);
  assert.match(html, new RegExp(summary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const changed = view.stats.find((stat) => stat.value !== stat.absoluteValue);
  assert.ok(changed, 'at least one bar moves off its absolute headline on the trio');
  assert.match(html, new RegExp(`data-sfs-stat="${changed.id}"[^>]*>[\\s\\S]*?<span class="sfs__num">${changed.value}</span>`),
    `${changed.id} prints the comparison value`);
});

test('both doors read the role word and the strength line from the one starter list', () => {
  const expected = [
    ['Balanced', 'Steady at everything.'],
    ['Juggernaut', 'Rams through anything, slow to turn.'],
    ['Light', 'Fastest, can’t take a hit.'],
  ];
  assert.deepEqual(NEW_GAME_STARTERS.map((starter) => [starter.tag, starter.summary]), expected);
  const cards = swarmDoorStarterCards();
  assert.deepEqual(cards.map((card) => card.role), expected.map(([role]) => role));
  assert.deepEqual(cards.map((card) => card.summary), expected.map(([, summary]) => summary));
  NEW_GAME_STARTERS.forEach((starter, index) => {
    const html = shipSheetHtml(ADVENTURE_SHEETS[index], {
      compact: true,
      comparison: ADVENTURE_SHEETS,
      verdict: starter.summary,
    });
    assert.match(html, new RegExp(starter.summary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(html, /Compared with the other two\./);
  });
  assert.equal(new Set(NEW_GAME_STARTERS.map((starter) => starter.summary)).size, 3,
    'each starter says a different thing');
});
