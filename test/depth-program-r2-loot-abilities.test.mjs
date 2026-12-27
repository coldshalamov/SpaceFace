import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { PROJECTILE_LIVE_CAP, reserveProjectileCapacity } from '../src/combat/projectileFlight.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createSimulation } from '../src/core/sim.js';
import {
  fittedModuleDefs,
  fittedModuleIds,
  hasFittedModule,
  maxFittedModuleMod,
  sumFittedModuleMod,
} from '../src/core/fittedModules.js';
import { MODULES } from '../src/data/modules.js';
import { fittingsFromDefaultModules, getDerivedStats, resetDerivedStatsCache } from '../src/systems/ships.js';
import {
  CHOIR_BELL_KNOCKBACK_SPEED,
  KNITBOTS_OOC_DELAY_S,
  KNITBOTS_REPAIR_RATE,
  NESTBREAKER_DIVERGENCE_RAD,
  NESTBREAKER_SUBMUNITION_DAMAGE,
  PALE_COIL_BLINK_DISTANCE,
  TIDELINE_MAGNET_ACCEL,
  TIDELINE_MAGNET_RANGE,
  UNIQUE_LOOT_ABILITY_STATE_VERSION,
  fittedUniqueEnergyPremium,
  fittedVerbSpec,
  uniqueLootAbilities,
} from '../src/systems/uniqueLootAbilities.js';

function fittingState(fittings, inventory = []) {
  const player = {
    id: 7,
    data: { fittings: fittings.slice() },
  };
  return {
    playerId: player.id,
    player: { moduleInventory: inventory.slice() },
    entities: new Map([[player.id, player]]),
  };
}

test('fitted module selectors read only the live player entity fittings', () => {
  const state = fittingState(
    ['unique_pale_coil_warp_drive', 'unique_nestbreaker_rack', null, 'unique_knitbots'],
    [{ defId: 'unique_choir_bell_aegis' }, { defId: 'wpn_missile_rack_m' }],
  );
  const before = structuredClone(state.entities.get(state.playerId).data.fittings);

  assert.deepEqual(fittedModuleIds(state), [
    'unique_pale_coil_warp_drive',
    'unique_nestbreaker_rack',
    'unique_knitbots',
  ]);
  assert.deepEqual(
    fittedModuleDefs(state).map((entry) => entry.id),
    ['unique_pale_coil_warp_drive', 'unique_nestbreaker_rack', 'unique_knitbots'],
  );
  assert.equal(hasFittedModule(state, 'unique_pale_coil_warp_drive'), true);
  assert.equal(hasFittedModule(state, 'unique_nestbreaker_rack'), true,
    'valid fitted weapon ids share the same equipment selector');
  assert.equal(hasFittedModule(state, 'wpn_missile_rack_m'), false,
    'an inventory-only weapon is not fitted equipment');
  assert.equal(hasFittedModule(state, 'unique_choir_bell_aegis'), false,
    'inventory ownership is not equipment');
  assert.equal(maxFittedModuleMod(state, 'hullRepairOOC'), 4.4);
  assert.equal(sumFittedModuleMod(state, 'hullRepairOOC'), 4.4);
  assert.deepEqual(state.entities.get(state.playerId).data.fittings, before,
    'selectors never mutate the live fitting array');
});

test('fitted module selectors fail closed for missing or stale player entities', () => {
  const missing = { playerId: 3, player: { moduleInventory: [{ defId: 'unique_knitbots' }] }, entities: new Map() };
  assert.deepEqual(fittedModuleIds(missing), []);
  assert.deepEqual(fittedModuleDefs(missing), []);
  assert.equal(hasFittedModule(missing, 'unique_knitbots'), false);
  assert.equal(maxFittedModuleMod(missing, 'hullRepairOOC', 9), 9);
  assert.equal(sumFittedModuleMod(missing, 'hullRepairOOC'), 0);
});

