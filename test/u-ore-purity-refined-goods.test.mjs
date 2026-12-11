// fh2-u-ore-purity-refined-goods — pure ore refines better, and refineries post
// contracts for refined goods. Driven through the live producers only: real mining
// releases stamp lots on cargo (direct-feed and via collected pickups), the real claim
// refinery tick scales yield by lot purity, and the real mission board posts/completes
// the refinery supply order on a sell at the posting refinery.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { cargo as cargoBase, addCargo, removeCargo } from '../src/systems/cargo.js';
import { mining as miningBase } from '../src/systems/mining.js';
import { claims as claimsBase } from '../src/systems/claims.js';
import { BODY_SPECIALIZATION_BY_ID } from '../src/data/claimableBodies.js';
import { COMMODITY_BY_ID } from '../src/data/commodities.js';
import {
  REFINERY_SUPPLY_GOOD, REFINERY_SUPPLY_QTY, REFINERY_SUPPLY_SOURCE,
  missions as missionsProto,
} from '../src/systems/missions.js';
import { createGameState } from '../src/core/gameState.js';
import { bagModel, lotPurityTag } from '../src/ui/cargoBag.js';
import { refineryYieldLabel } from '../src/ui/screens/base.js';

const IRON = 'cmdty_ore_iron';
const SILICATE = 'cmdty_silicate';
const COPPER = 'cmdty_ore_copper';
const REFINED = 'cmdty_refined_metals';
const LAWFUL = 'sector_helios_prime';

function makeBus() {
  const bus = createBus();
  return bus;
}

// Combined real-systems harness: cargo owns the hold, mining releases ore into it,
// claims runs the refinery. Seeded rng streams only (state.rng for mining rolls).
function bootSim(seed = 777) {
  const state = {
    simTime: 1000,
    tick: 60000,
    meta: { seed },
    playerId: 'player',
    mode: 'flight',
    rng: mulberry32(seed),
    player: {
      id: 'player',
      credits: 200000,
      heat: 0,
      droneTierCap: 1,
      stats: {},
      researchedNodes: ['tech_outpost_charter', 'tech_deep_core_mining', 'tech_graviton_drives'],
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 4000, capMass: 4000 },
      ownedShips: [],
    },
    factions: Object.freeze({}),
    world: { currentSectorId: LAWFUL, activeSector: null },
    entities: new Map(),
    entityList: [],
    claims: null,
    automation: { drones: [], traders: [], outposts: [], guards: [], upgrades: [] },
  };
  const playerEnt = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, radius: 6, mass: 10,
    data: { miningBeam: { tierId: 'beam_mk1', directToCargo: true } },
  };
  state.entities.set(playerEnt.id, playerEnt);
  state.entityList.push(playerEnt);

  const bus = makeBus();
  bus.on('economy:chargeCredits', (p) => {
    state.player.credits = Math.max(0, state.player.credits - Math.max(0, Math.round(p.amount || 0)));
  });
  bus.on('economy:grantCredits', (p) => {
    state.player.credits += Math.max(0, Math.round(p.amount || 0));
  });
  const economy = {
    name: 'economy',
    priceOf: (_stationId, goodId) => {
      const def = COMMODITY_BY_ID.get(goodId);
      return def ? def.basePrice : 50;
    },
  };
  const peers = new Map([['economy', economy]]);
  const registry = { get: (name) => peers.get(name) || null };

  let nextEntId = 1000;
  const helpers = {
    hash32,
    mulberry32,
    voice: { say: () => true },
    spawnEntity(spec) {
      const ent = { id: nextEntId++, alive: true, vel: { x: 0, z: 0 }, ...spec };
      state.entities.set(ent.id, ent);
      state.entityList.push(ent);
      return ent;
    },
  };

  const cargo = { ...cargoBase };
  cargo.init({ state, bus, helpers, registry });
  peers.set('cargo', cargo);

  const mining = { ...miningBase };
  mining.init({ state, bus, helpers, registry });

  const claims = { ...claimsBase };
  claims.init({ state, bus, helpers, registry });
  claims.newGame();

  return { state, bus, cargo, mining, claims, playerEnt, helpers };
}

