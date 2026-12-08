// CX-181 §2 A — one law for the Foundry's killing machine: the start press is a crusher toy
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
import { planFoundryHall } from '../src/data/foundryHall.js';
import { foundryMachinePhase } from '../src/data/foundryMachineCycle.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { killXpFor, survivalRewards } from '../src/systems/survivalRewards.js';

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

test('a Wasp thrown into the start press on a surge dies, the pilot keeps 55% hull, and the room pays 2.5x', (t) => {
  const { hall, state, bus, pilot, room, ram, awards, chips, kills, rewards } = boot();
  // The ram is the press's own law, not a machine-rect stamp: the numbers are the plan's.
  assert.equal(ram.kind, 'crusher');
  // 46 WU: the start press's trap stroke (FOUNDRY_PRESS_TRAP.anvilRadius, 58c9e1c5159, R13-6) is the whole bed, on purpose.
  assert.equal(ram.anvilRadius, 46);
  assert.equal(ram.radius, 60);
  assert.equal(ram.strength, 240);
  assert.deepEqual(ram.anvil, { x: hall.at.x, z: hall.at.z + 430 });
  assert.deepEqual(ram.pos, { x: hall.at.x, z: hall.at.z + 384 });
  assert.deepEqual(ram.dir, { x: 0, z: 1 });

  pilot.pos = { ...ram.anvil };
  const thrown = wasp(state, 2, ram.anvil);
  enterSurge(state, ram);
  // Provenance the collision law reads: the pilot threw this hull into the throat.
  recordImpulseProvenance(thrown, { actorId: pilot.id, tag: 'massline_throw',
    appliedTick: state.tick, magnitude: 900 });
  const bites = [];
  bus.on('combat:crushed', receipt => bites.push(receipt));

  room._tickToys(DT, state);

  assert.equal(thrown.alive, false, 'the thrown Wasp is crushed');
  assert.deepEqual(kills.map(kill => [kill.id, kill.killerId]), [[thrown.id, pilot.id]],
    'the pilot owns the kill through the throw provenance');
  assert.ok(pilot.alive && pilot.hull >= pilot.hullMax * 0.55,
    `the pilot keeps at least 55% hull (${pilot.hull.toFixed(1)}/${pilot.hullMax})`);
  assert.equal(bites.filter(row => row.entityId === pilot.id).length, 1,
    'the jaws catch the pilot too, once per stamp');
  assert.equal(bites.filter(row => row.entityId === thrown.id).length, 1);

  assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * 2.5)],
    'the room kill pays 2.5x experience');
  assert.deepEqual(chips.map(row => row.credits),
    [Math.round(thrown.data.stuntThreat.credits * rewards._creditScale(state.run) * 2.5)],
    'the room kill pays 2.5x Scrap');
  t.diagnostic(`pilot hull ${pilot.hull.toFixed(2)}/${pilot.hullMax} (${(100 * pilot.hull / pilot.hullMax).toFixed(1)}%); `
    + `Wasp crush ${bites.find(row => row.entityId === thrown.id)?.damage.toFixed(2)}; `
    + `paid XP ${awards[0]?.xp}, Scrap ${chips[0]?.credits}`);
  rewards.destroy();
});

test('the ram bites by anvilRadius, not by the press machine rectangle', () => {
  const { state, pilot, room, ram } = boot();
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const moved = (id, pos) => { const e = wasp(state, id, pos); recordImpulseProvenance(e, { actorId: pilot.id, tag: 'massline_throw', appliedTick: Math.round((ram.firstWarningDelayS + ram.cycle.warningS + 0.2) * 60), magnitude: 900 }); return e; };
  // Just past the anvil's 46 WU reach from its centre.
  const justOutside = moved(3, { x: ram.anvil.x + ram.anvilRadius + 0.01, z: ram.anvil.z });
  const justInside = moved(4, { x: ram.anvil.x - ram.anvilRadius + 0.5, z: ram.anvil.z });
  stepIntoSurge({ state, room, ram });
  assert.equal(justOutside.alive, true,
    'a pilot-moved body the press’s rectangle covers but the anvil does not must survive');
  assert.equal(justInside.alive, false, 'a pilot-moved body inside the anvil reach dies');
});

