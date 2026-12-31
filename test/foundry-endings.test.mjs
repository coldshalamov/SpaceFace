// How the door stages of the Foundry level end, and what they pay: in the real game with real physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const HEARD = ['run:waveCleared', 'run:awardRequested', 'foundry:lateArrived', 'foundry:wall', 'freight:train', 'swarm:stragglerPulled'];

async function boot(t, startWave, options = {}) {
  const game = await bootFoundrySwarm({ startWave, request: { foundryStages: 4 }, ...options });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const heard = Object.fromEntries(HEARD.map((name) => [name, []]));
  for (const name of HEARD) bus.on(name, (p) => heard[name].push({ ...p, tick: state.tick, phase: p.phase ?? state.run.phase }));
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival');
  const put = (body, x, z) => {
    Object.assign(body.pos, { x: hall.at.x + x, z: hall.at.z + z });
    Object.assign(body.vel, { x: 0, z: 0 });
    if (body.prevPos) Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    if (body === player) runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  let sunk = 0;
  /** Shot by the pilot. */
  const sink = (ship) => {
    runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id, origin: { kind: 'charge', id: 'test' },
      packet: scalarHitToDamagePacket({ damage: 9e5, damageType: 'kinetic', pos: { ...ship.pos } }) });
    sunk++;
  };
  /** `each` may say true to stop. */
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { if (player.alive) player.hull = player.hullMax; runtime.step(DT); if (each?.() === true) return; } };
  /** For so many seconds, sink the stage's own ships as they come, up to `count` of them. */
  const sinkShips = (count, seconds, done = null) => step(seconds * 60, () => {
    for (const ship of ships()) if (sunk < count && !ship.data.paysNothing) sink(ship);
    return done?.();
  });
  const open = (wallId) => assert.equal(runtime.getSystem('survivalArena').foundryLevel.openWall(wallId, 'test'), true);
  const throughDoor = (z = 850) => { put(player, DOOR.x - 30, z); step(); };
  const cleared = () => heard['run:waveCleared'];
  /** What the clear itself gave. */
  const clearPay = () => heard['run:awardRequested'].filter((p) => p.reason === 'wave_cleared').map((p) => [p.credits ?? 0, p.xp]);
  /** Take the break's offers and go on until the next round is being fought. */
  const nextRound = () => {
    const { wave } = state.run;
    for (let i = 0; i < 3000 && !(state.run.wave > wave && state.run.phase === 'active'); i++) {
      const { run } = state;
      if (run.phase === 'draft') {
        if (run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        else bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
      }
      step();
    }
    assert.equal(state.run.wave, wave + 1);
  };
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  return { ...game, hall, heard, ships, put, sink, step, sinkShips, open, throughDoor, cleared, clearPay, nextRound, sunk: () => sunk };
}

test('stage 3 waits for its wall: the late Darts come in real play, pay nothing, and the clear pays once', async (t) => {
  const h = await boot(t, 3);
  const { state, heard } = h;
  h.put(h.player, -300, 300);
  h.sinkShips(20, 30, () => heard['foundry:lateArrived'].length > 0);
  assert.equal(state.run.resolvedThreat, 20, 'the late Darts come when the last of its own is dead');
  assert.equal(state.run.phase, 'active', 'its ships are dead and its wall stands');
  assert.equal(h.cleared().length, 0);
  const late = heard['foundry:lateArrived'].flatMap((p) => p.ids);
  assert.ok(late.length >= 2);
  const { credits, xp } = state.run;
  h.step(60 * 25, () => { h.ships().forEach(h.sink); });
  assert.ok(heard['foundry:lateArrived'].length >= 3, 'and go on coming');
  assert.deepEqual([state.run.credits, state.run.xp], [credits, xp], 'they pay nothing');
  assert.equal(h.cleared().length, 0);
  h.open('fuel_wall');
  h.step(60, () => { h.ships().forEach(h.sink); });
  assert.deepEqual(h.cleared().map((p) => [p.wave, p.completionKind]), [[3, 'cohort']]);
  const [[scrap, clearXp], ...again] = h.clearPay();
  assert.equal(again.length, 0);
  assert.equal(scrap, 150, 'the whole clear: the late ones take nothing off it');
  assert.ok(clearXp > 0);
});

/** Stage 4 with its door open after `sunk` ships, and the pilot through it. */
async function flown(t, sunk, options) {
  const h = await boot(t, 4, options);
  h.put(h.player, -300, 300);
  h.sinkShips(sunk, 60, () => h.sunk() === sunk);
  h.step(20);
  assert.equal(h.sunk(), sunk);
  h.open('west_freight');
  h.step(60 * 4);
  assert.equal(h.cleared().length, 0, 'an open door does not end the round');
  h.throughDoor();
  h.step(2);
  assert.deepEqual(h.cleared().map((p) => [p.wave, p.completionKind]), [[4, 'fly_through']]);
  h.step(120);
  return h;
}

