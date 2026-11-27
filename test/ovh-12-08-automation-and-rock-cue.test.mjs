// OVH-12 (global passive-income token bucket retired, 05_ADVENTURE.md §5) and
// OVH-08 (Kick-gun rock cue line, 03_COMBAT.md §3.2).
import test from 'node:test';
import assert from 'node:assert/strict';

import { automation, creditPassiveFromBudget, settleOfflinePassive } from '../src/systems/automation.js';
import { economy } from '../src/systems/economy.js';
import {
  ROCK_CUE_HORIZON_S,
  computeRockCueLine,
  playerKickWeapon,
} from '../src/combat/rockCueLine.js';
import { WEAPONS } from '../src/data/weapons.js';

// ---------------------------------------------------------------- OVH-12 ---

function makeBus() {
  const handlers = new Map();
  return {
    on(event, handler) {
      const list = handlers.get(event) || [];
      list.push(handler);
      handlers.set(event, list);
    },
    emit(event, payload) {
      for (const handler of [...(handlers.get(event) || [])]) handler(payload);
    },
  };
}

function bootAutomation(seed = 17707) {
  const state = {
    simTime: 40,
    meta: { seed },
    playerId: 1,
    mode: 'flight',
    player: {
      credits: 1000,
      droneTierCap: 1,
      stats: {},
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 },
      ownedShips: [],
      researchedNodes: ['tech_drone_control'],
    },
    world: { currentSectorId: 'sector_helios_prime', activeSector: null },
    entities: new Map(),
    entityList: [],
    automation: null,
  };
  const bus = makeBus();
  Object.assign(state, {
    story: { flags: {}, persistentCargo: [] }, missions: { active: [] },
    factions: { faction_scn: { rep: 0 } }, economy: {}, conflicts: {},
    sectorSim: { field: { nodes: {} } }, ui: {}, nav: {},
  });
  const econ = Object.create(economy);
  econ.init({ state, bus, helpers: {}, registry: { get: () => null } });
  econ.newGame();
  const inst = Object.create(automation);
  inst.init({ state, bus, helpers: {}, registry: { get: (id) => id === 'economy' ? econ : null } });
  inst.newGame();
  inst._orePrice = () => 12;
  inst._stationPrice = () => 12;
  return { state, inst, econ, bus };
}

test('OVH-12: creditPassive settles full gross far above the retired ~113 cr/min ceiling', () => {
  const { inst, state } = bootAutomation();
  // 05_ADVENTURE.md §5 / OVH-12: global passive token bucket retired; physical limits (cargo,
  // fuel/upkeep, market saturation, raids) own throughput. 600 cr in one tick dwarfs the old
  // tier-1 ceiling — under the bucket it would have been crushed to nearly nothing.
  const credited = inst.creditPassive(600, 'drone');
  assert.equal(credited, 600, 'full gross settles, no hidden token-bucket truncation');
  assert.equal(state.player.credits, 1600);
});

test('OVH-12: sustained over-ceiling income never throttles across ticks', () => {
  const { inst } = bootAutomation();
  let total = 0;
  for (let i = 0; i < 10; i++) total += inst.creditPassive(250, 'trader');
  assert.equal(total, 2500, 'every credit earned is a credit paid, tick after tick');
});

test('OVH-12: service outpost sale settles full storage value without passive_limit blocks', () => {
  const { inst, state } = bootAutomation();
  const a = state.automation;
  const outpost = {
    id: 'outpost-test', defId: 'outpost_habhub', kind: 'outpost',
    storage: 500, storageGoodId: null, status: 'producing', saleStationId: null,
    pos: { x: 0, z: 0 }, recipe: { passive: true },
  };
  outpost.def = { recipe: { passive: true } };
  a.outposts.push(outpost);
  const result = inst._sellOutpost(outpost, { efficiency: 1 });
  assert.equal(result.ok, true, `sale settles (got ${result.reason || 'ok'})`);
  assert.notEqual(outpost.saleBlock, 'passive_limit', 'the retired ceiling never blocks a sale');
  assert.equal(state.player.credits, 1000 + 500, 'full stored service value paid');
});

test('OVH-12: pure helpers survive as exported math (offline callers do not crash)', () => {
  const settlement = creditPassiveFromBudget(100, 40);
  assert.equal(settlement.credited, 40, 'explicit budget still constrains the pure helper');
  const offline = settleOfflinePassive({ grossCr: 200, offlineEff: 0.5, capBudget: 30 });
  assert.equal(offline.credited, 30);
  assert.equal(offline.offlineEff, 0.5, 'offlineEff scaling intact');
  const uncapped = settleOfflinePassive({ grossCr: 200, offlineEff: 0.5, capBudget: Number.MAX_SAFE_INTEGER });
  assert.equal(uncapped.credited, 100, 'offline efficiency still discounts, even with no ceiling');
});

test('OVH-12: creditPassive never emits a fractional or negative grant', () => {
  const { inst } = bootAutomation();
  assert.equal(inst.creditPassive(0, 'drone'), 0);
  assert.equal(inst.creditPassive(-50, 'drone'), 0);
});