function makeAsteroid(state, id, typeId, commodityId) {
  const ast = {
    id, type: 'asteroid', alive: true,
    pos: { x: 30, z: 0 }, radius: 6,
    data: { typeId, commodityId },
  };
  state.entities.set(id, ast);
  state.entityList.push(ast);
  return ast;
}

function commissionRefinery(h, poiId) {
  assert.equal(h.claims.claim({ id: poiId, name: poiId + ' yard', size: 'M', pos: { x: 40, z: 10 } }), true);
  const body = h.state.claims.bodies.at(-1);
  const def = BODY_SPECIALIZATION_BY_ID.get('spec_refinery');
  assert.equal(h.claims.buildModule(body.id, def.requiresModule), true);
  assert.equal(h.claims.specialize(body.id, 'spec_refinery'), true);
  return body;
}

function runClaims(h, seconds, dt = 1) {
  const steps = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < steps; i++) {
    h.state.simTime += dt;
    h.state.tick += 60;
    h.claims.update(dt, h.state);
  }
}

function lotPurity(state, goodId) {
  const lots = (state.player.cargo.richLots || []).filter((l) => l.commodityId === goodId);
  const qty = lots.reduce((s, l) => s + l.qty, 0);
  if (!qty) return null;
  return lots.reduce((s, l) => s + l.qty * (l.purity ?? 0.5), 0) / qty;
}

test('mining stamps purity on cargo lots: single-ore rock is pure, mixed rock is not', () => {
  const h = bootSim(4242);
  const pureRock = makeAsteroid(h.state, 9, 'ast_metallic', IRON);
  h.mining._releaseOre(pureRock, { oreTable: { [IRON]: 1 } }, 40, h.playerEnt);
  assert.equal(h.state.player.cargo.items[IRON], 40);
  assert.equal(lotPurity(h.state, IRON), 1, 'single-ore batch stamps purity 1');

  const mixedRock = makeAsteroid(h.state, 10, 'ast_mixed', IRON);
  h.mining._releaseOre(mixedRock, { oreTable: { [IRON]: 1, [SILICATE]: 1, [COPPER]: 1 } }, 60, h.playerEnt);
  assert.equal((h.state.player.cargo.items[IRON] || 0) > 40, true, 'mixed rock also drops iron');
  const mixedPurity = lotPurity(h.state, IRON);
  assert.ok(mixedPurity < 0.85, `mixed-rock iron lot purity ${mixedPurity} is well below pure`);
  assert.ok(mixedPurity <= 1);
});

test('purity stamped on a spawned pickup survives collection into a cargo lot', () => {
  const h = bootSim(515);
  // Beam without direct feed: ore spawns as pickups the magnet scoops.
  h.playerEnt.data.miningBeam = { tierId: 'beam_mk1', directToCargo: false };
  const rock = makeAsteroid(h.state, 11, 'ast_mixed', IRON);
  h.mining._releaseOre(rock, { oreTable: { [IRON]: 1, [SILICATE]: 1, [COPPER]: 1 } }, 30, h.playerEnt);
  const pickups = h.state.entityList.filter((e) => e.type === 'pickup' && e.alive !== false);
  assert.ok(pickups.length >= 2, 'mixed rock spills several pickups');
  for (const p of pickups) {
    assert.ok(p.data.lotSource && Number.isFinite(p.data.lotSource.purity),
      `pickup ${p.data.commodityId} carries a purity lot stamp`);
    assert.ok(p.data.lotSource.purity <= 1);
  }
  // Collect through the real pickup:collected cargo seam (physics-contact shape).
  const one = pickups.find((p) => p.data.commodityId === IRON);
  assert.ok(one, 'an iron pickup exists');
  h.bus.emit('pickup:collected', {
    pickupId: one.id, collectorId: 'player', kind: 'ore',
    commodityId: one.data.commodityId, amount: one.data.amount,
    pos: { ...one.pos },
  });
  assert.ok((h.state.player.cargo.items[IRON] || 0) > 0, 'collected iron reached the hold');
  const held = (h.state.player.cargo.richLots || []).filter((l) => l.lotId === one.data.lotSource.lotId);
  assert.equal(held.length, 1, 'the pickup lot landed in cargo richLots');
  assert.equal(held[0].purity, one.data.lotSource.purity, 'purity survives collection');
  assert.ok(held[0].purity < 1, 'mixed-rock pickup lot is not pure');
});

