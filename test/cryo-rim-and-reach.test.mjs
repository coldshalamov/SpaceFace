import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { spaceDebrisPocketAt, spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { clearanceFootprint, findSpaceGateArrival } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

const ARENA = 'cryo_drift';
const DT = 1 / 60;

function openCryo(t) {
  const seed = SWARM_ARCADE_SEEDS[ARENA];
  const state = createGameState(seed);
  state.mode = 'flight';
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(run, { arenaId: ARENA, wave: 1, phase: 'active' });
  state.run = run;
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity({ ...spec, id: spec.id ?? state.nextEntityId++ });
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) { state.entities.get(id).alive = false; },
  };
  const room = Object.create(survivalArena);
  const terrain = Object.create(swarmArena);
  const ctx = { state, bus, helpers };
  room.init(ctx);
  terrain.init(ctx);
  t.after(() => { terrain.destroy(); room.destroy(); });
  const pilot = helpers.spawnEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: { x: -820, z: 520 } }));
  state.playerId = pilot.id;
  bus.emit('run:wavePlanned', { wave: run.wave, plan: planWave({ seed, arenaId: ARENA, wave: run.wave }), tick: state.tick });
  return { state, bus, helpers, pilot, room, terrain, level: activeSwarmSpaceLevel(state) };
}

test('the Swarm opener stocks seven bodies in reach and only refills an empty launch pocket after the pilot leaves', (t) => {
  const { state, helpers, pilot, room, terrain, level } = openCryo(t);
  const pocket = level.debrisPockets.find(p => p.id === 'cryo-pocket-start');
  const loose = () => state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]);
  const contents = () => loose().filter(e => spaceDebrisPocketAt(level, e.pos.x, e.pos.z, clearanceFootprint(e)) === pocket);
  function topUp() {
    state.simTime += 2;
    state.tick += 120;
    terrain.update(DT, state);
  }

  const firstStock = contents();
  const wasp = makeEnemySpawnSpec('wasp_swarmer', 1, pilot.pos);
  for (const gate of level.gates) {
    const seat = findSpaceGateArrival(state, level, clearanceFootprint(wasp), { gate: gate.gate });
    assert.equal(seat?.gateId, gate.id, `${gate.id} can take a Wasp through its own runway`);
  }
  assert.equal(firstStock.length, 7);
  assert.equal(loose().length, 14);
  assert.equal(firstStock.filter(e => e.type === 'wreck').length, 1);
  assert.equal(firstStock.filter(e => e.type === 'asteroid').length, 6);
  for (const body of firstStock) {
    assert.ok(Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z) <= 350);
    assert.equal(Math.hypot(body.vel.x, body.vel.z), 0, 'loose mass waits until touched');
  }
  const rocks = firstStock.filter(e => e.type === 'asteroid');
  assert.ok(firstStock.filter(e => e.type === 'wreck').every(wreck => rocks.every(rock => wreck.mass > rock.mass)));

  pilot.pos.x = pocket.x + 601;
  pilot.pos.z = pocket.z;
  for (const body of firstStock.slice(1)) helpers.removeEntity(body.id);
  topUp();
  assert.deepEqual(contents().map(e => e.id), [firstStock[0].id], 'a partial pocket does not trickle in new rocks');
  helpers.removeEntity(firstStock[0].id);
  pilot.pos.x = pocket.x + 600;
  topUp();
  assert.equal(contents().length, 0, 'the empty pocket stays empty while the pilot is within 600 WU');
  pilot.pos.x = pocket.x + 601;
  topUp();
  assert.equal(contents().length, 7);
  assert.equal(loose().length, 14, 'the coves cannot spend the launch pocket’s reserved supply');

  const displaced = contents();
  for (const [i, body] of displaced.entries()) {
    body.pos.x = pocket.x - 350 - i * 50;
    body.pos.z = pocket.z;
  }
  helpers.removeEntity(displaced[0].id);
  topUp();
  assert.equal(contents().length, 0, 'one free room slot cannot start a partial batch');
  for (const body of displaced.slice(1)) helpers.removeEntity(body.id);
  topUp();
  assert.equal(contents().length, 7, 'the launch pocket refills when all seven room slots free up');
  assert.equal(loose().length, 14);

});

test('the fitted rim leaves the four gate gaps and gives every other slot a solid', () => {
  const level = spaceLevelFor(ARENA);
  const rim = level.setpieces.filter(piece => piece.toys[0].spaceStructure === 'rim');
  assert.ok(rim.length >= 30 && rim.length <= 35);
  const slots = new Set(rim.map(piece => {
    const slot = Number(piece.toys[0].id.match(/cryo-rim-(\d+)/)[1]);
    assert.equal(piece.id, slot % 2 ? 'place_dead_hulk' : 'place_rock_ice_monolith');
    assert.ok(piece.toys.every(toy => toy.solid && level.solids.some(solid => solid.id === toy.id)));
    assert.ok(level.gates.every(gate => Math.hypot(piece.prop.x - gate.pos.x, piece.prop.z - gate.pos.z) >= 270));
    return slot;
  }));
  for (let slot = 0; slot < 39; slot++) {
    if (slots.has(slot)) continue;
    const angle = 2 * Math.PI * (slot + 0.25) / 39;
    assert.ok(level.gates.some(gate => Math.hypot(2100 * Math.cos(angle) - gate.pos.x, 1580 * Math.sin(angle) - gate.pos.z) < 500));
  }
});

test('Hitch and Wasp can coast through both reactor cuts while the wreck itself stops a straight run', async t => {
  const { state, helpers, level } = openCryo(t);
  const walls = state.entityList.filter(body => body.data?.spaceSetpieceId);
  assert.equal(walls.length, level.solids.length);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const coast = { mode: 'tumbling', force: { x: 0, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'hitstun_free' };
  for (const chasing of [false, true]) {
    for (const [x, z, vx, vz, steps, clear] of [
      [430, 640, 600, 0, 100, true],
      [830, 640, 0, 600, 46, true],
      [430, 350, 600, 0, 100, false],
    ]) {
      const pos = { x: level.at.x + x, z: level.at.z + z };
      const spec = chasing ? makeEnemySpawnSpec('wasp_swarmer', 1, pos)
        : makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos });
      const hull = helpers.spawnEntity({ ...spec, rot: Math.atan2(vz, vx), vel: { x: vx, z: vz } });
      owner.syncFromEntities([...walls, hull]);
      for (let i = 0; i < steps; i++) {
        writePhysicsControl(hull, coast);
        owner.step(DT, ++state.tick);
      }
      const error = Math.hypot(hull.pos.x - level.at.x - x - vx * DT * steps,
        hull.pos.z - level.at.z - z - vz * DT * steps);
      assert.ok(clear ? error < 1 : error > 200, `run from ${x},${z} ends ${error} WU off course`);
      helpers.removeEntity(hull.id);
    }
  }
});