// ---------------------------------------------------------------- OVH-08 ---

function cueState() {
  const state = {
    entityList: [],
    entities: new Map(),
    playerId: 1,
    player: { ownedShips: [], activeShipIndex: 0 },
  };
  return state;
}

function addEntity(state, spec) {
  const e = {
    alive: true, vel: { x: 0, z: 0 }, radius: 10, mass: 100,
    pos: { x: 0, z: 0 }, ...spec,
  };
  state.entityList.push(e);
  state.entities.set(e.id, e);
  return e;
}

test('OVH-08: no cue without a Kick weapon (starter Pulse Laser S)', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_pulse_laser_s'] },
  });
  addEntity(state, { id: 2, type: 'asteroid', pos: { x: 100, z: 0 } });
  assert.equal(playerKickWeapon(state, player), null, 'pulse laser is not a kick gun');
  assert.equal(computeRockCueLine(state, player, { x: 100, z: 0 }), null);
});

test('OVH-08: concussion cannon projects a 1.5 s segment away from the shooter', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_concussion_cannon_s'] },
  });
  const rock = addEntity(state, { id: 2, type: 'asteroid', pos: { x: 100, z: 0 }, mass: 100 });
  const cue = computeRockCueLine(state, player, { x: 102, z: 3 });
  assert.ok(cue, 'cue exists over the rock');
  assert.equal(cue.rockId, 2);
  assert.equal(cue.horizonS, ROCK_CUE_HORIZON_S);
  assert.equal(cue.weaponId, 'wpn_concussion_cannon_s');
  const weapon = WEAPONS.find((w) => w.id === 'wpn_concussion_cannon_s');
  const expectedDv = weapon.environmentImpulsePerHit / 100;
  assert.ok(Math.abs(cue.dvSpeed - expectedDv) < 1e-9, 'dv = impulse / mass');
  // Rock starts stationary: the whole segment is the kick, pointing away from the player (+x).
  assert.ok(cue.end.x > cue.start.x, 'rock is driven away from the shooter');
  assert.ok(Math.abs(cue.end.z - cue.start.z) < 1e-6, 'no lateral component');
  const len = Math.hypot(cue.end.x - cue.start.x, cue.end.z - cue.start.z);
  assert.ok(Math.abs(len - expectedDv * ROCK_CUE_HORIZON_S) < 1e-6, '1.5 s horizon length');
  assert.equal(rock.vel.x, 0, 'the cue never writes sim state');
});

test('OVH-08: kick displacement scales inversely with rock mass', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_concussion_cannon_s'] },
  });
  addEntity(state, { id: 2, type: 'rock', pos: { x: 100, z: 0 }, mass: 30 });
  addEntity(state, { id: 3, type: 'rock', pos: { x: 100, z: 60 }, mass: 120 });
  const light = computeRockCueLine(state, player, { x: 100, z: 0 });
  const heavy = computeRockCueLine(state, player, { x: 100, z: 60 });
  assert.ok(light && heavy);
  assert.ok(Math.abs(light.dvSpeed / heavy.dvSpeed - 4) < 1e-9, 'quarter mass, quadruple shove');
});

test('OVH-08: static anchors and empty space give no cue', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_concussion_cannon_s'] },
  });
  addEntity(state, {
    id: 2, type: 'asteroid', pos: { x: 100, z: 0 },
    physicsBody: { dynamic: false, mass: 500 },
  });
  assert.equal(computeRockCueLine(state, player, { x: 100, z: 0 }), null,
    'a fixed anchor cannot be kicked — no honest cue');
  assert.equal(computeRockCueLine(state, player, { x: 500, z: 500 }), null,
    'empty space shows nothing');
  assert.equal(computeRockCueLine(state, player, null), null);
  assert.equal(computeRockCueLine(state, null, { x: 100, z: 0 }), null);
});

test('OVH-08: dead player and non-rock types never cue', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 }, alive: false,
    data: { fittings: ['wpn_concussion_cannon_s'] },
  });
  addEntity(state, { id: 2, type: 'asteroid', pos: { x: 100, z: 0 } });
  assert.equal(computeRockCueLine(state, player, { x: 100, z: 0 }), null);
});

test('OVH-08: cue accounts for the rock\'s existing drift', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_concussion_cannon_s'] },
  });
  addEntity(state, { id: 2, type: 'asteroid', pos: { x: 100, z: 0 }, mass: 100, vel: { x: 0, z: 40 } });
  const cue = computeRockCueLine(state, player, { x: 100, z: 0 });
  assert.ok(cue, 'a moving rock still cues');
  assert.ok(cue.end.z > cue.start.z + 30, 'existing drift rides along in the projection');
  assert.ok(cue.end.x > cue.start.x, 'the kick adds its own component');
});

test('OVH-08: strongest kick weapon wins when several are fitted', () => {
  const state = cueState();
  const player = addEntity(state, {
    id: 1, type: 'ship', pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_pulse_laser_s', 'wpn_concussion_cannon_s'] },
  });
  const best = playerKickWeapon(state, player);
  assert.equal(best.id, 'wpn_concussion_cannon_s');
});
