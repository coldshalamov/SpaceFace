import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { movingRadiationGate } from '../src/core/uniqueWreckComplications.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { programSeedFor, uniqueWreckById } from '../src/data/uniqueWrecks.js';
import { makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { world as worldPrototype } from '../src/systems/world.js';
import { bindJumpDenialToasts } from '../src/ui/toasts.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';

function flight(seed = 9871) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.player.ownedShips = [{ defId: 'ship_drifter', fittings: [] }];
  state.player.activeShipIndex = 0;
  const bus = createBus();
  const helpers = {};
  const shipSystem = Object.create(ships);
  const world = Object.create(worldPrototype);
  const ctx = { state, bus, helpers, registry: new Map([['ships', shipSystem]]) };
  Object.create(core).init(ctx);
  shipSystem.init(ctx);
  world.init(ctx);
  const player = helpers.spawnEntity(makeShipEntitySpec('ship_drifter', {
    isPlayer: true, fittings: [], player: state.player,
  }));
  state.playerId = player.id;
  state.world.currentSectorId = HELIOS;
  world._resolveShipModules();
  const toasts = [];
  bus.on('toast', p => toasts.push(p));
  return { state, bus, world, player, toasts };
}

function load(bus) {
  bus.emit('save:restoring', { slot: 'quick', source: 'save:restore:1' });
}

test('the first blocked Lighthouse ping after a rewind speaks again, once per surge', () => {
  const { state, world, bus, toasts } = flight(7);
  const wreck = uniqueWreckById('wreck_isc_lighthouse');
  state.player.uniqueWrecks = { programSeed: programSeedFor(state.meta.seed) };
  function blockedPing(time) {
    state.world.currentSectorId = wreck.sectorId;
    state.simTime = time;
    const gate = movingRadiationGate(state, { wreckId: wreck.id }, wreck);
    assert.equal(gate.allowed, false);
    bus.emit('uniqueWreck:scanBlocked', {
      wreckId: wreck.id, sectorId: wreck.sectorId, phase: 'rumored',
      reason: gate.reason, radiationPhase: gate.phase, nextOpenAt: gate.nextOpenAt,
    });
  }
  const warnings = () => toasts.filter(p => p.text.startsWith('The burn is roaring'));
  blockedPing(500);
  assert.equal(warnings().length, 1);
  load(bus);
  blockedPing(10);
  blockedPing(10);
  assert.equal(warnings().length, 2);
  world.newGame();
  blockedPing(10);
  assert.equal(warnings().length, 3, 'a new run at the same time has its own warning');
  blockedPing(9);
  assert.equal(warnings().length, 4, 'a clock rewind alone invalidates the future warning');
});

test('loading or starting a new campaign cancels a chart Sweep in flight', () => {
  for (const reset of ['load', 'New Game']) {
    const { state, world, bus, toasts } = flight();
    const completed = [];
    bus.on('scan:completed', p => completed.push(p));
    bus.emit('world:requestSectorScan', {});
    world.update(1, state);
    if (reset === 'load') load(bus);
    else world.newGame();
    world.enterSector(CERES);
    world.update(2.1, state);
    assert.equal(completed.length, 0, reset);
    assert.ok(!toasts.some(p => p.text.startsWith('Sector scanned')), reset);

    bus.emit('world:requestSectorScan', {});
    world.update(2.1, state);
    assert.deepEqual(completed, [{ targetId: null }], 'a fresh Sweep still finishes');
    assert.ok(toasts.some(p => p.text.startsWith('Sector scanned')));
  }
});

test('zone descriptions stay heard on load and speak again in a new campaign', () => {
  const { state, world, bus, player, toasts } = flight();
  const zone = zonesForSector(CERES).find(z => z.id === 'zone_ceres_derelict');
  function visit() {
    state.world.currentSectorId = CERES;
    Object.assign(player.pos, sectorLocalToGlobalForSector(zone.center, CERES));
    world._tickZoneLabel(state);
    Object.assign(player.pos, sectorLocalToGlobalForSector({ x: 0, z: 0 }, CERES));
    world._tickZoneLabel(state);
  }
  const descriptions = () => toasts.filter(p => p.text === zone.reason && p.ttl === 6);
  visit();
  assert.equal(descriptions().length, 1);
  load(bus);
  visit();
  assert.equal(descriptions().length, 1);
  world.newGame();
  visit();
  assert.equal(descriptions().length, 2);
});

test('requesting another jump after a drive arrival gives the remaining cooldown', () => {
  const { state, world, bus, toasts } = flight();
  bindJumpDenialToasts(bus, () => state);
  bus.emit('world:requestJump', { targetSectorId: CERES, via: 'drive' });
  assert.equal(state.jump.state, 'CHARGING');
  world._tickCharging(state.jump.chargeNeeded, state);
  for (let i = 0; i < 256 && state.jump.state === 'JUMPING'; i++) world._tickJumping(1.2, state);
  assert.equal(state.world.currentSectorId, CERES);
  assert.equal(state.jump.state, 'COOLDOWN');
  const aborts = [];
  bus.on('jump:chargeAbort', p => aborts.push(p));
  bus.emit('world:requestJump', { targetSectorId: HELIOS, via: 'drive' });
  assert.deepEqual(aborts, [{ reason: 'cooldown', cooldownS: 6 }]);
  assert.ok(toasts.some(p => p.text === 'Drive cooling — 6s'));
});
