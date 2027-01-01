import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { core as corePrototype } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { MODULES } from '../src/data/modules.js';
import {
  fittingsFromDefaultModules,
  getDerivedStats,
  makeShipEntitySpec,
  ships as shipsPrototype,
} from '../src/systems/ships.js';
import { world as worldPrototype } from '../src/systems/world.js';

const SHIP_ID = 'ship_drifter';
const DRIVE_ID = 'mod_jump_drive_m';

function cloneSystem(prototype) {
  return Object.assign({}, prototype);
}

function buildHarness({ fitted = false } = {}) {
  const state = createGameState(9871);
  state.mode = 'flight';
  state.player.ownedShips = [{
    defId: SHIP_ID,
    fittings: fitted ? fittingsFromDefaultModules(SHIP_ID, [DRIVE_ID]) : [],
  }];
  state.player.activeShipIndex = 0;
  state.fuel.current = state.fuel.max = 1000;

  const bus = createBus();
  const helpers = {};
  const core = cloneSystem(corePrototype);
  const ships = cloneSystem(shipsPrototype);
  const world = cloneSystem(worldPrototype);
  const registry = { get: (name) => (name === 'ships' ? ships : null) };
  const ctx = { state, bus, helpers, registry };
  core.init(ctx);
  ships.init(ctx);
  world.init(ctx);

  const player = helpers.spawnEntity(makeShipEntitySpec(SHIP_ID, {
    isPlayer: true,
    fittings: state.player.ownedShips[0].fittings,
    player: state.player,
  }));
  state.playerId = player.id;
  world._resolveShipModules();
  state.world.currentSectorId = 'sector_helios_prime';
  return { state, bus, ships, world, player };
}

function startDriveJump(h) {
  h.bus.emit('world:requestJump', {
    targetSectorId: 'sector_ceres_belt',
    via: 'drive',
  });
  assert.equal(h.state.jump.state, 'CHARGING');
  return { charge: h.state.jump.chargeNeeded, fuel: h.state.jump._fuelCost };
}

// Deferred enter lane: materialization drains a fixed slice per JUMPING tick and
// the emit tail lands once the producer parks at 'enter-pre-emit' — pump the tick
// until the tunnel exits (bounded; a parked producer is a real arrival delay).
function pumpJumping(h, maxTicks = 256) {
  for (let i = 0; i < maxTicks && h.state.jump.state === 'JUMPING'; i++) {
    h.world._tickJumping(1.2, h.state);
  }
}

function completeJump(h, via) {
  h.bus.emit('world:requestJump', {
    targetSectorId: 'sector_ceres_belt',
    via,
  });
  assert.equal(h.state.jump.state, 'CHARGING');
  h.world._tickCharging(h.state.jump.chargeNeeded, h.state);
  assert.equal(h.state.jump.state, 'JUMPING');
  pumpJumping(h);
  return h.state.jump.cooldownT;
}

function completeGateJump(h) {
  h.state.jump.state = 'JUMPING';
  h.state.jump.targetSectorId = 'sector_ceres_belt';
  h.state.jump.via = 'gate';
  h.state.jump._jumpT = 0;
  pumpJumping(h);
  return h.state.jump.cooldownT;
}

test('Jump Drive T2 M publishes a compatible derived tier and changes normal drive preflight', () => {
  const bare = buildHarness();
  assert.equal(bare.player.data.derived.jumpDriveTier, 'jump_t1');
  assert.equal(bare.world._activeDrive().driveStealth, 0);
  const bareJump = startDriveJump(bare);

  const fitted = buildHarness({ fitted: true });
  assert.equal(fitted.player.data.derived.jumpDriveTier, 'jump_t2',
    'initial ship entity receives the fitted canonical drive tier');
  assert.equal(fitted.world._activeDrive().driveStealth, 0.15);
  const t2Jump = startDriveJump(fitted);
  assert.ok(t2Jump.charge < bareJump.charge, 'T2 shortens the ordinary drive charge');
  assert.ok(t2Jump.fuel < bareJump.fuel, 'T2 lowers ordinary drive fuel cost');
});

