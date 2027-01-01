// Safe room 1 of the staged Foundry, the Weighbridge, and the walls after the last stage: in the real game with real physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryDoorsFrom, planFoundryHall, setFoundryHallWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGES, FOUNDRY_TRAIN, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { validateRunState } from '../src/core/runState.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const BOX = FOUNDRY_SAFE_ROOMS.weighbridge;
const HEARD = ['run:waveCleared', 'run:wavePlanned', 'run:breathEndRequested', 'foundry:wall', 'freight:train', 'freight:departed', 'run:ended'];

async function boot(t, startWave = 4, foundryStages = 4) {
  const game = await bootFoundrySwarm({ startWave, request: { foundryStages } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const arena = runtime.getSystem('survivalArena');
  const level = arena.foundryLevel;
  const heard = Object.fromEntries(HEARD.map((name) => [name, []]));
  for (const name of HEARD) bus.on(name, (p) => heard[name].push({ ...p, tick: state.tick, phase: p.phase ?? state.run.phase }));
  const put = (body, x, z, vx = 0, vz = 0) => {
    Object.assign(body.pos, { x: hall.at.x + x, z: hall.at.z + z });
    Object.assign(body.vel, { x: vx, z: vz });
    if (body.prevPos) Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    if (body === player) runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  /** `each` may say true to stop. */
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { if (player.alive) player.hull = player.hullMax; runtime.step(DT); if (each?.() === true) return true; } return false; };
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival');
  const sink = (ship) => runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id, origin: { kind: 'charge', id: 'test' },
    packet: scalarHitToDamagePacket({ damage: 9e5, damageType: 'kinetic', pos: { ...ship.pos } }) });
  const shut = () => level.wallState(FOUNDRY_WEIGHBRIDGE_SHUTTER) !== 'open';
  const local = () => ({ x: player.pos.x - hall.at.x, z: player.pos.z - hall.at.z });
  const until = (phase, ticks = 600) => assert.ok(step(ticks, () => state.run.phase === phase), `${state.run.phase} never came to ${phase}`);
  /** The door is down, its train is out, and the pilot flies in. `keep`: some of the ships are alive. */
  const enter = ({ vx = 0, keep = false } = {}) => {
    assert.equal(level.openWall('west_freight', 'test'), true);
    put(player, 0, -900);
    step(60 * 14, () => { if (!keep) ships().forEach(sink); });
    assert.equal(heard['freight:train'].at(-1).phase, 'standing', 'the train is at its wedge');
    put(player, DOOR.x - 30, 800, vx);
    assert.ok(step(5, () => heard['run:waveCleared'].length > 0), 'he is through and the round is won');
  };
  /** Answer whatever is dealt. */
  const settle = () => { for (let i = 0; i < 40 && state.run.pilot?.offer; i++) { bus.emit('run:pilotCardRequested', { index: 0 }); step(); } assert.ok(!state.run.pilot?.offer); };
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  return { ...game, hall, arena, level, heard, put, step, ships, sink, shut, local, until, enter, settle };
}

/** A hand of cards that waits for his answer, whether or not this short round earned him one. */
const deal = (h) => { h.state.run.pilot = { nodes: [], points: {}, banked: 1, offer: { cards: ['gunner_plus_shot'], rerolls: 0 } }; assert.equal(validateRunState(h.state.run).ok, true); };

test('no enemy door of the staged level opens into the Weighbridge, and the plain hall keeps the one it has there', () => {
  const at = { x: 40, z: -70 };
  const plain = planFoundryHall({ at });
  const wing = plain.doors.find((door) => door.id === 'door_pw_s_wing');
  assert.deepEqual([wing.pos.x - at.x, wing.pos.z - at.z], [-1174, 600]);
  assert.equal(foundryDoorsFrom(plain, at.x - 1700, at.z), plain.doors, 'the very list it always was');
  for (const { number } of FOUNDRY_STAGES) {
    for (const cleared of [false, true]) {
      const hall = planFoundryHall({ at });
      const { round, part } = FOUNDRY_STAGES[number - 1];
      setFoundryHallWalls(hall, foundryWallStates({ through: 14 }, round, part, cleared));
      if (!hall.walls) continue;
      for (const [x, z] of [[0, 260], [-1700, 0], [-1700, 800], [-1300, 800], [-900, 700], [1700, 0]]) {
        const doors = foundryDoorsFrom(hall, at.x + x, at.z + z);
        assert.ok(doors.length && !doors.some((door) => door.id === wing.id), `stage ${number}, pilot at ${x}, ${z}`);
      }
    }
  }
});

