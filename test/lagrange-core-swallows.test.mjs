// fh2 lagrange-throat-swallows: the collapsed core is always on. A hostile hull whose centre holds
// inside the throat for 0.25 s is consumed and the room pays; a loose rock is consumed silently;
// the pilot drains instead of dying; a towed totem is shoved back out and never pays.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_ROOM_KILL_PAY, killXpFor, survivalRewards } from '../src/systems/survivalRewards.js';
import {
  LAGRANGE_ARENA_ID, LAGRANGE_THROAT_RADIUS, lagrangeInnerThroat, planLagrangeSpaceInstall,
} from '../src/systems/lagrangeCrucible.js';

const DT = 1 / 60;

function boot() {
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: LAGRANGE_ARENA_ID, wave: 1, phase: 'active' });
  const bus = createBus();
  const removed = [];
  const ctx = { state, bus, helpers: { removeEntity: (id) => { removed.push(id); const e = state.entities.get(id); if (e) e.alive = false; return true; } } };
  const throat = lagrangeInnerThroat({ x: 0, z: 0 });
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: { x: throat.center.x + 700, z: throat.center.z } }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  const awards = [];
  const kills = [];
  const swallowed = [];
  const rewards = Object.create(survivalRewards);
  rewards.init(ctx);
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push(p); });
  bus.on('lagrange:swallowed', p => swallowed.push(p));
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    const receipt = { id: victim.id, killerId, presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) };
    kills.push(receipt);
    bus.emit('entity:killed', receipt);
  });
  const install = planLagrangeSpaceInstall({ arenaPhase: 'shutter_slow', at: { x: 0, z: 0 } });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _toys: [...install.toys, install.innerThroat], _installedAt: 0, _deferredFields: null,
  });
  noteSwarmPilotAction(state);
  return { state, pilot, room, throat, install, awards, kills, swallowed, removed, rewards };
}

function reaver(state, id, pos, vel) {
  const enemy = { ...makeEnemySpawnSpec('reaver_pirate', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  enemy.vel = { x: vel.x, z: vel.z };
  state.entities.set(id, enemy);
  return enemy;
}

function run(room, state, seconds) {
  for (let i = 0; i < Math.ceil(seconds / DT); i++) {
    state.tick += 1;
    state.simTime += DT;
    room._tickToys(DT, state);
  }
}

test('the throat is installed as an always-on swallowing well, not a third field slot', () => {
  const { throat, install } = boot();
  assert.equal(throat.swallow, true);
  assert.equal(throat.fieldKind, 'well');
  assert.equal(throat.radius, LAGRANGE_THROAT_RADIUS);
  assert.equal(install.fields.length, 2);
  assert.equal(install.toys.includes(throat), false);
});

test('a thrown Reaver held in the throat is consumed, the room pays 2.5x, and the swallow is announced', (t) => {
  const { state, pilot, room, throat, awards, kills, swallowed, rewards } = boot();
  t.after(() => rewards.destroy());
  const body = reaver(state, 7, { x: throat.center.x + 60, y: 0, z: throat.center.z }, { x: -400, z: 0 });
  recordImpulseProvenance(body, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  run(room, state, 0.2);
  assert.equal(body.alive, true, 'not before the 0.25 s dwell');
  run(room, state, 0.2);
  assert.equal(body.alive, false, 'the throat takes him');
  assert.equal(kills[0]?.killerId, pilot.id);
  assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY)]);
  assert.equal(swallowed.length, 1);
  assert.deepEqual([swallowed[0].id, swallowed[0].cause], [7, 'environment']);
  assert.ok(swallowed[0].mass > 0);
  // The renderer draws the throat's stretch-and-flare from these three; without them a hull goes under in silence.
  for (const axis of ['x', 'z', 'scale']) assert.ok(Number.isFinite(swallowed[0][axis]), `the swallow says where it happened: finite ${axis}`);
});

