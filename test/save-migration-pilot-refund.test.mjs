// fh2-engine-boot-save-input-38: a returning pilot never loses spent points to a Pilot Tree
// rebuild. The v26 fixture (before the three feel migrations) walks the whole ladder through
// the real prepare lane: v27 strips the weapon-level receipts, v28 renames the triad fitting
// to the twin rig, and v29 rebuilds player.pilot against the live node table — unknown paid
// nodes refund their point to banked, unknown granted nodes leave neutral, an unknown
// evolution refunds its point, duplicates cap at one, and loading twice is the same result.
// Run: node --test test/save-migration-pilot-refund.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION, MIGRATIONS } from '../src/save/migrations.js';
import { runMigrations, save } from '../src/save/saveSystem.js';

function fixture() {
  return JSON.parse(readFileSync(new URL('./fixtures/saves/pilot-refund.json', import.meta.url), 'utf8'));
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function prepare(envelope) {
  const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
  assert.equal(prepared.ok, true, `fixture must prepare: ${prepared.reason || ''}`);
  return prepared;
}

// v30 (fh2-feel-swarm-curve-27, corrected by CX-fh2-fix-v29-rig-migration) adds the fitted
// record: only legacy Pilot Tree nodes convert onto it. This fixture's pilot holds none of the
// four legacy duplicate nodes, so fitted stays empty — the triad rig v28 renamed to the twin
// rig remains a hull fitting on the ship, never a pilot-wide rank.
const EXPECTED_PILOT = {
  schema: 1,
  xp: 1960,
  level: 8,
  points: { gunner: 2, builder: 2 },
  nodes: [
    'gunner_steady_hands',
    'gunner_bounce',
    'builder_foundations',
    'builder_tight_packing',
    'evolution_orbital_saw',
  ],
  granted: ['builder_tight_packing'],
  banked: 3,
  respecs: 0,
  fitted: {},
};

test('the v26 pilot fixture walks v26→current: refunds land and the feel migrations apply', () => {
  const envelope = fixture();
  assert.equal(envelope.version, 26, 'fixture predates the three feel migrations');
  const prepared = prepare(envelope);
  assert.equal(prepared.version, 26, 'prepare reports the version it migrated from');
  const data = prepared.data;

  // v29 pilot rebuild: the paid unknown (gunner_removed_node) and the unknown evolution
  // refund one point each (banked 1 → 3); the granted unknown (builder_removed_grant)
  // leaves neutral; the duplicated ranked node caps at one; known nodes/grants survive.
  assert.deepEqual(data.player.pilot, EXPECTED_PILOT);

  // v27: weapon-level receipts stripped, the draft pick receipt kept.
  const kinds = (data.run?.modifiers || []).map((row) => row && row.kind);
  assert.deepEqual(kinds, ['draft_pick'], 'v27 strips swarm_weapon_level rows only');

  // v28: the saved triad fitting renames to the twin rig, fitted and on the hull record.
  assert.equal(data.player.ownedShips[0].fittings[1], 'mod_twin_mount');
  assert.equal(data.entities.player.data.fittings[1], 'mod_twin_mount');
});

test('loading twice gives the same result, and the v28→v29 step is idempotent on its output', () => {
  const once = prepare(fixture()).data;
  const twice = prepare(fixture()).data;
  assert.deepEqual(twice.player.pilot, once.player.pilot, 'two loads of the fixture agree');

  const step = MIGRATIONS.find((m) => m.from === 28 && m.to === 29);
  assert.ok(step, 'the chain holds the pilot-refund step (pinned: later steps append past it)');
  const rerun = clone(once);
  step.fn(rerun);
  step.fn(rerun);
  assert.deepEqual(rerun.player.pilot, EXPECTED_PILOT, 're-running the step changes nothing');
  assert.equal(runMigrations(rerun, CURRENT_VERSION), true);
  assert.deepEqual(rerun.player.pilot, EXPECTED_PILOT, 'the full chain at current is a no-op');

  // Only the legacy reader accepts the v26 draft ledger. Today's Adventure
  // capture carries the refunded pilot without an active Swarm run.
  const { run, ...campaign } = once;
  assert.equal(run.phase, 'draft');
  const asCurrent = {
    fmt: 'spaceface-save',
    version: CURRENT_VERSION,
    savedAt: fixture().savedAt,
    checksum: fnv1a(JSON.stringify(campaign)),
    data: campaign,
  };
  const reprepared = prepare(asCurrent);
  assert.equal(reprepared.version, CURRENT_VERSION);
  assert.deepEqual(reprepared.data.player.pilot, EXPECTED_PILOT);
});

test('a pilot record the ledger never paid for refunds nothing, and an absent pilot stays absent', () => {
  const step = MIGRATIONS.find((m) => m.from === 28 && m.to === 29);
  assert.ok(step);
  // Stray unknown id with no matching spend in its branch: dropped, no free point minted,
  // and the known node's spend (hence tier-gate progress) is untouched.
  const stray = {
    player: {
      pilot: {
        schema: 1, xp: 100, level: 2,
        points: { gunner: 1 },
        nodes: ['gunner_steady_hands', 'gunner_removed_node'],
        granted: [], banked: 0, respecs: 0,
      },
    },
  };
  step.fn(stray);
  assert.deepEqual(stray.player.pilot.nodes, ['gunner_steady_hands']);
  assert.deepEqual(stray.player.pilot.points, { gunner: 1 });
  assert.equal(stray.player.pilot.banked, 0);

  const absent = { player: {} };
  step.fn(absent);
  assert.equal('pilot' in absent.player, false, 'pre-v26 saves keep no pilot key (v26 law)');
  step.fn({});
  step.fn(null);
});
