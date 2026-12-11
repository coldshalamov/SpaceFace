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
