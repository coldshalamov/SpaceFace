// NXB-059: one save is one moment. The slot card is that file, not whatever the
// live run did while the bytes were being written.
// The write lanes themselves are proven in save-player-bounded-capture and save-sync-quota.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { slotCardFromEnvelopeData } from '../src/save/saveSystem.js';

const ORE_ID = 'ore_hold';
const HOME_ID = 'sector_home';
const LATER_ID = 'sector_later';

test('slot card is built from the written envelope, not a later sector', () => {
  const homeName = 'Frozen Hold ' + CURRENT_VERSION;
  const laterName = 'Later Reach ' + CURRENT_VERSION;
  const data = {
    player: {
      credits: CURRENT_VERSION * 3 + 1,
      ownedShips: [{ defId: 'ship_frozen' }],
      activeShipIndex: 0,
    },
    world: { currentSectorId: HOME_ID },
    cargo: { items: { [ORE_ID]: { qty: 4 } } },
  };
  const env = {
    fmt: 'spaceface-save',
    version: CURRENT_VERSION,
    savedAt: '2026-09-29T12:00:00.000Z',
    playtimeS: 12,
    slot: 'quick',
    data,
  };
  let asked = null;
  const card = slotCardFromEnvelopeData('quick', env, (sectorId) => {
    asked = sectorId;
    return sectorId === HOME_ID ? homeName : laterName;
  });
  assert.ok(card);
  assert.equal(asked, data.world.currentSectorId);
  assert.equal(card.credits, data.player.credits);
  assert.notEqual(card.credits, data.player.credits + data.cargo.items[ORE_ID].qty);
  assert.equal(card.sectorName, homeName);
  assert.notEqual(card.sectorName, laterName);
  assert.equal(card.shipName, data.player.ownedShips[0].defId);
  assert.equal(slotCardFromEnvelopeData('quick', { fmt: 'spaceface-save', version: CURRENT_VERSION }, () => laterName), null);
});