test('stage 4 ends when the pilot is through the door, and pays the clear by the share he sank', async (t) => {
  const pay = {};
  const run = {};
  for (const sunk of [24, 12, 4, 0]) {
    const h = await flown(t, sunk);
    pay[sunk] = h.clearPay();
    run[sunk] = h.heard['run:awardRequested'].reduce((sum, p) => [sum[0] + (p.credits ?? 0), sum[1] + (p.xp ?? 0)], [0, 0]);
  }
  assert.deepEqual([pay[24].length, pay[12].length, pay[0].length], [1, 1, 0], 'once, and nothing for nobody');
  const [[all, xp]] = pay[24], [[half, halfXp]] = pay[12];
  assert.equal(all, 200);
  assert.deepEqual([half, halfXp], [all / 2, Math.round(xp / 2)]);
  // The one who opens the door as soon as he can has sunk a handful. Ships and clear together:
  assert.ok(run[4][0] * 4 < run[24][0] && run[4][1] * 4 < run[24][1], 'rushing the door is no way to earn');
  assert.deepEqual(run[0], [0, 0]);
});

test('with everybody dead and the door open, stage 4 still waits for the pilot, and nobody else comes', async (t) => {
  const h = await boot(t, 4);
  h.open('west_freight');
  h.put(h.player, -300, 300);
  h.sinkShips(24, 60, () => h.sunk() === 24);
  h.step(60 * 25);
  assert.equal(h.cleared().length, 0);
  assert.equal(h.heard['foundry:lateArrived'].length, 0, 'the late Bruisers are the key to a door that stands');
  // Dead in the hole is not through it.
  h.player.alive = false;
  h.put(h.player, DOOR.x - 30, 850);
  h.step(3);
  assert.equal(h.cleared().length, 0);
});

test('a last ship that gives up, or drifts dead, brings the late Darts like any other', async (t) => {
  for (const spoil of [(ship) => { ship.data.pirateDisengage = { phase: 'surrender' }; }, (ship) => { (ship.flags ??= {}).disabled = true; }]) {
    const h = await boot(t, 3);
    h.put(h.player, -300, 300);
    // The Darts first. The Reaver is left alone.
    h.step(60 * 40, () => {
      for (const ship of h.ships()) if (ship.data.lootTableId === 'detonator_dart') h.sink(ship);
      return h.state.run.resolvedThreat === 19;
    });
    const [last, ...more] = h.ships();
    assert.deepEqual([last.data.lootTableId, more.length], ['reaver_pirate', 0]);
    h.step(30);
    assert.equal(h.heard['foundry:lateArrived'].length, 0);
    spoil(last);
    h.step(10);
    assert.equal(h.heard['foundry:lateArrived'].length, 1);
  }
});

test('ships alive as the pilot goes through break off, pay nothing, and are gone before the next round', async (t) => {
  const h = await boot(t, 4);
  const { state, player, runtime } = h;
  h.put(player, DOOR.x + 60, 860);
  h.open('west_freight');
  h.step(60 * 10);
  const left = h.ships();
  assert.ok(left.length >= 4);
  const [roped, near, far] = left;
  h.put(roped, DOOR.x + 110, 860);
  h.put(near, DOOR.x + 140, 760);
  h.put(far, 500, 0);
  h.step();
  const press = () => { state.input.actions.tetherFire = true; h.step(); state.input.actions.tetherFire = false; };
  state.input.tetherPointer = { x: roped.pos.x, z: roped.pos.z, active: true, screenX: 545, screenY: 348 };
  press();
  state.input.tetherPointer = null;
  h.step(3);
  assert.equal(state.player.tether.active && state.player.tether.targetId, roped.id);
  h.step(240, () => { steer(state, player, -1, (860 - (player.pos.z - h.hall.at.z)) / 100); return h.cleared().length > 0; });
  assert.deepEqual(h.cleared().map((p) => p.completionKind), ['fly_through'], 'flown through, with a Wasp on the Rope');
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  h.step(2);
  assert.ok(left.every((ship) => ship.alive === false || ship.data.paysNothing), 'nobody still flying is worth anything');
  assert.equal(far.alive, false, 'out of sight, out of the room');
  assert.ok(near.alive && near.data.ai.forceFlee, 'the one beside the pilot does not blink out');
  const { credits, xp } = state.run;
  h.sink(near);
  h.step(5);
  assert.deepEqual([near.alive, state.run.credits, state.run.xp], [false, credits, xp]);
  const budget = runtime.getHelpers().spawnBudget;
  h.nextRound();
  assert.deepEqual(left.filter((ship) => ship.alive !== false && ship !== roped), []);
  assert.equal(roped.alive === false, state.player.tether.targetId !== roped.id, 'only the one he holds is still there');
  assert.ok(budget.current() <= h.ships().length, 'nobody who left holds a place');
});