function bootAbilities(fittings = [], inventory = [], shipDefId = 'ship_kestrel') {
  const sim = createSimulation({ seed: 47022, systems: [uniqueLootAbilities] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.player.moduleInventory = inventory.map((entry, index) => (
    typeof entry === 'string' ? { instanceId: `inventory:${index}`, defId: entry } : { ...entry }
  ));
  const player = sim.spawn({
    type: 'ship',
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 10,
    mass: 20,
    hull: 100,
    hullMax: 100,
    cap: 100,
    capMax: 100,
    data: {
      fittings: fittings.slice(),
      defId: shipDefId,
      derived: getDerivedStats(shipDefId, fittings),
    },
  });
  state.playerId = player.id;
  return {
    sim,
    state,
    bus,
    player,
    system: sim.registry.get('uniqueLootAbilities'),
    dispose: () => sim.dispose(),
  };
}

const REPAIR_TEST_SHIP_ID = 'ship_bastion';

function bootRepairAbilities(moduleIds = [], inventory = []) {
  return bootAbilities(
    fittingsFromDefaultModules(REPAIR_TEST_SHIP_ID, moduleIds),
    inventory,
    REPAIR_TEST_SHIP_ID,
  );
}

function closeTo(actual, expected, message, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon,
    `${message}: expected ${expected}, received ${actual}`);
}

function spawnEncounterShip(t, encounterId, pos = { x: 900, z: 0 }) {
  return t.sim.spawn({
    type: 'ship', team: 1, pos, vel: { x: 0, z: 0 }, radius: 8, mass: 16,
    data: { ai: { encounterId } },
  });
}

function spawnMissile(t, owner, {
  pos = { x: 300, z: 0 },
  vel = { x: -120, z: 0 },
  targetId = t.player.id,
} = {}) {
  return t.sim.spawn({
    type: 'projectile',
    team: owner.team,
    ownerId: owner.id,
    pos,
    vel,
    rot: Math.atan2(vel.z, vel.x),
    radius: 0.7,
    mass: 0.1,
    ttl: 10,
    data: {
      kind: 'missile',
      ownerId: owner.id,
      targetId,
      weaponId: 'wpn_missile_rack_m',
      damage: 70,
      damageType: 'explosive',
      turnRate: 3.5,
      projSpeed: 320,
    },
  });
}

function spawnNestbreakerShot(t, y, vy, vx = 320) {
  return t.sim.spawn({
    type: 'projectile',
    team: t.player.team,
    ownerId: t.player.id,
    pos: y == null ? { x: 20, z: -5 } : { x: 20, y, z: -5 },
    vel: vy == null ? { x: vx, z: 0 } : { x: vx, y: vy, z: 0 },
    rot: 0,
    radius: 0.7,
    mass: 0.1,
    ttl: 2.8125,
    collides: true,
    data: {
      kind: 'missile',
      ownerId: t.player.id,
      targetId: 991,
      weaponId: 'unique_nestbreaker_rack',
      damage: 49,
      damageType: 'explosive',
      turnRate: 3.5,
      projSpeed: 320,
      projAccel: 140,
      armed: true,
      splashRadius: 40,
      splashDmg: 24.5,
      spawnPos: y == null ? { x: 20, z: -5 } : { x: 20, y, z: -5 },
      maxDistance: 900,
    },
  });
}

function packetDamage(packet) {
  return Object.values(packet?.channels || {}).reduce((sum, value) => sum + Number(value || 0), 0);
}

test('Pale-Coil blinks forward in global_v1 exactly once per encounter and survives save restore', () => {
  const t = bootAbilities(['unique_pale_coil_warp_drive']);
  try {
    t.player.pos.set(10, 0, 20);
    t.player.vel.set(17, 0, -9);
    t.player.rot = Math.PI / 3;
    t.bus.emit('encounter:spawned', { encounterId: 'enc:pale' });

    const velocityBefore = { x: t.player.vel.x, z: t.player.vel.z };
    t.bus.emit('ship:dash', { shipId: t.player.id, impulse: 1800 });
    closeTo(t.player.pos.x, 10 + Math.cos(Math.PI / 3) * PALE_COIL_BLINK_DISTANCE, 'blink x');
    closeTo(t.player.pos.z, 20 + Math.sin(Math.PI / 3) * PALE_COIL_BLINK_DISTANCE, 'blink z');
    assert.deepEqual({ x: t.player.vel.x, z: t.player.vel.z }, velocityBefore,
      'the blink preserves existing velocity');
    assert.equal(t.player.flags.noInterp, true, 'the physics owner is told to resync the teleported pose');

    const afterFirst = { x: t.player.pos.x, z: t.player.pos.z };
    t.bus.emit('ship:dash', { shipId: t.player.id, impulse: 1800 });
    assert.deepEqual({ x: t.player.pos.x, z: t.player.pos.z }, afterFirst,
      'a second dash in the same encounter cannot blink');

    const saved = t.system.serialize();
    assert.equal(saved.schemaVersion, UNIQUE_LOOT_ABILITY_STATE_VERSION);
    assert.equal(saved.encounters['enc:pale'].paleCoilUsed, true);

    const restored = bootAbilities(['unique_pale_coil_warp_drive']);
    try {
      restored.system.deserialize(saved);
      restored.bus.emit('encounter:spawned', { encounterId: 'enc:pale' });
      restored.bus.emit('ship:dash', { shipId: restored.player.id });
      assert.deepEqual({ x: restored.player.pos.x, z: restored.player.pos.z }, { x: 0, z: 0 },
        'loading cannot refund the encounter use');

      restored.bus.emit('encounter:resolved', { encounterId: 'enc:pale' });
      restored.bus.emit('encounter:spawned', { encounterId: 'enc:next' });
      restored.bus.emit('ship:dash', { shipId: restored.player.id });
      closeTo(restored.player.pos.x, PALE_COIL_BLINK_DISTANCE, 'a new encounter grants one new blink');
    } finally {
      restored.dispose();
    }
  } finally {
    t.dispose();
  }
});

test('Pale-Coil inventory ownership never activates the fitted-only blink', () => {
  const t = bootAbilities([], ['unique_pale_coil_warp_drive']);
  try {
    t.bus.emit('encounter:spawned', { encounterId: 'enc:inventory' });
    t.bus.emit('ship:dash', { shipId: t.player.id });
    assert.deepEqual({ x: t.player.pos.x, z: t.player.pos.z }, { x: 0, z: 0 });
  } finally {
    t.dispose();
  }
});

test('Choir-Bell ignores outbound ordnance then deflects only the first inbound missile per encounter', () => {
  const t = bootAbilities(['unique_choir_bell_aegis']);
  try {
    const encounterId = 'enc:bell';
    t.bus.emit('encounter:spawned', { encounterId });
    const owner = spawnEncounterShip(t, encounterId);
    const outbound = spawnMissile(t, owner, { vel: { x: 120, z: 0 } });
    t.sim.step(1 / 60);
    assert.equal(outbound.data.targetId, t.player.id, 'outbound missiles do not consume the pulse');
    assert.equal(consumePhysicsCommand(outbound), null);

    const firstInbound = spawnMissile(t, owner);
    t.sim.step(1 / 60);
    const firstCommand = consumePhysicsCommand(firstInbound);
    assert.equal(firstInbound.data.targetId, null, 'deflected missiles lose their player lock');
    assert.equal(firstInbound.data.turnRate, 0, 'deflected missiles cannot reacquire through homing');
    assert.equal(firstInbound.data.choirBellDeflected, true);
    assert.equal(firstCommand?.impulses.length, 1, 'knockback crosses the physics command membrane');
    closeTo(firstCommand.impulses[0].x,
      (CHOIR_BELL_KNOCKBACK_SPEED - (-120)) * firstInbound.mass,
      'the pulse queues the exact outward delta-v');

    const secondInbound = spawnMissile(t, owner, { pos: { x: 280, z: 20 } });
    t.sim.step(1 / 60);
    assert.equal(secondInbound.data.targetId, t.player.id, 'the same encounter gets no second pulse');
    assert.equal(consumePhysicsCommand(secondInbound), null);

    const saved = t.system.serialize();
    assert.equal(saved.encounters[encounterId].choirBellUsed, true);
    const restored = bootAbilities(['unique_choir_bell_aegis']);
    try {
      restored.system.deserialize(saved);
      restored.bus.emit('encounter:spawned', { encounterId });
      const restoredOwner = spawnEncounterShip(restored, encounterId);
      const reloadedMissile = spawnMissile(restored, restoredOwner);
      restored.sim.step(1 / 60);
      assert.equal(reloadedMissile.data.targetId, restored.player.id,
        'save/load cannot refund the reactive pulse');
      assert.equal(consumePhysicsCommand(reloadedMissile), null);
    } finally {
      restored.dispose();
    }
  } finally {
    t.dispose();
  }
});

test('Choir-Bell inventory ownership cannot deflect a live missile', () => {
  const t = bootAbilities([], ['unique_choir_bell_aegis']);
  try {
    const encounterId = 'enc:inventory-bell';
    t.bus.emit('encounter:spawned', { encounterId });
    const missile = spawnMissile(t, spawnEncounterShip(t, encounterId));
    t.sim.step(1 / 60);
    assert.equal(missile.data.targetId, t.player.id);
    assert.equal(consumePhysicsCommand(missile), null);
  } finally {
    t.dispose();
  }
});

test('Nestbreaker turns one authored launch into exactly two real deterministic 49-damage projectiles', () => {
  const run = () => {
    const t = bootAbilities(['unique_nestbreaker_rack']);
    try {
      const spawned = [];
      t.bus.on('entity:spawned', ({ entity }) => {
        if (entity?.type === 'projectile') spawned.push(entity);
      });
      const original = spawnNestbreakerShot(t);
      const projectiles = t.state.entityList.filter((entry) => entry.type === 'projectile');
      assert.equal(projectiles.length, 2, 'one authored shot has exactly two world entities');
      assert.equal(spawned.length, 2, 'both submunitions travel through entity:spawned');
      assert.equal(new Set(projectiles.map((entry) => entry.id)).size, 2);
      assert.deepEqual(projectiles.map((entry) => entry.data.nestbreakerSubmunition).sort(), [1, 2]);
      for (const projectile of projectiles) {
        assert.equal(projectile.data.spawnPos.y, undefined, 'flat launches keep level seeker guidance');
        assert.equal(projectile.data.damage, NESTBREAKER_SUBMUNITION_DAMAGE);
        closeTo(packetDamage(projectile.data.damagePacket), NESTBREAKER_SUBMUNITION_DAMAGE,
          'damage packet remains canonical');
        assert.equal(projectile.data.damagePacket.hit, null,
          'the eventual collision supplies hit position; spawn-time divergence is not a fake hit');
      }

      const byIndex = projectiles.slice().sort(
        (a, b) => a.data.nestbreakerSubmunition - b.data.nestbreakerSubmunition,
      );
      closeTo(Math.atan2(byIndex[0].vel.z, byIndex[0].vel.x), -NESTBREAKER_DIVERGENCE_RAD,
        'first submunition divergence');
      closeTo(Math.atan2(byIndex[1].vel.z, byIndex[1].vel.x), NESTBREAKER_DIVERGENCE_RAD,
        'second submunition divergence');
      closeTo(Math.hypot(byIndex[0].vel.x, byIndex[0].vel.z), 320, 'first speed');
      closeTo(Math.hypot(byIndex[1].vel.x, byIndex[1].vel.z), 320, 'second speed');

      t.bus.emit('entity:spawned', { id: original.id, type: original.type, entity: original });
      assert.equal(t.state.entityList.filter((entry) => entry.type === 'projectile').length, 2,
        'the recursion marker also makes duplicate spawn notifications idempotent');
      return byIndex.map((entry) => ({
        x: entry.pos.x, z: entry.pos.z, vx: entry.vel.x, vz: entry.vel.z,
        damage: entry.data.damage, marker: entry.data.nestbreakerSubmunition,
      }));
    } finally {
      t.dispose();
    }
  };

  assert.deepEqual(run(), run(), 'split geometry is deterministic across identical runs');
});

test('Nestbreaker keeps the muzzle height, dive and guidance mode on both missiles', () => {
  for (const [x, y, vy] of [[256, 36, -192], [0, -18, 320], [320, 0, 0]]) {
    const t = bootAbilities(['unique_nestbreaker_rack']);
    try {
      spawnNestbreakerShot(t, y, vy, x);
      const pair = t.state.entityList.filter(e => e.type === 'projectile');
      assert.equal(pair.length, 2);
      for (const missile of pair) {
        assert.equal(missile.pos.y, y);
        assert.equal(missile.vel.y, vy);
        assert.equal(missile.data.spawnPos.y, y);
        closeTo(Math.hypot(missile.vel.x, missile.vel.y, missile.vel.z), 320, 'split preserves launch speed');
      }
    } finally { t.dispose(); }
  }
});

test('a player Nestbreaker split survives a full hostile pool and never buys space by erasing incoming fire', () => {
  const t = bootAbilities(['unique_nestbreaker_rack']);
  try {
    const older = Array.from({ length: PROJECTILE_LIVE_CAP }, () => t.sim.spawn({
      type: 'projectile', team: 1, ttl: 16, data: { kind: 'pulse' },
    }));
    const firstHalf = spawnNestbreakerShot(t);
    const live = t.state.entityList.filter(entity => entity.type === 'projectile' && entity.alive);
    assert.equal(live.length, PROJECTILE_LIVE_CAP + 2);
    assert.ok(older.every(round => round.alive), 'the hostile pool is independent of both halves');
    assert.ok(live.includes(firstHalf), 'the newly fired round survives the reservation');
    assert.deepEqual(live.filter(entity => entity.data.nestbreakerSubmunition != null)
      .map(entity => entity.data.nestbreakerSubmunition), [1, 2]);
    assert.equal(reserveProjectileCapacity(t.state, 1, { team: 1 }), 1);
    assert.equal(older[0].alive, false, 'one new hostile shot retires the oldest hostile');
    assert.equal(older[1].alive, true);
    assert.ok(live.filter(e => e.data.nestbreakerSubmunition != null).every(e => e.alive));
  } finally {
    t.dispose();
  }
});

test('Nestbreaker inventory ownership leaves a unique-rack projectile unsplit', () => {
  const t = bootAbilities([], ['unique_nestbreaker_rack']);
  try {
    const original = spawnNestbreakerShot(t);
    assert.equal(t.state.entityList.filter((entry) => entry.type === 'projectile').length, 1);
    assert.equal(original.data.nestbreakerSubmunition, undefined);
  } finally {
    t.dispose();
  }
});

test('Tideline tractors only explicitly small ordinary wrecks (ore pickups owned by mining scoop)', () => {
  // After magnet-range wiring, fitted Tideline scoop (derived.magnetRange) owns ordinary ore
  // pickups. Unique Tideline impulses are wreck-only so the two systems do not double-force.
  const t = bootAbilities(['unique_tideline_tractor']);
  try {
    const pickup = t.sim.spawn({
      type: 'pickup', pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 }, radius: 1.3, mass: 0.1,
    });
    const boundaryPickup = t.sim.spawn({
      type: 'pickup', pos: { x: TIDELINE_MAGNET_RANGE, z: 0 }, vel: { x: 0, z: 0 }, radius: 1.3, mass: 0.1,
    });
    const smallOrdinary = t.sim.spawn({
      type: 'wreck', pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 9, mass: 100,
      data: { parentType: 'ship', salvagePool: { cmdty_scrap_metal: 2 } },
    });
    const uniqueSmall = t.sim.spawn({
      type: 'wreck', pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 7, mass: 100,
      data: { parentType: 'ship', salvagePool: {}, uniqueWreckId: 'wreck_choir_tender' },
    });
    const largeOrdinary = t.sim.spawn({
      type: 'wreck', pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 100,
      data: { parentType: 'ship', salvagePool: { cmdty_scrap_metal: 2 } },
    });

    t.sim.step(0.5);
    assert.equal(consumePhysicsCommand(pickup), null,
      'ordinary pickups are not double-impulsed by unique Tideline');
    assert.equal(consumePhysicsCommand(boundaryPickup), null,
      'ordinary pickups are not double-impulsed at the unique range boundary');
    const wreckCommand = consumePhysicsCommand(smallOrdinary);
    closeTo(wreckCommand.impulses[0].x, -TIDELINE_MAGNET_ACCEL * smallOrdinary.mass * 0.5,
      'whole-wreck pull uses the physics seam');
    assert.equal(consumePhysicsCommand(uniqueSmall), null, 'unique wrecks are never dragged whole');
    assert.equal(consumePhysicsCommand(largeOrdinary), null, 'large wrecks are never dragged whole');
  } finally {
    t.dispose();
  }
});

