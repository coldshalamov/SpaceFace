// fix:rope-ruling — the Rope only lets go (owner ruling 2026-12-13), so the Line nodes Sweet Spot,
// Whip Snap and Hurricane and the Slingshot evolution are cut. A pilot who bought them gets every
// point back on load and can spend it again. A real v31 capture carries a pilot holding all four
// through the real prepare lane (v31→v32 drops them). The pinned 12-08 release saves at v26, so
// the same pilot on the v26 fixture walks v29's live-table rebuild first: the points come back
// exactly once either way, and a second load changes nothing.
// Run: node --test test/save-migration-rope-cut-refund.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION, MIGRATIONS } from '../src/save/migrations.js';
import { save } from '../src/save/saveSystem.js';
import { adventureRespecQuote } from '../src/data/pilotTree.js';

// Level 12 (4,400 XP) holds eleven points. Ten are spent: five on the Line (three of them on the
// cut nodes), four on Powers and one on the Slingshot evolution. One sits in the bank.
const OLD_PILOT = Object.freeze({
  schema: 1, xp: 4400, level: 12,
  points: { rigger: 5, conjurer: 4 },
  nodes: [
    'rigger_quick_latch', 'rigger_sweet_spot', 'rigger_crane', 'rigger_whip_snap', 'rigger_hurricane',
    'conjurer_quick_cast', 'conjurer_wide_bore', 'conjurer_implode', 'conjurer_vortex',
    'evolution_slingshot',
  ],
  granted: [], banked: 1, respecs: 0, fitted: {},
});

// The cut nodes leave; the three Line points and Slingshot's point return to the bank (1 → 5).
const EXPECTED_PILOT = {
  schema: 1, xp: 4400, level: 12,
  points: { rigger: 2, conjurer: 4 },
  nodes: [
    'rigger_quick_latch', 'rigger_crane',
    'conjurer_quick_cast', 'conjurer_wide_bore', 'conjurer_implode', 'conjurer_vortex',
  ],
  granted: [], banked: 5, respecs: 0, fitted: {},
};

/** A committed save with the old pilot written in, re-sealed as that save's own version. */
function oldSave(name) {
  const envelope = JSON.parse(readFileSync(new URL(`./fixtures/saves/${name}`, import.meta.url), 'utf8'));
  envelope.data.player.pilot = JSON.parse(JSON.stringify(OLD_PILOT));
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  return envelope;
}

function prepare(envelope) {
  const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
  assert.equal(prepared.ok, true, `fixture must prepare: ${prepared.reason || ''}`);
  return prepared;
}

test('a v31 save that bought the cut Rope nodes gets every point back on load', () => {
  const envelope = oldSave('continue-v31-free.json');
  assert.equal(envelope.version, 31, 'a save written after v29, which never ran the live-table rebuild');
  assert.equal(CURRENT_VERSION, 32);
  const prepared = prepare(envelope);
  assert.equal(prepared.version, 31);
  assert.deepEqual(prepared.data.player.pilot, EXPECTED_PILOT);

  // Every refunded point is spendable: a paid respec now returns the whole tree, eleven points.
  const { next, refunded } = adventureRespecQuote(prepared.data.player.pilot);
  assert.deepEqual(next.nodes, [], 'no cut id is left behind to hold a point');
  assert.deepEqual(next.points, {});
  assert.equal(next.banked, 11);
  assert.equal(refunded, 6);
});

test('the 12-08 release save (v26) gets the same points back exactly once', () => {
  const envelope = oldSave('pilot-refund.json');
  assert.equal(envelope.version, 26);
  assert.deepEqual(prepare(envelope).data.player.pilot, EXPECTED_PILOT,
    'v29 refunds the cut ids first; v32 then finds none and refunds nothing twice');
});

test('loading twice is the same, and the v31→v32 step is idempotent and leaves no pilot alone', () => {
  const once = prepare(oldSave('continue-v31-free.json')).data;
  const twice = prepare(oldSave('continue-v31-free.json')).data;
  assert.deepEqual(twice.player.pilot, once.player.pilot);

  const step = MIGRATIONS.find((m) => m.from === 31 && m.to === 32);
  assert.ok(step, 'the chain holds the rope-cut refund step');
  const rerun = JSON.parse(JSON.stringify(once));
  step.fn(rerun);
  assert.deepEqual(rerun.player.pilot, EXPECTED_PILOT, 're-running the step changes nothing');

  // A granted copy leaves neutral (its spend was a gift), and an absent pilot stays absent.
  const granted = { player: { pilot: {
    schema: 1, xp: 100, level: 2, points: { rigger: 1 }, nodes: ['rigger_sweet_spot'],
    granted: ['rigger_sweet_spot'], banked: 1, respecs: 0,
  } } };
  step.fn(granted);
  assert.deepEqual([granted.player.pilot.nodes, granted.player.pilot.points, granted.player.pilot.banked],
    [[], {}, 1]);
  const absent = { player: {} };
  step.fn(absent);
  assert.equal('pilot' in absent.player, false, 'pre-v26 saves keep no pilot key (v26 law)');
  step.fn({});
  step.fn(null);
});