test('claim refinery yields more from pure iron than from mixed iron, batch for batch', () => {
  // Pure campaign: 40u single-ore iron → 20 batches.
  const hp = bootSim(9001);
  const pureBody = commissionRefinery(hp, 'poi_pure');
  const pureRock = makeAsteroid(hp.state, 21, 'ast_metallic', IRON);
  hp.mining._releaseOre(pureRock, { oreTable: { [IRON]: 1 } }, 40, hp.playerEnt);
  assert.equal(hp.claims.deliverToClaim(pureBody.id, IRON, 40), 40);
  runClaims(hp, 400);
  const pureOut = pureBody.spec.store.output[REFINED] || 0;
  assert.ok(pureOut > 20, `pure 40u iron refined to ${pureOut}u (base would be 20)`);
  assert.ok((pureBody.spec.receipts || []).some((r) => r.kind === 'purity_yield'),
    'the refinery ledger names the purity bonus');

  // Mixed campaign: same 40u of iron, but cut from a mixed rock — its lots carry the
  // rock's mixed share, so the same refinery yields strictly less per batch.
  const hm = bootSim(9001);
  const mixedBody = commissionRefinery(hm, 'poi_mixed');
  const mixedRock = makeAsteroid(hm.state, 22, 'ast_mixed', IRON);
  hm.mining._releaseOre(mixedRock, { oreTable: { [IRON]: 1, [SILICATE]: 1, [COPPER]: 1 } }, 120, hm.playerEnt);
  const mixedIron = hm.state.player.cargo.items[IRON] || 0;
  assert.ok(mixedIron >= 40, `mixed cut held ${mixedIron}u iron`);
  assert.equal(hm.claims.deliverToClaim(mixedBody.id, IRON, 40), 40);
  runClaims(hm, 400);
  const mixedOut = mixedBody.spec.store.output[REFINED] || 0;
  assert.ok(mixedOut < pureOut,
    `mixed 40u iron refined to ${mixedOut}u, strictly less than pure ${pureOut}u`);
  assert.ok(mixedOut >= 16, `mixed yield ${mixedOut} is near base, not zeroed`);

  // Legacy hold refinery (unspecialized body with mod_refinery) reads the same lots.
  const hl = bootSim(31337);
  assert.equal(hl.claims.claim({ id: 'poi_hold', name: 'Hold yard', size: 'M', pos: { x: 0, z: 0 } }), true);
  const holdBody = hl.state.claims.bodies.at(-1);
  assert.equal(hl.claims.buildModule(holdBody.id, 'mod_refinery'), true);
  const holdRock = makeAsteroid(hl.state, 23, 'ast_metallic', IRON);
  hl.mining._releaseOre(holdRock, { oreTable: { [IRON]: 1 } }, 40, hl.playerEnt);
  runClaims(hl, 400);
  const holdOut = hl.state.player.cargo.items[REFINED] || 0;
  assert.ok(holdOut > 20, `hold refinery turned pure 40u iron into ${holdOut}u (base 20)`);
});

test('an old save with plain cargo and no purity data refines exactly at base yield', () => {
  const h = bootSim(60606);
  const body = commissionRefinery(h, 'poi_old');
  // Pre-purity hold: plain addCargo, no lots, no richLots array content.
  addCargo(h.state, IRON, 40);
  assert.equal(h.claims.deliverToClaim(body.id, IRON, 40), 40);
  runClaims(h, 400);
  assert.equal(body.spec.store.output[REFINED], 20, 'neutral default: 40u iron → exactly 20u refined');
  assert.equal(body.spec.inputPurity, undefined, 'neutral deliveries never materialise a ledger');

  // A pre-purity spec store (no ledger field at all) ticks fine and stays neutral.
  const h2 = bootSim(70707);
  const body2 = commissionRefinery(h2, 'poi_old_store');
  body2.spec.store.input[IRON] = 40;
  delete body2.spec.inputPurity;
  runClaims(h2, 400);
  assert.equal(body2.spec.store.output[REFINED], 20, 'ledger-less old store refines at base yield');
});

