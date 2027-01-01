import { createImpactHit } from '../src/combat/damage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildDamageReadout,
  buildDefeatReceipt,
  buildRecoveryPlan,
  formatDefeatCause,
  recoveryCostQuote,
} from '../src/combat/playerDefeat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { protectedStationAt } from '../src/ai/engagementAuthority.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { SHIPS } from '../src/data/ships.js';
import { addCargo } from '../src/systems/cargo.js';
import { combat, UNDOCK_INVULN_S } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';
import { gameOverScreen } from '../src/ui/screens/gameOver.js';

function vec(x, z) {
  return {
    x, y: 0, z,
    copy(other) { this.x = other.x; this.y = other.y || 0; this.z = other.z; return this; },
  };
}

function makePlayer() {
  return {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    pos: vec(0, 0),
    prevPos: vec(0, 0),
    vel: vec(12, -4),
    rot: 0,
    flags: {},
    data: { defId: 'ship_kestrel' },
    hull: 0,
    hullMax: 140,
    armorHp: 0,
    armorMax: 30,
    shield: 0,
    shieldMax: 55,
    cap: 0,
    capMax: 80,
  };
}

function makeState() {
  const player = makePlayer();
  const attacker = {
    id: 9,
    type: 'ship',
    alive: true,
    team: 1,
    factionId: 'faction_reach',
    pos: vec(0, 80),
    data: { defId: 'ship_drifter', lootTableId: 'reaver_pirate', shipClass: 'gunship' },
  };
  return {
    tick: 300,
    simTime: 5,
    playerId: 1,
    meta: { seed: 47 },
    settings: { gameplay: { difficulty: 'standard' } },
    content: {},
    input: { fire: true, moveX: 1, moveZ: 1, boost: true, actions: { tetherFire: true } },
    player: {
      credits: 5000,
      insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: 'station_helios' },
      ownedShips: [{ defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s'] }],
      activeShipIndex: 0,
      cargo: {
        items: { cmdty_ore_iron: 5, story_sample_47a: 1 },
        usedVolume: 5,
        usedMass: 6,
        capVolume: 40,
        capMass: 100,
      },
    },
    story: { persistentCargo: ['story_sample_47a'] },
    entities: new Map([[1, player], [9, attacker]]),
    entityList: [player, attacker],
    world: {
      currentSectorId: 'sector_helios_prime',
      activeSector: { stations: [{ stationId: 'station_helios', pos: { x: 320, z: -80 } }] },
    },
  };
}

test('damage readout names direction, attacker, weapon, layer, subsystem, and resulting vitals', () => {
  const state = makeState();
  const readout = buildDamageReadout(state, {
    targetId: 1,
    attackerId: 9,
    weaponId: 'wpn_autocannon_s',
    dominantLayer: 'armor',
    subsystemId: 'drive',
    after: { shield: 0, shieldMax: 55, armor: 18, armorMax: 30, hull: 112, hullMax: 140 },
  });

  assert.deepEqual(readout, {
    direction: 'STARBOARD',
    attacker: 'Reaver Pirate',
    weapon: 'Autocannon S',
    layer: 'ARMOR',
    subsystem: 'DRIVE',
    shieldPct: 0,
    armorPct: 60,
    hullPct: 80,
    text: 'STARBOARD · Reaver Pirate · Autocannon S · ARMOR · DRIVE',
  });
});

test('live combat damage carries maxima required for truthful percentages', () => {
  const state = makeState();
  const player = state.entities.get(1);
  player.hull = 100;
  player.shield = 20;
  player.armorHp = 30;
  const events = [];
  const bus = {
    on() { return () => {}; },
    emit(event, payload) { events.push({ event, payload }); },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  combat.onHit(createImpactHit({
    targetId: 1,
    ownerId: 9,
    damage: 4,
    damageType: 'kinetic',
    weaponId: 'wpn_autocannon_s',
    pos: { x: 0, z: 0 },
  }));
  const damage = events.find((entry) => entry.event === 'combat:damage').payload;
  assert.equal(damage.after.shieldMax, 55);
  assert.equal(damage.after.armorMax, 30);
  assert.equal(damage.after.hullMax, 140);
  assert.equal(damage.weaponId, 'wpn_autocannon_s');
});

test('direct combat routing rejects damage while the player is dock-protected', () => {
  const state = makeState();
  state.ui = { docked: true };
  state.entities.get(1).flags = { docked: false, invuln: false };
  const events = [];
  const bus = {
    on() { return () => {}; },
    emit(event, payload) { events.push({ event, payload }); },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const player = state.entities.get(1);
  const beforeHull = player.hull;
  const result = combat.ensureKernel().routeDamage({
    attackerId: 9,
    targetId: player.id,
    packet: scalarHitToDamagePacket({ damage: 80, damageType: 'kinetic', pos: player.pos }),
    origin: { kind: 'test', id: 'direct-docked-route' },
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'target_docked');
  assert.equal(player.hull, beforeHull);
  assert.equal(events.some((entry) => entry.event === 'combat:damage'), false);
});

test('undocking grants the intentional eight-second grace and expires on simulation time', () => {
  const state = makeState();
  const bus = {
    on() { return () => {}; },
    emit() {},
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const player = state.entities.get(1);

  combat.setPlayerDocked(true);
  combat.setPlayerDocked(false);
  const expiresAt = state.simTime + UNDOCK_INVULN_S;
  state.entityIndex = { ships: [player] };
  assert.equal(UNDOCK_INVULN_S, 8);
  assert.equal(player.flags.invuln, true);
  assert.equal(player._invulnUntil, expiresAt);

  state.simTime = expiresAt - 1 / 60;
  combat.update(1 / 60, state);
  assert.equal(player.flags.invuln, true, 'grace remains active until its full duration elapses');
  state.simTime = expiresAt;
  combat.update(1 / 60, state);
  assert.equal(player.flags.invuln, false, 'grace expires exactly on deterministic simulation time');
});

test('recovery plan returns to last lawful dock with a starter-safe deductible and persistent cargo protection', () => {
  const state = makeState();
  const plan = buildRecoveryPlan(state, state.entities.get(1));

  assert.equal(plan.stationId, 'station_helios');
  assert.equal(plan.stationName, 'Helios Station');
  assert.equal(plan.costCr, 500);
  assert.equal(plan.insuranceStatus, 'STARTER RECOVERY · 500 CR DEDUCTIBLE');
  assert.deepEqual(plan.cargoLosses, [{ commodityId: 'cmdty_ore_iron', qty: 2 }]);
  assert.equal(plan.cargoLostQty, 2);
  assert.equal(plan.persistentCargoProtected, 1);
});

test('lethal cause identifies attacker, weapon, layer, and context without generic unknown loss', () => {
  const state = makeState();
  const cause = formatDefeatCause(state, {
    killerId: 9,
    weaponId: 'wpn_autocannon_s',
    dominantLayer: 'hull',
    context: 'projectile',
  });
  assert.equal(cause, 'Reaver Pirate · Crimson Reach · Autocannon S · hull breach · Projectile');
});

test('defeat receipt preserves source faction, fatal summary, direction, subsystem, and truthful layer percentages', () => {
  const state = makeState();
  const receipt = buildDefeatReceipt(state, state.entities.get(1), 9, {
    origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
    result: {
      dominantLayer: 'hull',
      subsystemId: 'drive',
      after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
    },
  });
  assert.equal(receipt.direction, 'STARBOARD');
  assert.equal(receipt.subsystemId, 'drive');
  assert.deepEqual(receipt.source, {
    kind: 'contact',
    entityId: 9,
    label: 'Reaver Pirate',
    factionId: 'faction_reach',
    faction: 'Crimson Reach',
  });
  assert.equal(
    receipt.fatalSummary,
    'Final hit from Reaver Pirate (Crimson Reach) · Autocannon S · starboard hull breach.',
  );
  assert.deepEqual(receipt.vitalsPct, { shield: 0, armor: 0, hull: 0 });
});

test('environmental loss does not fabricate an unknown weapon', () => {
  const state = makeState();
  assert.equal(
    formatDefeatCause(state, { killerId: null, dominantLayer: 'hull', context: 'collision' }),
    'Environmental hazard · hull breach · Collision',
  );

  const receipt = buildDefeatReceipt(state, state.entities.get(1), null, {
    origin: { kind: 'deep_core_gas', asteroidId: 44 },
    result: {
      dominantLayer: 'hull',
      after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
    },
  });
  assert.deepEqual(receipt.source, {
    kind: 'environment', entityId: null, label: 'Deep-core gas pocket', factionId: null, faction: null,
  });
  assert.equal(receipt.weaponId, null);
  assert.equal(receipt.weapon, null);
  assert.equal(receipt.fatalSummary, 'Deep-core gas pocket breached the hull.');
});

test('unknown missing contacts remain explicit instead of being mislabeled as environmental', () => {
  const state = makeState();
  state.entities.delete(9);
  const receipt = buildDefeatReceipt(state, state.entities.get(1), 9, {
    origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
    result: { dominantLayer: 'hull' },
  });
  assert.equal(receipt.source.kind, 'unknown');
  assert.equal(receipt.source.label, 'Unknown contact');
  assert.equal(receipt.fatalSummary, 'Final hit from Unknown contact · Autocannon S · unknown hull breach.');
});

test('recovery quote never claims a larger charge than the economy can collect', () => {
  const state = makeState();
  state.player.credits = 125;
  const plan = buildRecoveryPlan(state, state.entities.get(1));
  assert.equal(plan.quotedCostCr, 500);
  assert.equal(plan.costCr, 125);
  assert.equal(plan.hardshipCoveredCr, 375);
});

test('insurance quote distinguishes insured deductible from uninsured hull share', () => {
  const state = makeState();
  state.player.credits = 50000;
  state.player.ownedShips[0].defId = 'ship_pelican';
  state.entities.get(1).data.defId = 'ship_pelican';
  state.player.insurance.insuredModules = false;
  let plan = buildRecoveryPlan(state, state.entities.get(1));
  assert.equal(plan.quotedCostCr, 6000);
  assert.equal(plan.costCr, 6000);
  assert.equal(plan.insuranceStatus, 'UNINSURED · 40% HULL SHARE');

  state.player.insurance.insuredModules = true;
  plan = buildRecoveryPlan(state, state.entities.get(1));
  assert.equal(plan.quotedCostCr, 500);
  assert.equal(plan.costCr, 500);
  assert.equal(plan.insuranceStatus, 'INSURED · COVERED 5,500 CR');
});

test('recoveryCostQuote prices the active hull the plan will charge', () => {
  const uninsured = { rate: 0.6, deductibleCr: 500, insuredModules: false };
  const insured = { ...uninsured, insuredModules: true };

  const pelican = recoveryCostQuote('ship_pelican', uninsured);
  assert.equal(pelican.uninsuredCostCr, 6000);
  assert.equal(pelican.insuredCostCr, 500);
  assert.equal(pelican.coveredCostCr, 5500);
  assert.equal(pelican.starter, false);

  const kestrel = recoveryCostQuote('ship_kestrel', uninsured);
  assert.equal(kestrel.uninsuredCostCr, 500);
  assert.equal(kestrel.insuredCostCr, 500);
  assert.equal(kestrel.coveredCostCr, 0);
  assert.equal(kestrel.starter, true);

  const drifter = recoveryCostQuote('ship_drifter', insured);
  const hullShare = Math.round(SHIPS.find(ship => ship.id === 'ship_drifter').price * (1 - insured.rate));
  assert.equal(drifter.uninsuredCostCr, hullShare);
  assert.equal(drifter.insuredCostCr, 500);
  assert.equal(drifter.coveredCostCr, hullShare - insured.deductibleCr);

  const state = makeState();
  state.player.credits = 50000;
  for (const [defId, ins] of [['ship_pelican', uninsured], ['ship_pelican', insured], ['ship_kestrel', uninsured]]) {
    state.player.ownedShips[0].defId = defId;
    state.entities.get(1).data.defId = defId;
    state.player.insurance = { ...ins };
    const plan = buildRecoveryPlan(state, state.entities.get(1));
    const quote = recoveryCostQuote(defId, ins);
    assert.equal(plan.quotedCostCr, quote.insured ? quote.insuredCostCr : quote.uninsuredCostCr, `${defId}/${ins.insuredModules}`);
  }
});

test('standard death freezes once, emits one recoverable defeat, and applies consequences only after retry intent', () => {
  const state = makeState();
  const events = [];
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const player = state.entities.get(1);
  const lethal = {
    origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
    packet: { source: { weaponId: 'wpn_autocannon_s' } },
    result: { dominantLayer: 'hull' },
  };

  combat.kill(player, 9, lethal);
  combat.kill(player, 9, lethal);

  assert.equal(events.filter((e) => e.event === 'player:death').length, 1);
  assert.equal(events.filter((e) => e.event === 'game:over').length, 1);
  assert.equal(events.filter((e) => e.event === 'player:respawn').length, 0);
  assert.equal(player.alive, false);
  assert.equal(player.vel.x, 0);
  assert.equal(player.vel.z, 0);
  assert.equal(events.find((e) => e.event === 'game:over').payload.recoverable, true);

  bus.emit('player:recoveryRequested', { source: 'after_action' });
  bus.emit('player:recoveryRequested', { source: 'duplicate' });

  assert.equal(events.filter((e) => e.event === 'player:respawn').length, 1);
  assert.equal(events.filter((e) => e.event === 'economy:chargeCredits').length, 1);
  assert.equal(player.alive, true);
  assert.equal(player.pos.x, 460, 'recovery uses a collision-clear berth beside the station');
  assert.equal(player.pos.z, -80);
  assert.equal(player.flags.invuln, false, 'recovery does not conceal unsafe placement with invulnerability');
  assert.equal(player._invulnUntil, null);
  assert.equal(protectedStationAt(state, player)?.stationId, 'station_helios',
    'the berth is safe because it is inside lawful engagement authority, not because damage is disabled');
  assert.equal(player.hull, player.hullMax);
  assert.equal(player.armorHp, player.armorMax);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 3);
  assert.equal(state.player.cargo.items.story_sample_47a, 1);
  assert.equal(state.combat.lastPlayerDefeat, null);
});

test('after-action recovery starts manual flight without a burn or a tap from the defeated hull', () => {
  const state = makeState();
  state.mode = 'flight';
  state.input.aimWorld = { x: 0, z: 0 };
  state.input.mouseNdc = { x: 0, y: 0 };
  state.input.pointerScreen = { x: 0, y: 0, active: false };
  const player = state.entities.get(state.playerId);
  const bus = createBus();
  const flightInput = Object.create(input);
  const combatOwner = Object.create(combat);
  const ctx = { state, bus, helpers: {}, registry: { get() { return null; } } };
  const tapTravel = () => flightInput.ingestLaneDomEvent({ type: 'wheelVerb', action: 'travelBurn', phase: 'tap' });

  try {
    flightInput.init(ctx);
    combatOwner.init(ctx);
    tapTravel();
    flightInput.ingestLaneDomEvent({ type: 'blur' });
    for (let i = 0; i < 120; i++) flightInput.update(1 / 60, state);
    assert.equal(state.input.travelDrive.state, 'engaged', 'a completed tap survives a simple blur');

    tapTravel();
    combatOwner.kill(player, 9, { origin: { kind: 'weapon', id: 'wpn_autocannon_s' } });
    assert.equal(player.alive, false);
    bus.emit('player:recoveryRequested', { source: 'after_action' });
    assert.equal(player.alive, true);
    flightInput.update(1 / 60, state);
    assert.deepEqual({ drive: state.input.travelDrive.state, pressed: state.input.actions.travelBurn },
      { drive: 'off', pressed: false });

    tapTravel();
    flightInput.update(1 / 60, state);
    assert.equal(state.input.travelDrive.state, 'spooling', 'the recovered hull accepts a fresh input');
  } finally {
    flightInput.destroy();
  }
});

test('Continue re-arms recovery from lastPlayerDefeat when the in-memory latch was lost', () => {
  const state = makeState();
  const events = [];
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const player = state.entities.get(1);

  combat.kill(player, 9, { origin: { kind: 'weapon', id: 'wpn_autocannon_s' } });
  assert.equal(player.alive, false);
  assert.ok(state.combat.lastPlayerDefeat, 'after-action receipt is durable');
  // Simulate the player-facing bug: UI still has lastPlayerDefeat, but combat dropped the latch.
  combat._pendingPlayerRecovery = null;

  bus.emit('player:recoveryRequested', { source: 'after_action' });

  assert.equal(events.filter((e) => e.event === 'player:respawn').length, 1,
    'Continue must recover from the receipt when the wreck is still present');
  assert.equal(player.alive, true);
  assert.equal(state.combat.lastPlayerDefeat, null);
  assert.equal(events.filter((e) => e.event === 'player:recoveryFailed').length, 0);
});

test('recovery without a wreck surfaces a toast instead of a silent no-op', () => {
  const state = makeState();
  const events = [];
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });

  bus.emit('player:recoveryRequested', { source: 'after_action' });

  assert.equal(events.filter((e) => e.event === 'player:respawn').length, 0);
  const failed = events.find((e) => e.event === 'player:recoveryFailed');
  assert.ok(failed, 'combat must publish a recovery failure signal');
  assert.equal(failed.payload.reason, 'no_pending_defeat');
  const toast = events.find((e) => e.event === 'toast');
  assert.ok(toast, 'player must get visible feedback');
  assert.match(String(toast.payload.text || ''), /Recovery/i);
  assert.equal(toast.payload.kind, 'error');
});

test('every recoverable difficulty waits for explicit recovery before respawning', () => {
  for (const difficulty of ['casual', 'standard', 'veteran']) {
    const state = makeState();
    state.settings.gameplay.difficulty = difficulty;
    const events = [];
    const listeners = new Map();
    const bus = {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        return () => {};
      },
      emit(event, payload) {
        events.push({ event, payload });
        for (const fn of listeners.get(event) || []) fn(payload);
      },
    };
    combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
    const player = state.entities.get(1);

    combat.kill(player, 9, { origin: { kind: 'weapon', id: 'wpn_autocannon_s' } });
    assert.equal(events.filter((entry) => entry.event === 'player:respawn').length, 0,
      `${difficulty} defeat waits for player choice`);
    assert.equal(events.find((entry) => entry.event === 'game:over').payload.recoverable, true);
    assert.equal(player.alive, false);

    bus.emit('player:recoveryRequested', { source: 'after_action' });
    assert.equal(events.filter((entry) => entry.event === 'player:respawn').length, 1,
      `${difficulty} recovery choice respawns exactly once`);
    assert.equal(player.alive, true);
  }
});

test('Ironman remains final and idempotent', () => {
  const state = makeState();
  state.settings.gameplay.difficulty = 'ironman';
  state.combat = {};
  const events = [];
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const player = state.entities.get(1);
  combat.kill(player, 9, { origin: { kind: 'weapon', id: 'wpn_autocannon_s' } });
  combat.kill(player, 9, { origin: { kind: 'weapon', id: 'wpn_autocannon_s' } });
  bus.emit('player:recoveryRequested', {});

  assert.equal(events.filter((entry) => entry.event === 'player:death').length, 1);
  assert.equal(events.filter((entry) => entry.event === 'game:over').length, 1);
  assert.equal(events.filter((entry) => entry.event === 'player:respawn').length, 0);
  const gameOver = events.find((entry) => entry.event === 'game:over').payload;
  assert.equal(gameOver.recoverable, false);
  assert.equal(state.combat.lastPlayerDefeat.schemaVersion, 1);
  assert.equal(state.combat.lastPlayerDefeat.killerId, 9);
  assert.deepEqual(state.combat.lastPlayerDefeat, gameOver.receipt,
    'Ironman retains the exact final defeat receipt consumed by the run-over screen');
  assert.equal(player.alive, false);
});

test('new-game recovery without a remembered station still chooses the lawful Helios dock', () => {
  const state = makeState();
  state.player.insurance.lastStationId = null;
  const plan = buildRecoveryPlan(state, state.entities.get(1));
  assert.equal(plan.stationId, 'station_helios');
  assert.equal(plan.stationName, 'Helios Station');
});

test('cross-sector recovery asks the world owner to enter the last lawful dock sector before placement', () => {
  const state = makeState();
  state.player.insurance.lastStationId = 'station_ceres';
  let entered = null;
  const world = {
    enterSector(sectorId, options) {
      entered = { sectorId, options };
      state.world.currentSectorId = sectorId;
      state.world.activeSector = {
        stations: [{ stationId: 'station_ceres', pos: { x: -900, z: 240 } }],
      };
      return state.world.activeSector;
    },
  };
  combat.state = state;
  combat.registry = { get(name) { return name === 'world' ? world : null; } };
  combat.bus = { emit() {} };
  const wreck = state.entities.get(1);
  wreck.alive = false;
  wreck.flags.defeated = true;
  const plan = buildRecoveryPlan(state, wreck);

  assert.equal(plan.sectorId, 'sector_ceres_belt');
  assert.equal(combat.restorePlayerAtRecoveryDock(wreck, plan), true);
  assert.equal(entered.sectorId, 'sector_ceres_belt');
  assert.equal(entered.options.via, 'recovery');
  assert.equal(state.entities.get(1).pos.x, -760);
  assert.equal(state.entities.get(1).pos.z, 240);
});

test('a superseded recovery keeps the wreck and money intact until the pilot can retry', t => {
  const sim = createSimulation({ seed: 47, systems: [world, economy, combat], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const ship = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 0, z: 0 } }));
  state.playerId = ship.id;
  const worldOwner = sim.registry.get('world');
  const combatOwner = sim.registry.get('combat');
  worldOwner.enterSector('sector_helios_prime');
  state.player.insurance.lastStationId = 'station_ceres';
  state.player.credits = 5000;
  assert.equal(addCargo(state, 'cmdty_ore_iron', 6), 6);
  combatOwner.kill(ship, null, { origin: { kind: 'hazard_radiation' } });
  const defeat = state.combat.lastPlayerDefeat;
  assert.equal(defeat.recovery.stationId, 'station_ceres');
  const respawns = [];
  const failures = [];
  bus.on('player:respawn', receipt => respawns.push(receipt));
  bus.on('player:recoveryFailed', receipt => failures.push(receipt.reason));
  const stop = bus.on('sector:exit', () => {
    stop();
    worldOwner.enterSector('sector_tethys_junction');
  });

  bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(state.world.currentSectorId, 'sector_tethys_junction');
  assert.equal(ship.alive, false);
  assert.equal(ship.flags.defeated, true);
  assert.equal(state.combat.lastPlayerDefeat, defeat);
  assert.equal(state.player.credits, 5000);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 6);
  assert.equal(respawns.length, 0);
  assert.deepEqual(failures, ['recovery_failed']);

  // With no live boss target, the retry option falls back to the same lawful berth.
  bus.emit('player:recoveryRequested', { source: 'after_action', plan: 'boss_staging' });
  assert.equal(state.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(state.entities.get(state.playerId), ship);
  assert.equal(ship.alive, true);
  assert.equal(ship.hull, ship.hullMax);
  const berth = state.world.activeSector.stations.find(station => station.stationId === 'station_ceres');
  assert.deepEqual({ x: ship.pos.x, z: ship.pos.z }, { x: berth.pos.x + 140, z: berth.pos.z });
  assert.deepEqual({ x: ship.vel.x, z: ship.vel.z }, { x: 0, z: 0 });
  assert.equal(ship.flags.defeated, undefined);
  assert.equal(ship.flags.docked, undefined);
  assert.equal(state.player.credits, 4500);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 3);
  assert.equal(state.combat.lastPlayerDefeat, null);
  assert.equal(respawns.length, 1);
  assert.equal(respawns[0].stationId, 'station_ceres');
});

