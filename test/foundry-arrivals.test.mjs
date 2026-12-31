// The staged Foundry: nothing that appears in the room appears where a shut wall keeps it from the pilot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createGameState } from '../src/core/gameState.js';
import { mulberry32 } from '../src/core/rng.js';
import { createRunState } from '../src/core/runState.js';
import {
  foundryDoorsFrom, foundryHallJoined, foundryHallOnPartition, foundryHallRoom,
  rankFoundryDoors, setFoundryHallWalls,
} from '../src/data/foundryHall.js';
import { FOUNDRY_STAGES, foundryWallStates } from '../src/data/foundryStages.js';
import { FOUNDRY_HAZARD_SPOTS } from '../src/data/hazardTotems.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { activeFoundryHall, ensureFoundryHall, pilotReach } from '../src/systems/foundryHallRuntime.js';
import { planHazardSpots } from '../src/systems/hazardTotems.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planSwarmBank } from '../src/systems/swarmBank.js';
import { createBroodWaves } from '../src/systems/swarmBroodWaves.js';
import { findSwarmArrival } from '../src/systems/swarmSafety.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const LEVEL = { through: 14 };
const STAGE_WALLS = FOUNDRY_STAGES.map(({ number, id, round, part }) => ({ name: `${number} ${id}`, states: foundryWallStates(LEVEL, round, part) }));
const ROOMS = {
  melt: [-2500, -1250, -1900, 1900], court: [-1050, 1050, -1900, 1900], cold_side: [1250, 2500, -1900, 1900],
  yard: [-1100, -690, 470, 950], weighbridge: [-1450, -1200, 550, 890],
};

/** A live run of the level with nothing in the hall but the pilot. */
function scene({ staged = true, wave = 1, seed = 7 } = {}) {
  const state = createGameState(seed);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active', retireToken: 't' });
  if (staged) state.run.telemetry = { ...state.run.telemetry, foundryLevel: LEVEL };
  const pilot = { id: state.nextEntityId++, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 40, rot: 0, data: {} };
  state.playerId = pilot.id;
  const add = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  add(pilot);
  const hall = ensureFoundryHall(state);
  const put = (x, z) => Object.assign(pilot.pos, { x: hall.at.x + x, z: hall.at.z + z });
  const rock = (x, z, radius = 6) => add({ id: state.nextEntityId++, type: 'asteroid', alive: true, collides: true,
    pos: { x: hall.at.x + x, z: hall.at.z + z }, vel: { x: 0, z: 0 }, radius, mass: 40, data: { swarmArenaDebris: true },
    physicsBody: { schemaVersion: 1, dynamic: true, radius, mass: 40, material: 'rock' } });
  return { state, hall, pilot, put, rock };
}

/** Somewhere a ship can be in this room. */
function spotIn(hall, room, roll) {
  const [x0, x1, z0, z1] = ROOMS[room];
  for (;;) {
    const x = hall.at.x + x0 + roll() * (x1 - x0), z = hall.at.z + z0 + roll() * (z1 - z0);
    if (foundryHallRoom(hall, x, z) === room && !foundryHallOnPartition(hall, x, z, 12)
      && !hall.solids.some((s) => Math.abs(x - s.pos.x) < s.halfX + 12 && Math.abs(z - s.pos.z) < s.halfZ + 12)) return { x, z };
  }
}

const joinedTo = (hall, pilot, seat) => foundryHallJoined(hall, seat.x, seat.z, pilot.pos.x, pilot.pos.z);

test('500 arrivals a stage, ships, bosses, files and insects: none in a room shut off from the pilot', () => {
  const { state, hall, pilot } = scene();
  const roll = mulberry32(11);
  const doors = hall.doors.map((door) => door.id);
  for (const { name, states } of STAGE_WALLS) {
    setFoundryHallWalls(hall, states);
    let landed = 0;
    for (let i = 0; i < 500; i++) {
      Object.assign(pilot.pos, spotIn(hall, Object.keys(ROOMS)[i % 5], roll));
      const turn = roll() * Math.PI * 2, course = roll() * Math.PI * 2;
      // Flying, often straight at a wall.
      Object.assign(pilot.vel, { x: Math.cos(course) * 260, z: Math.sin(course) * 260 });
      const at = { x: pilot.pos.x + Math.cos(turn) * 420, z: pilot.pos.z + Math.sin(turn) * 420 };
      const way = [{}, { capital: true }, { fileIndex: i % 4 }, { openingBay: true }, { foundryDoorId: doors[i % doors.length] },
        { require: (pos) => Math.hypot(pos.x - pilot.pos.x, pos.z - pilot.pos.z) >= SWARM_MIN_ARRIVAL_WU }, { near: true }][i % 7];
      const radius = way.capital ? 60 : way.require ? 3 : 14;
      const { near, ...options } = way;
      // An insect's first showing is placed near the pilot, not at a door.
      const seat = near
        ? findSwarmArrival(state, { x: pilot.pos.x + Math.cos(turn) * 130, z: pilot.pos.z + Math.sin(turn) * 130 }, 4, {})
        : findSwarmArrival(state, at, radius, { ingress: true, ...options });
      if (!seat) continue;
      landed++;
      assert.ok(joinedTo(hall, pilot, seat), `stage ${name}, ${JSON.stringify(options)}: pilot in the ${foundryHallRoom(hall, pilot.pos.x, pilot.pos.z)}, arrival in the ${foundryHallRoom(hall, seat.x, seat.z)}`);
    }
    assert.ok(landed > 350, `stage ${name}: ${landed} of 500 found a place`);
  }
});

