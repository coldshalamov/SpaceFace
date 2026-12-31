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
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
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
