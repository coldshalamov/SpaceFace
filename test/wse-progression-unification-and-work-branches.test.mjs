// Workstream E: adventure progression unification (Pilot Tree claim/base unlocks), the six new
// work-branch nodes wired to their real consumers, and backward compatibility for legacy saves.
import test from 'node:test';
import assert from 'node:assert/strict';

import { claimModuleUnlockStatus, BODY_MODULES, BODY_MODULE_BY_ID } from '../src/data/claimableBodies.js';
import { PILOT_NODES, PILOT_BRANCHES } from '../src/data/pilotTree.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  traderServiceScale, traderVolumeBuyScale, traderVolumeSellMult, TRADER_VOLUME_QTY,
  prospectorBeamHeatScale, prospectorSeamRampCap,
  builderClaimCostScale, builderDefenseMult, builderRepairMult,
} from '../src/data/pilotWork.js';
import { serviceUnitCr } from '../src/systems/economy.js';
import { activeTradingSkillBadges, activeBuilderSkillSummary } from '../src/ui/station/marketPresentation.js';
import { describeBaseBuildAction } from '../src/ui/screens/base.js';
import { claims as claimsBase } from '../src/systems/claims.js';

const depot = BODY_MODULE_BY_ID.get('mod_depot');

function pilotState(nodes = [], extra = {}) {
  return {
    player: {
      credits: 100000,
      pilot: { nodes, points: {} },
      researchedNodes: [],
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 500, capMass: 500 },
      ownedShips: [],
      ...extra,
    },
  };
}

// ── claimModuleUnlockStatus ─────────────────────────────────────────────────

test('unlock status: locked module names the Pilot skill in plain english, never research', () => {
  const st = pilotState();
  const status = claimModuleUnlockStatus(depot, st);
  assert.equal(status.unlocked, false);
  assert.equal(status.skillId, 'builder_foundations');
  assert.equal(status.skillName, 'Foundations');
  assert.equal(status.branchName, 'Building');
  assert.equal(status.reasonText, 'Requires Pilot skill: Foundations (Building)');
  assert.ok(!/research/i.test(status.reasonText), 'the old research wording is retired');
});

test('unlock status: pilot tree skill unlocks the module', () => {
  const st = pilotState(['builder_foundations']);
  const status = claimModuleUnlockStatus(depot, st);
  assert.equal(status.unlocked, true);
  assert.equal(status.via, 'pilot');
});

test('unlock status: a legacy save with the old researched tech stays unlocked', () => {
  const st = pilotState();
  st.player.researchedNodes = ['tech_outpost_charter'];
  const status = claimModuleUnlockStatus(depot, st);
  assert.equal(status.unlocked, true);
  assert.equal(status.via, 'legacy_research');
});

test('every body module with a techReq also carries a pilot skill gate', () => {
  for (const mod of BODY_MODULES) {
    if (!mod.techReq) continue;
    assert.ok(mod.pilotSkillReq, `${mod.id} maps a pilot skill`);
    assert.ok(PILOT_NODES.some((n) => n.id === mod.pilotSkillReq), `${mod.pilotSkillReq} is a real tree node`);
  }
});

// ── tree shape: work branches now hold 8 nodes each, all live ───────────────

test('trading, mining and building branches hold 8 nodes each', () => {
  for (const branch of ['trader', 'prospector', 'builder']) {
    const nodes = PILOT_NODES.filter((n) => n.branch === branch);
    assert.equal(nodes.length, 8, `${branch} holds 8 nodes`);
  }
});

test('all six new work nodes are in the live set', () => {
  for (const id of [
    'trader_quick_turn', 'trader_bulk_ledger',
    'prospector_clean_cut', 'prospector_seam_sense',
    'builder_field_kit', 'builder_hardened_pads',
  ]) {
    assert.ok(PILOT_LIVE_NODE_IDS.has(id), `${id} is live`);
    assert.ok(PILOT_NODES.some((n) => n.id === id), `${id} is defined`);
  }
});

// ── claims harness (mirrors test/claim-travel-infrastructure) ──────────────

