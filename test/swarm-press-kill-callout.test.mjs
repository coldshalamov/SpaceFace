// CX-fh2-fix-press-kill-callout: a clean first Foundry press kill gets its PRESSED
// stencil, and a gun finisher the tick after a non-lethal bite does not steal it.
// Live producer: survivalArena._tickToys -> _crushBody (combat:crushed) through the
// real combat kernel's entity:killed; swarmJuice joins them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

const DT = 1 / 60;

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
  const combatSystem = Object.create(combat);
  combatSystem.init(ctx);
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
  swarmJuiceHud.init({ state, bus, helpers: { worldToScreen: () => ({ x: 600, y: 400, onScreen: true }) } });
  swarmJuiceHud._popupPool = Array.from({ length: 6 }, () => ({ hidden: true, dataset: {}, style: {} }));
  const cleanup = () => { swarmJuice.destroy(); swarmJuiceHud.destroy(); rewards.destroy(); };
  return { hall, state, bus, pilot, room, ram, words, combatSystem, cleanup };
}

function wasp(state, id, pos) {
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  state.entities.set(id, enemy);
  return enemy;
}

function heavy(state, id, pos) {
  const enemy = { ...makeEnemySpawnSpec('bruiser_brawler', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  resolvePhysicsBodySpec(enemy); // materialize the physics body the arena reads
  enemy.physicsBody.mass = 200;
  enemy.physicsBody.revision = (enemy.physicsBody.revision || 0) + 1;
  enemy.hull = 1000;
  enemy.hullMax = 1000;
  state.entities.set(id, enemy);
  return enemy;
}

function enterSurge(state, ram) {
  state.simTime = ram.firstWarningDelayS + ram.cycle.warningS + 0.2;
  state.tick = Math.round(state.simTime * 60);
  noteSwarmPilotAction(state);
}

test('a clean first press kill reads PRESSED x2.5 on the body, no multi needed', (t) => {
  const { state, pilot, room, ram, words, cleanup } = boot();
  t.after(cleanup);
  pilot.pos = { ...ram.anvil };
  const thrown = wasp(state, 2, ram.anvil);
  enterSurge(state, ram);
  recordImpulseProvenance(thrown, {
    actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900,
  });
  room._tickToys(DT, state);
  assert.equal(thrown.alive, false, 'the press took the thrown hull on its own');
  state.tick += 1;
  state.simTime += DT;
  swarmJuice.update(DT, state);
  assert.deepEqual(words.map((w) => [w.word, w.kind, w.mult, w.machineId, w.cause]),
    [['PRESSED', 'multi', 2.5, 'foundry_start_press_ram', 'machine']]);
  assert.equal(words[0].pos.x, ram.anvil.x);
  assert.equal(words[0].pos.z, ram.anvil.z);
  swarmJuiceHud._paintImpactPopups(words[0].atS, false);
  assert.deepEqual(swarmJuiceHud._popups.filter((r) => r.kind !== 'score').map((r) => r.node.textContent),
    ['PRESSED x2.5']);
});

test('a heavy hull bitten on one tick and shot dead the next keeps its gun word, not PRESSED', (t) => {
  const { state, pilot, room, ram, words, combatSystem, cleanup } = boot();
  t.after(cleanup);
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const victim = heavy(state, 4, ram.anvil);
  enterSurge(state, ram);
  const away = { x: ram.anvil.x + 160, z: ram.anvil.z };
  combatSystem.kill(wasp(state, 10, away), pilot.id, { origin: { kind: 'weapon' } });
  combatSystem.kill(wasp(state, 11, away), pilot.id, { origin: { kind: 'weapon' } });
  recordImpulseProvenance(victim, {
    actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900,
  });
  room._tickToys(DT, state);
  assert.equal(victim.alive, true, 'the bite only wounded the heavy hull');

  state.tick += 1;
  state.simTime += DT;
  combatSystem.kill(victim, pilot.id, { origin: { kind: 'weapon' } });
  assert.equal(victim.alive, false, 'the gun finished it the next tick');
  state.tick += 1;
  state.simTime += DT;
  swarmJuice.update(DT, state);
  assert.deepEqual(words.map((w) => w.word), ['TRIPLE'],
    'the stale bite must not rename the gun multi PRESSED x2.5');
  assert.deepEqual(words.filter((w) => w.cause === 'machine'), []);
});
