// TRAITS-UI-1 continue #2 — the two doors that compare the starter trio draw the six bars on
// ONE band spanning the offered set, so the same fixed-roster anchors do not flatten the three
// hulls into near-identical rows. These tests pin the promises the screen makes:
//   * every bar still reads the raw `tenths` shipStats.js derived — no second calculator;
//   * each trait gets the offered set's own 2–9 band: its lowest draws 2 and highest draws 9,
//     and a trait the trio is close on draws the same rating without inventing a winner;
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

test('each of the six traits gets the trio’s own 2–9 band; Ram power is ram weight', () => {
  const views = ADVENTURE_SHEETS.map((sheet) => shipSheetComparedWith(sheet, ADVENTURE_SHEETS));
  for (const id of views[0].stats.map((stat) => stat.id)) {
    const rows = views.map((view) => view.stats.find((stat) => stat.id === id));
    const all = rows.map((row) => row.absoluteTenths);
    const low = Math.min(...all);
    const high = Math.max(...all);
    if (high - low <= COMPARISON_FLAT_SPREAD) {
      assert.ok(rows.every((row) => row.level && row.tenths === 55),
        `${id}: a trait the trio shares draws level, not a fake winner`);
      continue;
    }
    for (const row of rows) {
      assert.ok(row.tenths >= COMPARISON_SCALE.min * 10 && row.tenths <= COMPARISON_SCALE.max * 10,
        `${row.hullName} ${id}: stays inside the 2–9 band`);
      if (row.absoluteTenths === low) assert.equal(row.tenths, COMPARISON_SCALE.min * 10,
        `${row.hullName} ${id}: the trio's worst draws 2`);
      if (row.absoluteTenths === high) assert.equal(row.tenths, COMPARISON_SCALE.max * 10,
        `${row.hullName} ${id}: the trio's best draws 9`);
    }
  }
  // The archetype contrast the owner asked to see: Light is fastest and most fragile, the
  // Juggernaut is the wall and the clumsiest, and Balanced sits between them on both axes.
  const wasp = views.find((view) => view.shipId === 'ship_wasp');
  const mule = views.find((view) => view.shipId === 'ship_mule');
  const hitch = views.find((view) => view.shipId === 'ship_kestrel');
  assert.equal(wasp.stats.find((stat) => stat.id === 'speed').value, COMPARISON_SCALE.max);
  assert.equal(wasp.stats.find((stat) => stat.id === 'toughness').value, COMPARISON_SCALE.min);
  // Its fitted burner carries the Mule past the Hitch flat out; what it gives up is the helm.
  assert.equal(mule.stats.find((stat) => stat.id === 'handling').value, COMPARISON_SCALE.min);
  assert.equal(mule.stats.find((stat) => stat.id === 'toughness').value, COMPARISON_SCALE.max);
  const hitchToughness = hitch.stats.find((stat) => stat.id === 'toughness').value;
  assert.ok(hitchToughness > COMPARISON_SCALE.min && hitchToughness < COMPARISON_SCALE.max,
    'the Balanced hull is the middle of the trio');
  // SHIP-TRIAD-1 (a5135a5cf1) defined Ram power as ram weight (mass × dash momentum) plus tow
  // class, so the trio is now distinct on this axis too: Light < Balanced < Juggernaut. This
  // replaces the old assumption that Adventure's Ram power was flat across the trio.
  const muscle = (view) => view.stats.find((stat) => stat.id === 'muscle').absoluteTenths;
  assert.ok(muscle(wasp) < muscle(hitch) && muscle(hitch) < muscle(mule),
    'Ram power is ram weight: Light < Balanced < Juggernaut');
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

test('a trait the offered ships are close on draws level instead of inventing a winner', () => {
  const stats = (firepowerTenths) => ['firepower', 'toughness', 'speed', 'handling', 'power', 'muscle']
    .map((id) => ({
      id,
      label: id,
      value: Math.round((id === 'firepower' ? firepowerTenths : 50) / 10),
      tenths: id === 'firepower' ? firepowerTenths : 50,
      meaning: '',
      note: null,
    }));
  const offered = [30, 40, 50].map((tenths, index) => ({ shipId: `flat_${index}`, stats: stats(tenths) }));
  const views = offered.map((entry) => shipSheetComparedWith(entry, offered));
  const firepower = views.map((view) => view.stats.find((stat) => stat.id === 'firepower'));
  assert.deepEqual(firepower.map((stat) => stat.tenths),
    [COMPARISON_SCALE.min * 10, 55, COMPARISON_SCALE.max * 10]);
  assert.ok(views.every((view) => view.stats.filter((stat) => stat.id !== 'firepower')
    .every((stat) => stat.level && stat.tenths === 55)), 'shared traits sit level at the middle');
  assert.ok(!views[0].scale.flat, 'only the shared traits are level, not the whole sheet');
});

test('the rendered sheet prints the comparison caption and the strength line under the bars', () => {
  const sheet = ADVENTURE_SHEETS[0];
  // SHIP-TRIAD-1 made every Adventure trait distinct across the trio, so a fully level trait
  // no longer occurs on the shipped set. Build the flat case explicitly to keep the tied
  // rendering under test: the same three hulls with one shared Ram power reading.
  const flatSheets = ADVENTURE_SHEETS.map((entry) => ({
    ...entry,
    stats: entry.stats.map((stat) => (stat.id === 'muscle'
      ? { ...stat, tenths: 50, value: 5 }
      : stat)),
  }));
  const view = shipSheetComparedWith(flatSheets[0], flatSheets);
  const summary = NEW_GAME_STARTERS[0].summary;
  const html = shipSheetHtml(flatSheets[0], { compact: true, comparison: flatSheets, verdict: summary });
  assert.match(html, /data-sfs-compared="1"/);
  assert.match(html, /Compared with the other two\./);
  assert.match(html, new RegExp(summary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const changed = view.stats.find((stat) => !stat.level && stat.value !== stat.absoluteValue);
  assert.ok(changed, 'at least one bar moves off its absolute headline on the trio');
  assert.match(html, new RegExp(`data-sfs-stat="${changed.id}"[^>]*>[\\s\\S]*?<span class="sfs__num">${changed.value}</span>`),
    `${changed.id} prints the comparison value`);
  const level = view.stats.find((stat) => stat.level);
  assert.ok(level, 'a shared trait draws level');
  assert.match(html, new RegExp(`data-sfs-stat="${level.id}"[^>]*data-sfs-level="1"`),
    `${level.id} is marked level`);
  assert.match(html, new RegExp(`data-sfs-stat="${level.id}"[^>]*>[\\s\\S]*?<span class="sfs__num is-even">${level.value}</span>`),
    `${level.id} prints its shared comparison rating`);
});

test('the Swarm launch panel shows and explains the actual tied Endurance number', () => {
  const roster = swarmDoorComparisonSheets();
  const chosen = roster[0];
  const power = shipSheetComparedWith(chosen, roster).stats.find((stat) => stat.id === 'power');
  assert.equal(power.level, true, 'default Swarm starters share an Endurance rating');
  const html = shipSheetHtml(chosen, { compact: true, comparison: roster });
  const row = html.match(/<li[^>]*data-sfs-stat="power"[^>]*>.*?<\/li>/s)?.[0] || '';
  const rating = `Endurance ${power.value} of 10. The offered hulls share this rating.`;
  assert.ok(row.includes(`<span class="sfs__num is-even">${power.value}</span>`));
  assert.ok(row.includes(`title="${rating}"`));
  assert.ok(row.includes(`aria-label="${rating} `));
});

test('both doors read the role word and the strength line from the one starter list', () => {
  const expected = [
    ['Pickpocket', 'Best winch flying. One small gun.'],
    ['Juggernaut', 'Slow off the line. Plows through a pack.'],
    ['Speeder', 'Fastest off the mark. Thin armor.'],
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