test('a Reaver nobody has moved is not a free kill (R11)', (t) => {
  const { state, room, throat, kills, rewards } = boot();
  t.after(() => rewards.destroy());
  const idle = reaver(state, 8, { x: throat.center.x + 60, y: 0, z: throat.center.z }, { x: 0, z: 0 });
  run(room, state, 0.4);
  assert.equal(idle.alive, true);
  assert.equal(kills.length, 0);
});

test('a loose asteroid in the throat is removed silently', (t) => {
  const { state, room, throat, swallowed, removed, awards, rewards } = boot();
  t.after(() => rewards.destroy());
  const rock = { id: 30, type: 'asteroid', alive: true, pos: { x: throat.center.x + 40, y: 0, z: throat.center.z },
    vel: { x: 0, z: 0 }, radius: 30, mass: 400, data: {} };
  state.entities.set(rock.id, rock);
  state.entityList = [rock];
  run(room, state, 0.4);
  assert.equal(rock.alive, false);
  assert.deepEqual(removed, [30]);
  assert.equal(awards.length, 0);
  assert.equal(swallowed[0]?.id, 30);
});

test('the pilot in the throat drains hull and is not consumed', (t) => {
  const { state, pilot, room, throat, rewards } = boot();
  t.after(() => rewards.destroy());
  pilot.pos = { x: throat.center.x + 50, y: 0, z: throat.center.z };
  const before = pilot.hull + (pilot.shield || 0) + (pilot.armorHp || 0);
  run(room, state, 1);
  const after = pilot.hull + (pilot.shield || 0) + (pilot.armorHp || 0);
  assert.equal(pilot.alive, true);
  assert.ok(before - after > 0, `drained ${before - after}`);
  assert.ok(before - after <= pilot.hullMax * 0.2 * 1.05 + 1, 'about 20 percent of max hull per second');
});

test('a hazard totem is never consumed and never pays', (t) => {
  const { state, pilot, room, throat, kills, swallowed, rewards } = boot();
  t.after(() => rewards.destroy());
  const totem = reaver(state, 9, { x: throat.center.x + 40, y: 0, z: throat.center.z }, { x: -300, z: 0 });
  totem.data.hazardTotem = 'arc';
  recordImpulseProvenance(totem, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  run(room, state, 1);
  assert.equal(totem.alive, true);
  assert.equal(kills.length, 0);
  assert.equal(swallowed.length, 0);
});

test('a hull in the shelf lip takes the reentry burn from the furnace toy', (t) => {
  const { state, pilot, room, install, rewards } = boot();
  t.after(() => rewards.destroy());
  const furnace = install.toys.find(toy => toy.effect === 'reentry_burn');
  assert.ok(furnace, 'the shelf furnace is installed');
  const mid = (furnace.innerRadius + furnace.outerRadius) / 2;
  const body = reaver(state, 11, { x: furnace.sourceCenter.x - mid, y: 0, z: furnace.sourceCenter.z }, { x: 0, z: 0 });
  // R11 (e1c590442a): a survival hull only burns in room fire the pilot put it in.
  recordImpulseProvenance(body, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  run(room, state, 0.1);
  const runtime = state.combat?.entities?.[String(body.id)];
  assert.ok(runtime, 'the hull is a combatant now');
  assert.ok(runtime.statuses?.status_burning || (runtime.pendingStatuses || []).some(st => st?.id === 'status_burning'), 'burning status applied');
});

test('the pilot drain pulses four times a second, not every tick, at the same hull per second', (t) => {
  const { state, pilot, room, throat, rewards, } = boot();
  t.after(() => rewards.destroy());
  pilot.pos = { x: throat.center.x + 50, y: 0, z: throat.center.z };
  let hits = 0;
  room.bus.on('combat:damage', () => { hits += 1; });
  const before = pilot.hull + (pilot.shield || 0) + (pilot.armorHp || 0);
  run(room, state, 1);
  const after = pilot.hull + (pilot.shield || 0) + (pilot.armorHp || 0);
  assert.ok(hits >= 3 && hits <= 5, `damage events in one second: ${hits}`);
  assert.ok(Math.abs((before - after) - pilot.hullMax * 0.2) <= pilot.hullMax * 0.2 * 0.3, `drained ${before - after}`);
});