test('the shutter comes down behind the pilot, waits for his hand, and lifts for him when he flies up to it', async (t) => {
  const h = await boot(t);
  const { state, player } = h;
  assert.equal(h.shut(), false);
  h.enter();
  h.step(3);
  assert.equal(state.run.phase, 'cleanup');
  assert.equal(h.shut(), true, 'he is in and alone');
  h.until('draft');
  deal(h);
  h.put(player, -1450, 800);
  h.step(60);
  assert.equal(h.shut(), true, 'not before his cards');
  assert.equal(h.heard['run:breathEndRequested'].length, 0);
  state.run.pilot.offer = null;
  h.put(player, -1280, 640);
  h.step(600);
  assert.equal(h.shut(), true, 'there is no clock');
  assert.equal(state.run.phase, 'draft');
  h.put(player, -1420, 800);
  h.step(2);
  assert.equal(h.shut(), false, 'it lifts for him');
  h.put(player, -1300, 700);
  h.step(30);
  assert.equal(h.shut(), false, 'and stays up');
  h.put(player, -1470, 800, -250);
  assert.ok(h.step(120, () => state.run.phase === 'wave_intro'), 'out into the Melt, and round 5 begins');
  assert.ok(h.local().x < -1540);
  assert.equal(h.heard['run:breathEndRequested'].length, 1);
  assert.equal(h.shut(), false);
});

test('cards closing with him at the shutter leave it down until he rests and comes at it fresh', async (t) => {
  const h = await boot(t);
  const { state, player } = h;
  h.enter();
  h.until('draft');
  deal(h);
  h.put(player, -1450, 800);
  h.step(30);
  assert.equal(h.shut(), true);
  h.settle();
  h.step(120);
  assert.equal(h.shut(), true, 'parked in the zone when his cards close, it stays down');
  assert.equal(state.run.phase, 'draft');
  assert.equal(h.heard['run:breathEndRequested'].length, 0);
  h.put(player, -1280, 640);
  h.step(60);
  assert.equal(h.shut(), true, 'resting away from it does not lift it');
  h.put(player, -1420, 800);
  h.step(3);
  assert.equal(h.shut(), false, 'rested, then a fresh approach lifts it');
});

test('drifting up to the shutter after cards does not open it', async (t) => {
  const h = await boot(t);
  const { state, player } = h;
  h.enter();
  h.until('draft');
  deal(h);
  h.put(player, -1180, 800);
  h.step(5);
  state.run.pilot.offer = null;
  h.put(player, -1420, 800, -40);
  h.step(5, () => h.put(player, -1420, 800, -40));
  assert.equal(h.shut(), true, 'moving, he has not rested');
  h.put(player, -1420, 800);
  h.step(60);
  assert.equal(h.shut(), true, 'coasting to a stop is not asking through');
});

test('parked beside the shutter when his cards close, held thrust lifts it and a short push does not', async (t) => {
  const h = await boot(t);
  const { state, player } = h;
  h.enter();
  h.until('draft');
  deal(h);
  h.put(player, -1450, 800);
  h.step(5);
  h.settle();
  h.step(60);
  assert.equal(h.shut(), true);
  assert.equal(state.run.phase, 'draft');
  steer(state, player, -1, 0);
  h.step(10, () => steer(state, player, -1, 0));
  assert.equal(h.shut(), true, 'a short push is not asking through');
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  h.step(20);
  assert.equal(h.shut(), true);
  steer(state, player, -1, 0);
  h.step(60, () => steer(state, player, -1, 0));
  assert.equal(h.shut(), false, 'held thrust at the shutter lifts it');
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
});

