// Package 4 - Adventure progression, economy & discovery.
import test from 'node:test';
import assert from 'node:assert/strict';

import { PILOT_NODES } from '../src/data/pilotTree.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  traderDentScale, traderFeeScale, traderSaleXpMult,
  prospectorRoverSpeedScale, prospectorDrillCoolingMult, prospectorDeepYieldMult, prospectorYieldMult,
  builderAdjacencyMult, builderBonusDroneSlots, builderUpkeepScale, builderStorageMult, builderRaidWearScale,
} from '../src/data/pilotWork.js';
import { SHIPS } from '../src/data/ships.js';
import {
  PRO_FIVE_SIGNPOSTS, expeditionSignpostsForSector, expeditionBarRumorsForSector,
} from '../src/data/expeditionSignposts.js';

function pilotState(nodes) {
  return {
    playerId: 'pilot', entities: new Map(),
    run: null,
    player: { pilot: { nodes, points: {} } },
  };
}

const NEW_NODES = {
  trader: ['trader_soft_hands', 'trader_broker_margin', 'trader_golden_route'],
  prospector: ['prospector_quick_rover', 'prospector_deep_assay', 'prospector_motherlode'],
  builder: ['builder_tight_seams', 'builder_drone_wing', 'builder_foreman'],
};

test('all nine new work nodes exist in the tree, live, with fantasy text', () => {
  for (const [branch, ids] of Object.entries(NEW_NODES)) {
    const branchNodes = PILOT_NODES.filter((n) => n.branch === branch);
    assert.equal(branchNodes.length, 8, `${branch} branch now holds 8 nodes`);
    for (const id of ids) {
      const node = PILOT_NODES.find((n) => n.id === id);
      assert.ok(node, `${id} exists`);
      assert.ok(PILOT_LIVE_NODE_IDS.has(id), `${id} is live`);
      assert.ok(node.text.length > 10);
    }
  }
});

test('every work helper reads identity without the node and its bent value with it', () => {
  const cases = [
    [traderDentScale, 'trader_soft_hands', 0.5],
    [traderFeeScale, 'trader_broker_margin', 0.67],
    [traderSaleXpMult, 'trader_golden_route', 1.5],
    [prospectorRoverSpeedScale, 'prospector_quick_rover', 0.75],
    [prospectorDrillCoolingMult, 'prospector_quick_rover', 1.35],
    [prospectorDeepYieldMult, 'prospector_deep_assay', 1.25],
    [prospectorYieldMult, 'prospector_motherlode', 1.33],
    [builderAdjacencyMult, 'builder_tight_seams', 1.25],
    [builderBonusDroneSlots, 'builder_drone_wing', 1],
    [builderUpkeepScale, 'builder_drone_wing', 0.8],
    [builderStorageMult, 'builder_foreman', 1.5],
    [builderRaidWearScale, 'builder_foreman', 0.5],
  ];
  for (const [fn, node, bent] of cases) {
    assert.equal(fn(pilotState([])), node === 'builder_drone_wing' && fn === builderBonusDroneSlots ? 0 : 1, `${fn.name} identity`);
    assert.equal(fn(pilotState([node])), bent, `${fn.name} bent`);
  }
});