test('Tideline inventory ownership does not queue tractor impulses', () => {
  const t = bootAbilities([], ['unique_tideline_tractor']);
  try {
    const pickup = t.sim.spawn({
      type: 'pickup', pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 }, radius: 1.3, mass: 0.1,
    });
    t.sim.step(0.5);
    assert.equal(consumePhysicsCommand(pickup), null);
  } finally {
    t.dispose();
  }
});

test('fitted Repair Nanobots restore their authored hull rate only after the OOC delay', () => {
  const t = bootRepairAbilities(['mod_repair_nanobots_m']);
  try {
    t.player.hull = 50;
    t.player.lastDamageT = 0;
    t.state.simTime = KNITBOTS_OOC_DELAY_S + 1;
    t.state.automation = { groups: [{ id: 'not-a-docked-drone-model', hull: 2, hullMax: 10 }] };
    const automationBefore = structuredClone(t.state.automation);
    t.sim.step(0.5);
    closeTo(t.player.hull, 52, 'Repair Nanobots hull repair');
    assert.deepEqual(t.state.automation, automationBefore,
      'the ability does not fabricate repair semantics for automation records');

    t.player.hull = 60;
    t.player.lastDamageT = t.state.simTime;
    t.sim.step(KNITBOTS_OOC_DELAY_S - 0.1);
    assert.equal(t.player.hull, 60, 'recent combat suppresses repair');

    t.player.hull = 99;
    t.player.lastDamageT = -1e9;
    t.sim.step(0.5);
    assert.equal(t.player.hull, 100, 'repair caps at hullMax');
  } finally {
    t.dispose();
  }
});