// ── missions: the refinery supply order ─────────────────────────────────────

const CERES = 'station_ceres'; // Ceres Refinery (type refinery)
const HELIOS = 'station_helios'; // trade hub — must NOT post a supply order

function bootMissions(seed) {
  const state = createGameState(seed);
  state.simTime = 0;
  state.player.credits = 999999;
  const bus = createBus();
  bus.on('economy:grantCredits', (p) => {
    state.player.credits += Math.max(0, Math.round(p.amount || 0));
  });
  bus.on('economy:chargeCredits', (p) => {
    state.player.credits = Math.max(0, state.player.credits - Math.max(0, Math.round(p.amount || 0)));
  });
  const helpers = { hash32, mulberry32, voice: { say: () => true } };
  const registry = { get: () => null };
  const missions = Object.create(missionsProto);
  missions.init({ state, bus, helpers, registry });
  return { state, bus, missions };
}

test('a refinery posts a supply order on the real board; selling refined goods at it pays above market', () => {
  const h = bootMissions(47);
  h.bus.emit('dock:docked', { stationId: CERES });
  const board = h.missions.ensureBoard(CERES);
  const offer = board.slots.find((o) => o && o.source === REFINERY_SUPPLY_SOURCE);
  assert.ok(offer, 'Ceres Refinery board carries the supply order after a dock');
  assert.equal(offer.type, 'bulk_trade');
  assert.equal(offer.params.cmdtyId, REFINED);
  assert.equal(offer.params.qty, REFINERY_SUPPLY_QTY);
  assert.equal(offer.destStationId, CERES);
  const basePrice = COMMODITY_BY_ID.get(REFINED).basePrice;
  const marketValue = REFINERY_SUPPLY_QTY * basePrice;
  assert.ok(offer.reward_cr > marketValue,
    `reward ${offer.reward_cr}cr pays above market value ${marketValue}cr`);

  // No duplicate on a second dock in the same epoch.
  h.bus.emit('dock:docked', { stationId: CERES });
  const again = h.missions.ensureBoard(CERES).slots.filter((o) => o && o.source === REFINERY_SUPPLY_SOURCE);
  assert.equal(again.length, 1, 'one standing supply order per refinery');

  // Accept and deliver: hold the goods, sell them at the refinery through the real
  // economy tradeCompleted seam (the exact fields economy.afterTrade emits).
  assert.equal(h.missions.acceptMission(offer.id), true, 'player can take the supply order');
  addCargo(h.state, REFINED, REFINERY_SUPPLY_QTY);
  const creditsBefore = h.state.player.credits;
  const removed = removeCargo(h.state, REFINED, REFINERY_SUPPLY_QTY);
  assert.equal(removed, REFINERY_SUPPLY_QTY);
  h.bus.emit('economy:tradeCompleted', {
    stationId: CERES, commodityId: REFINED, side: 'sell', qty: REFINERY_SUPPLY_QTY,
    unitAvg: basePrice, total: marketValue, priceImpactPct: 0, profit: 0,
    factionId: null, receiptId: 'test-receipt', tradeSequence: 1,
  });
  assert.equal(h.state.missions.active.some((m) => m.source === REFINERY_SUPPLY_SOURCE), false,
    'supply order completed on delivery');
  const paid = h.state.player.credits - creditsBefore;
  assert.equal(paid, offer.reward_cr, 'completion paid the posted reward');
  assert.ok(paid > marketValue, `paid ${paid}cr, above the ${marketValue}cr market value`);
  assert.equal(h.state.missions.refinerySupplyLedger[CERES], h.missions._epoch(),
    'completion stamped the epoch ledger');

  // Same epoch: the desk does not immediately repost the completed order.
  h.bus.emit('dock:docked', { stationId: CERES });
  assert.equal(
    h.missions.ensureBoard(CERES).slots.some((o) => o && o.source === REFINERY_SUPPLY_SOURCE), false,
    'no same-epoch repost after completion');

  // Next epoch: it posts again (standing order).
  h.state.simTime += 600;
  h.bus.emit('dock:docked', { stationId: CERES });
  assert.ok(h.missions.ensureBoard(CERES).slots.some((o) => o && o.source === REFINERY_SUPPLY_SOURCE),
    'the order stands again next epoch');
});

