import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand, writePhysicsControl } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { spaceDebrisPocketAt } from '../src/data/swarmSpaceLevels.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { clearanceFootprint, findSpaceGateArrival } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

const ARENA = 'lagrange_crucible';
const DT = 1 / 60;

function openLagrange(t) {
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
  const pilot = helpers.spawnEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: { x: 980, z: -410 } }));
  state.playerId = pilot.id;
  bus.emit('run:wavePlanned', { wave: run.wave, plan: planWave({ seed, arenaId: ARENA, wave: run.wave }), tick: state.tick });
  return { state, helpers, pilot, room, terrain, level: activeSwarmSpaceLevel(state) };
}

test('the Swarm opener stocks six bodies in reach and only refills an empty launch pocket after the pilot leaves', (t) => {
  const { state, helpers, pilot, room, terrain, level } = openLagrange(t);
  const pocket = level.debrisPockets.find(p => p.id === 'crucible-cove-start');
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
  assert.equal(firstStock.length, 6);
  assert.equal(loose().length, 14);
  assert.equal(firstStock.filter(e => e.type === 'wreck').length, 2);
  assert.equal(firstStock.filter(e => e.type === 'asteroid').length, 4);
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
  assert.equal(contents().length, 6);
  assert.equal(loose().length, 14, 'the coves cannot spend the launch pocket’s reserved supply');

  pilot.pos.x = level.at.x + 2115;
  pilot.pos.z = level.at.z + 134;
  room.update(DT, state);
  const command = consumePhysicsCommand(pilot);
  assert.ok(!command?.impulses?.some(impulse => impulse.kind === 'space_boundary_restore'),
    'there is no turn-back force before the exposed armor face');
});

test('live native footprints leave only the four Jump-Ring openings wider than 160 WU', async (t) => {
  const { level, state } = openLagrange(t);
  const rim = state.entityList.filter(e => e.data?.roomToyId?.startsWith('crucible-rim-'));
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(rim);
  const gaps = [];
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    const aColliders = owner.records.get(a.id).colliders;
    const bColliders = owner.records.get(b.id).colliders;
    const near = aColliders.some(ca => bColliders.some(cb => {
      const contact = ca.shape.contactShape(ca.translation(), ca.rotation(), cb.shape, cb.translation(), cb.rotation(), 160);
      return contact && contact.distance <= 160;
    }));
    if (near) continue;
    const dx = b.pos.x - a.pos.x;
    const dz = b.pos.z - a.pos.z;
    const distance = Math.hypot(dx, dz);
    const gate = level.gates.find(({ pos }) => {
      const along = ((pos.x - a.pos.x) * dx + (pos.z - a.pos.z) * dz) / distance;
      const across = Math.abs((pos.x - a.pos.x) * dz - (pos.z - a.pos.z) * dx) / distance;
      return along > 270 && along < distance - 270 && across < 270;
    });
    assert.ok(gate, `unexpected opening between ${a.id} and ${b.id}`);
    gaps.push(gate.id);
  }
  assert.deepEqual(gaps.sort(), level.gates.map(gate => gate.id).sort());
});

test('an 800 WU/s Wasp hull rebounds from the live rim in the native solver', async (t) => {
  const { state, helpers } = openLagrange(t);
  const rim = state.entityList.filter(e => e.data?.roomToyId?.startsWith('crucible-rim-'));
  assert.equal(rim.length, 18);
  const plate = rim[0];
  const outward = { x: Math.cos(plate.rot), z: -Math.sin(plate.rot) };
  const hull = helpers.spawnEntity({
    ...makeEnemySpawnSpec('wasp_swarmer', 1, {
      x: plate.pos.x - outward.x * 520,
      z: plate.pos.z - outward.z * 520,
    }),
    vel: { x: outward.x * 800, z: outward.z * 800 },
  });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  // The room's live static bodies are the only containment here. No boundary impulses.
  owner.syncFromEntities([...rim, hull]);
  const nativeHull = owner.records.get(hull.id).body;
  const control = { mode: 'tumbling', force: { x: 0, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'hitstun_free' };
  assert.ok(Math.abs(Math.hypot(nativeHull.linvel().x, nativeHull.linvel().z) - 800) < 0.01);
  let furthest = -Infinity;
  let rebounded = false;
  for (let tick = 1; tick <= 90; tick++) {
    writePhysicsControl(hull, control);
    owner.step(DT, tick);
    const { x, z } = nativeHull.translation();
    const radial = (x - plate.pos.x) * outward.x + (z - plate.pos.z) * outward.z;
    furthest = Math.max(furthest, radial);
    const velocity = nativeHull.linvel();
    if (velocity.x * outward.x + velocity.z * outward.z < -1) rebounded = true;
  }
  assert.ok(furthest > 35 && furthest < 90, `the Wasp hits the actual inner armor face (reached ${furthest} WU)`);
  assert.ok(rebounded, 'contact reverses the outward velocity');
});
