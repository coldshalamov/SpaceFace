// fh2-feel-swarm-curve-27: Adventure ship fittings hold primitive ranks. A v29 save whose pilot
// holds the four single-use duplicate nodes (Ricochet, Heavy Slugs, Long Reel, Wide Mind) and
// whose active ship carries the trait rigs (Twin Mount, Bank Shot, Piercing Core, Incendiary
// Payload) loads with the same power as fitted primitive ranks on the pilot record, the legacy
// nodes gone, points still spent — and the live Adventure compile plus the knockback / reel /
// mind readers all read those fitted ranks. Loading twice changes nothing, and a Swarm run
// never inherits the Adventure fitted record.
// Run: node --test test/adventure-rig-migration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CURRENT_VERSION, MIGRATIONS } from '../src/save/migrations.js';
import { runMigrations, save } from '../src/save/saveSystem.js';
import { collectAttackModifiers, compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { WEAPONS } from '../src/data/weapons.js';
import { tetherReachScale } from '../src/combat/attachments.js';
import { telekinesisMaxBoxes } from '../src/data/telekinesis.js';
import { swarmWeaponImpulseScale } from '../src/systems/playerModifiers.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');

function fixture() {
  return JSON.parse(readFileSync(new URL('./fixtures/saves/adventure-rig-v29.json', import.meta.url), 'utf8'));
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function prepare(envelope) {
  const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
  assert.equal(prepared.ok, true, `fixture must prepare: ${prepared.reason || ''}`);
  return prepared;
}

const EXPECTED_FITTED = {
  gunner_plus_shot: 2, // Twin Mount rig rank 2
  gunner_bounce: 1, // Bank Shot rig, and the Ricochet node at the same rank
  gunner_pierce: 1, // Piercing Core rig
  gunner_flame: 1, // Incendiary Payload rig
  bruiser_knockback: 1, // Heavy Slugs node
  conjurer_wide_mind_rank: 2, // Wide Mind node's +2 boxes
  rigger_long_reel_rank: 2, // Long Reel node's +50%
};

test('the v29 rig fixture walks v29→current: fittings and legacy nodes become fitted ranks', () => {
  const envelope = fixture();
  assert.equal(envelope.version, CURRENT_VERSION - 1, 'fixture predates the fitted-rank migration');
  const data = prepare(envelope).data;

  assert.deepEqual(data.player.pilot.fitted, EXPECTED_FITTED, 'ranks equal the old fittings and nodes');
  assert.deepEqual(data.player.pilot.nodes, ['gunner_steady_hands'], 'the four duplicate nodes moved off the tree');
  assert.deepEqual(data.player.pilot.points, { gunner: 2, bruiser: 1, rigger: 1, conjurer: 1 },
    'spent points stay spent — fitted ranks are not a refund');
  assert.equal(data.player.pilot.banked, 2, 'banked is unchanged by the move');
  // The ship keeps its hardware: the rigs are still fitted modules on the hull.
  assert.ok(data.player.ownedShips[0].fittings.includes('mod_twin_mount'));
  assert.ok(data.player.ownedShips[0].fittings.includes('mod_incendiary_payload'));
});

test('loading twice gives the same result, and the v29→v30 step is idempotent on its output', () => {
  const once = prepare(fixture()).data;
  const twice = prepare(fixture()).data;
  assert.deepEqual(twice.player.pilot, once.player.pilot, 'two loads of the fixture agree');

  const step = MIGRATIONS.find((m) => m.from === CURRENT_VERSION - 1 && m.to === CURRENT_VERSION);
  assert.ok(step, 'the chain ends in the fitted-rank step');
  const rerun = clone(once);
  step.fn(rerun);
  step.fn(rerun);
  assert.deepEqual(rerun.player.pilot, once.player.pilot, 're-running the step changes nothing');
  assert.equal(runMigrations(rerun, CURRENT_VERSION), true);
  assert.deepEqual(rerun.player.pilot, once.player.pilot, 'the full chain at current is a no-op');
});

test('a pilot-less save stays pilot-less, and an empty step never throws', () => {
  const step = MIGRATIONS.find((m) => m.from === CURRENT_VERSION - 1 && m.to === CURRENT_VERSION);
  assert.ok(step);
  const absent = { player: { ownedShips: [] } };
  step.fn(absent);
  assert.equal('pilot' in absent.player, false, 'pre-v26 saves keep no pilot key (v26 law)');
  step.fn({});
  step.fn(null);
});

test('the Adventure compile reads fitted ranks through the shared compiler (live producer: the migrated pilot)', () => {
  const pilot = prepare(fixture()).data.player.pilot;
  const state = { playerId: 1, player: { pilot }, run: null };
  const playerEntity = { id: 1, data: { fittings: [] } };

  // Fitted ranks alone (no ship rigs) compile the same gun the old fittings did.
  const modifiers = collectAttackModifiers(state, playerEntity, gun);
  const byId = Object.fromEntries(modifiers);
  assert.equal(byId.mod_twin_mount, 2, '+1 Shot rank 2 from the fitted record');
  assert.equal(byId.mod_bank_shot, 1, 'Bounce rank 1');
  assert.equal(byId.mod_piercing_core, 1, 'Pierce rank 1');
  assert.equal(byId.mod_incendiary_payload, 1, 'Flame rank 1');

  const { spec, ok, issues } = compileFittedAttackSpec(state, playerEntity, gun.id);
  assert.equal(ok, true, JSON.stringify(issues));
  assert.equal(spec.emitter.rootCount, 3, 'three bolts abreast, as the Twin Mount rig threw');
  assert.equal(spec.trajectory.bounces, 1, 'the Ricochet promise, through the spec bounce');
  assert.equal(spec.propagation.pierce, 1);
  assert.ok(spec.payload.some((p) => p.kind === 'status' && p.statusId === 'status_burning'),
    'Flame sets the target alight');

  // With the rigs still fitted on the hull, trait caps keep one system: same spec, no stacking.
  const rigged = { id: 1, data: { fittings: ['mod_twin_mount', 'mod_bank_shot', 'mod_piercing_core', 'mod_incendiary_payload'] } };
  const merged = compileAttackSpec({ weapon: gun, modifiers: collectAttackModifiers(state, rigged, gun) });
  assert.equal(merged.spec.emitter.rootCount, 3, 'rig + fitted rank do not double the volley');
  assert.equal(merged.spec.trajectory.bounces, 1);
  assert.equal(merged.spec.propagation.pierce, 1);

  // A hostile never reads the player's fitted ranks.
  const hostile = { id: 2, data: { fittings: [] } };
  assert.deepEqual(collectAttackModifiers(state, hostile, gun), [], 'enemy guns stay stock');

  // And a Swarm run never inherits them: the run pilot is its own record.
  const swarmState = {
    playerId: 1,
    player: { pilot },
    run: { kind: 'survival', phase: 'wave', ruleset: 'swarm', modifiers: [], pilot: { points: {}, nodes: [] } },
  };
  assert.deepEqual(collectAttackModifiers(swarmState, playerEntity, gun), [],
    'fitted Adventure ranks do not leak into a Swarm compile');
});

test('knockback, Line reach and cast boxes read the fitted ranks at their old promises', () => {
  const pilot = prepare(fixture()).data.player.pilot;
  const state = { playerId: 1, player: { pilot }, run: null };
  const playerEntity = { id: 1 };

  // Heavy Slugs (+30% on Thump guns) became Knockback rank 1 (+35% on every gun).
  assert.ok(Math.abs(swarmWeaponImpulseScale(state, playerEntity, gun.id) - 1.35) < 1e-9,
    'knockback rank 1 lands');
  // Long Reel node's +50% is fitted rank 2 at +25% a rank.
  assert.equal(tetherReachScale(state, playerEntity), 1.5, 'fitted Long Reel rank 2 = +50% reach');
  // Wide Mind node's +2 boxes is fitted rank 2, at the six-box cast ceiling.
  assert.equal(telekinesisMaxBoxes(state), 6, 'fitted Wide Mind rank 2 = six boxes');

  // Legacy nodes that predate the migration still read through the fallback paths.
  const legacyState = {
    playerId: 1,
    player: { pilot: { nodes: ['rigger_long_reel', 'conjurer_wide_mind'], points: {}, fitted: {} } },
    run: null,
  };
  assert.equal(tetherReachScale(legacyState, playerEntity), 1.5, 'legacy Long Reel node still +50%');
  assert.equal(telekinesisMaxBoxes(legacyState), 6, 'legacy Wide Mind node still six boxes');
});