// ── fh2-u-ore-purity fix round: the desk-buy money loop is closed ────────────
// Real seam throughout: buys/sells land as the exact economy:tradeCompleted
// payloads economy.afterTrade emits, cargo moves through addCargo/removeCargo.

function acceptSupplyOrder(h) {
  h.bus.emit('dock:docked', { stationId: CERES });
  const offer = h.missions.ensureBoard(CERES).slots.find((o) => o && o.source === REFINERY_SUPPLY_SOURCE);
  assert.ok(offer, 'supply order posted');
  assert.equal(h.missions.acceptMission(offer.id), true, 'supply order accepted');
  return offer;
}

function deskBuy(h, stationId, qty) {
  addCargo(h.state, REFINED, qty);
  h.bus.emit('economy:tradeCompleted', {
    stationId, commodityId: REFINED, side: 'buy', qty,
    unitAvg: 109, total: 109 * qty, priceImpactPct: 0, profit: null,
    factionId: null, receiptId: 'test-buy', tradeSequence: 1,
  });
}

function deskSell(h, stationId, qty) {
  assert.equal(removeCargo(h.state, REFINED, qty), qty, 'goods left the hold');
  h.bus.emit('economy:tradeCompleted', {
    stationId, commodityId: REFINED, side: 'sell', qty,
    unitAvg: 73, total: 73 * qty, priceImpactPct: 0, profit: 0,
    factionId: null, receiptId: 'test-sell', tradeSequence: 2,
  });
}

function supplyMission(h) {
  return h.state.missions.active.find((m) => m.source === REFINERY_SUPPLY_SOURCE) || null;
}

test('fix round: buying 8 at the desk and selling them back does not progress the order and loses cash', () => {
  const h = bootMissions(47);
  const offer = acceptSupplyOrder(h);
  const start = h.state.player.credits;
  // Worst-spread desk price (~109u): the loop's buy leg, charged on the real seam.
  deskBuy(h, CERES, REFINERY_SUPPLY_QTY);
  h.bus.emit('economy:chargeCredits', { amount: 874, reason: 'test_desk_buy' });
  deskSell(h, CERES, REFINERY_SUPPLY_QTY);
  // The market pays ~73u for the metal itself; the supply reward is the loop's profit.
  h.bus.emit('economy:grantCredits', { amount: 582, reason: 'test_market_sell' });
  const m = supplyMission(h);
  assert.ok(m, 'supply order still active after the desk round-trip');
  assert.equal(m.objectiveProgress || 0, 0, 'desk-bought units count nothing toward the order');
  assert.equal(h.state.player.credits, start - 874 + 582,
    'net cash is a loss (-292cr), and no 1165cr reward was paid');
  assert.ok(h.state.player.credits < start, 'the round-trip cannot farm');
  assert.ok(offer.reward_cr > 0, 'the posted reward the loop chased exists and was not paid');
});

test('fix round: units bought before accepting (at any station) still count nothing', () => {
  const h = bootMissions(47);
  deskBuy(h, HELIOS, REFINERY_SUPPLY_QTY); // bought at a different desk, before any order
  acceptSupplyOrder(h);
  deskSell(h, CERES, REFINERY_SUPPLY_QTY);
  const m = supplyMission(h);
  assert.ok(m, 'supply order still active');
  assert.equal(m.objectiveProgress || 0, 0,
    'pre-accept desk buys at any station do not progress the refinery order');
});

