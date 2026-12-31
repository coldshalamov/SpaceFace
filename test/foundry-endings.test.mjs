// How the door stages of the Foundry level end, and what they pay: in the real game with real physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { LET_GO_LASTS_TICKS, OUT_OF_SIGHT_WU } from '../src/systems/foundryEndings.js';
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
  const away = (body) => Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z);
  let sunk = 0;
  /** Shot by the pilot. */
  const sink = (ship) => {
    runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id, origin: { kind: 'charge', id: 'test' },
      packet: scalarHitToDamagePacket({ damage: 9e5, damageType: 'kinetic', pos: { ...ship.pos } }) });
    sunk++;
  };
  /** What is done before every step, and `each` after it, which may say true to stop. */
  const before = [];
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { if (player.alive) player.hull = player.hullMax; before.forEach((act) => act()); runtime.step(DT); if (each?.() === true) return; } };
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
  return { ...game, hall, heard, ships, put, away, sink, step, before, sinkShips, open, throughDoor, cleared, clearPay, nextRound, sunk: () => sunk };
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

test('ships alive as the pilot goes through break off, pay nothing, and are gone once he cannot see them', async (t) => {
  const h = await boot(t, 4);
  const { state, player, runtime } = h;
  h.put(player, DOOR.x + 60, 860);
  h.open('west_freight');
  h.step(60 * 10);
  const left = h.ships();
  assert.ok(left.length >= 4);
  const [roped, near, far] = left;
  h.put(roped, DOOR.x + 110, 860);
  h.put(near, DOOR.x + 170, 640);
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
  assert.deepEqual(left.filter((ship) => ship.alive !== false && ship !== roped && h.away(ship) > OUT_OF_SIGHT_WU), []);
  if (state.player.tether.targetId === roped.id) assert.equal(roped.alive, true, 'the one he holds is still there');
  assert.ok(left.every((ship) => budget.ownerForEntity(ship.id) == null), 'nobody who was let go holds a place');
});

/** Stage 4 flown through with ships alive, and `stays` one of them stuck in the pilot's sight, whole, from then on. */
async function withOneInSight(t) {
  const h = await boot(t, 4);
  h.put(h.player, -900, 600);
  h.step(60 * 20);
  h.open('west_freight');
  h.step(60 * 4);
  const [stays] = h.ships();
  h.before.push(() => { if (stays.alive !== false) { h.put(stays, -1000, 760); stays.hull = stays.hullMax; } });
  h.throughDoor();
  h.step();
  assert.deepEqual(h.cleared().map((p) => p.completionKind), ['fly_through']);
  assert.ok(stays.alive !== false && h.away(stays) < OUT_OF_SIGHT_WU);
  return { ...h, stays };
}

test('a ship let go in stage 4 flies on through the set-up of round 5, belongs to nobody, and goes only out of sight', async (t) => {
  const h = await boot(t, 4);
  const { state, player, runtime } = h;
  h.put(player, -900, 600);
  h.step(60 * 20);
  h.open('west_freight');
  h.step(60 * 4);
  h.throughDoor();
  h.step();
  const left = h.ships().filter((ship) => ship.data.letGo);
  assert.ok(left.length >= 8);
  const went = [];
  const watch = () => {
    for (const ship of left) {
      if (went.some((row) => row.ship === ship) || (ship.alive !== false && state.entities.get(ship.id) === ship)) continue;
      went.push({ ship, away: h.away(ship), wave: state.run.wave });
    }
  };
  // Straight back out by the freight door: round 5 is set up about a second later, with them round him.
  h.step(60 * 20, () => {
    const { run } = state;
    if (run.wave === 4 && run.phase === 'draft') {
      if (run.pilot?.offer) h.bus.emit('run:pilotCardRequested', { index: 0 });
      else h.bus.emit('run:breathEndRequested', { wave: 4, runToken: run.retireToken });
    }
    steer(state, player, -900 - (player.pos.x - h.hall.at.x), 850 - (player.pos.z - h.hall.at.z));
    watch();
    return went.length === left.length;
  });
  assert.equal(went.length, left.length, 'every one of them gets away');
  assert.ok(went.some((row) => row.wave === 5), 'and some of them after round 5 was set up');
  for (const { ship, away } of went) assert.ok(away > OUT_OF_SIGHT_WU, `${ship.data.lootTableId} went ${away.toFixed(0)} from him`);
  assert.equal(runtime.getSystem('survivalWave')._letGo.length, 0);
});

