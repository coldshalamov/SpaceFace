// The staged Foundry's keeper, in the real game with real physics: which walls stand, what each lets through
// on the tick it opens, and that a run without the level never meets any of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryInnerWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_WALLS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import * as L from '../src/core/battle/battleLayout.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const FUEL = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
const WALL_HALF = 24;
const HEARD = ['foundry:wall', 'survivalArena:hallBuilt', 'physics:impact'];

async function boot(t, startWave, foundryStages = 4, options = {}) {
  const game = await bootFoundrySwarm({ startWave, request: { foundryStages }, ...options });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const arena = runtime.getSystem('survivalArena');
  const hall = activeFoundryHall(state);
  const heard = Object.fromEntries(HEARD.map((name) => [name, []]));
  for (const name of HEARD) bus.on(name, (p) => heard[name].push({ ...p, tick: state.tick }));
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { runtime.step(DT); each?.(); } };
  const at = (x, z) => ({ x: hall.at.x + x, z: hall.at.z + z });
  const put = (body, x, z, vx = 0, vz = 0) => {
    Object.assign(body.pos, at(x, z));
    Object.assign(body.vel, { x: vx, z: vz });
    if (body.prevPos) Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    if (body === player) runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  /** Do this in the middle of the next tick: after the ships and the bombs, before the physics. */
  const beforePhysics = (act) => {
    const update = arena.update;
    arena.update = function (...args) { arena.update = update; act(); return update.apply(this, args); };
  };
  const pieces = () => state.entityList.filter((e) => e.alive !== false && e.data?.roomToyId != null);
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  // The hall's bodies reach the physics a dozen a tick.
  step(40);
  return { ...game, arena, level: arena.foundryLevel, hall, heard, step, at, put, beforePhysics, pieces };
}