test('fix round: desk-bought units sell first-in; the mined units behind them then complete and pay 1.6x', () => {
  const h = bootMissions(47);
  const offer = acceptSupplyOrder(h);
  deskBuy(h, CERES, REFINERY_SUPPLY_QTY);
  addCargo(h.state, REFINED, REFINERY_SUPPLY_QTY); // the player's own refined output, no desk tally
  deskSell(h, CERES, REFINERY_SUPPLY_QTY);
  let m = supplyMission(h);
  assert.ok(m, 'first sale (the desk units) leaves the order open');
  assert.equal(m.objectiveProgress || 0, 0, 'first-in desk units consumed the first sale');
  const before = h.state.player.credits;
  deskSell(h, CERES, REFINERY_SUPPLY_QTY);
  assert.equal(supplyMission(h), null, 'second sale (the refined units) completes the order');
  assert.equal(h.state.player.credits - before, offer.reward_cr,
    'completion pays the posted 1.6x reward');
});

test('fix round: refined goods hauled from a real claim refinery complete the order and pay', () => {
  const h = bootSim(47);
  h.state.missions = createGameState(47).missions;
  const missions = Object.create(missionsProto);
  missions.init({ state: h.state, bus: h.bus, helpers: h.helpers, registry: h.registry });
  const body = commissionRefinery(h, 'poi_legit');
  const rock = makeAsteroid(h.state, 31, 'ast_metallic', IRON);
  h.mining._releaseOre(rock, { oreTable: { [IRON]: 1 } }, 40, h.playerEnt);
  assert.equal(h.claims.deliverToClaim(body.id, IRON, 40), 40);
  runClaims(h, 400);
  assert.ok((body.spec.store.output[REFINED] || 0) >= REFINERY_SUPPLY_QTY, 'refinery produced the goods');
  assert.ok(h.claims.collectFromClaim(body.id) >= REFINERY_SUPPLY_QTY, 'refined output hauled to the hold');
  h.bus.emit('dock:docked', { stationId: CERES });
  const offer = missions.ensureBoard(CERES).slots.find((o) => o && o.source === REFINERY_SUPPLY_SOURCE);
  assert.ok(offer, 'supply order posted for the legit haul');
  assert.equal(missions.acceptMission(offer.id), true);
  const before = h.state.player.credits;
  assert.equal(removeCargo(h.state, REFINED, REFINERY_SUPPLY_QTY), REFINERY_SUPPLY_QTY);
  h.bus.emit('economy:tradeCompleted', {
    stationId: CERES, commodityId: REFINED, side: 'sell', qty: REFINERY_SUPPLY_QTY,
    unitAvg: COMMODITY_BY_ID.get(REFINED).basePrice, total: 0, priceImpactPct: 0, profit: 0,
    factionId: null, receiptId: 'test-legit', tradeSequence: 1,
  });
  assert.equal(h.state.missions.active.some((m) => m.source === REFINERY_SUPPLY_SOURCE), false,
    'claim-refined goods complete the supply order');
  assert.equal(h.state.player.credits - before, offer.reward_cr, 'pays the posted 1.6x reward');
});

// ── fh2-u-ore-purity fix round: convoy dispatch/return keeps the ledger honest ──