test('one that is still in sight does not count in round 5, does not fight, and does not hold its clear', async (t) => {
  const h = await withOneInSight(t);
  const { state, stays, runtime } = h;
  const waves = runtime.getSystem('survivalWave');
  h.nextRound();
  assert.equal(stays.alive, true, 'it is still there');
  assert.equal(stays.data.letGo, true);
  assert.equal(runtime.getHelpers().spawnBudget.ownerForEntity(stays.id), null, 'its place is free for the round');
  assert.equal(runtime.getSystem('swarmArena')._pressureAlive, h.ships().filter((ship) => !ship.data.letGo).length, 'nobody is held back for it');
  let shots = 0;
  h.bus.on('entity:spawned', (p) => { if (p.type === 'projectile' && (p.entity?.ownerId ?? p.entity?.data?.ownerId) === stays.id) shots++; });
  assert.ok(!waves._cohort.has(stays.id));
  h.step(60 * 2);
  assert.equal(state.run.phase, 'active');
  // Nothing can be hurt until the pilot has touched the stick.
  h.step(60 * 20, () => {
    steer(state, h.player, 1, 0);
    for (const ship of h.ships()) if (ship !== stays) h.sink(ship);
    return h.cleared().length === 2;
  });
  assert.deepEqual(h.cleared().map((p) => p.wave), [4, 5]);
  assert.equal(stays.alive, true, 'with it still there');
  assert.equal(shots, 0);
});

test('one that never gets away breaks up where it is seen to, and pays nobody', async (t) => {
  const h = await withOneInSight(t);
  const { stays, state } = h;
  const killed = [];
  h.bus.on('entity:killed', (p) => { if (p.id === stays.id) killed.push(p.killerId ?? null); });
  let paid = [state.run.credits, state.run.xp];
  h.step(LET_GO_LASTS_TICKS - 60, () => { paid = [state.run.credits, state.run.xp]; });
  assert.equal(state.run.wave, 4, 'he is still at the break');
  assert.equal(stays.alive, true);
  h.step(120, () => stays.alive === false);
  assert.deepEqual([stays.alive, killed], [false, [null]]);
  h.step(5);
  assert.deepEqual([state.run.credits, state.run.xp], paid);
});

test('the pilot shoots down a ship that was let go in round 5: it is worth nothing and is no kill of the round', async (t) => {
  const h = await withOneInSight(t);
  const { state, stays, runtime } = h;
  h.nextRound();
  h.step(30, () => { steer(state, h.player, 1, 0); });
  const paid = () => [state.run.credits, state.run.xp, state.run.kills, runtime.getSystem('survivalWave')._resolved];
  const was = paid();
  const juice = runtime.getSystem('swarmJuice'), counted = juice._waveKills, prices = [];
  h.bus.on('swarm:killPopup', (p) => prices.push([p.score, p.credits]));
  // Under a wager he can be a Splitter. His two would be armed, and nobody would count them.
  stays.data.swarmAffix = 'splitter';
  h.put(stays, -900, 640);
  const others = state.entityList.filter((e) => e.data?.swarmSplit).length;
  h.sink(stays);
  assert.equal(stays.alive, false);
  h.step();
  assert.deepEqual(paid(), was);
  assert.deepEqual(prices, [[0, 0]], 'the screen promises nothing either');
  assert.equal(juice._waveKills, counted);
  assert.equal(state.entityList.filter((e) => e.data?.swarmSplit).length, others);
});