test('Knitbots retain the stronger 4.4/s rate and max-win over base Nanobots', () => {
  const knitbots = bootRepairAbilities(['unique_knitbots']);
  try {
    knitbots.player.hull = 50;
    knitbots.player.lastDamageT = -1e9;
    knitbots.sim.step(0.5);
    closeTo(knitbots.player.hull, 50 + KNITBOTS_REPAIR_RATE * 0.5, 'Knitbots hull repair');
  } finally {
    knitbots.dispose();
  }

  const combined = bootRepairAbilities(['mod_repair_nanobots_m', 'unique_knitbots']);
  try {
    combined.player.hull = 50;
    combined.player.lastDamageT = -1e9;
    combined.sim.step(0.5);
    closeTo(combined.player.hull, 50 + KNITBOTS_REPAIR_RATE * 0.5,
      'base and unique variants do not stack beyond Knitbots');
  } finally {
    combined.dispose();
  }
});

test('Repair Nanobots inventory ownership or incompatible fittings do not repair the live player', () => {
  const inventoryOnly = bootRepairAbilities([], ['mod_repair_nanobots_m']);
  try {
    inventoryOnly.player.hull = 50;
    inventoryOnly.player.lastDamageT = -1e9;
    inventoryOnly.sim.step(1);
    assert.equal(inventoryOnly.player.hull, 50);
  } finally {
    inventoryOnly.dispose();
  }

  const incompatible = bootAbilities(['mod_repair_nanobots_m'], [], REPAIR_TEST_SHIP_ID);
  try {
    incompatible.player.hull = 50;
    incompatible.player.lastDamageT = -1e9;
    incompatible.sim.step(1);
    assert.equal(incompatible.player.hull, 50,
      'a utility module in the first weapon slot cannot activate repair');
  } finally {
    incompatible.dispose();
  }

  const stale = bootRepairAbilities(['mod_repair_nanobots_m']);
  try {
    stale.player.data.derived = {};
    stale.player.hull = 50;
    stale.player.lastDamageT = -1e9;
    stale.sim.step(1);
    assert.equal(stale.player.hull, 50,
      'a stale entity without the derived capability gets no raw-fittings fallback');
  } finally {
    stale.dispose();
  }
});