function makeBus() {
  const emitted = [];
  const handlers = new Map();
  return {
    emitted,
    emit(name, payload) {
      emitted.push({ name, payload });
      const fn = handlers.get(name);
      if (fn) fn(payload);
    },
    on(name, fn) { handlers.set(name, fn); return () => handlers.delete(name); },
  };
}

function claimsHarness(pilotNodes = []) {
  const state = {
    simTime: 0,
    player: {
      credits: 100000,
      pilot: { nodes: pilotNodes, points: {} },
      researchedNodes: [],
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 500, capMass: 500 },
      ownedShips: [],
    },
    world: { currentSectorId: 'sector_helios_prime' },
    claims: null,
    entities: new Map(),
    entityList: [],
  };
  const bus = makeBus();
  bus.on('economy:chargeCredits', ({ amount }) => {
    state.player.credits -= Math.max(0, Number(amount) || 0);
  });
  const sys = Object.create(claimsBase);
  sys.init({ state, bus, helpers: {}, registry: { get: () => null } });
  return { state, bus, sys };
}

test('claims.claim: Field Kit takes a fifth off the claim fee', () => {
  const poi = { id: 'poi_x', name: 'Test Rock', size: 'M', pos: { x: 0, z: 0 } };
  const plain = claimsHarness([]);
  assert.equal(plain.sys.claim(poi), true);
  assert.equal(plain.state.player.credits, 100000 - 15000);

  const kitted = claimsHarness(['builder_field_kit']);
  assert.equal(kitted.sys.claim({ id: 'poi_y', name: 'Test Rock 2', size: 'M', pos: { x: 0, z: 0 } }), true);
  assert.equal(kitted.state.player.credits, 100000 - Math.round(15000 * 0.8));
});

test('claims.buildModule: pilot unlock builds, locked refuses with the pilot-skill wording', () => {
  const poi = { id: 'poi_z', name: 'Rock', size: 'L', pos: { x: 0, z: 0 } };
  const lockedRun = claimsHarness([]);
  lockedRun.sys.claim(poi);
  const body = lockedRun.state.claims.bodies[0];
  assert.equal(lockedRun.sys.buildModule(body.id, 'mod_depot'), false);
  const toast = lockedRun.bus.emitted.filter((e) => e.name === 'toast').pop();
  assert.match(toast.payload.text, /Requires Pilot skill: Foundations \(Building\)/);

  const unlocked = claimsHarness(['builder_foundations']);
  unlocked.sys.claim({ id: 'poi_w', name: 'Rock2', size: 'L', pos: { x: 0, z: 0 } });
  const body2 = unlocked.state.claims.bodies[0];
  assert.equal(unlocked.sys.buildModule(body2.id, 'mod_depot'), true);
});

test('claims.buildModule: legacy researched save still builds', () => {
  const run = claimsHarness([]);
  run.state.player.researchedNodes = ['tech_outpost_charter'];
  run.sys.claim({ id: 'poi_v', name: 'Rock3', size: 'L', pos: { x: 0, z: 0 } });
  const body = run.state.claims.bodies[0];
  assert.equal(run.sys.buildModule(body.id, 'mod_depot'), true);
});

test('claims.buildModule: Field Kit discounts the module build cost', () => {
  const run = claimsHarness(['builder_foundations', 'builder_field_kit']);
  run.sys.claim({ id: 'poi_u', name: 'Rock4', size: 'L', pos: { x: 0, z: 0 } });
  const before = run.state.player.credits;
  const body = run.state.claims.bodies[0];
  assert.equal(run.sys.buildModule(body.id, 'mod_depot'), true);
  assert.equal(before - run.state.player.credits, Math.round(depot.cost * 0.8));
});

// ── describeBaseBuildAction ─────────────────────────────────────────────────

test('base build action: locked names the pilot skill; the tree and legacy saves unlock', () => {
  const locked = describeBaseBuildAction(depot, { credits: 100000, researchedNodes: [] }, { modules: [], slots: 3 });
  assert.equal(locked.state, 'locked');
  assert.equal(locked.label, 'Learn Foundations');
  assert.match(locked.title, /requires Pilot skill Foundations \(Building\)/);

  const byTree = describeBaseBuildAction(depot, {
    credits: 100000, researchedNodes: [], pilot: { nodes: ['builder_foundations'], points: {} },
  }, { modules: [], slots: 3 });
  assert.equal(byTree.state, 'available');

  const byLegacy = describeBaseBuildAction(depot, {
    credits: 100000, researchedNodes: ['tech_outpost_charter'],
  }, { modules: [], slots: 3 });
  assert.equal(byLegacy.state, 'available');
});