test('a late ship that splits has a brood that pays nothing either', async (t) => {
  const h = await boot(t, 3);
  const { state, heard } = h;
  h.put(h.player, -300, 300);
  h.sinkShips(20, 30, () => heard['foundry:lateArrived'].length > 0);
  const late = h.ships().find((ship) => ship.data.paysNothing);
  late.data.swarmAffix = 'splitter';
  // On open floor: a brood is only born where it has room.
  h.put(late, -300, -80);
  const { credits, xp } = state.run;
  h.sink(late);
  h.step();
  const brood = h.ships().filter((ship) => ship.data.swarmSplit);
  assert.ok(brood.length >= 1, 'the Dart going off can take one of them with it');
  brood.forEach(h.sink);
  h.step(5);
  assert.deepEqual([state.run.credits, state.run.xp], [credits, xp]);
});

for (const [how, end] of Object.entries({ quits: { outcome: 'aborted', reason: 'return_to_menu' }, dies: { outcome: 'defeat', reason: 'player_death' } })) {
  test(`a pilot who ${how} beside a ship that was let go leaves nobody waiting on it`, async (t) => {
    const h = await withOneInSight(t);
    h.nextRound();
    assert.equal(h.stays.alive, true);
    const waves = h.runtime.getSystem('survivalWave');
    assert.ok(waves._letGo.some((row) => row.entity === h.stays));
    h.bus.emit('run:endRequested', end);
    h.step(120);
    assert.equal(waves._letGo.length, 0);
  });
}