test('Repair Nanobots fail closed for malformed authored repair values', () => {
  const repairNanobots = MODULES.find((definition) => definition.id === 'mod_repair_nanobots_m');
  assert.ok(repairNanobots, 'the authored Repair Nanobots definition exists');
  const originalMods = repairNanobots.mods;
  try {
    for (const malformedValue of [Number.NaN, Infinity, 0, -1, '4']) {
      repairNanobots.mods = { ...originalMods, hullRepairOOC: malformedValue };
      // getDerivedStats memoizes on composition, not catalog contents (INF-097).
      resetDerivedStatsCache();
      const t = bootRepairAbilities(['mod_repair_nanobots_m']);
      try {
        t.player.hull = 50;
        t.player.lastDamageT = -1e9;
        t.sim.step(1);
        assert.equal(t.player.hull, 50, `invalid repair value ${String(malformedValue)} stays inactive`);
      } finally {
        t.dispose();
      }
    }
  } finally {
    repairNanobots.mods = originalMods;
    resetDerivedStatsCache();
  }
});

test('unique premiums ride inside continuousDrain — the abilities layer never double-drains', () => {
  // C1 made combat.js net derived.continuousDrain once per tick, and a unique's LISTED
  // energyDraw already contains its over-base premium. A second drain here would charge the
  // delta twice. This harness boots only uniqueLootAbilities, so a moving capacitor can only
  // come from this system — it must stay put.
  const t = bootAbilities([
    'unique_choir_bell_aegis',
    'unique_tideline_tractor',
    'unique_deepsurvey_suite',
  ]);
  try {
    assert.equal(fittedUniqueEnergyPremium(t.state), 9, '4.5 + 3 + 1.5 unique premiums');
    // The same fit's advertised draw carries each unique's full listed draw (13.5 + 6 + 4.5),
    // so the combat service pass already charges the premium through continuousDrain.
    const derived = getDerivedStats('ship_kestrel', [
      'unique_choir_bell_aegis',
      'unique_tideline_tractor',
      'unique_deepsurvey_suite',
    ]);
    assert.equal(derived.continuousDrain, 24, 'listed draws (incl. premiums) are the whole tax');
    t.player.cap = 100;
    t.sim.step(2);
    assert.equal(t.player.cap, 100, 'no second owner subtracts fitted draw');

    t.player.cap = 2;
    t.sim.step(1);
    assert.equal(t.player.cap, 2, 'capacitor untouched by this layer even near empty');
  } finally {
    t.dispose();
  }

  const ordinary = bootAbilities(['mod_shield_aegis_l', 'mod_tractor_beam_m', 'mod_survey_suite']);
  try {
    ordinary.player.cap = 100;
    ordinary.sim.step(2);
    assert.equal(fittedUniqueEnergyPremium(ordinary.state), 0);
    assert.equal(ordinary.player.cap, 100, 'base energy draw is not retroactively activated');
  } finally {
    ordinary.dispose();
  }

  const inventoryOnly = bootAbilities([], [
    'unique_choir_bell_aegis',
    'unique_tideline_tractor',
    'unique_deepsurvey_suite',
  ]);
  try {
    inventoryOnly.player.cap = 100;
    inventoryOnly.sim.step(2);
    assert.equal(fittedUniqueEnergyPremium(inventoryOnly.state), 0);
    assert.equal(inventoryOnly.player.cap, 100);
  } finally {
    inventoryOnly.dispose();
  }
});

