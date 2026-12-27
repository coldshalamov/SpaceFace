// Hostile kills pay instantly. Older campaign and world pickups remain readable.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { missionOwnsReward } from '../src/combat/rewardEligibility.js';
import {
  classifyKillRewardVictim,
  creditChipItemsOf,
  CREDIT_CHIP_KIND,
  materialItemsOf,
} from '../src/data/killRewards.js';
import { cargo } from '../src/systems/cargo.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { lootShardItemsFor, lootShards } from '../src/systems/lootShards.js';
import { mining } from '../src/systems/mining.js';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';

function stubCanvas() {
  const context = {
    createImageData(width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    putImageData() {}, fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, fill() {}, stroke() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  return { width: 256, height: 256, getContext: () => context };
}

globalThis.document ||= { createElement: () => stubCanvas() };

function victim(partial = {}) {
  const data = { ...(partial.data || {}) };
  return {
    id: partial.id ?? 11,
    type: partial.type || 'ship',
    mass: partial.mass,
    data,
  };
}

function bootKill({
  seed = 0x47a,
  hostile = true,
  playerKill = true,
  missionTarget = false,
  shipClass = 'fighter',
  extraData = {},
  vel = { x: 80, z: 20 },
  cargoCap = 200,
  cargoItems = {},
} = {}) {
  const sim = createSimulation({
    seed,
    systems: [economy, lootShards, mining, cargo, combat],
  });
  const { state, bus, registry } = sim;
  state.mode = 'flight';

  const player = sim.spawn({
    type: 'ship', team: 0, factionId: 'faction_free', pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' },
  });
  state.playerId = player.id;
  registry.get('economy').newGame();
  state.player.credits = 0;
  state.player.cargo = {
    items: { ...cargoItems },
    usedVolume: 0,
    usedMass: 0,
    capVolume: cargoCap,
  };

  const target = sim.spawn({
    type: 'ship',
    team: hostile ? 1 : 2,
    factionId: 'faction_reach',
    pos: { x: 40, z: 0 },
    vel: { x: vel.x, z: vel.z },
    hull: 40,
    hullMax: 40,
    mass: extraData.mass,
    data: {
      shipClass,
      encounter: hostile,
      worldRecordId: extraData.worldRecordId || `ac01-${shipClass}`,
      ...extraData,
    },
  });
  if (extraData.mass != null) target.mass = extraData.mass;

  if (missionTarget) {
    target.data.missionId = 'ac01_reserved';
    target.data.missionPinned = true;
  }

  const grants = [], paid = [];
  bus.on('combat:rewardPaid', p => paid.push(p));
  const lootDrops = [];
  const cargoChanged = [];
  bus.on('economy:grantCredits', (payload) => grants.push(structuredClone(payload)));
  bus.on('loot:drop', (payload) => lootDrops.push(structuredClone(payload)));
  bus.on('cargo:changed', (payload) => cargoChanged.push(structuredClone(payload)));

  if (playerKill) {
    registry.get('combat').kill(target, player.id);
  } else {
    const npc = sim.spawn({
      type: 'ship', team: 1, pos: { x: 20, z: 0 }, hull: 40, hullMax: 40,
      data: { shipClass: 'fighter', encounter: true },
    });
    registry.get('combat').kill(target, npc.id);
  }

  return { sim, state, bus, player, target, grants, paid, lootDrops, cargoChanged };
}

test('victim tiers produce materially different bursts', () => {
  const seed = 0x91c;
  const light = lootShardItemsFor(seed, victim({
    id: 1, data: { shipClass: 'fighter', worldRecordId: 'tier-light' },
  }));
  const medium = lootShardItemsFor(seed, victim({
    id: 2, data: { shipClass: 'brawler', aiArchetype: 'brawler', worldRecordId: 'tier-medium' },
  }));
  const heavy = lootShardItemsFor(seed, victim({
    id: 3, data: { shipClass: 'gunship', worldRecordId: 'tier-heavy' },
  }));
  const ace = lootShardItemsFor(seed, victim({
    id: 4, data: { shipClass: 'fighter', namedAceId: 'ace_yara_no_cut', worldRecordId: 'tier-ace' },
  }));

  assert.equal(classifyKillRewardVictim(victim({ data: { shipClass: 'fighter' } })), 'light');
  assert.equal(classifyKillRewardVictim(victim({
    data: { shipClass: 'fighter', aiArchetype: 'brawler' },
  })), 'medium');
  assert.equal(classifyKillRewardVictim(victim({ data: { shipClass: 'gunship' } })), 'heavy');
  assert.equal(classifyKillRewardVictim(victim({
    data: { shipClass: 'fighter', namedAceId: 'ace_yara_no_cut' },
  })), 'ace');
  assert.equal(classifyKillRewardVictim(victim({ mass: 80, data: {} })), 'heavy');
  assert.equal(classifyKillRewardVictim(victim({ data: {} })), 'light', 'missing class falls back safely');

  const lightIds = new Set(materialItemsOf(light).map((item) => item.commodityId));
  const mediumIds = new Set(materialItemsOf(medium).map((item) => item.commodityId));
  const heavyIds = new Set(materialItemsOf(heavy).map((item) => item.commodityId));
  const aceIds = new Set(materialItemsOf(ace).map((item) => item.commodityId));

  assert.equal(lightIds.has('cmdty_munitions'), false);
  assert.equal(mediumIds.has('cmdty_munitions'), true);
  assert.equal(heavyIds.has('cmdty_comp_hullplate'), true);
  assert.equal(aceIds.has('cmdty_quantum_cores'), true);
  assert.ok(materialItemsOf(medium).length > materialItemsOf(light).length);
  assert.ok(materialItemsOf(heavy).length > materialItemsOf(medium).length);
  assert.ok(
    creditChipItemsOf(ace).reduce((sum, item) => sum + item.credits, 0)
      > creditChipItemsOf(light).reduce((sum, item) => sum + item.credits, 0),
  );
});

test('identical seed and victim reproduce; identity remaps stay stable', () => {
  const original = victim({
    id: 71, type: 'ship', data: { worldRecordId: 'ac01-durable', shipClass: 'gunship' },
  });
  const rematerialized = victim({
    id: 9071, type: 'ship', data: { worldRecordId: 'ac01-durable', shipClass: 'gunship' },
  });
  assert.deepEqual(lootShardItemsFor(0x47a, original), lootShardItemsFor(0x47a, rematerialized));
  assert.deepEqual(
    lootShardItemsFor(0x47a, { ...original, type: 'drone' }),
    lootShardItemsFor(0x47a, rematerialized),
  );
  assert.notDeepEqual(lootShardItemsFor(0x47a, original), lootShardItemsFor(0x47b, original));
});

test('different victim identity changes the bounded roll', () => {
  const a = lootShardItemsFor(0x47a, victim({
    id: 8, data: { worldRecordId: 'victim-a', shipClass: 'fighter' },
  }));
  const b = lootShardItemsFor(0x47a, victim({
    id: 9, data: { worldRecordId: 'victim-b', shipClass: 'fighter' },
  }));
  assert.notDeepEqual(a, b);
  for (const item of a.filter((entry) => entry.commodityId === 'cmdty_scrap_metal')) {
    assert.ok(item.qty >= 12 && item.qty <= 18);
  }
  for (const item of b.filter((entry) => entry.commodityId === 'cmdty_scrap_metal')) {
    assert.ok(item.qty >= 12 && item.qty <= 18);
  }
});

test('materials ignore kill-style metadata', () => {
  const base = victim({
    id: 21,
    data: { worldRecordId: 'style-neutral', shipClass: 'brawler', aiArchetype: 'brawler' },
  });
  const styled = victim({
    id: 21,
    data: {
      worldRecordId: 'style-neutral',
      shipClass: 'brawler',
      aiArchetype: 'brawler',
      killStyle: 'ram',
      style: ' ram ',
      styleMultiplier: 4,
      presentation: { cause: 'collision', multiplier: 3, tag: 'smash' },
    },
  });
  assert.deepEqual(materialItemsOf(lootShardItemsFor(0x55, base)), materialItemsOf(lootShardItemsFor(0x55, styled)));
  assert.deepEqual(lootShardItemsFor(0x55, base), lootShardItemsFor(0x55, styled));
});

test('mission and civilian kills stay fail-closed', () => {
  const mission = bootKill({ missionTarget: true, shipClass: 'gunship' });
  assert.equal(missionOwnsReward(mission.target), true);
  assert.equal(mission.lootDrops.length, 0);
  assert.deepEqual(mission.paid, []);
  assert.deepEqual(mission.grants, []);
  assert.equal(mission.state.entityList.some((entity) => entity.type === 'pickup'), false);
  mission.sim.dispose();

  const civilian = bootKill({ hostile: false, shipClass: 'fighter' });
  assert.equal(civilian.lootDrops.length, 0);
  assert.equal(civilian.grants.length, 0);
  assert.equal(civilian.state.entityList.some((entity) => entity.type === 'pickup'), false);
  civilian.sim.dispose();
});

test('a full hold, duplicate death and immediate departure cannot lose or duplicate the recovery fee', () => {
  const cargoItems = { cmdty_alloys: 8 };
  const run = bootKill({
    cargoCap: 0, cargoItems, extraData: {
      worldRecordId: 'ac01-collect', bountyCr: 99999,
      loot: { creditsRange: [99999, 99999], guaranteed: [
        { id: 'wpn_autocannon_s', qtyRange: [1, 1] },
        { id: 'cmdty_impulse_charge', qtyRange: [9, 9] },
      ] },
    },
  });
  const paid = run.state.player.credits;
  assert.ok(paid > 100 && paid < 250);
  assert.equal(run.grants.length, 1);
  assert.equal(run.grants[0].amount, paid);
  assert.equal(run.paid.length, 1);
  assert.deepEqual(run.lootDrops, []);
  assert.equal(run.state.entityList.some(e => e.type === 'pickup'), false);
  run.bus.emit('entity:killed', { id: run.target.id, killerId: run.player.id, targetHostileToPlayer: true });
  run.bus.emit('player:docked', {});
  run.bus.emit('world:sectorChanged', {});
  assert.equal(run.state.player.credits, paid);
  assert.equal(run.grants.length, 1);
  assert.equal(run.paid.length, 1);
  assert.deepEqual(run.state.player.cargo.items, cargoItems);
  assert.deepEqual(run.cargoChanged, []);
  run.sim.dispose();
});

test('confirmed payout snapshots the death and ignores hold capacity and victim freight', () => {
  const vel = { x: 90, z: -30 };
  const extraData = { worldRecordId: 'ac01-eject' };
  const run = bootKill({ shipClass: 'gunship', extraData, vel, cargoCap: 0 });
  const credits = run.state.player.credits;
  run.target.vel.x = 0;
  run.target.pos.x = 0;
  assert.deepEqual(run.paid, [{
    victimId: run.target.id, playerId: run.player.id, wallet: 'adventure', credits, xp: 0,
    pos: { x: 40, y: 0, z: 0 }, vel, tier: 3, count: 1,
  }]);
  run.sim.dispose();
  const other = bootKill({ shipClass: 'gunship', extraData: {
    ...extraData, cargoManifest: { lines: [{ commodityId: 'cmdty_alloys', qty: 1000 }] },
  } });
  assert.equal(other.state.player.credits, credits, 'a valuable manifest cannot inflate recovery pay');
  assert.equal(other.state.entityList.some(e => e.type === 'pickup'), false);
  other.sim.dispose();
});

test('renderer selects a distinct minted credit-chip object', () => {
  const factory = createVisualFactory();
  const ore = factory.build({
    id: 'ac01-ore',
    type: 'pickup',
    radius: 2.2,
    data: { kind: 'ore', commodityId: 'cmdty_scrap_metal', amount: 4 },
  });
  const chip = factory.build({
    id: 'ac01-chip',
    type: 'pickup',
    radius: 2.2,
    data: { kind: CREDIT_CHIP_KIND, amount: 80, credits: 80 },
  });
  // GFX-16: a commodity pickup is its category's authored solid (scrap metal -> salvage), never the chip
  assert.equal(ore.userData.pickupShape, 'salvage');
  assert.equal(ore.userData.gem?.geometry?.type, 'BufferGeometry');
  assert.equal(chip.userData.pickupVisual, 'credit_chip');
  assert.equal(chip.userData.visualLanguage, 'minted-credit-chip');
  assert.equal(chip.userData.gem, undefined);
  assert.ok(chip.getObjectByName('CreditChipBody'));
  assert.ok(chip.getObjectByName('CreditChipStamp'));
  const chipGeos = [];
  chip.traverse((object) => {
    if (object.isMesh) chipGeos.push(object.geometry?.type);
  });
  assert.equal(chipGeos.includes('OctahedronGeometry'), false);
  assert.ok(chipGeos.includes('CylinderGeometry'));
  assert.ok(chipGeos.includes('BoxGeometry'));
  invalidateVisualFactoryCaches();
});
