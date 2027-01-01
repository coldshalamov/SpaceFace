// INFERENCE WF-15 — the arena hazard the physics turns into a weapon.
// The survival rooms' crusher computed a `crushed` verdict every tick (surge jaws + anvil
// reach + crumple-speed closing) and survivalArena threw it away: the bark promised "clear
// the jaws" and nothing ever happened. The bite is now the terrain-crumple law's own reading,
// routed through the combat kernel, credited to whoever set the body moving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { crusherPhase, stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { resolveCollisionLaw, TERRAIN_CRUMPLE_LAW, recordImpulseProvenance } from '../src/combat/impulseKernel.js';

// The hostile terrain crumple is a branch of the one collision law now.
const terrainCrumpleDamage = (speed, mass) => resolveCollisionLaw({ closingSpeed: speed, mass }).damage;

const TOY = { id: 'crusher_a1', kind: 'crusher', pos: { x: 0, z: 0 }, anvil: { x: 0, z: -40 },
  radius: 72, strength: 1, dir: { x: 0, z: -1 } };

function boot() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 120;
  state.tick = 7200;
  state.run = state.run && typeof state.run === 'object' ? state.run : {};
  state.run.arenaId = 'arena_test';
  state.combat = state.combat && typeof state.combat === 'object' ? state.combat : { entities: {} };
  const bus = createBus();
  const player = { id: 'pilot', type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: -20 }, vel: { x: 0, z: -60 }, hull: 200, hullMax: 200,
    data: {}, mass: 20, radius: 8 };
  state.entities.set('pilot', player);
  state.playerId = 'pilot';
  const ctx = { state, bus, helpers: {} };
  const room = Object.create(survivalArena);
  room.ctx = ctx;
  room.bus = bus;
  return { state, bus, player, room };
}

const crushAt = (speed) => ({ crushed: true, speed, phase: 'surge', dist: 10,
  pos: { x: 0, z: -30 }, vel: { x: 0, z: -speed } });

test('the crumple law reading: capped at the reference mass, zero under the scrape floor', () => {
  assert.equal(terrainCrumpleDamage(20, 16), 0, 'under the threshold it is a scrape, not a crumple');
  assert.equal(terrainCrumpleDamage(60, 16), TERRAIN_CRUMPLE_LAW.maxDamage,
    'a reference-mass hull at 60 WU/s hits the law cap');
  const light = terrainCrumpleDamage(45, 60);
  assert.ok(light > 0 && light < TERRAIN_CRUMPLE_LAW.maxDamage,
    'a heavier hull takes the inverse-mass fraction, not the cap');
});

test('the jaws bite: damage lands through the combat kernel and the receipt is spoken', () => {
  const { state, bus, room } = boot();
  const victim = { id: 51, type: 'ship', alive: true, team: 3,
    pos: { x: 0, z: -30 }, vel: { x: 0, z: -60 }, hull: 300, hullMax: 300,
    mass: 40, radius: 10, data: {} };
  state.entities.set(51, victim);
  const receipts = [];
  bus.on('combat:crushed', (p) => receipts.push(p));

  room._crushBody(victim, TOY, crushAt(60), state);

  assert.ok(receipts.length === 1, 'one crush receipt');
  assert.ok(receipts[0].damage > 0, 'the receipt carries the law reading');
  assert.ok(victim.hull < 300, 'the hull actually lost points through the kernel');
  assert.equal(receipts[0].attackerId, 'arena_test', 'no shover: the room itself is the actor');

  const hullAfterFirst = victim.hull;
  room._crushBody(victim, TOY, crushAt(60), state);
  assert.ok(receipts.length === 1, 'the half-second grind cooldown holds');
  assert.equal(victim.hull, hullAfterFirst, 'no double receipt inside the cooldown');
});

test('a hull the pilot threw into the jaws is the pilot kill', () => {
  const { state, bus, room, player } = boot();
  const victim = { id: 52, type: 'ship', alive: true, team: 3,
    pos: { x: 0, z: -30 }, vel: { x: 0, z: -60 }, hull: 60, hullMax: 60,
    mass: 16, radius: 10, data: {} };
  state.entities.set(52, victim);
  // The same provenance the collision law reads: the pilot set this hull moving.
  recordImpulseProvenance(victim, { actorId: player.id, weaponId: 'massline',
    tag: 'massline_throw', appliedTick: state.tick - 10, magnitude: 900 });

  const kills = [];
  bus.on('entity:killed', (p) => kills.push(p));
  room._crushBody(victim, TOY, crushAt(60), state);

  assert.ok(kills.length >= 1, 'the crumpled hull dies');
  const kill = kills.find((k) => k.id === 52);
  assert.ok(kill, 'the kill receipt names the victim');
  assert.equal(kill.killerId, 'pilot', 'the shover keeps the kill');
  assert.equal(victim.alive, false);
});