test('wherever the pilot is, at every stage, a ship that is owed has a door it can come out of', () => {
  const { state, hall, pilot } = scene();
  const roll = mulberry32(5);
  for (const { name, states } of STAGE_WALLS) {
    setFoundryHallWalls(hall, { ...states, weighbridge_shutter: 'live' });
    for (const room of Object.keys(ROOMS)) {
      for (let i = 0; i < 30; i++) {
        Object.assign(pilot.pos, spotIn(hall, room, roll));
        const doors = foundryDoorsFrom(hall, pilot.pos.x, pilot.pos.z);
        assert.ok(doors.length > 0, `stage ${name}: no door leads to the ${room}`);
        assert.deepEqual(rankFoundryDoors(hall, pilot.pos, hall.start).map((door) => door.id).sort(), doors.map((door) => door.id).sort(),
          'the door the announcer names is one of them');
        if (doors.length === 1) continue; // Shut in with one door: it is used once the pilot is far enough from it.
        assert.ok(findSwarmArrival(state, { x: pilot.pos.x + 400, z: pilot.pos.z }, 14, { ingress: true }), `stage ${name}: nobody can reach the ${room}`);
      }
    }
  }
});

test('an insect that waits in a rock takes one on the pilot\'s side of the walls', () => {
  const born = (wave, { staged, rocks }) => {
    const { state, hall, pilot, put, rock } = scene({ staged, wave });
    if (staged) setFoundryHallWalls(hall, STAGE_WALLS[0].states);
    put(-1060, -900);
    for (const [x, z] of rocks) rock(x, z);
    const out = [];
    const waves = createBroodWaves({ state: () => state, emit() {}, clear() {}, live: () => [], phase: () => 0, pos: (b) => b,
      spawn: (kind, x, z) => { const b = { kind, x, z }; out.push(b); return b; }, holdFire() {}, aim() {}, steady() {}, anger() {} });
    waves.prepareWave(state.run, wave);
    for (let s = 0; s < 40; s++) { waves.spawnWave(state); state.simTime += 1; }
    return { out, hall, pilot };
  };
  // The only rock near his doors is through the wall, in the Melt. The other is far off in the Court.
  let through = 0, kept = 0;
  for (let wave = 5; wave <= 24; wave++) {
    const rocks = [[-1300, -650], [900, 900]];
    const plain = born(wave, { staged: false, rocks });
    through += plain.out.filter((b) => b.x < plain.hall.at.x - 1174).length;
    const { out, hall, pilot } = born(wave, { staged: true, rocks });
    for (const b of out) assert.ok(joinedTo(hall, pilot, b), `round ${wave}: a ${b.kind} in the ${foundryHallRoom(hall, b.x, b.z)}`);
    kept += out.length;
  }
  assert.ok(through > 0, 'today they do go through the wall');
  assert.ok(kept > 100, `${kept} insects came`);
});

test('the staged Bank is not laid out through a shut wall', () => {
  const plan = [{ id: 'charger', count: 2 }, { id: 'spitter', count: 1 }];
  const bank = (staged) => {
    const { state, hall, pilot, put, rock } = scene({ staged, wave: 7 });
    if (staged) setFoundryHallWalls(hall, STAGE_WALLS[0].states);
    put(-1100, -1000);
    rock(-1012, -1000);
    return { layout: planSwarmBank(state, state.run, 7, plan), hall, pilot };
  };
  const { layout, hall } = bank(false);
  assert.ok(layout && layout.first.x < hall.at.x - 1150, 'today the first charger starts through the wall');
  const shut = bank(true);
  for (const seat of shut.layout ? [shut.layout.first, shut.layout.second, shut.layout.spitter] : []) assert.ok(joinedTo(shut.hall, shut.pilot, seat));
});