test('Jump Drive resolution resets to T1 on unfit or malformed/incompatible data', () => {
  const h = buildHarness({ fitted: true });
  const bareFittings = [];
  h.state.player.ownedShips[0].fittings = bareFittings;
  h.ships.recomputeEntity(h.player.id);
  assert.equal(h.player.data.derived.jumpDriveTier, 'jump_t1');
  assert.equal(h.world._activeDrive().baseCharge, 8);

  h.player.data.derived = { jumpDriveTier: 'jump_t999' };
  h.world._resolveShipModules();
  assert.equal(h.world._activeDrive().baseCharge, 8,
    'invalid derived keys cannot preserve a stale T2 drive');

  const catalogDrive = MODULES.find((module) => module.id === DRIVE_ID);
  const catalogSnapshot = JSON.stringify(catalogDrive);
  assert.equal(getDerivedStats('ship_kestrel', [DRIVE_ID]).jumpDriveTier, 'jump_t1',
    'an M utility module cannot upgrade an incompatible manual fitting');
  assert.equal(getDerivedStats(SHIP_ID, [{ id: DRIVE_ID }]).jumpDriveTier, 'jump_t1',
    'non-catalog manual fitting values fail closed');
  assert.equal(JSON.stringify(catalogDrive), catalogSnapshot,
    'derived resolution never mutates the module catalog');
});

test('an aborted drive charge mints no fuel — the tank never grew', () => {
  const h = buildHarness();
  const before = h.state.fuel.current;
  const { fuel } = startDriveJump(h);
  assert.ok(fuel > 0, 'the charge carries a real fuel cost');

  // Fuel is spent only when the charge COMPLETES (the completion tick of _tickCharging calls
  // _spendFuel; the request path merely validated affordability). An abort therefore has
  // nothing to refund — and the half-cost "refund" it used to add was free fuel, repeatable
  // without bound.
  h.bus.emit('world:abortJumpCharge', { reason: 'manual' });
  assert.equal(h.state.jump.state, 'IDLE', 'the charge really aborted');
  assert.equal(h.state.fuel.current, before,
    'aborting a charge that never spent fuel must not refund fuel');

  // The exploit loop this used to enable: request -> abort -> request -> abort grew the tank
  // by half the fuel cost each cycle. Run it twice; the tank must stay flat.
  for (let i = 0; i < 2; i++) {
    h.bus.emit('world:requestJump', { targetSectorId: 'sector_ceres_belt', via: 'drive' });
    assert.equal(h.state.jump.state, 'CHARGING');
    h.bus.emit('world:abortJumpCharge', { reason: 'manual' });
  }
  assert.equal(h.state.fuel.current, before, 'repeated abort cycles mint no fuel');
});

test('Advanced Navigation reduces only valid drive-jump cooldowns', () => {
  const baseline = buildHarness();
  assert.equal(completeJump(baseline, 'drive'), 6.0);

  const researched = buildHarness();
  researched.state.player.efficiencyMods.jumpCooldownMult = 0.85;
  assert.equal(completeJump(researched, 'drive'), 5.1);

  const gate = buildHarness();
  gate.state.player.efficiencyMods.jumpCooldownMult = 0.85;
  assert.equal(completeGateJump(gate), 0, 'gate cooldown remains unchanged');
  assert.equal(gate.state.jump.state, 'IDLE');

  for (const multiplier of [null, '0.85', NaN, 0, -0.15, 1.01, Infinity]) {
    const malformed = buildHarness();
    malformed.state.player.efficiencyMods.jumpCooldownMult = multiplier;
    assert.equal(completeJump(malformed, 'drive'), 6.0,
      `invalid multiplier ${String(multiplier)} fails closed`);
  }
});