test('recovery never resurrects a dock latch on the revived hull', () => {
  // Dock → death edges: every live kill path is dock-guarded, but nothing else cleared
  // flags.docked off a recovered hull — a revive that kept it would leave the ship
  // permanently dock-protected and flight-controls-dead (no dock:undocked ever follows).
  const state = makeState();
  combat.state = state;
  combat.registry = { get() { return null; } };
  combat.bus = { emit() {} };
  const player = state.entities.get(1);
  player.flags.docked = true;
  player.flags.defeated = true;
  player.flags.invuln = true;
  combat.restorePlayerAtRecoveryDock(player, { stationId: 'station_helios', sectorId: null });
  assert.equal('docked' in player.flags, false, 'the revived hull must not carry a dock latch');
  assert.equal('defeated' in player.flags, false);
  assert.equal(player.flags.invuln, false);
  assert.equal(player.alive, true);
});

test('after-action screen offers recovery-berth continue and load routes with pointer and focus semantics', () => {
  const source = readFileSync(new URL('../src/ui/screens/gameOver.js', import.meta.url), 'utf8');
  assert.match(source, /Return to dock/);
  assert.match(source, /player:recoveryRequested/);
  assert.match(source, /player:recoveryFailed/);
  assert.match(source, /Load earlier save/);
  assert.match(source, /receipt\.cause/);
  assert.match(source, /_defaultButton/);
  assert.match(source, /data:\s*\{\s*locked:\s*true\s*\}/);
});