test('with the pilot shut in beside the only door his round waits, and all of it comes when the wall opens', async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 3, request: { foundryStages: 4 } });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  const wave = runtime.getSystem('survivalWave');
  const physics = runtime.getSystem('physics');
  const hold = () => {
    Object.assign(player.pos, { x: hall.at.x - 1000, z: hall.at.z + 640 });
    Object.assign(player.vel, { x: 0, z: 0 });
    player.hull = player.hullMax;
    physics.seatRelocatedPlayerBody();
  };
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival');
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  runtime.step(DT);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  // Whoever landed before he was put in here.
  hold();
  const before = new Set(ships().map((e) => e.id));
  for (let i = 0; i < 900; i++) { hold(); runtime.step(DT); }
  const strangers = ships().filter((e) => !before.has(e.id));
  assert.deepEqual(strangers.map((e) => [e.data.enemyId, e.pos.x - hall.at.x, e.pos.z - hall.at.z]), [], 'nobody arrives where he cannot be reached');
  assert.ok(wave._pendingBodies() > 0, 'and the round still owes them');

  // Through the open wall, killed as they come so that the room has space for the next.
  runtime.getSystem('survivalArena').foundryLevel.openWall('fuel_wall', 'body', {});
  for (let i = 0; i < 6000 && state.run.phase === 'active'; i++) {
    hold();
    if (i % 30 === 0) {
      for (const ship of ships()) {
        runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id,
          origin: { kind: 'weapon', id: 'wpn_autocannon_m' }, packet: scalarHitToDamagePacket({ damage: 9e5, damageType: 'kinetic', pos: { ...ship.pos } }) });
      }
    }
    runtime.step(DT);
  }
  assert.notEqual(state.run.phase, 'active', `${wave._pendingBodies()} never came and the round cannot end`);
});

test('the electric and fire hazards wait until their room is open, and never step through a wall', () => {
  const { state, hall, pilot, put } = scene();
  const room = (id) => FOUNDRY_HAZARD_SPOTS.find((spot) => spot.id === id);
  const seen = new Set();
  for (const { name, states } of STAGE_WALLS) {
    setFoundryHallWalls(hall, states);
    for (const [x, z] of [[0, 0], [-1900, 0], [1900, 0], [-900, 700], [-1300, 700]]) {
      put(x, z);
      const spots = planHazardSpots(hall, FOUNDRY_HAZARD_SPOTS, pilotReach(state));
      for (const { id, pos } of spots) {
        seen.add(id);
        assert.ok(joinedTo(hall, pilot, pos), `stage ${name}: ${id}`);
        assert.equal(foundryHallRoom(hall, pos.x, pos.z), foundryHallRoom(hall, hall.at.x + room(id).x, hall.at.z + room(id).z), `${id} stays in its own room`);
      }
      const reached = FOUNDRY_HAZARD_SPOTS.filter((spot) => pilotReach(state)?.({ x: hall.at.x + spot.x, z: hall.at.z + spot.z }) ?? true);
      assert.equal(spots.length, reached.length, `stage ${name}: every one in reach is there`);
    }
  }
  assert.equal(seen.size, FOUNDRY_HAZARD_SPOTS.length);
});

test('round one of the level starts with the plain hall\'s rocks and nothing loose in a shut room', async (t) => {
  const loose = async (request) => {
    const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1, request });
    t.after(() => runtime.dispose());
    const hall = activeFoundryHall(state);
    const things = () => state.entityList.filter((e) => e.alive !== false && (e.type === 'asteroid' || e.data?.hazardTotemSpot || e.data?.redBarrel));
    return { runtime, state, player, hall, things };
  };
  const plain = await loose({});
  const { runtime, state, player, hall, things } = await loose({ foundryStages: 4 });
  const start = { pos: hall.start };
  assert.deepEqual(things().filter((e) => !joinedTo(hall, start, e.pos)).map((e) => [e.type, e.data?.hazardTotemSpot, e.pos.x - hall.at.x, e.pos.z - hall.at.z]), []);
  const rocks = (all) => all.filter((e) => e.type === 'asteroid' && e.data?.swarmArenaDebris).length;
  assert.ok(rocks(things()) > 0);
  assert.equal(rocks(things()), rocks(plain.things()));

  // Restocked while he is in the Cold Side, the Court he cannot get to is left alone.
  Object.assign(player.pos, { x: hall.at.x + 1900, z: hall.at.z });
  const had = new Set(things().map((e) => e.id));
  for (const e of things()) if (e.data?.swarmArenaDebris) e.alive = false;
  runtime.getSystem('swarmArena')._topUpHallStockpiles(state.run, 2, hall, { roundStart: true });
  const more = things().filter((e) => !had.has(e.id));
  assert.deepEqual(more.filter((e) => !joinedTo(hall, player, e.pos)).map((e) => [e.pos.x - hall.at.x, e.pos.z - hall.at.z]), []);
});

