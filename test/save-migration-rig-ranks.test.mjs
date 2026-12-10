// CX-fh2-fix-v29-rig-migration: a v29 save's gear ranks stay on the hull, only its old Pilot
// Tree skills become pilot-wide fitted ranks — and a migrated Long Reel / Wide Mind rank
// already satisfies that node in the Adventure tree, so the pilot never pays a second point
// for an effect the readers already grant. Both halves drive the live producers: the real
// migration chain (runMigrations from v29 over the committed v29 rig fixture), the real
// attack compile (collectAttackModifiers / compileFittedAttackSpec), and the tree's own
// eligibility/standing gate that runSession's takeAdventureNode spends points through.
// Run: node --test test/save-migration-rig-ranks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { runMigrations } from '../src/save/saveSystem.js';
import { collectAttackModifiers, compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  eligiblePilotCards, getPilotCard, isPilotCardEligible, pilotNodeStanding,
} from '../src/data/pilotTree.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');

function fixtureData() {
  const envelope = JSON.parse(readFileSync(new URL('./fixtures/saves/adventure-rig-v29.json', import.meta.url), 'utf8'));
  return JSON.parse(JSON.stringify(envelope.data));
}

/** A v29 save variant (nodes/fittings authored as the old build wrote them), migrated for real. */
function migratedVariant(mutate) {
  const data = fixtureData();
  mutate(data);
  assert.equal(runMigrations(data, 29), true, 'the v29 save migrates to current');
  return data;
}

test('gear ranks stay on the hull: removing Bank Shot in Shipworks (or switching hull) stops the bounce', () => {
  // The pilot never took the Ricochet skill; the bounce/twin/pierce/flame power is hull gear only.
  const data = migratedVariant((d) => {
    d.player.pilot.nodes = ['gunner_steady_hands'];
  });
  const { pilot } = data.player;
  assert.deepEqual(pilot.fitted, {}, 'hull rigs are not copied into pilot-wide fitted ranks');
  assert.deepEqual(pilot.nodes, ['gunner_steady_hands']);

  const state = { playerId: 1, player: { pilot }, run: null };
  // With the rigs bolted on, the hull itself still throws the same gun.
  const rigged = { id: 1, data: { fittings: [...data.player.ownedShips[0].fittings] } };
  const riggedMods = Object.fromEntries(collectAttackModifiers(state, rigged, gun));
  assert.equal(riggedMods.mod_twin_mount, 2, 'Twin Mount rig on the hull: +1 Shot rank 2');
  assert.equal(riggedMods.mod_bank_shot, 1, 'Bank Shot rig on the hull: one bounce');
  assert.equal(riggedMods.mod_piercing_core, 1, 'Piercing Core rig on the hull');
  assert.equal(riggedMods.mod_incendiary_payload, 1, 'Incendiary Payload rig on the hull');
  const riggedSpec = compileFittedAttackSpec(state, rigged, gun.id);
  assert.equal(riggedSpec.spec.emitter.rootCount, 3);
  assert.equal(riggedSpec.spec.trajectory.bounces, 1);

  // Shipworks strips the rigs (or the pilot boards a hull without them): the power is gone.
  const stripped = { id: 1, data: { fittings: ['wpn_pulse_laser_s'] } };
  assert.deepEqual(collectAttackModifiers(state, stripped, gun), [], 'no rig, no fitted rank — nothing fires');
  const strippedSpec = compileFittedAttackSpec(state, stripped, gun.id);
  assert.equal(strippedSpec.spec.emitter.rootCount, 1, 'one bolt again');
  assert.equal(strippedSpec.spec.trajectory.bounces, 0, 'Bank Shot removed means shots stop bouncing');
  assert.equal(strippedSpec.spec.propagation.pierce, 0);
});

test('migrated Long Reel and Wide Mind ranks already satisfy their nodes — no second point is spendable', () => {
  const data = migratedVariant(() => {});
  const { pilot } = data.player;
  assert.equal(pilot.fitted.rigger_long_reel_rank, 2, 'the Long Reel skill moved onto fitted rank 2');
  assert.equal(pilot.fitted.conjurer_wide_mind_rank, 2, 'the Wide Mind skill moved onto fitted rank 2');
  assert.equal(pilot.nodes.includes('rigger_long_reel'), false);
  assert.equal(pilot.nodes.includes('conjurer_wide_mind'), false);

  for (const id of ['rigger_long_reel', 'conjurer_wide_mind']) {
    const card = getPilotCard(id);
    assert.ok(card, `${id} is a tree card`);
    assert.equal(pilotNodeStanding(card, pilot, 'adventure').state, 'taken', `${id} reads as taken in the tree`);
    assert.equal(isPilotCardEligible(card, pilot, 'adventure'), false, `${id} cannot be bought again`);
    assert.equal(
      eligiblePilotCards(pilot, 'adventure').some((c) => c.id === id), false,
      `${id} is never dealt to this pilot`,
    );
  }

  // Control: a pilot who never took those skills is still offered them normally.
  const control = migratedVariant((d) => {
    d.player.pilot.nodes = ['gunner_steady_hands', 'conjurer_telekinesis'];
  }).player.pilot;
  assert.equal(control.fitted.rigger_long_reel_rank, undefined);
  assert.equal(control.fitted.conjurer_wide_mind_rank, undefined);
  for (const id of ['rigger_long_reel', 'conjurer_wide_mind']) {
    const card = getPilotCard(id);
    assert.equal(pilotNodeStanding(card, control, 'adventure').state, 'open', `${id} is open without the rank`);
    assert.equal(isPilotCardEligible(card, control, 'adventure'), true, `${id} is buyable without the rank`);
  }
});
