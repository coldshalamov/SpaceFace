import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCrucibleMeta, resetCrucibleMetaForTests, saveCrucibleMeta, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { swarmTermsFor } from '../src/systems/survivalUnlocks.js';
import { crucibleHullChoices, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { doorHullChoices, doorHullRefusal } from '../src/ui/screens/crucible.js';

function door() {
  const profile = loadCrucibleMeta();
  const cards = swarmDoorStarterCards(swarmTermsFor(profile).hulls);
  const atlas = doorHullChoices(crucibleHullChoices(profile), profile).find(choice => choice.hullId === 'ship_atlas');
  return { cards, atlas };
}

test('the second settled run puts Hornet on the ring, while More refuses Atlas', () => {
  resetCrucibleMetaForTests();
  const fresh = door();
  assert.equal(fresh.cards.length, 3);
  const first = swarmPlaySetup();
  assert.equal(first.hullId, fresh.cards[0].shipId);
  assert.equal(first.hullId, 'ship_kestrel');
  assert.equal(first.loadout[0].defId, 'wpn_pulse_laser_s');
  assert.ok(fresh.cards.every(card => card.shipId !== 'ship_hornet'));
  assert.equal(fresh.atlas.earned, false);
  assert.equal(doorHullRefusal(fresh.atlas), 'Atlas is earned, not picked. Opens after more finished runs.');
  for (const seed of [1, 2]) {
    const run = { ruleset: 'swarm', seed, arenaId: 'helios_core', telemetry: {} };
    settleCrucibleRun({ run, result: { ...run, outcome: 'defeat', wavesCleared: 1, wave: 2,
      endedAt: 'end' + seed, runId: 'flight' + seed } });
  }
  assert.ok(loadCrucibleMeta().unlocks.unlock_hull_hornet);
  const { cards } = door();
  assert.equal(cards.length, 4);
  const hornet = cards[3];
  assert.equal(hornet.starterId, 'door_ship_hornet');
  assert.equal(hornet.name, 'Hornet');
  assert.equal(hornet.role, 'Gunship');
  assert.equal(hornet.summary, 'Light and quick. Three gun mounts to fill.');
  assert.ok(hornet.sheet && hornet.massT > 0);
  assert.deepEqual(swarmDoorSheetForStarterId(hornet.starterId), hornet.sheet);
});

test('a veteran keeps the Atlas flown before the hull queue', () => {
  resetCrucibleMetaForTests();
  const veteran = loadCrucibleMeta();
  veteran.history = [{ outcome: 'defeat', ruleset: 'swarm', swarmBuild: { hullId: 'ship_atlas' } }];
  saveCrucibleMeta(veteran);
  const { cards, atlas } = door();
  assert.ok(cards.some(card => card.shipId === atlas.hullId));
  assert.equal(atlas.earned, true);
  assert.equal(doorHullRefusal(atlas), null);
});