/** The catch-up rule over one ship of a round that has nothing else left. */
function lost(x, z, { pilot: [px, pz], stage = 0, staged = true, data = {}, boss = false }) {
  const s = scene({ staged, wave: 2 });
  if (staged) setFoundryHallWalls(s.hall, STAGE_WALLS[stage].states);
  s.put(px, pz);
  const ship = { id: 7, type: 'ship', alive: true, collides: true, radius: 12, team: 1, vel: { x: 0, y: 0, z: 0 }, pos: { x: s.hall.at.x + x, z: s.hall.at.z + z },
    data: { runCohort: 'survival', ai: { combatDoctrineId: 'pack_pursuit' }, ...data } };
  s.state.entities.set(7, ship);
  s.state.entityList.push(ship);
  const sys = Object.assign(Object.create(survivalWave), { state: s.state, helpers: {}, _swarm: { killTarget: 1 }, _wave: 2, _admittedTotal: 15, _plannedBodies: 15,
    _pending: [], _bossIds: new Set(boss ? [7] : []), _cohort: new Map([[7, { entity: ship }]]) });
  const from = { ...ship.pos };
  return { ...s, ship, sys, moved: () => ship.pos.x !== from.x || ship.pos.z !== from.z, run: (ticks) => { for (let i = 0; i < ticks; i++) sys._commitStragglers(); } };
}

test('a far ship is never dropped past a shut wall, and one shut in with nobody comes back through a door', () => {
  const roll = mulberry32(3);
  let pulled = 0;
  for (let stage = 0; stage < STAGE_WALLS.length; stage++) {
    for (let i = 0; i < 30; i++) {
      const { hall } = scene();
      const pick = (room) => { const at = spotIn(hall, room, roll); return [at.x - hall.at.x, at.z - hall.at.z]; };
      const rooms = Object.keys(ROOMS);
      const at = lost(...pick(rooms[(i * 3 + 1) % 5]), { pilot: pick(rooms[i % 5]), stage });
      const cut = !joinedTo(at.hall, at.pilot, at.ship.pos);
      at.run(600);
      if (!at.moved()) continue;
      pulled++;
      const where = `stage ${STAGE_WALLS[stage].name}: pilot in the ${foundryHallRoom(at.hall, at.pilot.pos.x, at.pilot.pos.z)}, ship now in the ${foundryHallRoom(at.hall, at.ship.pos.x, at.ship.pos.z)}`;
      assert.ok(joinedTo(at.hall, at.pilot, at.ship.pos), where);
      if (cut) {
        const door = Math.min(...foundryDoorsFrom(at.hall, at.pilot.pos.x, at.pilot.pos.z).map((d) => Math.hypot(d.pos.x - at.ship.pos.x, d.pos.z - at.ship.pos.z)));
        assert.ok(door < 260, `${where}, ${door.toFixed(0)} from the nearest door`);
        assert.ok(Math.hypot(at.ship.pos.x - at.pilot.pos.x, at.ship.pos.z - at.pilot.pos.z) >= SWARM_MIN_ARRIVAL_WU, `${where}, on his screen`);
      }
    }
  }
  assert.ok(pulled > 150, `${pulled} were brought back`);
  // Beyond the wall but near: the plain rule would leave a boss there for good.
  const boss = lost(-1300, -900, { pilot: [-1000, -900], boss: true });
  boss.run(1200);
  assert.ok(joinedTo(boss.hall, boss.pilot, boss.ship.pos), 'a boss is not left behind a wall either');
});

test('a guard is never moved from the doorway it was given, unless the pilot can no longer get to it', () => {
  const seat = [-900, 1500], pilot = [900, -1500];
  const plain = lost(...seat, { pilot });
  plain.run(600);
  assert.ok(plain.moved(), 'any other ship is brought back');
  const guard = lost(...seat, { pilot, data: { foundryGuard: 'fuel_wall' } });
  guard.run(3600);
  assert.equal(guard.moved(), false);
  assert.equal(guard.ship.data.ai.combatDoctrineId, 'pack_pursuit', 'nor sent off its post');
  const shut = lost(-1900, 0, { pilot, data: { foundryGuard: 'fuel_wall' } });
  shut.run(600);
  assert.ok(shut.moved() && joinedTo(shut.hall, shut.pilot, shut.ship.pos));
});
