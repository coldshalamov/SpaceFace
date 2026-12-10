// fh2-feel-environment-machine-kill-word: a machine kill with player provenance (R11)
// stamps its word on the one `swarm:word` surface — kind hero, room-pay multiplier shown.
// Live producer: the Foundry start press bites through survivalArena._crushBody
// (combat:crushed { toyId, attackerId }) and the combat kernel's entity:killed; the
// swarmJuice detector joins them. An unmoved hull is shoved, never bitten, and stays silent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { swarmMachineKillWord } from '../src/data/swarmJuice.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

const DT = 1 / 60;

test('machine word rows: press id, furnace, crusher, billet; unknown stays silent', () => {
  assert.equal(swarmMachineKillWord({ machineId: 'foundry_start_press_ram' }), 'PRESSED');
  assert.equal(swarmMachineKillWord({ machineKind: 'furnace' }), 'FURNACE');
  assert.equal(swarmMachineKillWord({ machineId: 'foundry_furnace' }), 'FURNACE');
  assert.equal(swarmMachineKillWord({ machineKind: 'crusher' }), 'CRUSHED');
  assert.equal(swarmMachineKillWord({ machineId: 'some_billet_feed' }), 'FLATTENED');
  assert.equal(swarmMachineKillWord({ cause: 'crusher' }), 'CRUSHED');
  assert.equal(swarmMachineKillWord({ machineId: 'shutter_rail_1' }), null);
  assert.equal(swarmMachineKillWord({}), null);
});

function boot() {
  const hall = planFoundryHall({ at: { x: 700, z: -650 } });
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: hall.start }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  const rewards = Object.create(survivalRewards);
  rewards.init(ctx);
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    bus.emit('entity:killed', {
      id: victim.id, killerId,
      presentation: buildKillPresentationReceipt(state, victim, killerId, lethal),
    });
  });
  const toys = planFoundryToys({
    phase: 'idle', at: hall.at, lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4, hall,
  });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0, _deferredFields: [],
  });
  const ram = toys.find((toy) => toy.ram === true);
  assert.ok(ram, 'the start press installs its ram');

  const words = [];
  bus.on('swarm:word', (p) => words.push(p));
  swarmJuice.init(ctx);
  swarmJuiceHud.init({ state, bus, helpers: {} });
  if (!swarmJuiceHud._dom) swarmJuiceHud._dom = {};
  swarmJuiceHud._popupPool = Array.from({ length: 6 }, () => ({ hidden: true, dataset: {}, style: {} }));
  const cleanup = () => { swarmJuice.destroy(); swarmJuiceHud.destroy(); rewards.destroy(); };
  return { hall, state, bus, pilot, room, ram, words, cleanup };
}

function wasp(state, id, pos) {
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  state.entities.set(id, enemy);
  return enemy;
}

function enterSurge(state, ram) {
  state.simTime = ram.firstWarningDelayS + ram.cycle.warningS + 0.2;
  state.tick = Math.round(state.simTime * 60);
  noteSwarmPilotAction(state);
}

test('a hull thrown into the start press dies PRESSED on the word surface, x2.5 shown', (t) => {
  const { state, pilot, room, ram, words, cleanup } = boot();
  t.after(cleanup);
  pilot.pos = { ...ram.anvil };
  const thrown = wasp(state, 2, ram.anvil);
  enterSurge(state, ram);
  recordImpulseProvenance(thrown, {
    actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900,
  });
  room._tickToys(DT, state);
  assert.equal(thrown.alive, false, 'the press took the thrown hull');
  assert.deepEqual(words.map((w) => [w.word, w.kind, w.mult, w.machineId]),
    [['PRESSED', 'hero', 2.5, 'foundry_start_press_ram']],
    'one hero machine word with the room-pay multiplier; the bitten pilot stays silent');
  assert.equal(words[0].pos.x, ram.anvil.x);
  assert.equal(words[0].pos.z, ram.anvil.z);
  assert.deepEqual(swarmJuiceHud._popups.map((r) => r.node.textContent), ['PRESSED x2.5'],
    'the stencilled word surface shows it at the machine');
});

test('an idle hull nobody moved is shoved in the surge and gets no word', (t) => {
  const { state, pilot, room, ram, words, cleanup } = boot();
  t.after(cleanup);
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const idle = wasp(state, 3, ram.anvil);
  idle.vel = { x: 0, z: 40 };
  enterSurge(state, ram);
  room._tickToys(DT, state);
  assert.equal(idle.alive, true, 'R11: in Swarm a machine kills only what the pilot put under it');
  assert.deepEqual(words, [], 'no provenance, no word');
});

test('a heavy hull bitten but not killed, shot dead ticks later, gets no machine word', (t) => {
  const { state, bus, pilot, room, ram, words, cleanup } = boot();
  t.after(cleanup);
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const heavy = { ...makeEnemySpawnSpec('bruiser_brawler', 1, ram.anvil), id: 4, alive: true };
  Object.assign(heavy.data, { runCohort: 'survival', runWave: 1 });
  resolvePhysicsBodySpec(heavy); // materialize the physics body the arena reads
  heavy.physicsBody.mass = 200;
  heavy.physicsBody.revision = (heavy.physicsBody.revision || 0) + 1;
  heavy.hull = 1000;
  heavy.hullMax = 1000;
  state.entities.set(heavy.id, heavy);
  const bites = [];
  bus.on('combat:crushed', (p) => bites.push(p));
  enterSurge(state, ram);
  recordImpulseProvenance(heavy, {
    actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900,
  });
  room._tickToys(DT, state);
  const bite = bites.find((row) => row.entityId === heavy.id);
  assert.ok(bite, 'the press bit the heavy hull');
  assert.equal(bite.attackerId, pilot.id, 'bite carries player provenance');
  assert.equal(heavy.alive, true, 'the bite only wounded the heavy hull (mass cap below its hull)');
  assert.deepEqual(words, [], 'a non-lethal bite speaks no word');

  // The pilot finishes it by hand half a second later.
  state.tick += 30;
  state.simTime += 0.5;
  heavy.alive = false;
  bus.emit('entity:killed', {
    id: heavy.id, killerId: pilot.id, pos: { ...heavy.pos },
    presentation: buildKillPresentationReceipt(state, heavy, pilot.id, null),
  });
  assert.deepEqual(words.filter((word) => word.cause === 'machine'), [],
    'a stale bite receipt must not crown a later gun kill PRESSED x2.5');
});