test('PQ-208.01 blink and missile knockback read the declared verb keys', () => {
  const pale = fittingState(['unique_pale_coil_warp_drive']);
  const bell = fittingState(['unique_choir_bell_aegis']);
  const plain = fittingState(['mod_engine_warp_l']);
  assert.equal(fittedVerbSpec(pale, 'microJumpBlink').usesPerEncounter, 1);
  assert.equal(fittedVerbSpec(pale, 'microJumpBlink').id, 'unique_pale_coil_warp_drive');
  assert.equal(fittedVerbSpec(bell, 'reactiveMissileKnockback').usesPerEncounter, 1);
  assert.equal(fittedVerbSpec(plain, 'microJumpBlink'), null);
  assert.equal(fittedVerbSpec(pale, 'reactiveMissileKnockback'), null);

  const t = bootAbilities(['mod_engine_warp_l']);
  try {
    t.player.pos.set(10, 0, 20);
    t.player.rot = 0;
    t.bus.emit('encounter:spawned', { encounterId: 'enc:plain' });
    t.bus.emit('ship:dash', { shipId: t.player.id });
    assert.deepEqual({ x: t.player.pos.x, z: t.player.pos.z }, { x: 10, z: 20 },
      'an engine that does not declare microJumpBlink does not blink');
  } finally {
    t.dispose();
  }
});

test('unique loot ability runtime contains no nondeterministic random source', () => {
  const source = readFileSync(new URL('../src/systems/uniqueLootAbilities.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Math\.random\s*\(/);
  assert.doesNotMatch(source, /Date\.now\s*\(/);
});