test('the room never crumples the pilot', () => {
  const { state, bus, room, player } = boot();
  const receipts = [];
  bus.on('combat:crushed', (p) => receipts.push(p));
  room._crushBody(player, TOY, crushAt(60), state);
  assert.equal(receipts.length, 0, 'no crush receipt for the player');
  assert.equal(player.hull, 200, 'the jaws shove the pilot, they never bite them');
});

test('the Foundry ram uses its translated throat and waits twelve sim seconds to warn in round one', () => {
  const hall = planFoundryHall({ at: { x: 850, z: -340 } });
  const toys = wave => planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave, seed: 4242, hall });
  const press = hall.presses.find(row => row.id === 'foundry_start_press');
  const toy = toys(1).find(row => row.id === 'foundry_start_press_ram');
  assert.equal(toy.pressId, press.id);
  assert.deepEqual(toy.anvil, press.pos);
  assert.deepEqual(toy.pos, { x: press.pos.x, z: press.pos.z - 46 });
  assert.equal(toy.radius, 60);
  assert.equal(toy.strength, 240);
  assert.equal(toys(1).some(row => row.id === 'foundry_crusher'), false);
  // Since 497d50affb all twenty shop jaws ride the hall clock: wave 10 adds the crusher's own jaw.
  assert.equal(toys(10).filter(row => row.kind === 'crusher' && row.shop).length, 20);
  assert.equal(toys(10).some(row => row.id === 'foundry_crusher'), true);
  assert.equal(toys(10).filter(row => row.kind === 'crusher').length, 22);
  assert.equal(crusherPhase(toys(2).find(row => row.ram), 19).phase, 'warning');
  assert.deepEqual([11.99, 12, 13.49, 13.5, 14.49, 14.5, 19]
    .map(time => crusherPhase(toy, time).phase),
  ['calm', 'warning', 'warning', 'surge', 'surge', 'calm', 'warning']);
  const body = { pos: press.pos, vel: { x: 0, z: 0 }, mass: 16, radius: 12 };
  assert.equal(stepCrusher(toy, body, 13.49).crushed, false);
  assert.equal(stepCrusher(toy, body, 13.5).crushed, true, 'the ram stamps the anvil even when the body is still');
  const outside = { ...body, pos: { x: press.pos.x + toy.trap.bedHalfX + 0.01, z: press.pos.z } };
  assert.equal(stepCrusher(toy, outside, 13.5).crushed, false, 'the actual body center must be inside the anvil');
});

test('the start press kills a level-one Wasp at the first whole ram speed and bites the pilot once per stamp', () => {
  const hall = planFoundryHall();
  const toy = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4242, hall })
    .find(row => row.ram);
  function strike(ramSpeedWuS) {
    const { state, bus, room } = boot();
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
    const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: toy.anvil }), id: 'pilot', alive: true };
    const wasp = { ...makeEnemySpawnSpec('wasp_swarmer', 1, toy.anvil), id: 52, alive: true };
    state.entities.set(pilot.id, pilot);
    state.entities.set(wasp.id, wasp);
    noteSwarmPilotAction(state);
    room._toys = [{ ...toy, ramSpeedWuS }];
    room._installedAt = state.simTime;
    room._hall = { hall, machineStartedAt: state.simTime };
    room._deferredFields = [];
    state.tick += 818;
    state.simTime += 818 / 60;
    recordImpulseProvenance(wasp, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
    const bites = [], kills = [];
    bus.on('combat:crushed', receipt => bites.push(receipt));
    bus.on('entity:killed', receipt => kills.push(receipt));
    room._tickToys(1 / 60, state);
    state.tick += 40;
    state.simTime += 40 / 60;
    room._tickToys(1 / 60, state);
    return { pilot, wasp, bites, kills };
  }
  assert.equal(strike(TERRAIN_CRUMPLE_LAW.threshold).wasp.alive, true, 'a stamp at the crumple threshold is a scrape: the machine takes nothing below it');
  const result = strike(toy.ramSpeedWuS);
  assert.equal(result.wasp.alive, false);
  assert.equal(result.kills.find(row => row.id === result.wasp.id)?.killerId, result.pilot.id);
  assert.ok(result.pilot.hull >= result.pilot.hullMax * 0.55);
  assert.equal(result.bites.filter(row => row.entityId === result.pilot.id).length, 1);
});