for (const round of [1, 2, 3, 4]) {
  test(`stage ${round}: a pilot who empties the room is not left waiting for the next pack`, async (t) => {
    const h = await boot(t, round);
    const { state } = h;
    h.put(h.player, round === 3 ? -440 : 0, 300);
    let empty = 0, longest = 0;
    h.step(60 * 40, () => {
      const alive = h.ships();
      empty = alive.length ? 0 : empty + 1;
      longest = Math.max(longest, empty);
      alive.forEach(h.sink);
      return state.run.resolvedThreat >= state.run.threatBudget;
    });
    assert.ok(state.run.resolvedThreat >= state.run.threatBudget);
    assert.ok(longest <= 90, `${(longest / 60).toFixed(1)} s with nobody to fight`);
  });
}

test('ringing the gate lamp brings all ten Wasps at once, and only while stage 1 is being fought', async (t) => {
  const h = await boot(t, 1);
  const { bus, state } = h;
  const ring = (over) => bus.emit('foundry:gateRung', { stageId: 'ten_wasps', wave: 1, t: state.simTime, ...over });
  const before = h.ships().length;
  ring({ wave: 2 });
  h.step(20);
  assert.equal(h.ships().length, before);
  ring();
  h.step(60 * 5, () => h.ships().length === 10);
  assert.equal(h.ships().length, 10);
  assert.equal(h.cleared().length, 0);
  h.sinkShips(10, 5);
  assert.deepEqual(h.cleared().map((p) => p.wave), [1]);
  assert.equal(h.clearPay()[0][0], 50);
  ring();
  h.step(60);
  assert.equal(h.ships().length, 0);
});

test('a run that is left at any point of a door stage begins that round again with its wall up', async (t) => {
  const h = await boot(t, 4);
  const { bus, state } = h;
  h.open('west_freight');
  h.sinkShips(3, 5);
  h.throughDoor();
  h.step(5);
  bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  h.step(5);
  for (const wave of [4, 3]) {
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', startWave: wave, foundryStages: 4 });
    bus.emit('run:loadoutReady', {});
    h.put(h.player, 0, 300);
    h.step(1200, () => state.run.phase === 'active');
    assert.equal(state.run.wave, wave);
    const clears = h.cleared().length;
    const { walls } = activeFoundryHall(state);
    assert.deepEqual([walls.fuel_wall, walls.west_freight], wave === 4 ? ['open', 'live'] : ['live', 'sleeping']);
    h.step(60 * 6);
    assert.equal(h.cleared().length, clears, 'and does not end by itself');
    bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    h.step(5);
  }
});

test('the train behind the door comes out, so the widest ship can fly through', async (t) => {
  const h = await boot(t, 4, { hullId: 'ship_leviathan' });
  const { state, player, heard } = h;
  h.put(player, -900, 600);
  h.open('west_freight');
  h.step(60 * 16);
  const last = heard['freight:train'].at(-1);
  assert.deepEqual([last.phase, Math.round(last.x - h.hall.at.x)], ['standing', FOUNDRY_TRAIN.wedge.x]);
  assert.equal(h.cleared().length, 0);
  h.put(player, -1040, 800);
  h.step(60 * 20, () => {
    const off = 800 - (player.pos.z - h.hall.at.z) - player.vel.z;
    steer(state, player, -1, off / 60);
    return h.cleared().length > 0;
  });
  assert.deepEqual(h.cleared().map((p) => p.completionKind), ['fly_through']);
});

test('a ship of stage 3 left in a shut room comes back, and the round ends', async (t) => {
  const h = await boot(t, 3);
  h.put(h.player, -300, 300);
  // The Reaver is the one that is left.
  h.step(60 * 40, () => {
    for (const ship of h.ships()) if (ship.data.lootTableId === 'detonator_dart') h.sink(ship);
    return h.state.run.resolvedThreat === 19;
  });
  const [last] = h.ships();
  h.open('fuel_wall');
  h.put(last, 1700, 0);
  h.step(60 * 14, () => h.heard['swarm:stragglerPulled'].length > 0);
  assert.equal(h.cleared().length, 0);
  assert.equal(h.heard['swarm:stragglerPulled'].length, 1);
  h.sink(last);
  h.step(5);
  assert.equal(h.cleared().length, 1);
});