test('the crane\'s loose billet melts into the deck when its round is over in front of the pilot', async (t) => {
  const h = await boot(t, 2);
  const { state } = h;
  const melted = [];
  h.bus.on('foundry:billetReclaimed', (p) => melted.push(p.entityId));
  const billet = () => state.entityList.find((e) => e.alive !== false && e.data?.propRole === 'billet' && e.data.craneHeld === false);
  h.put(h.player, 0, 300);
  h.step(60 * 25, () => !!billet());
  const loose = billet();
  assert.ok(loose && h.away(loose) < OUT_OF_SIGHT_WU);
  h.step(60 * 60, () => { h.ships().forEach(h.sink); return h.cleared().length > 0; });
  assert.deepEqual(h.cleared().map((p) => p.wave), [2]);
  assert.equal(loose.alive, false);
  assert.ok(melted.includes(loose.id), 'it is seen to melt, not just gone');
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

test('one straggler at the far end of the hall does not hold back the ships still owed', async (t) => {
  const h = await boot(t, 3);
  const { state } = h;
  h.put(h.player, -440, 300);
  let straggler = null, came = 0, wait = 0, longest = 0;
  h.step(60 * 60, () => {
    for (const ship of h.ships()) {
      straggler ??= ship;
      if (ship === straggler) h.put(ship, 900, -900);
      else h.sink(ship);
    }
    // Every pack is sunk as it lands, so between two of them he has only the straggler.
    wait = state.run.spawnedThreat > came ? 0 : wait + 1;
    came = state.run.spawnedThreat;
    if (came < state.run.threatBudget) longest = Math.max(longest, wait);
    return state.run.resolvedThreat >= state.run.threatBudget - 1;
  });
  assert.equal(straggler.alive, true);
  assert.equal(state.run.resolvedThreat, state.run.threatBudget - 1);
  assert.ok(longest <= 60 * 3, `${(longest / 60).toFixed(1)} s with only the straggler`);
});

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

for (const [where, x, z] of [['in a room that is shut', -1340, 620], ['at the far end of the hall', 1700, 0], ['outside the hall', 2900, 300]]) {
  test(`the last ship of stage 3 is ${where}: it comes back, and the round ends`, async (t) => {
    const h = await boot(t, 3);
    h.put(h.player, -300, 300);
    h.step(60 * 40, () => {
      for (const ship of h.ships()) if (ship.data.lootTableId === 'detonator_dart') h.sink(ship);
      return h.state.run.resolvedThreat === 19;
    });
    const [last] = h.ships();
    h.open('fuel_wall');
    h.put(last, x, z);
    h.step(60 * 14, () => h.heard['swarm:stragglerPulled'].length > 0);
    assert.equal(h.cleared().length, 0);
    assert.equal(h.heard['swarm:stragglerPulled'].length, 1);
    h.sink(last);
    h.step(5);
    assert.equal(h.cleared().length, 1);
  });
}

test('stage 4 with everybody dead and its door shut: more Bruisers come for nothing, and the clear is still whole', async (t) => {
  const h = await boot(t, 4);
  const { state, heard } = h;
  h.put(h.player, -300, 300);
  h.sinkShips(24, 60, () => heard['foundry:lateArrived'].length > 0);
  assert.equal(state.run.resolvedThreat, 24);
  const { credits, xp } = state.run;
  const firstLate = heard['foundry:lateArrived'][0].ids.map((id) => state.entities.get(id));
  assert.ok(firstLate.length > 0 && firstLate.every((ship) => ship.data.lootTableId === 'bruiser_brawler'));
  h.step(60 * 25, () => { h.ships().forEach(h.sink); });
  assert.ok(heard['foundry:lateArrived'].length >= 2);
  assert.deepEqual([state.run.credits, state.run.xp, h.cleared().length], [credits, xp, 0]);
  h.open('west_freight');
  h.step(60 * 3, () => { h.ships().forEach(h.sink); });
  assert.equal(h.cleared().length, 0);
  h.throughDoor();
  h.step(60);
  assert.deepEqual([h.cleared().length, h.clearPay()], [1, [[200, 120]]]);
});

test('a guard shut away from the pilot is no reason for a round never to end', async (t) => {
  const h = await boot(t, 4);
  const { state } = h;
  h.put(h.player, -300, 300);
  const guard = () => h.ships().find((ship) => ship.data.foundryGuard);
  h.step(60 * 60, () => {
    const kept = guard();
    for (const ship of h.ships()) if (ship !== kept) h.sink(ship);
    return state.run.resolvedThreat === 23;
  });
  const kept = guard();
  assert.ok(kept);
  h.put(kept, -1340, 620);
  h.step(60 * 14, () => h.heard['swarm:stragglerPulled'].length > 0);
  assert.equal(h.heard['swarm:stragglerPulled'].length, 1);
  assert.equal(h.cleared().length, 0);
});

test('left alone, the ships that were let go make off, and do not shoot', async (t) => {
  const h = await boot(t, 4);
  const { state, player } = h;
  h.put(player, -900, 700);
  h.open('west_freight');
  h.step(60 * 10);
  const left = h.ships();
  h.throughDoor();
  h.step(30);
  let shots = 0;
  const known = new Set(state.entityList.map((e) => e.id));
  const count = () => {
    for (const e of state.entityList) {
      if (e.type !== 'projectile' || known.has(e.id)) continue;
      known.add(e.id);
      if (left.some((ship) => ship.id === (e.ownerId ?? e.data?.ownerId))) shots++;
    }
  };
  h.step(60 * 14, count);
  assert.equal(shots, 0);
  assert.deepEqual(left.filter((ship) => ship.alive !== false), [], 'gone while the pilot is still choosing his card');
});

test('the same seed plays a staged round the same way twice', async (t) => {
  const hashes = [];
  // One game at a time.
  const play = () => t.test('a play', async (once) => {
    const h = await boot(once, 2);
    const seen = [];
    h.put(h.player, 0, 300);
    h.step(60 * 30, () => {
      if (h.state.tick % 40 === 0) h.ships().slice(0, 2).forEach(h.sink);
      seen.push(h.state.entityList.map((e) => `${e.id}:${e.pos.x}:${e.pos.z}`).join());
      return h.cleared().length > 0;
    });
    assert.equal(h.cleared().length, 1);
    hashes.push(createHash('sha256').update(seen.join('|')).digest('hex'));
  });
  await play();
  await play();
  assert.equal(hashes.length, 2);
  assert.equal(hashes[0], hashes[1]);
});