/** Four kinds of thing about to go through the fuel wall from the Court. One free step carries each 4 WU or more. */
function crossers(h) {
  const { runtime, player, hall, at, put } = h;
  const face = FUEL.x + WALL_HALF;
  assert.ok(runtime.getHelpers().pack.spawn({ enemyId: 'wasp_swarmer', ...at(-300, 760) }));
  h.step();
  // The first of these two steps is free. The next one takes its nose into the steel.
  put(player, face + 13, 560, -300);
  h.step();
  const rock = runtime.spawn({ type: 'asteroid', pos: at(face + 10, 860), vel: { x: -300, z: 0 }, radius: 9, mass: 20, hull: 1e6, hullMax: 1e6,
    physicsBody: { mass: 20, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  const shot = runtime.spawn({ type: 'projectile', ownerId: player.id, team: player.team, pos: at(face + 6, 660), prevPos: at(face + 6, 660),
    vel: { x: -3000, z: 0 }, radius: 1, mass: 0.1, collides: true, ttl: 2, data: { ownerId: player.id, damage: 1, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s' } });
  const table = runtime.getHelpers().lightTable();
  const { body, mark, h: head } = table.world;
  const row = [...Array(head[L.H_BHIGH]).keys()].find((i) => mark.CLASS[i] === L.ENEMY);
  assert.ok(row != null, 'a light ship is flying');
  const seat = at(face + body.RAD[row] + 1, 760);
  body.X[row] = seat.x - table.origin.x;
  body.Z[row] = seat.z - table.origin.z;
  body.VX[row] = -300;
  body.VZ[row] = 0;
  const x = { pilot: () => player.pos.x, thrown: () => rock.pos.x, light: () => body.X[row] + table.origin.x, shot: () => shot.pos.x };
  const read = () => Object.fromEntries(Object.entries(x).map(([name, now]) => [name, now() - hall.at.x - face]));
  const from = read();
  return { shot, gone: () => { const to = read(); return Object.fromEntries(Object.keys(x).map((name) => [name, from[name] - to[name]])); }, read };
}

test('a standing wall stops the pilot, a thrown body, a light ship and a shot', async (t) => {
  const h = await boot(t, 3);
  const c = crossers(h);
  h.step(20);
  assert.equal(c.shot.alive, false, 'the shot ends on it');
  for (const [name, x] of Object.entries(c.read())) assert.ok(x > 0, `${name} is still outside its face: ${x.toFixed(1)}`);
});

for (const [who, least] of [['pilot', 4], ['thrown', 4], ['light', 4], ['shot', 40]]) {
  test(`a wall opened before the physics lets this one through on that same tick: ${who}`, async (t) => {
    const h = await boot(t, 3);
    const c = crossers(h);
    h.beforePhysics(() => assert.equal(h.level.openWall('fuel_wall', 'test'), true));
    h.step();
    assert.ok(c.gone()[who] >= least, `${who} went ${c.gone()[who].toFixed(2)} on the tick it opened`);
    h.step(20);
    assert.ok(c.read()[who] < -2 * WALL_HALF, `and is out on the far side: ${c.read()[who].toFixed(1)}`);
  });
}

test('a wall is taken away once, told once, and the rest of the yard stands', async (t) => {
  const h = await boot(t, 3);
  const { level, hall, heard, state, player } = h;
  assert.equal(level.stage().id, 'hot_potato');
  assert.deepEqual(['fuel_wall', 'west_freight', 'west_middle'].map(level.wallState), ['live', 'sleeping', 'sleeping']);
  const before = h.pieces().length;
  const wall = foundryInnerWalls().filter((piece) => piece.wallId === 'fuel_wall').length;
  h.beforePhysics(() => level.openWall('fuel_wall', 'body', { bodyId: player.id, speed: 90, mass: 24, dirX: -1, dirZ: 0, byPilot: true }));
  h.step();
  assert.equal(level.openWall('fuel_wall', 'body'), false, 'it is open already');
  assert.equal(level.openWall('no_such_wall', 'body'), false);
  h.step(2);
  assert.equal(h.pieces().length, before - wall);
  const [told, ...more] = heard['foundry:wall'];
  assert.equal(more.length, 0);
  assert.deepEqual({ ...told, t: 0, tick: 0 }, { wallId: 'fuel_wall', from: 'live', to: 'open', how: 'body', pos: h.at(FUEL.x, FUEL.z), half: FUEL.half,
    bodyId: player.id, speed: 90, mass: 24, dirX: -1, dirZ: 0, byPilot: true, wave: 3, t: 0, tick: 0 });
  assert.equal(hall.walls.fuel_wall, 'open');
  assert.equal(state.run.wave, 3);
});

/** Set a round up, or win it, as the run does. */
const plan = (h, wave) => {
  h.state.run.wave = wave;
  h.bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: h.state.run.seed, arenaId: h.state.run.arenaId, wave, ruleset: 'swarm' }) });
};
/** One body for each piece of the hall, and none for a piece that has gone. */
const bodiesMatch = (h) => {
  const inHall = h.hall.solids.map((piece) => piece.id).sort();
  const shell = new Set([...inHall, ...foundryInnerWalls().map((piece) => piece.id)]);
  assert.deepEqual(h.pieces().map((e) => e.data.roomToyId).filter((id) => shell.has(id)).sort(), inHall);
};

test('the stage sets the walls: an opened one stays open, a won round opens its own, and after the last stage the hall is plain', async (t) => {
  const h = await boot(t, 2);
  const { level, heard, bus, state } = h;
  const told = () => heard['foundry:wall'].splice(0).map((p) => `${p.wallId}: ${p.from} to ${p.to}, ${p.how}`);
  bodiesMatch(h);
  h.arena._releaseHall('test');
  plan(h, 2);
  h.hall = activeFoundryHall(state);
  assert.equal(heard['survivalArena:hallBuilt'][0].walls, h.hall.walls, 'a hall tells its walls as it is built');
  assert.deepEqual(told(), []);
  plan(h, 3);
  h.step(2);
  assert.deepEqual(told(), ['fuel_wall: sleeping to live, stage']);
  bodiesMatch(h);
  level.openWall('fuel_wall', 'dart');
  assert.deepEqual(told(), ['fuel_wall: live to open, dart']);
  plan(h, 3);
  h.step(2);
  assert.deepEqual(told(), [], 'the same round set up again does not put it back');
  assert.equal(level.wallState('fuel_wall'), 'open');
  bus.emit('run:waveCleared', { wave: 3, runToken: state.run.retireToken });
  h.step(2);
  assert.deepEqual(told(), []);
  assert.equal(level.stage(), null);
  plan(h, 4);
  h.step(2);
  assert.deepEqual(told(), ['west_freight: sleeping to live, stage']);
  bodiesMatch(h);
  bus.emit('run:waveCleared', { wave: 4, runToken: state.run.retireToken });
  h.step(2);
  assert.deepEqual(told(), ['west_freight: live to open, stage'], 'a round that is won has its door down');
  bodiesMatch(h);
  plan(h, 5);
  h.step(2);
  assert.equal(h.hall.walls, null);
  assert.equal(h.hall.solids.length, 296);
  assert.deepEqual(told().length, FOUNDRY_WALLS.length - 2, 'every other wall goes');
  bodiesMatch(h);
  // The moved ingot stack is back in its old place, with one body, and still breaks.
  const [stack] = h.pieces().filter((e) => e.data.roomToyId === 'foundry_obstacle_104');
  assert.deepEqual({ x: stack.pos.x - h.hall.at.x, z: stack.pos.z - h.hall.at.z }, { x: -720, z: 600 });
  assert.equal(h.arena._hall.patches.get(stack.id), stack);
  assert.ok(h.arena._hall.ids.includes(stack.id));
});

test('the Weighbridge shutter goes down and up, and a new round leaves it as it is', async (t) => {
  const h = await boot(t, 4);
  const { level, heard } = h;
  const is = () => level.wallState(FOUNDRY_WEIGHBRIDGE_SHUTTER);
  assert.equal(is(), 'open');
  level.setShutter(true);
  level.setShutter(true);
  h.step(2);
  assert.equal(is(), 'sleeping');
  bodiesMatch(h);
  plan(h, 4);
  h.step(2);
  assert.equal(is(), 'sleeping');
  h.put(h.player, -1450, 800, -200);
  h.step(40);
  assert.ok(h.player.pos.x - h.hall.at.x > -1500, 'it holds him in');
  level.setShutter(false);
  h.put(h.player, -1450, 800, -200);
  h.step(40);
  assert.ok(h.player.pos.x - h.hall.at.x < -1540, 'and lets him out');
  bodiesMatch(h);
  assert.deepEqual(heard['foundry:wall'].map((p) => `${p.from} to ${p.to}`), ['open to sleeping', 'sleeping to open']);
});

test('a run without the level has no walls, and its keeper does nothing', async (t) => {
  const h = await boot(t, 3, 0);
  const { level, heard, hall, state } = h;
  assert.equal(hall.walls, null);
  const digest = () => JSON.stringify([h.pieces().map((e) => [e.id, e.pos.x, e.pos.z]), state.entityIndex.physicsStaticVersion, hall.version]);
  const before = digest();
  assert.equal(level.stage(), null);
  assert.equal(level.wallState('fuel_wall'), 'open');
  assert.equal(level.openWall('fuel_wall', 'test'), false);
  level.setShutter(true);
  level.startStage(3);
  level.endRound(3);
  assert.equal(digest(), before);
  h.step(120);
  assert.equal(heard['foundry:wall'].length, 0);
  h.arena._releaseHall('test');
  plan(h, 3);
  assert.ok(!('walls' in heard['survivalArena:hallBuilt'][0]));
});
