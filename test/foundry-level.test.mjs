// The staged Foundry's keeper, in the real game with real physics: which walls stand, what each lets through
// on the tick it opens, and that a run without the level never meets any of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryInnerWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { HAUL } from '../src/data/haul.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import * as L from '../src/core/battle/battleLayout.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const FUEL = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
const WALL_HALF = 24;
const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const HEARD = ['foundry:wall', 'foundry:strap', 'foundry:lateShips', 'foundry:wayOpen', 'survivalArena:hallBuilt', 'detonator:detonated', 'wreck:settled'];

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

/** A round of the pilot's, on its way west at 50 WU a step. */
const bolt = ({ runtime, player, at }, x, z) => runtime.spawn({ type: 'projectile', ownerId: player.id, team: player.team, pos: at(x, z), prevPos: at(x, z),
  vel: { x: -3000, z: 0 }, radius: 1, mass: 0.1, collides: true, ttl: 2, data: { ownerId: player.id, damage: 1, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s' } });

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
  const shot = bolt(h, face + 6, 660);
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
  const h = await boot(t, 2);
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
  h.beforePhysics(() => level.openWall('fuel_wall', 'body', { hitX: 5, hitZ: 6, bodyId: player.id, speed: 90, mass: 24, dirX: -1, dirZ: 0, byPilot: true }));
  h.step();
  assert.equal(level.openWall('fuel_wall', 'body'), false, 'it is open already');
  assert.equal(level.openWall('no_such_wall', 'body'), false);
  h.step(2);
  assert.equal(h.pieces().length, before - wall);
  const [told, ...more] = heard['foundry:wall'];
  assert.equal(more.length, 0);
  assert.deepEqual({ ...told, t: 0, tick: 0 }, { wallId: 'fuel_wall', from: 'live', to: 'open', how: 'body', pos: h.at(FUEL.x, FUEL.z), half: FUEL.half,
    hitX: 5, hitZ: 6, bodyId: player.id, speed: 90, mass: 24, blast: 0, dirX: -1, dirZ: 0, byPilot: true, wave: 3, t: 0, tick: 0 });
  const page = projectBridgeEvent('foundry:wall', told);
  assert.equal(page.dropped, false);
  assert.deepEqual(page.flat, told, 'and the page hears all of it');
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
  // The full-length train occupies the shutter until it has crossed the yard.
  const clearTrack = () => h.bus.emit('freight:trainStand', FOUNDRY_TRAIN.wedge);
  clearTrack();
  const is = () => level.wallState(FOUNDRY_WEIGHBRIDGE_SHUTTER);
  assert.equal(is(), 'open');
  level.setShutter(true);
  level.setShutter(true);
  h.step(2);
  assert.equal(is(), 'sleeping');
  bodiesMatch(h);
  plan(h, 4);
  clearTrack();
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

// ---- what breaks what ----------------------------------------------------------------------------

/** The things that land on a wall. Each is made in the real game and handed over resting at (x, z). */
const rock = (mass) => (h, x, z) => h.runtime.spawn({ type: 'asteroid', pos: h.at(x, z), vel: { x: 0, z: 0 }, radius: 9, mass, hull: 1e6, hullMax: 1e6,
  physicsBody: { mass, dynamic: true }, data: { typeId: 'ast_common_rock' } });
const ship = (id) => (h, x, z) => {
  const spec = makeEnemySpawnSpec(id, 1, h.at(x, z));
  return h.runtime.spawn({ ...spec, data: { ...spec.data, runCohort: 'survival', runWave: h.state.run.wave } });
};
const thrown = (make) => (h, x, z) => { const body = make(h, x, z); stampPlayerThrow(h.state, body); return body; };
const shoot = (h, target, damage = 9000) => h.runtime.getSystem('combat').kernel.routeDamage({ attackerId: h.player.id, targetId: target.id,
  origin: { kind: 'weapon', id: 'wpn_autocannon_m' }, packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { ...target.pos } }) });
/** The biggest piece of a ship that has just been shot dead, and nothing of the rest. */
const wreckIn = (h, dead) => {
  shoot(h, dead);
  h.step(3);
  const settled = h.heard['wreck:settled'].findLast((p) => p.victimId === dead.id);
  const [wreck, ...rest] = settled.pieceIds.map((piece) => h.state.entities.get(piece)).sort((a, b) => b.mass - a.mass);
  for (const piece of rest) piece.alive = false;
  return wreck;
};
const wreckOf = (id) => (h, x, z) => {
  const dead = ship(id)(h, -300, 300);
  h.step();
  const wreck = wreckIn(h, dead);
  h.put(wreck, x, z);
  return wreck;
};
const billet = (h, x, z) => {
  const load = h.runtime.spawn({ type: 'prop', pos: h.at(x, z), vel: { x: 0, z: 0 }, radius: 12, mass: 20, hull: 1e6, hullMax: 1e6,
    physicsBody: { mass: 20, dynamic: true }, data: { propRole: 'billet', masslineTetherable: true, burnsThrough: 58 } });
  return load;
};
/** Send it at the wall from the Court, held at that speed until it lands. Gives how fast it met the wall. */
function land(h, wall, make, speed) {
  const body = make(h, wall.x + WALL_HALF + 60, wall.z);
  h.put(body, wall.x + WALL_HALF + 60, wall.z, -speed);
  let met = 0;
  const off = h.bus.on('physics:impact', (p) => {
    const other = p.aId === body.id ? p.bId : p.bId === body.id ? p.aId : null;
    if (h.state.entities.get(other)?.data?.roomToyId?.startsWith(`foundry_inner_${wall.id}`)) met ||= p.preSolveClosingSpeed;
  });
  for (let i = 0; i < 90 && !met; i++) {
    queuePhysicsImpulse(body, { x: (-speed - body.vel.x) * body.mass, y: 0, z: -body.vel.z * body.mass });
    h.step();
  }
  off();
  assert.ok(met > 0, 'it reached the wall');
  assert.equal(met >= 55, speed >= 55, `it met the wall at ${met.toFixed(1)}`);
  h.step();
  return body;
}

test('the freight door: a table of what lands on it', async (t) => {
  const h = await boot(t, 4);
  const { level, heard } = h;
  h.put(h.player, -500, 800);
  let wreck;
  const rows = [
    ['a Dart thrown at it', thrown(ship('detonator_dart')), 120, 3],
    ['a dead Corsair', wreckOf('corsair_raider'), 120, 3],
    ['half an ingot stack of 45 t', rock(45), 120, 3],
    ['a dead Bruiser too slowly', wreckOf('bruiser_brawler'), 45, 3],
    ['a Bruiser flying at it himself', ship('bruiser_brawler'), 120, 3],
    ['a dead Bruiser', (...place) => (wreck = wreckOf('bruiser_brawler')(...place)), 120, 2],
    ['the same wreck again', () => wreck, 120, 2],
    ['a live Bruiser the pilot threw', thrown(ship('bruiser_brawler')), 120, 1],
  ];
  for (const [name, make, speed, left] of rows) {
    const body = land(h, DOOR, make, speed);
    assert.equal(level.strapsLeft('west_freight'), left, name);
    assert.equal(level.wallState('west_freight'), 'live', name);
    if (name !== 'a dead Bruiser') body.alive = false;
    h.step(40);
  }
  assert.deepEqual(heard['foundry:strap'].map((p) => [p.wallId, p.left, p.mass, p.byPilot, Math.round(p.dirX)]),
    [['west_freight', 2, 70, false, -1], ['west_freight', 1, 70, true, -1]]);
  assert.equal(heard['foundry:wall'].length, 0);
  land(h, DOOR, wreckOf('bruiser_brawler'), 120);
  assert.equal(level.wallState('west_freight'), 'open', 'the third strap');
  assert.equal(level.strapsLeft('west_freight'), 0);
  assert.deepEqual(heard['foundry:wall'].map((p) => [p.wallId, p.how]), [['west_freight', 'strap']]);
  assert.equal(heard['foundry:strap'].length, 2, 'the last strap is the door falling, told once');
});

test('the Bruiser that guards the freight door is worth one strap dead, whatever it weighs', async (t) => {
  const h = await boot(t, 4);
  const { state, level, heard, player } = h;
  player.hull = player.hullMax = 1e6;
  h.put(player, -500, 800);
  let bruiser = null;
  h.step(60 * 25, () => { bruiser ??= state.entityList.find((e) => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival' && e.data.foundryGuard && e.mass > 60) ?? null; });
  assert.ok(bruiser?.mass >= DOOR.key.strapMass, `the stage's own Bruiser: ${bruiser?.mass}`);
  const { mass } = bruiser;
  const wreck = wreckIn(h, bruiser);
  for (const e of state.entityList) if (e.type === 'ship' && e.id !== player.id && e.alive !== false) e.alive = false;
  land(h, DOOR, () => wreck, 120);
  assert.deepEqual([level.wallState('west_freight'), level.strapsLeft('west_freight')], ['live', 2]);
  assert.deepEqual(heard['foundry:strap'].map((p) => p.mass), [mass]);
});

test('a full haul let go takes the freight door down in one, at what its ships weighed alive, and the same haul on the Rope does not', async (t) => {
  const h = await boot(t, 4);
  const { state, player, level, heard } = h;
  player.hull = player.hullMax = 1e6;
  const core = rock(10)(h, player.pos.x - h.hall.at.x + 60, player.pos.z - h.hall.at.z);
  h.step(2);
  const press = () => { state.input.actions.tetherFire = true; h.step(); state.input.actions.tetherFire = false; h.step(); };
  state.input.tetherPointer = { x: core.pos.x, z: core.pos.z, active: true, screenX: 545, screenY: 348 };
  press();
  state.input.tetherPointer = null;
  assert.equal(state.player.tether.active && state.player.tether.targetId, core.id);
  const far = (e) => Math.hypot(e.pos.x - core.pos.x, e.pos.z - core.pos.z);
  for (let i = 0; i < 3000 && state.haul.ships.length < 8; i++) {
    const [next] = state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival' && e.mass < 20).sort((a, b) => far(a) - far(b));
    if (next && i % 10 === 0) queuePhysicsImpulse(core, { x: (80 * (next.pos.x - core.pos.x) / far(next) - core.vel.x) * core.mass, y: 0,
      z: (80 * (next.pos.z - core.pos.z) / far(next) - core.vel.z) * core.mass });
    h.step();
  }
  const { ships } = state.haul;
  assert.equal(ships.length, 8);
  const whole = 10 + ships.reduce((sum, { mass }) => sum + mass, 0);
  let met = [];
  h.bus.on('physics:impact', (p) => {
    const other = p.aId === core.id ? p.bId : p.bId === core.id ? p.aId : null;
    if (state.entities.get(other)?.data?.roomToyId?.startsWith('foundry_inner_west_freight')) met.push(p.preSolveClosingSpeed);
  });
  const push = (speed) => {
    const { mass } = core.physicsBody;
    queuePhysicsImpulse(core, { x: (-speed - core.vel.x) * mass, y: 0, z: -core.vel.z * mass });
  };
  // Swung into the door on the Rope, just too slow for the steel to knock ships off it.
  h.put(player, -980, 800);
  h.put(core, -1040, 800);
  for (let i = 0; i < 70 && !met.length; i++) { push(0.9 * HAUL.knockSpeed); h.step(); }
  assert.ok(met[0] >= 55, `it met the door at ${met[0]}`);
  assert.equal(level.wallState('west_freight'), 'live');
  assert.equal(level.strapsLeft('west_freight'), 3);
  // And thrown at it.
  assert.equal(state.haul.ships.length, 8);
  met = [];
  // The stage's guards wait at this door, and a thrown haul goes off early beside a live ship (haul.js, 'near').
  // This case is the door's own law, so they are away. With them there the haul can burst short of the door.
  for (const e of state.entityList) if (e.type === 'ship' && e.alive !== false && e._haul == null && e.data?.runCohort === 'survival') e.alive = false;
  h.put(core, -1040, 800);
  push(120);
  h.step();
  press();
  assert.equal(state.haulFlying?.coreId, core.id, 'it is in the air');
  for (let i = 0; i < 70 && !met.length; i++) h.step();
  assert.equal(level.wallState('west_freight'), 'open');
  const [told] = heard['foundry:wall'];
  assert.equal(told.how, 'body');
  assert.equal(told.byPilot, true);
  assert.ok(told.mass >= 120 && told.mass <= whole, `it weighed ${told.mass} of ${whole}`);
  h.step(70);
  assert.ok(core.pos.x < h.at(DOOR.x, 0).x, `and went on through: ${(core.pos.x - h.hall.at.x).toFixed(0)}`);
});

test('a full haul tears the door away, the hot load breaks one strap per impact', async (t) => {
  for (const [make, how] of [[rock(125), 'body'], [billet, 'billet']]) {
    const h = await boot(t, 4);
    h.put(h.player, -500, 800);
    land(h, DOOR, make, 45).alive = false;
    assert.equal(h.level.wallState('west_freight'), 'live', 'too slow');
    if (make === billet) {
      for (const left of [2, 1]) {
        land(h, DOOR, make, 100).alive = false;
        assert.equal(h.level.strapsLeft('west_freight'), left);
      }
    }
    const body = land(h, DOOR, make, 100);
    assert.deepEqual(h.heard['foundry:wall'].map((p) => [p.wallId, p.how, p.bodyId]), [['west_freight', how, body.id]]);
    assert.equal(h.heard['foundry:strap'].length, make === billet ? 2 : 0);
  }
});

test('a sleeping wall only sparks, and a gun opens nothing', async (t) => {
  const h = await boot(t, 3);
  const { level, heard, player } = h;
  h.put(player, -900, 700); // in the yard, between the two
  assert.equal(level.wallState('west_freight'), 'sleeping');
  land(h, DOOR, rock(200), 150).alive = false;
  const walls = h.pieces().filter((e) => /^foundry_inner_(fuel_wall|west_freight)/.test(e.data.roomToyId));
  assert.equal(walls.length, 3);
  for (const wall of walls) for (let i = 0; i < 40; i++) shoot(h, wall, 1e5);
  h.step(2);
  const sparks = [];
  h.bus.on('combat:damage', (p) => sparks.push(p.targetId));
  // And a round that flies into the live wall.
  bolt(h, FUEL.x + WALL_HALF + 6, 700);
  h.step(2);
  assert.deepEqual([level.wallState('fuel_wall'), level.wallState('west_freight'), level.strapsLeft('west_freight')], ['live', 'sleeping', 3]);
  assert.ok(walls.some((wall) => sparks.includes(wall.id)), 'they strike it as they strike any wall');
  assert.equal(heard['foundry:wall'].length + heard['foundry:strap'].length, 0);
  assert.ok(walls.every((wall) => wall.alive && h.state.entities.get(wall.id) === wall));
});

test('the fuel wall falls to a Dart going off beside it, and to anything thrown that lands at 55', async (t) => {
  const dart = await boot(t, 3);
  const lit = (x) => { const ship3 = ship('detonator_dart')(dart, x, 640); dart.step(); shoot(dart, ship3); dart.step(2); return ship3; };
  dart.put(dart.player, -300, 900);
  lit(FUEL.x + WALL_HALF + 180);
  assert.equal(dart.heard['detonator:detonated'].length, 1);
  assert.equal(dart.level.wallState('fuel_wall'), 'live', 'too far off');
  const near = lit(FUEL.x + WALL_HALF + 40);
  const blast = dart.heard['detonator:detonated'][1];
  assert.equal(blast.entityId, near.id);
  assert.deepEqual(dart.heard['foundry:wall'].map((p) => [p.wallId, p.how, p.bodyId, p.byPilot, p.dirX, p.tick - blast.tick, p.blast, p.hitX]),
    [['fuel_wall', 'dart', near.id, true, -1, 0, blast.radius, blast.pos.x]], 'told on the tick it went off');

  const h = await boot(t, 3);
  h.put(h.player, -300, 900);
  land(h, { ...FUEL, z: 600 }, rock(4), 50).alive = false;
  assert.equal(h.level.wallState('fuel_wall'), 'live');
  land(h, { ...FUEL, z: 600 }, rock(4), 70);
  assert.deepEqual(h.heard['foundry:wall'].map((p) => p.how), ['body']);
});

test('a ship under its own engines only bumps the fuel wall, the pilot too, and the same ship thrown breaks it', async (t) => {
  const h = await boot(t, 3);
  land(h, { ...FUEL, z: 600 }, () => h.player, 150);
  h.put(h.player, -300, 900);
  land(h, { ...FUEL, z: 600 }, ship('wasp_swarmer'), 150).alive = false;
  assert.equal(h.level.wallState('fuel_wall'), 'live');
  land(h, { ...FUEL, z: 600 }, thrown(ship('wasp_swarmer')), 150);
  assert.deepEqual(h.heard['foundry:wall'].map((p) => p.how), ['body']);
});

test('a wall that a body breaks is open to a light ship and a shot on that same tick, and what broke it goes on through', async (t) => {
  const h = await boot(t, 3);
  const c = crossers(h);
  h.step();
  assert.deepEqual(h.heard['foundry:wall'].map((p) => [p.how, p.tick]), [['body', h.state.tick]]);
  assert.ok(c.gone().light >= 4, `the light ship went ${c.gone().light.toFixed(2)}`);
  assert.ok(c.gone().shot >= 40, `the shot went ${c.gone().shot.toFixed(2)}`);
  h.step(30);
  const { pilot, thrown: load } = c.read();
  assert.ok(pilot < -2 * WALL_HALF && load < -2 * WALL_HALF, `both that struck it went on through: ${pilot.toFixed(0)}, ${load.toFixed(0)}`);
});

test('with its ships dead and its wall up, the stage asks for its late ships until the wall falls', async (t) => {
  for (const [round, wallId, cast, everyS] of [[3, 'fuel_wall', [{ enemyId: 'detonator_dart', count: 2 }], 10], [4, 'west_freight', [{ enemyId: 'bruiser_brawler', count: 1 }], 20]]) {
    const h = await boot(t, round);
    const { bus, level, heard, state } = h;
    h.player.hull = h.player.hullMax = 1e6; // he sits still for a minute among the stage's ships
    const asked = heard['foundry:lateShips'];
    bus.emit('run:waveProgress', { wave: round, remaining: 1, total: 20, completionKind: 'cohort' });
    h.step(60);
    assert.equal(asked.length, 0, 'somebody is left');
    bus.emit('run:waveProgress', { wave: round, remaining: 0, total: 20, completionKind: 'cohort' });
    h.step();
    bus.emit('run:waveProgress', { wave: round, remaining: 1, total: 21, completionKind: 'cohort' });
    h.step(60 * everyS - 2);
    assert.equal(asked.length, 1);
    h.step(3);
    assert.deepEqual(asked.map((p) => [p.wallId, p.serial, p.cast, p.pays, p.wave]), [[wallId, 0, cast, false, round], [wallId, 1, cast, false, round]]);
    level.openWall(wallId, 'test');
    h.step(60 * everyS + 2);
    assert.equal(asked.length, 2, 'and then no more');
    assert.equal(state.run.wave, round);
  }
});

test('a pilot who never throws anything is not shut in: the wall goes by itself, and then he is told the way', async (t) => {
  for (const [round, wallId, everyS, gives, straps] of [[3, 'fuel_wall', 10, 4, 1], [4, 'west_freight', 20, 1, 3]]) {
    const h = await boot(t, round);
    const { bus, level, heard } = h;
    h.player.hull = h.player.hullMax = 1e6;
    bus.emit('run:waveProgress', { wave: round, remaining: 0, total: 20, completionKind: 'cohort' });
    h.step(60 * everyS * (gives + straps - 1) - 5);
    assert.equal(level.wallState(wallId), 'live', 'not before its time');
    assert.deepEqual(heard['foundry:strap'].map((p) => p.left), straps === 3 ? [2, 1] : []);
    h.step(10);
    assert.equal(level.wallState(wallId), 'open');
    const fell = heard['foundry:wall'].at(-1);
    assert.deepEqual([fell.wallId, fell.to, fell.how, fell.byPilot], [wallId, 'open', 'gave', false]);
    assert.equal(heard['foundry:lateShips'].length, gives + straps - 1, 'and nobody more is sent for');
    bus.emit('run:waveProgress', { wave: round, remaining: 0, total: 20, completionKind: 'cohort' });
    h.step(60 * 40, () => { for (const e of h.state.entityList) if (e.type === 'ship' && e.id !== h.player.id) e.alive = false; });
    assert.deepEqual(heard['foundry:wayOpen'].map((p) => p.serial), round === 4 ? [0, 1] : [], 'twice, and only where he has to fly through');
  }
});
