// swarm-dares-data — CONTENT-DARES-THIRTY: the thirty dares as pure data.
//
// Every row carries Kiln's line, its rule, the round that keeps it, where it
// can be offered and the mark it pays (dir.swarm-meta.md Part C). These
// checks pin the shape the watcher, the slip, the marks and the Kiln line
// bank all read, without booting a run.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  KILN_DARE_LINES,
  SWARM_DARES,
  SWARM_DARE_BY_ID,
  dareOffer,
  eligibleDares,
} from '../src/data/swarmDares.js';
import { SWARM_THREATS } from '../src/data/swarmThreats.js';

const CLASSES = new Set(['watched', 'count', 'set']);
const WHERES = new Set(['any', 'helios_core', 'lagrange_crucible', 'cryo_drift', 'hull:ship_mule']);

test('exactly thirty frozen rows, in table order', () => {
  assert.equal(SWARM_DARES.length, 30);
  assert.ok(Object.isFrozen(SWARM_DARES), 'table is frozen');
  for (const dare of SWARM_DARES) {
    assert.ok(Object.isFrozen(dare), `${dare.id}: row is frozen`);
    assert.ok(Object.isFrozen(dare.rule), `${dare.id}: rule is frozen`);
  }
  assert.equal(SWARM_DARES[0].id, 'no_guns');
  assert.equal(SWARM_DARES[19].id, 'fast_lane');
  assert.equal(SWARM_DARES[29].id, 'mule_thirty');
});

test('ids and marks are unique', () => {
  assert.equal(new Set(SWARM_DARES.map((d) => d.id)).size, 30);
  assert.equal(new Set(SWARM_DARES.map((d) => d.mark)).size, 30);
});

test('every field is complete and every won-at round is a real round', () => {
  for (const dare of SWARM_DARES) {
    assert.ok(typeof dare.id === 'string' && dare.id.length > 0, `${dare.id}: id`);
    assert.ok(typeof dare.line === 'string' && dare.line.length > 0, `${dare.id}: line`);
    assert.ok(CLASSES.has(dare.cls), `${dare.id}: cls is watched, count or set`);
    assert.ok(Number.isInteger(dare.wonAt) && dare.wonAt >= 1 && dare.wonAt <= 30, `${dare.id}: wonAt is a round`);
    assert.ok(WHERES.has(dare.where), `${dare.id}: where is a known room or hull`);
    assert.ok(typeof dare.mark === 'string' && dare.mark.length > 0, `${dare.id}: mark`);
    assert.ok(dare.rule && typeof dare.rule === 'object', `${dare.id}: rule`);
    if (dare.cls === 'watched') assert.ok(dare.rule.on !== undefined, `${dare.id}: watched rule has on`);
    if (dare.cls === 'count') {
      assert.ok(
        dare.rule.clear !== undefined || dare.rule.sum !== undefined,
        `${dare.id}: count rule has sum or clear`,
      );
    }
    if (dare.cls === 'set') assert.ok(typeof dare.rule.threat === 'string', `${dare.id}: set rule has threat`);
  }
});

test("Kiln's lines obey the billing voice: eight words, no shout, no digits", () => {
  for (const dare of SWARM_DARES) {
    assert.ok(dare.line.split(' ').length <= 8, `${dare.id}: line is eight words or fewer`);
    assert.ok(!dare.line.includes('!'), `${dare.id}: line has no exclamation mark`);
    assert.ok(!/\d/.test(dare.line), `${dare.id}: line has no digit`);
  }
});

test('every set dare names a real threat', () => {
  const threatIds = new Set(SWARM_THREATS.map((t) => t.id));
  const setDares = SWARM_DARES.filter((d) => d.cls === 'set');
  assert.equal(setDares.length, 5);
  for (const dare of setDares) {
    assert.ok(threatIds.has(dare.rule.threat), `${dare.id}: threat ${dare.rule.threat} exists`);
  }
});

test('Kiln dare lines and the by-id index are exact', () => {
  assert.deepEqual([...KILN_DARE_LINES.broke], ['Saw that.', 'Noted.', "That's the dare gone."]);
  assert.equal(KILN_DARE_LINES.kept, 'Fine. Wear it.');
  assert.equal(KILN_DARE_LINES.slip, "Pick one. Or don't.");
  assert.equal(Object.keys(SWARM_DARE_BY_ID).length, 30);
  for (const dare of SWARM_DARES) assert.equal(SWARM_DARE_BY_ID[dare.id], dare);
});

test('eligibility keeps room and hull dares in their own rooms', () => {
  const foundry = eligibleDares('helios_core', 'ship_kestrel');
  for (const dare of foundry) {
    assert.ok(dare.where === 'any' || dare.where === 'helios_core', `${dare.id}: offered in the Foundry`);
  }
  assert.ok(foundry.some((d) => d.id === 'maw_by_room'));
  assert.ok(foundry.some((d) => d.id === 'freight_five'));
  assert.ok(!foundry.some((d) => d.id === 'mule_thirty'));

  const lagrangeMule = eligibleDares('lagrange_crucible', 'ship_mule');
  assert.ok(lagrangeMule.some((d) => d.id === 'throat_three'));
  assert.ok(lagrangeMule.some((d) => d.id === 'mule_thirty'));
  assert.ok(!lagrangeMule.some((d) => d.id === 'shatter_five'));

  const cryo = eligibleDares('cryo_drift', 'ship_kestrel');
  assert.ok(cryo.some((d) => d.id === 'shatter_five'));
  assert.ok(cryo.some((d) => d.id === 'shock_three'));
});

test('the offer rotation walks every eligible dare', () => {
  const eligible = eligibleDares('helios_core', 'ship_kestrel');
  const seen = new Set();
  for (let finishedRuns = 0; finishedRuns < eligible.length; finishedRuns += 1) {
    for (const dare of dareOffer(eligible, finishedRuns)) seen.add(dare.id);
  }
  assert.equal(seen.size, eligible.length);

  assert.deepEqual(dareOffer([], 3), []);
  assert.equal(dareOffer([eligible[0]], 0).length, 1);
  assert.equal(new Set(dareOffer(eligible.slice(0, 2), 5)).size, 2);
});