test('consumers read the helpers: dent, fee, sale xp, mining, drill, drones, upkeep, storage', async () => {
  const fs = await import('node:fs');
  const econ = fs.readFileSync('src/systems/economy.js', 'utf8');
  assert.match(econ, /appendDent\(entry, commodityId, state\.simTime \|\| 0, -realQty \* traderDentScale/, 'buy dent scaled');
  assert.match(econ, /appendDent\(entry, commodityId, state\.simTime \|\| 0, realQty \* traderDentScale/, 'sell dent scaled');
  assert.match(econ, /spread \/ 2\) \* feeScale/, 'house margin scaled');
  const xp = fs.readFileSync('src/world/adventureXp.js', 'utf8');
  assert.match(xp, /traderSaleXpMult\(state\)/, 'sale xp scaled');
  const mining = fs.readFileSync('src/systems/mining.js', 'utf8');
  assert.match(mining, /delivered \* \(piloted \? prospectorYieldMult/, 'rock yield scaled');
  assert.match(mining, /claimedBonusU \* \(piloted \? prospectorDeepYieldMult/, 'deep seam scaled');
  const drill = fs.readFileSync('src/systems/drill.js', 'utf8');
  assert.match(drill, /prospectorDrillCoolingMult\(state\)/, 'cooling scaled');
  assert.match(drill, /prospectorRoverSpeedScale\(this\.state\)/, 'rover speed scaled');
  const sites = fs.readFileSync('src/systems/asteroidSites.js', 'utf8');
  assert.match(sites, /builderBonusDroneSlots\(this\.state\)/, 'drone slots wired');
  assert.match(sites, /builderStorageMult\(this\.state\)/, 'storage wired');
  assert.match(sites, /builderAdjacencyMult\(this\.state\)/, 'adjacency wired');
  const automation = fs.readFileSync('src/systems/automation.js', 'utf8');
  assert.match(automation, /builderUpkeepScale\(this\.state\)/, 'upkeep wired');
  const empire = fs.readFileSync('src/systems/beltEmpireSystem.js', 'utf8');
  assert.match(empire, /builderRaidWearScale\(sitesSys\?\.state\)/, 'raid wear wired');
  const { buildOfflineReceipt } = await import('../src/systems/automation.js');
  assert.equal(buildOfflineReceipt({ upkeep: 100 }).upkeep, 100, 'buildOfflineReceipt runs cleanly without a bare state reference');
});

test('tier 2-5 ship prices are the rebalanced rows and stay monotonic', () => {
  const price = (id) => (SHIPS.find((s) => s.id === id) || {}).price;
  assert.equal(price('ship_kestrel'), 0);
  assert.equal(price('ship_drifter'), 68000);
  assert.equal(price('ship_hornet'), 78000);
  assert.equal(price('ship_hawser'), 85000);
  assert.equal(price('ship_ironback'), 92000);
  assert.equal(price('ship_ranger'), 195000);
  assert.equal(price('ship_bastion'), 220000);
  assert.equal(price('ship_atlas'), 260000);
  assert.equal(price('ship_warden'), 340000);
  assert.equal(price('ship_colossus'), 420000);
  assert.equal(price('ship_saucer'), 1500000);
  assert.equal(price('ship_leviathan'), 720000);
  const ladder = ['ship_pelican', 'ship_wasp', 'ship_mule', 'ship_drifter', 'ship_hornet', 'ship_ranger', 'ship_bastion', 'ship_atlas', 'ship_warden', 'ship_colossus'];
  for (let i = 1; i < ladder.length; i += 1) {
    assert.ok(price(ladder[i]) > price(ladder[i - 1]), `${ladder[i]} costs more than ${ladder[i - 1]}`);
  }
});

test('the five expeditions spread across distinct sectors with early triggers', async () => {
  const fs = await import('node:fs');
  const files = {
    towjaw: fs.readFileSync('src/data/encounters/8101-pro-five-towjaw.js', 'utf8'),
    blackbox: fs.readFileSync('src/data/encounters/8102-pro-five-derelict-expedition.js', 'utf8'),
    convoy: fs.readFileSync('src/data/encounters/8103-pro-five-convoy-raid.js', 'utf8'),
    storm: fs.readFileSync('src/data/encounters/8104-pro-five-storm-chase.js', 'utf8'),
    catalysts: fs.readFileSync('src/data/encounters/8105-pro-five-kinetic-catalysts.js', 'utf8'),
  };
  assert.match(files.towjaw, /sector_vesta_forge/, 'Towjaw keeps Vesta');
  assert.match(files.blackbox, /sector_io_reach/, 'BLACKBOX moved to Io');
  assert.match(files.blackbox, /earlyDelayS: \[20, 50\]/);
  assert.match(files.catalysts, /sector_ceres_belt/, 'Catalysts moved to Ceres');
  assert.match(files.catalysts, /earlyDelayS: \[20, 50\]/);
  assert.match(files.storm, /sector_pallas_drift/, 'GLASSWAKE moved to Pallas');
  assert.match(files.storm, /zoneTypes: \['mining_belt', 'ambush_lane'\]/);
  assert.match(files.storm, /earlyDelayS: \[20, 50\]/);
  // No two derelict-field expeditions stack in Vesta any more.
  const vestaDerelicts = [files.blackbox, files.catalysts, files.storm].filter((f) => /sector_vesta_forge/.test(f));
  assert.equal(vestaDerelicts.length, 0, 'no expedition still gated on Vesta besides Towjaw');
});

test('signposts cover all five expeditions and bar rumors reach their sectors', () => {
  assert.equal(PRO_FIVE_SIGNPOSTS.length, 5);
  for (const row of PRO_FIVE_SIGNPOSTS) {
    assert.ok(row.barRumor.length > 20 && row.chartNote.length > 5 && row.sectorName.length > 2);
  }
  assert.equal(expeditionSignpostsForSector('sector_ceres_belt').length, 2, 'Ceres hosts convoy + catalysts');
  const rumors = expeditionBarRumorsForSector('sector_ceres_belt', []);
  assert.equal(rumors.length, 2, 'the Ceres bar hears both its expeditions');
  assert.ok(expeditionBarRumorsForSector('sector_io_reach', []).length >= 1);
  assert.ok(expeditionBarRumorsForSector('sector_pallas_drift', []).length >= 1);
  // Neighboring sectors hear the talk one jump out.
  assert.ok(expeditionBarRumorsForSector('sector_nowhere', ['sector_ceres_belt']).length >= 2);
});