test('fix round: convoy dispatch draws purity down and a no-buyer return re-seeds it (average unchanged)', () => {
  const h = bootSim(5150);
  assert.equal(h.claims.claim({ id: 'poi_relay', name: 'Relay yard', size: 'M', pos: { x: 40, z: 10 } }), true);
  const body = h.state.claims.bodies.at(-1);
  const def = BODY_SPECIALIZATION_BY_ID.get('spec_relay');
  assert.equal(h.claims.buildModule(body.id, def.requiresModule), true);
  assert.equal(h.claims.specialize(body.id, 'spec_relay'), true);
  // Fixture freight with a known ledger: 80u at 0.80 average purity.
  body.spec.store.input[REFINED] = 80;
  body.spec.inputPurity = { [REFINED]: 80 * 0.8 };
  body.spec.nextDispatchAt = 0;
  const avgPurity = () => {
    const qty = body.spec.store.input[REFINED] || 0;
    const banked = body.spec.inputPurity && body.spec.inputPurity[REFINED];
    return qty > 0 && banked != null ? banked / qty : null;
  };
  assert.ok(Math.abs(avgPurity() - 0.8) < 1e-9, 'seeded average purity 0.80');
  // Real dispatch tick: a 60u convoy leaves (convoyLoadU), 20u remain.
  runClaims(h, 2);
  assert.ok(body.spec.convoy, 'convoy dispatched on the real tick');
  assert.equal(body.spec.convoy.qty, def.convoyLoadU, 'convoy carries the published load');
  assert.ok(Math.abs((body.spec.convoy.inputPurity ?? -1) - 0.8) < 1e-9, 'leg carries the lot purity');
  assert.equal(body.spec.store.input[REFINED], 20, 'store drawn down by the dispatch');
  assert.ok(Math.abs(avgPurity() - 0.8) < 1e-9, 'remaining stock keeps the same average');
  // No market in this harness: the leg comes home whole (transit 90s) and re-seeds.
  runClaims(h, 120);
  assert.equal(body.spec.convoy, null, 'leg settled and returned');
  assert.equal(body.spec.store.input[REFINED], 80, 'returned freight is back in store');
  assert.ok(Math.abs(avgPurity() - 0.8) < 1e-9,
    `dispatch-then-return leaves average purity unchanged (got ${avgPurity()})`);
});

// ── fh2-u-ore-purity fix round: purity is readable in the hold and at the refinery ──

test('fix round: the bag model tags pure and mixed lots, and the claim screen shows the yield line', () => {
  const h = bootSim(606);
  addCargo(h.state, IRON, 10, { lotId: 'tag-pure', purity: 1 });
  addCargo(h.state, COPPER, 10, { lotId: 'tag-mixed', purity: 0.62 });
  addCargo(h.state, SILICATE, 5); // no lot stamp: no tag
  assert.equal(lotPurityTag(h.state, IRON).tag, 'Pure 100%');
  assert.equal(lotPurityTag(h.state, COPPER).tag, 'Mixed 62%');
  assert.equal(lotPurityTag(h.state, SILICATE), null, 'unstamped goods carry no purity tag');
  const model = bagModel(h.state, 'cargo');
  const ironSlot = model.slots.find((s) => s && s.commodityId === IRON);
  const copperSlot = model.slots.find((s) => s && s.commodityId === COPPER);
  assert.equal(ironSlot.purityTag, 'Pure 100%', 'slot wears the pure tag');
  assert.equal(copperSlot.purityTag, 'Mixed 62%', 'slot wears the mixed tag');
  assert.ok(Math.abs(copperSlot.purityYieldMult - (0.75 + 0.5 * 0.62)) < 1e-9, 'slot carries its yield multiplier');

  assert.equal(
    refineryYieldLabel({ store: { input: { [IRON]: 40 } }, inputPurity: { [IRON]: 40 } }),
    '×1.25 · pure ore · 100% pure', 'claim screen: pure store reads ×1.25');
  assert.match(
    refineryYieldLabel({ store: { input: { [IRON]: 40 } } }),
    /^×1\.00 · neutral ore · 50% pure$/, 'unledgered store reads neutral ×1.00');
  assert.equal(refineryYieldLabel({ store: { input: {} } }), '×1.00 · no ore stored',
    'empty refinery still shows a yield line');
});

test('a non-refinery station posts no supply order, and an old save loads the defaults', () => {
  const h = bootMissions(47);
  h.bus.emit('dock:docked', { stationId: HELIOS });
  assert.equal(
    h.missions.ensureBoard(HELIOS).slots.some((o) => o && o.source === REFINERY_SUPPLY_SOURCE), false,
    'trade hub board carries no refinery supply order');

  // Old save: no ledger field — defaults to "none completed", posting still works.
  delete h.state.missions.refinerySupplyLedger;
  h.bus.emit('save:loaded', {});
  h.bus.emit('dock:docked', { stationId: CERES });
  assert.ok(h.missions.ensureBoard(CERES).slots.some((o) => o && o.source === REFINERY_SUPPLY_SOURCE),
    'ledger-less old save still gets the refinery supply order on dock');
});