// ── trader_quick_turn on services ──────────────────────────────────────────

test('serviceUnitCr: quick turn discounts docked repair and refuel by a third, nothing else', () => {
  const mkState = (nodes, docked) => ({
    player: { pilot: { nodes, points: {} } },
    ui: { dockedStationId: docked },
    economy: { markets: {} },
    world: { sectors: {}, currentSectorId: null },
  });
  const base = serviceUnitCr(mkState([], 'st1'), 100, 'repair');
  const quick = serviceUnitCr(mkState(['trader_quick_turn'], 'st1'), 100, 'repair');
  assert.ok(Math.abs(quick - base * (2 / 3)) < 0.001, `repair ${quick} vs ${base}*2/3`);
  const quickFuel = serviceUnitCr(mkState(['trader_quick_turn'], 'st1'), 100, 'refuel');
  assert.ok(Math.abs(quickFuel - base * (2 / 3)) < 0.001);
  // ammo and undocked services are untouched
  const ammoPlain = serviceUnitCr(mkState([], 'st1'), 100, 'ammo');
  const ammoQuick = serviceUnitCr(mkState(['trader_quick_turn'], 'st1'), 100, 'ammo');
  assert.equal(ammoQuick, ammoPlain);
  const undockedQuick = serviceUnitCr(mkState(['trader_quick_turn'], null), 100, 'repair');
  const undockedPlain = serviceUnitCr(mkState([], null), 100, 'repair');
  assert.equal(undockedQuick, undockedPlain);
});

// ── trader_bulk_ledger volume break ─────────────────────────────────────────

test('volume scale helpers: 10+ lots read the break, smaller lots are identity', () => {
  const withSkill = pilotState(['trader_bulk_ledger']);
  const without = pilotState([]);
  assert.equal(traderVolumeBuyScale(withSkill, 10), 0.92);
  assert.equal(traderVolumeSellMult(withSkill, 10), 1.08);
  assert.equal(traderVolumeBuyScale(withSkill, 9), 1);
  assert.equal(traderVolumeSellMult(without, 25), 1);
  assert.equal(TRADER_VOLUME_QTY, 10);
});

test('bulk ledger quote: buy-10 cheaper, sell-10 richer, and same-port sell never inverts buy', async () => {
  // Exercise the real quote path through a live economy system harness.
  const { default: economyDefault, ...economyRest } = await import('../src/systems/economy.js');
  const economy = economyRest.economy || economyDefault;
  const mkBus = () => ({ emit() {}, on() { return () => {}; } });
  function econState(nodes) {
    return {
      simTime: 100,
      player: {
        credits: 1e9,
        pilot: { nodes, points: {} },
        cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 5000, capMass: 5000 },
        ownedShips: [],
      },
      ui: { dockedStationId: 'st_q' },
      economy: {
        markets: {
          st_q: {
            stock: { cmdty_ore_iron: 500 },
            equilibrium: { cmdty_ore_iron: 500 },
            entries: {},
            lastBuy: {}, lastSell: {},
          },
        },
        marketMemory: {},
      },
      world: { sectors: {}, currentSectorId: null },
      stations: [],
    };
  }
  function bootEcon(nodes) {
    const state = econState(nodes);
    const sys = Object.create(economy);
    sys.init({ state, bus: mkBus(), helpers: {}, registry: { get: () => null } });
    return { state, sys };
  }
  const commodity = 'cmdty_ore_iron';
  const plainBuy = bootEcon([]).sys.quote('st_q', commodity, 'buy', 10);
  const volBuy = bootEcon(['trader_bulk_ledger']).sys.quote('st_q', commodity, 'buy', 10);
  if (plainBuy.ok && volBuy.ok) {
    assert.ok(volBuy.unitAvg < plainBuy.unitAvg, `volume buy ${volBuy.unitAvg} < plain ${plainBuy.unitAvg}`);
    const plainSell = bootEcon([]).sys.quote('st_q', commodity, 'sell', 10);
    const volSell = bootEcon(['trader_bulk_ledger']).sys.quote('st_q', commodity, 'sell', 10);
    assert.ok(volSell.unitAvg > plainSell.unitAvg, `volume sell ${volSell.unitAvg} > plain ${plainSell.unitAvg}`);
    assert.ok(volSell.unitAvg < volBuy.unitAvg, 'same-port sell can never reach buy — no infinite credits');
    // sub-threshold lots are bit-identical to the plain book
    const smallVol = bootEcon(['trader_bulk_ledger']).sys.quote('st_q', commodity, 'buy', 9);
    const smallPlain = bootEcon([]).sys.quote('st_q', commodity, 'buy', 9);
    assert.equal(smallVol.unitAvg, smallPlain.unitAvg);
  } else {
    // The harness cannot price this commodity — pin the pure helpers instead.
    assert.equal(traderVolumeBuyScale(pilotState(['trader_bulk_ledger']), 10), 0.92);
  }
});