for (const [event, replacementSectorId] of [
  ['sector:exit', 'sector_tethys_junction'],
  ['sector:enter', 'sector_ceres_belt'],
]) test(`a jump superseded during ${event} cannot publish arrival or spawn its ambush`, (t) => {
  const h = buildHarness();
  h.world.enterSector('sector_helios_prime');
  h.world._interdictChance = () => 1;
  const heldFuel = h.state.fuel.current;
  const { charge, fuel } = startDriveJump(h);
  h.world._tickCharging(charge, h.state);
  assert.equal(h.state.jump.state, 'JUMPING');
  assert.ok(h.state.jump._interdiction);

  const arrivals = [];
  const ambushes = [];
  const aborts = [];
  const spawnAmbush = t.mock.method(h.world, '_spawnAmbush');
  h.bus.on('jump:arrive', (receipt) => arrivals.push(receipt));
  h.bus.on('interdiction:triggered', (receipt) => ambushes.push(receipt));
  h.bus.on('jump:chargeAbort', (receipt) => aborts.push(receipt));
  const off = h.bus.on(event, () => {
    off();
    h.world.enterSector(replacementSectorId);
  });
  pumpJumping(h);

  assert.equal(h.state.world.currentSectorId, replacementSectorId);
  assert.deepEqual(arrivals, [], 'the replacement owns the arrival even when the sector id matches');
  assert.deepEqual(ambushes, [], 'interdiction cannot materialize against the replacement sector');
  assert.equal(spawnAmbush.mock.callCount(), 0, 'the departed sector does not attempt any ambush work');
  assert.deepEqual(aborts.map(({ reason }) => reason), ['superseded']);
  assert.equal(h.state.jump.state, 'COOLDOWN', 'the canceled tunnel cannot retry next tick');
  assert.equal(h.state.jump.targetSectorId, null);
  assert.equal(h.state.fuel.current, heldFuel - fuel, 'already-spent fuel is not charged again or refunded');
});

test('a jump brings the towed load along and lets every other line go', () => {
  const h = buildHarness({ fitted: true });
  const spawn = (type, x, extra = {}) => h.world.helpers.spawnEntity({
    type, pos: { x, z: 40 }, vel: { x: 9, z: 0 }, radius: 6, mass: 40, hull: 50, hullMax: 50,
    homeSectorId: 'sector_helios_prime', data: {}, ...extra,
  });
  const load = spawn('payload', 60), anchor = spawn('payload', 90), raider = spawn('ship', -60);
  const lines = [
    { id: 'tow', ownerId: h.player.id, targetId: load.id },
    { id: 'couple', ownerId: anchor.id, targetId: load.id },
    { id: 'hook', ownerId: raider.id, targetId: h.player.id },
  ];
  const cut = [];
  const attachments = {
    listForEntity: (id) => lines.filter((l) => !cut.includes(l.id) && (l.ownerId === id || l.targetId === id)),
    breakAttachment: (line) => { cut.push(line.id); return { ok: true }; },
  };
  h.world.registry = { get: (name) => (name === 'ships' ? h.ships : name === 'combat' ? { kernel: { attachments } } : null) };
  h.state.player.tether = { ...h.state.player.tether, active: true, targetId: load.id };
  const gap = { x: load.pos.x - h.player.pos.x, z: load.pos.z - h.player.pos.z };
  completeJump(h, 'drive');
  assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
  const after = { x: load.pos.x - h.player.pos.x, z: load.pos.z - h.player.pos.z };
  assert.deepEqual([after.x, after.z].map(Math.round), [gap.x, gap.z].map(Math.round), 'the load arrives on the line, where it hung');
  assert.equal(load.homeSectorId, 'sector_ceres_belt', 'the sector left behind no longer owns it');
  assert.deepEqual(cut.sort(), ['couple', 'hook'], 'only the tow crosses');
});
