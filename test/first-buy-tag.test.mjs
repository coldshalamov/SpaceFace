// fh2-look-screens-first-buy-recommended: on a first Shipworks visit one row wears a
// "Start here" tag — the cheapest affordable Line head (the Coupler the first-purchase job
// priced for Helios) — and only while the pilot owns no Line head and no power rank.
// Driven through the live row seams: real MODULES, the Hitch's real slot list, and
// describeOutfittingPurchase (the state each Shipworks row renders), with the same
// fitted/hold seats a real purchase writes (see test/line-head-first-purchase.test.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';

import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { buildSlotList, fits } from '../src/systems/ships.js';
import { describeOutfittingPurchase } from '../src/ui/station/outfittingGuidance.js';
import { fitOfferChipHtml, firstBuyLineHeadDefId } from '../src/ui/station/screens/shipworks.js';

const HELIOS = 'station_helios';
const COUPLER = 'mod_line_head_coupler';
const TWIN_MOUNT_I = 'mod_twin_mount_mk1';
const hull = SHIPS.find(({ id }) => id === 'ship_kestrel');
const slots = buildSlotList(hull);
const utilitySlot = slots.findIndex(({ type }) => type === 'utility');

// A fresh pilot at first dock: 5,000 cr, the starter hull, empty hold, no pilot ranks.
function freshPlayer(overrides = {}) {
  return {
    credits: 5_000,
    researchedNodes: [],
    moduleInventory: [],
    hints: {},
    pilot: { fitted: {} },
    ownedShips: [{ defId: hull.id, fittings: Array(slots.length).fill(null), fittedInstances: {} }],
    activeShipIndex: 0,
    ...overrides,
  };
}

// The rows the utility chooser shows, each with the purchase state the row itself renders.
function chooserRows(player) {
  const state = { player, ui: { docked: true, dockedStationId: HELIOS }, factions: {} };
  const fittings = player.ownedShips[0].fittings;
  return MODULES
    .filter((d) => d.slotType === 'utility' && d.purchasable !== false && !d.retiredInto)
    .filter((d) => fits(slots[utilitySlot], d))
    .map((d) => ({
      d,
      purchase: describeOutfittingPurchase(d, player, slots, fittings, hull,
        { stationId: HELIOS, factions: {}, state }),
      equipped: fittings[utilitySlot] === d.id,
    }));
}

function chipsFor(player) {
  const rows = chooserRows(player);
  const firstBuyDefId = firstBuyLineHeadDefId(player, rows);
  return {
    rows,
    firstBuyDefId,
    chips: new Map(rows.map(({ d, purchase, equipped }) => [d.id,
      fitOfferChipHtml(d, player.hints, purchase, equipped, player.credits, firstBuyDefId)])),
  };
}

test('first buy: with 5,000 cr and no owned head, Start here tags the Coupler row only', () => {
  const player = freshPlayer();
  const { rows, firstBuyDefId, chips } = chipsFor(player);
  const couplerRow = rows.find(({ d }) => d.id === COUPLER);
  assert.ok(couplerRow, 'the Coupler is on the Helios utility list');
  assert.equal(couplerRow.purchase.price, 4_200, 'live Helios shelf price from the first-purchase job');
  assert.equal(firstBuyDefId, COUPLER, 'the cheapest affordable Line head is the Coupler');
  assert.equal(chips.get(COUPLER), '<span class="sx-modrow__chip is-first-buy">Start here</span>');
  const tagged = [...chips.entries()].filter(([, html]) => html.includes('Start here'));
  assert.deepEqual(tagged.map(([id]) => id), [COUPLER], 'exactly one row wears the tag');
});

test('first buy: none after owning a Line head, fitted or in the hold', () => {
  const inHold = freshPlayer({
    moduleInventory: [{ instanceId: 'mi_coupler_1', defId: COUPLER }],
  });
  assert.equal(chipsFor(inHold).firstBuyDefId, null, 'a Coupler in the hold ends the first buy');
  assert.equal(chipsFor(inHold).chips.get(COUPLER), '');

  const fittings = Array(slots.length).fill(null);
  fittings[utilitySlot] = COUPLER;
  const fitted = freshPlayer({
    ownedShips: [{ defId: hull.id, fittings, fittedInstances: {} }],
  });
  assert.equal(chipsFor(fitted).firstBuyDefId, null, 'a fitted Coupler ends the first buy');
});

test('first buy: none after owning a power rank (rig in the hold or a fitted pilot rank)', () => {
  const rigInHold = freshPlayer({
    moduleInventory: [{ instanceId: 'mi_twin_1', defId: TWIN_MOUNT_I }],
  });
  assert.equal(chipsFor(rigInHold).firstBuyDefId, null,
    'rank-one Twin Mount in the hold is a bought power — the tag stands down');

  const pilotRanked = freshPlayer({ pilot: { fitted: { [SWARM_RANK_SHOT_ID]: 1 } } });
  assert.equal(chipsFor(pilotRanked).firstBuyDefId, null,
    'a fitted primitive rank likewise ends the first buy');
});
