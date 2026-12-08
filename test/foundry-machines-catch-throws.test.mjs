// fh2 foundry-machines-catch-throws, built on the CX-181 §2 A — one law for the Foundry's killing machine: the start press is a crusher toy
// with a body. A surge and a body centre inside `anvilRadius` is the verdict; the bite is
// `_crushBody`, the same terrain-crumple reading the tenth-round crusher uses, credited to
// whoever set the body moving. The withdrawn draft (a stageKillers stamp on every press plus
// hearth/smelter thermal fields) is gone; these tests pin the law that replaced it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { foundryMachinePhase } from '../src/data/foundryMachineCycle.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_ROOM_KILL_PAY, killXpFor, survivalRewards } from '../src/systems/survivalRewards.js';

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
  const awards = [];
  const chips = [];
  const kills = [];
  const rewards = Object.create(survivalRewards);
  rewards.init(ctx);
  bus.on('run:awardRequested', payload => { if (payload.reason === 'kill') awards.push(payload); });
  bus.on('loot:drop', payload => { if (payload.source === 'kill_burst') chips.push(...payload.items); });
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    const receipt = { id: victim.id, killerId, presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) };
    kills.push(receipt);
    bus.emit('entity:killed', receipt);
  });
  const toys = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4, hall });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0,
    // The opening lesson's room still is irrelevant here: the ram is a machine, so it runs.
    _deferredFields: [],
  });
  const ram = toys.find(toy => toy.ram === true);
  assert.ok(ram, 'the start press installs its ram');
  return { hall, state, bus, pilot, room, ram, awards, chips, kills, rewards };
}

function wasp(state, id, pos) {
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  state.entities.set(id, enemy);
  return enemy;
}

function enterSurge(state, ram, seconds = 0.2) {
  state.simTime = ram.firstWarningDelayS + ram.cycle.warningS + seconds;
  state.tick = Math.round(state.simTime * 60);
  // The pilot has taken the controls (the throw): the opening cohort's input hold is spent.
  noteSwarmPilotAction(state);
}

function stepIntoSurge({ state, room, ram, seconds = 0.2 }) {
  enterSurge(state, ram, seconds);
  room._tickToys(DT, state);
}


function reaver(state, id, pos, vel) {
  const enemy = { ...makeEnemySpawnSpec('reaver_pirate', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  enemy.vel = { x: vel.x, z: vel.z };
  state.entities.set(id, enemy);
  return enemy;
}

const STARTS = [
  ['flying in at 700 WU/s', 700, 0],
  ['skidding in at 150 WU/s after a landing', 150, 0],
  ['resting just inside the footprint after a throw', 0, 0],
  ['resting inside the footprint at a different height', 0, 14],
];

for (const [label, speed, height] of STARTS) {
  test(`the press catches a Reaver ${label} and the room pays 2.5x`, (t) => {
    const { state, pilot, room, ram, awards, kills, rewards } = boot();
    t.after(() => rewards.destroy());
    pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
    const start = { x: ram.anvil.x, y: height, z: ram.anvil.z - (speed > 0 ? 8 : 0) };
    start.x += ram.anvilRadius * 0.5;
    const body = reaver(state, 7, start, { x: 0, z: speed });
    enterSurge(state, ram);
    recordImpulseProvenance(body, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
    room._tickToys(DT, state);
    assert.equal(body.alive, false, 'the machine takes him');
    assert.equal(kills[0]?.killerId, pilot.id);
    
    assert.ok(['The arena', 'Thrown mass'].includes(awards[0]?.causePhrase), `a room phrase: ${awards[0]?.causePhrase}`);
    assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY)]);
  });
}

test('a Reaver nobody has moved is not killed by the press (R11)', (t) => {
  const { state, pilot, room, ram, kills, rewards } = boot();
  t.after(() => rewards.destroy());
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const idle = reaver(state, 8, ram.anvil, { x: 0, z: 0 });
  enterSurge(state, ram);
  room._tickToys(DT, state);
  assert.equal(idle.alive, true, 'an idle hull is never a free kill');
  assert.equal(kills.length, 0);
});

test('a cone crusher bites a body that rests inside its reach, whatever its height', () => {
  const toy = { id: 'crusher_cone', kind: 'crusher', pos: { x: 0, z: 0 }, anvil: { x: 0, z: -40 },
    radius: 120, strength: 240, dir: { x: 0, z: -1 }, cycle: { warningS: 1, surgeS: 3, calmS: 1 } };
  for (const y of [0, 14]) {
    let body = { pos: { x: 0, y, z: -10 }, vel: { x: 0, z: 0 }, mass: 60, radius: 18 };
    let crushed = false;
    for (let i = 0; i < 180 && !crushed; i++) {
      const next = stepCrusher(toy, body, 1.2 + i * DT, DT);
      body = { ...body, pos: { ...next.pos, y }, vel: next.vel };
      crushed = next.crushed;
    }
    assert.ok(crushed, `a rested hull at height ${y} is carried into the anvil and bitten`);
  }
});