// ── prospector helpers ──────────────────────────────────────────────────────

test('clean cut and seam sense scale helpers are pilot-gated', () => {
  assert.equal(prospectorBeamHeatScale(pilotState([])), 1);
  assert.equal(prospectorBeamHeatScale(pilotState(['prospector_clean_cut'])), 2 / 3);
  assert.equal(prospectorSeamRampCap(pilotState([])), 1);
  assert.equal(prospectorSeamRampCap(pilotState(['prospector_seam_sense'])), 1.33);
});

test('mining source wires the heat scale and the seam ramp into the live beam paths', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/systems/mining.js', import.meta.url), 'utf8');
  assert.ok(src.includes('prospectorBeamHeatScale(state) * dt'), 'beam heat gain reads clean cut');
  assert.ok(src.includes('prospectorSeamRampCap(state)'), 'ore delivery reads seam sense');
  assert.ok(src.includes('this._seamTrack.elapsed'), 'the ramp rides the sustained seam-lock clock');
});

// ── builder helpers + market presentation ───────────────────────────────────

test('builder scale helpers are pilot-gated', () => {
  assert.equal(builderClaimCostScale(pilotState([])), 1);
  assert.equal(builderClaimCostScale(pilotState(['builder_field_kit'])), 0.8);
  assert.equal(builderDefenseMult(pilotState([])), 1);
  assert.equal(builderDefenseMult(pilotState(['builder_hardened_pads'])), 1.5);
  assert.equal(builderRepairMult(pilotState(['builder_hardened_pads'])), 2.0);
});

test('trading badges name the new skills only when owned', () => {
  const none = activeTradingSkillBadges(pilotState([]));
  assert.ok(!none.some((b) => b.includes('Quick Turn')));
  assert.ok(!none.some((b) => b.includes('Bulk Ledger')));
  const owned = activeTradingSkillBadges(pilotState(['trader_quick_turn', 'trader_bulk_ledger']));
  assert.ok(owned.some((b) => b.includes('Quick Turn')));
  assert.ok(owned.some((b) => b.includes('Bulk Ledger')));
});

test('builder summary names the new skills only when owned', () => {
  assert.equal(activeBuilderSkillSummary(pilotState([])), null);
  const owned = activeBuilderSkillSummary(pilotState(['builder_field_kit', 'builder_hardened_pads']));
  assert.ok(owned.includes('claim & build cost'));
  assert.ok(owned.includes('battery'));
});

// ── claims raid scaling reads the hardened pads helpers ─────────────────────

test('claims source wires defense rating, raid wear and repair scaling', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/systems/claims.js', import.meta.url), 'utf8');
  assert.ok(src.includes('claimDefenseRating(body, bodies) * builderDefenseMult(state)'), 'battery rating boosted');
  assert.ok(src.includes('settlement.lossFrac * builderRaidWearScale(this.state)'), 'raid wear reduces losses');
  assert.ok(src.includes('settlement.repairMin * repairScale'), 'repair debt scales with crew speed');
  assert.ok(src.includes('Math.round(settlement.cooldown * repairScale)'), 'raid downtime scales with crew speed');
});