test('the start press pays the room bounty for a cannon-assisted Wasp kill', (t) => {
  const { state, pilot, room, ram, awards, chips, kills, rewards } = boot();
  t.after(() => rewards.destroy());
  const target = wasp(state, 5, ram.anvil);
  const cannon = WEAPONS.find(weapon => weapon.id === 'wpn_concussion_cannon_s');
  enterSurge(state, ram);
  // The authored cannon hit is the pilot's most recent push. The press delivers the lethal hit.
  recordImpulseProvenance(target, { actorId: pilot.id, weaponId: cannon.id,
    tag: cannon.impulseProvenance, appliedTick: state.tick - 1, magnitude: cannon.impulsePerHit });

  room._tickToys(DT, state);

  assert.equal(target.alive, false);
  assert.equal(kills[0]?.killerId, pilot.id);
  assert.equal(kills[0]?.presentation.cause, 'terrain_collision');
  assert.equal(kills[0]?.presentation.surface, null);
  assert.equal(awards[0]?.causePhrase, 'The arena');
  assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * 2.5)]);
  assert.deepEqual(chips.map(row => row.credits),
    [Math.round(target.data.stuntThreat.credits * rewards._creditScale(state.run) * 2.5)]);
});

test('the start press bite uses current center and fixed ram speed for edge and parallel motion', () => {
  function strike(offsetX, velocityZ, id, moved = true) {
    const { state, bus, room, ram, rewards, pilot } = boot();
    const victim = wasp(state, id, { x: ram.anvil.x + offsetX, z: ram.anvil.z });
    victim.vel = { x: 0, z: velocityZ };
    const bites = [];
    bus.on('combat:crushed', receipt => bites.push(receipt));
    enterSurge(state, ram);
    if (moved) recordImpulseProvenance(victim, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
    room._tickToys(DT, state);
    rewards.destroy();
    return { victim, bite: bites.find(row => row.entityId === victim.id) ?? null, ram };
  }

  const edge = strike(46, 0, 20);
  assert.ok(edge.bite, 'a pilot-moved body center exactly on the 46 WU edge is bitten');
  const outside = strike(46.01, 0, 21);
  assert.equal(outside.bite, null, 'a current center outside 46 WU is not bitten');
  const idle = strike(0, 0, 24, false);
  assert.equal(idle.bite, null, 'an idle Wasp nobody moved is shoved, never bitten');
  const parallel = strike(0, 30, 22);
  const opposite = strike(0, -30, 23);
  assert.ok(parallel.bite && opposite.bite, 'both motion directions are bitten');
  assert.equal(parallel.bite.speed, edge.bite.speed);
  assert.equal(opposite.bite.speed, edge.bite.speed);
  assert.equal(parallel.bite.damage, edge.bite.damage);
  assert.equal(opposite.bite.damage, edge.bite.damage);
  assert.equal(edge.bite.speed, edge.ram.ramSpeedWuS);
});

test('the hearth keeps its drawn cycle but deals no thermal damage in Swarm', () => {
  const { hall, state, room } = boot();
  const hearth = hall.machines.find(row => row.kind === 'hearth');
  assert.equal(foundryMachinePhase(hearth, 19.49), null);
  assert.equal(foundryMachinePhase(hearth, 19.5).phase, 'warning');
  assert.equal(foundryMachinePhase(hearth, 20).phase, 'surge');
  assert.equal(foundryMachinePhase(hearth, 21.5), null);

  const bystander = wasp(state, 4, { x: hall.at.x, z: hall.at.z });
  state.simTime = 20.5;
  state.tick = Math.round(state.simTime * 60);
  room._tickToys(DT, state);
  assert.equal(bystander.alive, true, 'the hearth is a furnace mouth, not a thermal field');
  assert.equal(bystander.hull, bystander.hullMax, 'no heat damage was routed');
});

test('a hull thrown with telekinesis dies in the bite, and a hull flying under its own thrust at 40 WU/s survives the stamp', () => {
  const tk = boot();
  const thrown = wasp(tk.state, 30, tk.ram.anvil);
  enterSurge(tk.state, tk.ram);
  // What the telekinesis system records for every hull a cast moves.
  recordImpulseProvenance(thrown, { actorId: tk.pilot.id, weaponId: null, tag: 'telekinesis',
    appliedTick: tk.state.tick, magnitude: 400 });
  tk.room._tickToys(DT, tk.state);
  assert.equal(thrown.alive, false, 'a telekinesis throw into the press is the pilot kill');
  assert.equal(tk.kills.find(kill => kill.id === thrown.id)?.killerId, tk.pilot.id);
  tk.rewards.destroy();

  const own = boot();
  const flier = wasp(own.state, 31, own.ram.anvil);
  flier.vel = { x: 0, z: 40 };
  enterSurge(own.state, own.ram);
  own.room._tickToys(DT, own.state);
  assert.equal(flier.alive, true, 'enemies that fly in under their own power are shoved, not killed');
  own.rewards.destroy();
});