test('combat recovery path re-arms from the durable receipt and never silently no-ops', () => {
  const source = readFileSync(new URL('../src/systems/combat.js', import.meta.url), 'utf8');
  assert.match(source, /rearmPendingRecoveryFromReceipt/);
  assert.match(source, /notifyRecoveryFailure/);
  assert.match(source, /player:recoveryFailed/);
  assert.match(source, /toast/);
});

test('after-action DOM locks focus, emits retry intent, and only closes on successful respawn', () => {
  const previousDocument = globalThis.document;
  const document = new FakeDocument();
  globalThis.document = document;
  try {
    const state = makeState();
    state.combat = {
      lastPlayerDefeat: buildDefeatReceipt(state, state.entities.get(1), 9, {
        origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
        result: {
          dominantLayer: 'hull', subsystemId: 'drive',
          after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
        },
      }),
    };
    const events = [];
    const listeners = new Map();
    const bus = {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        return () => {};
      },
      emit(event, payload) {
        events.push({ event, payload });
        for (const fn of listeners.get(event) || []) fn(payload);
      },
    };
    let popped = 0;
    const pushed = [];
    const manager = {
      top() { return 'gameOver'; },
      popScreen() { popped++; },
      pushScreen(id) { pushed.push(id); },
    };
    const root = document.createElement('div');
    const ctx = {
      state, bus, screenManager: manager,
      telemetry: { getSessionStats() { return { deathLog: [] }; } },
    };

    gameOverScreen.mount(root, ctx);
    gameOverScreen.onShow(ctx);
    assert.equal(root.getAttribute('role'), 'dialog');
    assert.equal(root.getAttribute('aria-modal'), 'true');
    assert.equal(document.activeElement, gameOverScreen._retryButton);
    // Five ore plus one protected sample. The tow leaves three ore as well as the sample.
    assert.match(gameOverScreen._recoveryEl.innerHTML, /Up to 2 units of cargo lost on return\. 1 unit protected\./);
    assert.doesNotMatch(gameOverScreen._recoveryEl.innerHTML, /1 unit kept/);

    state.ui = { readEverythingFired: true };
    gameOverScreen.refresh(ctx);
    assert.equal(gameOverScreen._channelEl.hidden, false);
    assert.match(gameOverScreen._channelEl.textContent, /The channel noticed/);
    const receipt = state.combat.lastPlayerDefeat;
    const quote = receipt.recovery;
    delete receipt.recovery;
    gameOverScreen.refresh(ctx);
    assert.match(gameOverScreen._recoveryEl.innerHTML, /Cargo loss calculated on return/);
    receipt.recovery = { ...quote, cargoLostQty: 0, cargoLosses: [] };
    gameOverScreen.refresh(ctx);
    assert.match(gameOverScreen._recoveryEl.innerHTML, /No cargo lost/);
    receipt.recovery = quote;
    gameOverScreen.refresh(ctx);

    gameOverScreen._retryButton.click();
    assert.equal(events.filter((entry) => entry.event === 'player:recoveryRequested').length, 1);
    assert.equal(popped, 0, 'retry intent cannot dismiss the locked modal before combat confirms success');

    bus.emit('player:respawn', { stationId: 'station_helios' });
    assert.equal(popped, 1);
    assert.equal(events.filter((entry) => entry.event === 'game:over:dismissed').length, 1);

    gameOverScreen._loadButton.click();
    assert.deepEqual(pushed, ['saveLoad']);

    // Main Menu uses the same authoritative exit intent as Pause.
    // This publishes the worker's menu edge before the modal stack is closed.
    gameOverScreen._menuButton.click();
    const menuExit = events.filter((entry) => entry.event === 'game:exitToMenu');
    assert.deepEqual(menuExit.map((entry) => entry.payload), [{ source: 'game-over' }]);
    assert.deepEqual(events.slice(-2).map((entry) => entry.event), [
      'game:exitToMenu', 'game:over:dismissed',
    ]);
    assert.deepEqual(pushed, ['saveLoad', 'mainMenu']);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('player:respawn dismisses Game Over even when another modal is stacked above it', () => {
  const previousDocument = globalThis.document;
  const document = new FakeDocument();
  globalThis.document = document;
  try {
    const state = makeState();
    state.ui = { screenStack: ['gameOver', 'saveLoad'] };
    state.combat = {
      lastPlayerDefeat: buildDefeatReceipt(state, state.entities.get(1), 9, {
        origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
        result: {
          dominantLayer: 'hull',
          after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
        },
      }),
    };
    const events = [];
    const listeners = new Map();
    const bus = {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        return () => {};
      },
      emit(event, payload) {
        events.push({ event, payload });
        for (const fn of listeners.get(event) || []) fn(payload);
      },
    };
    const stack = state.ui.screenStack;
    const manager = {
      top() { return stack.length ? stack[stack.length - 1] : null; },
      popScreen() { return stack.length ? stack.pop() : null; },
      pushScreen(id) { stack.push(id); },
    };
    const root = document.createElement('div');
    const ctx = {
      state, bus, screenManager: manager,
      telemetry: { getSessionStats() { return { deathLog: [] }; } },
    };

    gameOverScreen.mount(root, ctx);
    assert.notEqual(manager.top(), 'gameOver', 'nested modal sits above Game Over');
    bus.emit('player:respawn', { stationId: 'station_helios' });
    assert.equal(events.filter((entry) => entry.event === 'game:over:dismissed').length, 1);
    assert.ok(!stack.includes('gameOver'));
    assert.deepEqual(stack, []);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('player:respawn also clears modals stacked beneath Game Over (death during pause)', () => {
  // Regression: gameOver pushed on top of an open pause/station/chart left that modal
  // mounted after the recovery-berth continue — ui:pausing-screen stayed latched, the
  // sim stayed frozen, and flight input stayed fenced. Respawn must resolve to flight,
  // so the whole modal stack leaves, not only gameOver-and-above.
  const previousDocument = globalThis.document;
  const document = new FakeDocument();
  globalThis.document = document;
  try {
    const state = makeState();
    state.ui = { screenStack: ['pause', 'gameOver'] };
    state.combat = {
      lastPlayerDefeat: buildDefeatReceipt(state, state.entities.get(1), 9, {
        origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
        result: {
          dominantLayer: 'hull',
          after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
        },
      }),
    };
    const events = [];
    const listeners = new Map();
    const bus = {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        return () => {};
      },
      emit(event, payload) {
        events.push({ event, payload });
        for (const fn of listeners.get(event) || []) fn(payload);
      },
    };
    const stack = state.ui.screenStack;
    const manager = {
      top() { return stack.length ? stack[stack.length - 1] : null; },
      popScreen() { return stack.length ? stack.pop() : null; },
      pushScreen(id) { stack.push(id); },
    };
    const root = document.createElement('div');
    const ctx = {
      state, bus, screenManager: manager,
      telemetry: { getSessionStats() { return { deathLog: [] }; } },
    };

    gameOverScreen.mount(root, ctx);
    assert.equal(manager.top(), 'gameOver', 'death modal sits over the interrupted pause');
    bus.emit('player:respawn', { stationId: 'station_helios' });
    assert.equal(events.filter((entry) => entry.event === 'game:over:dismissed').length, 1);
    assert.deepEqual(stack, [], 'no modal survives the recovery respawn — pause cannot hold the sim frozen');
  } finally {
    globalThis.document = previousDocument;
  }
});

test('player:respawn prefers the manager closeAll pass when one is available', () => {
  // The real screen manager owns onHide/focus/syncPause bookkeeping; the drain fallback is
  // for harness managers only. closeAll must run once and empty the stack.
  const previousDocument = globalThis.document;
  const document = new FakeDocument();
  globalThis.document = document;
  try {
    const state = makeState();
    state.ui = { screenStack: ['pause', 'gameOver'] };
    state.combat = {
      lastPlayerDefeat: buildDefeatReceipt(state, state.entities.get(1), 9, {
        origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
        result: {
          dominantLayer: 'hull',
          after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 0, hullMax: 140 },
        },
      }),
    };
    const events = [];
    const listeners = new Map();
    const bus = {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        return () => {};
      },
      emit(event, payload) {
        events.push({ event, payload });
        for (const fn of listeners.get(event) || []) fn(payload);
      },
    };
    const stack = state.ui.screenStack;
    let closeAllCalls = 0;
    let popCalls = 0;
    const manager = {
      top() { return stack.length ? stack[stack.length - 1] : null; },
      popScreen() { popCalls += 1; return stack.length ? stack.pop() : null; },
      pushScreen(id) { stack.push(id); },
      closeAll() { closeAllCalls += 1; stack.length = 0; },
    };
    const root = document.createElement('div');
    const ctx = {
      state, bus, screenManager: manager,
      telemetry: { getSessionStats() { return { deathLog: [] }; } },
    };

    gameOverScreen.mount(root, ctx);
    bus.emit('player:respawn', { stationId: 'station_helios' });
    assert.equal(closeAllCalls, 1, 'the manager-owned teardown ran once');
    assert.equal(popCalls, 0, 'closeAll replaces the manual pop drain');
    assert.deepEqual(stack, []);
    assert.equal(events.filter((entry) => entry.event === 'game:over:dismissed').length, 1);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('loading or starting a run clears the death autosave gate', () => {
  const source = readFileSync(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8');
  assert.match(source, /bus\.on\('save:loaded',\s*clearPlayerDeathGate\)/);
  assert.match(source, /bus\.on\('game:started',\s*clearPlayerDeathGate\)/);
});

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
}

class FakeElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.classList = new FakeClassList();
    this.dataset = {};
    this.style = {};
    this.hidden = false;
    this.textContent = '';
    this.innerHTML = '';
    this.id = '';
  }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener(event, fn) { this.listeners.set(event, fn); }
  click() { const fn = this.listeners.get('click'); if (fn) fn({ currentTarget: this }); }
  focus() { this.ownerDocument.activeElement = this; }
}

class FakeDocument {
  constructor() {
    this.activeElement = null;
    this.head = new FakeElement(this, 'head');
  }
  createElement(tagName) { return new FakeElement(this, tagName); }
  getElementById(id) {
    const stack = [...this.head.children];
    while (stack.length) {
      const item = stack.pop();
      if (item.id === id) return item;
      stack.push(...item.children);
    }
    return null;
  }
}
