// fh2-content-first-hour-first-purchase-line-head: the Coupler Head is on
// Helios's shelf at 4,200 cr from the first dock — no Swarm gate, and a fresh
// profile's starting credits (plus the first starter ticket) cover it.
// Driven through the real counter: shops defs -> ships.isUnlocked / buyModule,
// with the empty between-run ledger the production reader reports for a new
// profile. The onboarding sequence that presents this purchase is owned by
// fh2-content-first-hour-adventure-five-beats; this test pins only the
// portable price/stock/afford seams that sequence will point at.
import assert from 'node:assert/strict';
import test from 'node:test';

import { MODULES } from '../src/data/modules.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { STARTER_JOBS } from '../src/data/starterJobs.js';
import {
  LINE_META_UNLOCK_FOR_HEAD,
  lineMetaEarned,
  lineMetaRatingFloor,
  lineMetaUnlocksForRun,
  registerLineMetaReader,
} from '../src/data/lineProgression.js';
import {
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { defLockReasonText, ships, stationShopOffer } from '../src/systems/ships.js';

const BY_ID = new Map(MODULES.map((d) => [d.id, d]));
const COUPLER = BY_ID.get('mod_line_head_coupler');
const BARB = BY_ID.get('mod_line_head_barb');
const HELIOS = 'station_helios';

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

// A fresh profile: empty Line ledger, NEW_GAME credits, docked at Helios.
function freshProfileShips({ credits = NEW_GAME.credits, dockedStationId = HELIOS } = {}) {
  const storage = memoryStorage();
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage(storage);
  const events = [];
  const sys = Object.assign(Object.create(ships), {
    state: {
      tick: 0,
      simTime: 0,
      ui: { docked: dockedStationId != null, dockedStationId },
      factions: {},
      player: {
        credits,
        researchedNodes: [],
        moduleInventory: [],
        ownedShips: [{ defId: 'ship_kestrel', fittings: [], fittedInstances: {} }],
        activeShipIndex: 0,
      },
    },
    bus: { emit(name, payload) { events.push({ name, payload }); } },
  });
  return { sys, events, storage };
}

test('first purchase: the Coupler Head is 4,200 cr on the Helios shelf, gate deleted', () => {
  assert.ok(COUPLER, 'mod_line_head_coupler def missing');
  assert.equal(COUPLER.price, 4_800);
  assert.equal(COUPLER.purchasable, true);
  assert.equal(COUPLER.lineGate, undefined, 'the waves_cleared gate on the Coupler is gone');
  assert.equal(LINE_META_UNLOCK_FOR_HEAD.head_coupler, undefined,
    'no meta row gates the Coupler any more');
  assert.deepEqual(stationShopOffer(COUPLER, HELIOS), { price: 4_200, exclusive: false },
    'Helios stocks it from the first dock');
  assert.equal(stationShopOffer(COUPLER, 'station_forge'), null,
    'the named shelf is Helios; the catalog price is the same 4,800 elsewhere');
});

test('first purchase: a fresh profile affords it at first dock through the real counter', () => {
  const { sys, events } = freshProfileShips();
  const heliosPrice = stationShopOffer(COUPLER, HELIOS).price;
  assert.equal(lineMetaEarned('line_head_coupler'), false,
    'a fresh profile has earned nothing in Swarm — and needs nothing');
  // Advisor call 2 affordability, from live data: starting credits alone cover
  // it, and starting credits plus the smallest first starter ticket cover it
  // with room to spare. No economy constant is invented here.
  const firstTicketCr = Math.min(...STARTER_JOBS.map((job) => job.steps[0].rewardCr));
  assert.ok(NEW_GAME.credits >= COUPLER.price,
    `${NEW_GAME.credits} starting credits cover the ${COUPLER.price} cr Coupler`);
  assert.ok(NEW_GAME.credits + firstTicketCr >= COUPLER.price,
    'starting credits plus the first ticket buy it');
  assert.ok(COUPLER.price <= 5_000, 'advisor call 2: a Line head at 5k or less');

  assert.equal(sys.isUnlocked(COUPLER), true, 'unlocked at the Helios counter with an empty ledger');
  const undocked = freshProfileShips({ dockedStationId: null }).sys;
  assert.equal(undocked.isUnlocked(COUPLER), true,
    'the gate is deleted, not merely bypassed by the Helios shelf');

  assert.equal(sys.buyModule({ defId: COUPLER.id }), true, 'the counter sells it to a fresh profile');
  const bought = sys.state.player.moduleInventory.find((i) => i.defId === COUPLER.id);
  assert.ok(bought && typeof bought.instanceId === 'string', 'a Coupler instance lands in the hold');
  const charge = events.find((e) => e.name === 'economy:chargeCredits');
  assert.equal(charge && charge.payload.amount, 4_200, 'the counter charges the shelf price');
  const purchased = events.find((e) => e.name === 'module:purchased');
  assert.equal(purchased && purchased.payload.price, 4_200);
  assert.equal(purchased && purchased.payload.instanceId, bought.instanceId);

  // Affordability is a real check at the counter, not a free mint: one credit
  // short of the shelf price refuses.
  const short = freshProfileShips({ credits: heliosPrice - 1 });
  assert.equal(short.sys.buyModule({ defId: COUPLER.id }), false, 'short of the price, the counter refuses');
  assert.equal(short.sys.state.player.moduleInventory.length, 0);
});

test('first purchase: the other gated heads keep their Swarm gates, named in words', () => {
  const { sys } = freshProfileShips();
  assert.equal(BARB.lineGate, 'line_head_barb', 'only the Coupler lost its gate');
  assert.equal(sys.isUnlocked(BARB), false, 'an unearned gated head is still not for sale at Helios');
  assert.match(defLockReasonText(BARB), /Earned in Swarm — clear 8 waves/,
    'the refusal names the earn, not a research tech the head never needed');
});

test('first purchase: the Swarm record and old ledgers survive the ungating', () => {
  // The row-489 record is kept: a 5-wave run still banks the Coupler record and
  // its rating floor. It no longer gates anything (asserted above).
  assert.deepEqual(
    lineMetaUnlocksForRun({ wavesCleared: 5 }).map((r) => r.id),
    ['line_head_coupler'],
  );
  // An old profile that already earned the row loads unchanged: the id is still
  // a known ledger row, so normalization keeps it instead of dropping it.
  const storage = memoryStorage();
  storage.setItem('sf.save.crucible_meta', JSON.stringify({
    schemaVersion: 1,
    lineMeta: { earned: { line_head_coupler: { at: '2026-10-30T00:00:00Z' } } },
  }));
  const loaded = loadCrucibleMeta(storage);
  assert.deepEqual(Object.keys(loaded.lineMeta.earned), ['line_head_coupler'],
    'pre-change ledger keeps its Coupler record');
  registerLineMetaReader(() => loaded);
  try {
    assert.equal(lineMetaRatingFloor(), 150, 'the kept record still pays its rating floor');
  } finally {
    registerLineMetaReader(() => loadCrucibleMeta());
  }
});