test('fast arrival cannot fly through the room: the shutter closes safely and holds him to the rest', async (t) => {
  const h = await boot(t);
  const { state } = h;
  h.enter({ vx: -900 });
  h.step(60);
  assert.equal(h.shut(), true, 'down before he reaches the Melt');
  assert.ok(h.local().x > BOX.shutter, 'he did not get through the shutter');
  assert.equal(state.run.wave, 4);
  assert.ok(!['wave_intro', 'active'].includes(state.run.phase), 'round 5 has not begun');
});

test('it does not drop on a pilot already at the steel, and closes once he is clear of it', async (t) => {
  const h = await boot(t);
  const { player } = h;
  h.enter();
  h.level.raiseShutter();
  h.put(player, -1480, 800);
  h.step(5);
  assert.equal(h.shut(), false, 'not on a hull at the steel');
  h.put(player, -1300, 800);
  h.step(3);
  assert.equal(h.shut(), true, 'and down once he is clear');
});

test('with a ship in there with him, or something in the doorway, it stays up until they are gone', async (t) => {
  const h = await boot(t);
  const { runtime, player, hall } = h;
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: hall.at.x - 1300, z: hall.at.z + 620 });
  h.enter();
  // Put there before the shutter is looked at again.
  h.level.raiseShutter();
  const guest = runtime.spawn({ ...spec, data: { ...spec.data, runCohort: 'survival', runWave: 4 } });
  h.step(40, () => { h.put(guest, -1300, 620); h.put(player, -1230, 850); });
  assert.equal(h.shut(), false);
  guest.alive = false;
  const rock = runtime.spawn({ type: 'asteroid', pos: { x: hall.at.x - 1520, z: hall.at.z + 800 }, vel: { x: 0, z: 0 }, radius: 12, mass: 30, hull: 1e6, hullMax: 1e6,
    collides: true, physicsBody: { mass: 30, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  h.step(20, () => h.put(rock, -1520, 800));
  assert.equal(h.shut(), false, 'it does not come down on a rock');
  h.put(rock, -1800, 1000);
  h.step(3);
  assert.equal(h.shut(), true);
});

test('out by the smashed east door before his cards: his cards first, then the round, and never a stuck run', async (t) => {
  for (const way of ['east', 'later']) {
    const h = await boot(t);
    const { state, bus, player } = h;
    h.enter();
    h.put(player, -900, 800);
    h.until('draft');
    deal(h);
    h.step(90);
    assert.equal(state.run.phase, 'draft', 'not without his cards');
    assert.equal(h.heard['run:breathEndRequested'].length, 0);
    if (way === 'later') bus.emit('run:breathEndRequested', { later: true, wave: 4, runToken: state.run.retireToken });
    else state.run.pilot.offer = null;
    assert.ok(h.step(10, () => state.run.phase === 'wave_intro'), `${way}: the round begins`);
    h.step(200);
    assert.equal(state.run.wave, 5);
    assert.equal(state.run.phase, 'active');
    assert.equal(h.shut(), false);
  }
});

test('the round accepted from inside with the shutter down: it is up before round 5 is set up', async (t) => {
  const h = await boot(t);
  const { state, bus } = h;
  let atPlan = null;
  bus.on('run:wavePlanned', () => { atPlan ??= h.shut(); });
  h.enter();
  h.until('draft');
  h.settle();
  assert.equal(h.shut(), true);
  bus.emit('run:breathEndRequested', { wave: 4, runToken: state.run.retireToken });
  h.step(400, () => { assert.ok(!(h.shut() && ['wave_intro', 'active'].includes(state.run.phase) && state.run.wave === 5), 'down in a live round'); });
  assert.equal(state.run.phase, 'active');
  assert.equal(atPlan, false);
});

test('a train due through the doorway lifts the shutter before its horn, and it falls again behind the train', async (t) => {
  const h = await boot(t);
  const { bus, player } = h;
  h.enter();
  h.until('draft');
  h.settle();
  h.put(player, -1300, 640);
  h.step(5);
  assert.equal(h.shut(), true);
  bus.emit('freight:trainSend', { toX: -1200 });
  assert.equal(h.shut(), true, 'a train that stops short of it does not need it');
  h.step(60 * 14, () => h.put(player, -1300, 640));
  assert.equal(h.heard['freight:train'].at(-1).phase, 'standing');
  bus.emit('freight:trainSend', { dir: -1, toX: -2100 });
  assert.equal(h.shut(), false, 'up at once');
  let over = 0, down = 0;
  h.step(60 * 14, () => {
    h.put(player, -1300, 640);
    const cars = h.state.entityList.filter((e) => e.alive !== false && e.type === 'container').map((e) => e.pos.x - h.hall.at.x);
    if (cars.some((x) => Math.abs(x - (BOX.shutter - 24)) < 44)) { over++; if (h.shut()) down++; }
  });
  assert.ok(over > 30, 'the train went through it');
  assert.equal(down, 0, 'and it was up for every car');
  assert.equal(h.shut(), true, 'then down again');
});

/** Round 5 as the Iron Maw plays it, shot down as it comes. `hold` keeps the pilot somewhere. */
function playOut(h, hold) {
  // The pack is hurt in no round before the pilot has touched the stick in it.
  steer(h.state, h.player, 1, 0);
  return h.step(60 * 90, () => {
    hold();
    if (h.state.tick % 20 === 0) h.ships().forEach(h.sink);
    return h.heard['run:waveCleared'].some((p) => p.wave === 5);
  });
}

test('after the last stage nothing vanishes round the pilot: the walls, the pads and the shutter\'s frame stay while he is there', async (t) => {
  const h = await boot(t);
  const { state, player, hall, bus, arena } = h;
  h.enter();
  h.until('draft');
  h.settle();
  const near = () => hall.innerWalls.filter((p) => p.wallId !== FOUNDRY_WEIGHBRIDGE_SHUTTER
    && Math.hypot(Math.max(0, Math.abs(p.pos.x - player.pos.x) - p.halfX), Math.max(0, Math.abs(p.pos.z - player.pos.z) - p.halfZ)) < 480).map((p) => p.id);
  const pads = () => state.entityList.filter((e) => e.alive !== false && e.data?.swarmFloorPad?.room).map((e) => e.data.swarmFloorPad.padId).sort();
  const stay = () => h.put(player, -1085, 700);
  stay();
  const seen = near();
  assert.ok(seen.length >= 10, seen.join());
  h.step(60 * 25, () => { stay(); assert.deepEqual(near(), seen, `tick ${state.tick}, ${state.run.phase}`); });
  assert.deepEqual([state.run.wave, state.run.phase], [5, 'active']);
  assert.deepEqual(pads(), ['weighbridge-forge', 'weighbridge-repair']);
  assert.ok(['east_freight', 'west_tunnel'].every((id) => h.level.wallState(id) === 'open'), 'both ends of the rail are clear');
  assert.equal(h.level.wallState('west_freight'), 'open');
  assert.equal(h.heard['freight:departed'].length, 1, 'and round 5 has its trains');
  assert.ok(playOut(h, stay), 'the round is won');
  assert.deepEqual(near(), seen);
  h.until('draft');
  h.settle();
  bus.emit('run:breathEndRequested', { wave: 5, runToken: state.run.retireToken });
  h.step(300, stay);
  assert.equal(state.run.wave, 6);
  assert.deepEqual(near(), seen, 'also in round 6');
  // He goes, and it is the plain hall again.
  h.put(player, 0, 0);
  h.step(2);
  assert.equal(hall.walls, null);
  assert.equal(hall.solids.length, 296);
  assert.deepEqual(pads(), []);
  assert.deepEqual([...arena._hall.solids.keys()].filter((id) => id.startsWith('foundry_inner')), []);
  h.step(120);
  assert.equal(state.run.phase, 'active');
});

test('and when he leaves, round 5 is today\'s and plays to its end', async (t) => {
  const h = await boot(t);
  const { state, player } = h;
  h.enter();
  h.until('draft');
  h.settle();
  h.put(player, -900, 760);
  assert.ok(h.step(30, () => state.run.wave === 5));
  h.put(player, 0, 0);
  h.step(3);
  assert.equal(h.hall.walls, null);
  assert.ok(playOut(h, () => h.put(player, 0, 0)));
});
