import assert from 'node:assert/strict';
import test from 'node:test';
import { primitiveBlocksSegment } from '../src/combat/lineOfSight.js';
import { createSimulation } from '../src/core/sim.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';

// Round two, Corsair hunting a pilot beyond the start press. Use the door
// as origin, matching the recorded poses. Only the planner and ports tick.
function pressHunt(t, doctrine) {
  const sim = createSimulation({ seed: 47, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 280, z: 0 }, mass: 38, hull: 408, radius: 12 });
  state.playerId = pilot.id;
  state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID, ruleset: 'swarm', phase: 'active', wave: 2 };
  const hall = ensureFoundryHall(state);
  Object.assign(pilot.pos, { x: 882, z: 288 });
  const spec = makeEnemySpawnSpec('corsair_raider', 1, { x: 312, z: 178 });
  const ship = sim.spawn(applySwarmFeelSpec(spec, 'corsair_raider', swarmFeel(state)));
  assert.equal(ship.data.ai.swarmTellFloor, true);
  ship.data.runCohort = 'survival';
  Object.assign(ship.data.ai, {
    hostileTeams: [0], combatDoctrineId: doctrine, swarmLastStand: true, swarmHunt: true,
    activity: { kind: 'attack_run', reason: 'swarm_hunt:2', targetId: pilot.id },
  });
  function column(pos, hx, hz) {
    return sim.spawn({ type: 'station', pos: { ...pos }, radius: Math.hypot(hx, hz), collides: true, fixedBody: true,
      data: { foundryHallPiece: 'obstacle', roomDynamic: false, foundryHallBox: { hx, hz } } });
  }
  const columns = hall.solids.filter(p => p.id.startsWith('foundry_start_press'))
    .map(p => column(p.pos, p.halfX, p.halfZ));
  assert.equal(columns.length, 2);
  const goal = () => {
    for (let i = 0; i < 30; i++) sim.step();
    const g = sim.registry.get('tacticalAI').brain.maneuver.inspect(ship.id).lastRequest.goal;
    return { x: g.pointX, z: g.pointZ };
  };
  return { ship, pilot, columns, column, goal, hall, sim };
}

function blocked(a, b, column, pad) {
  const { hx, hz } = column.data.foundryHallBox;
  return primitiveBlocksSegment(a, b, { kind: 'obb', ...column.pos, rot: 0, hx: hx + pad, hz: hz + pad });
}

for (const doctrine of ['brawler_commit', 'pack_pursuit']) {
  test(`${doctrine} clears the press column and resumes pursuit`, t => {
    const { ship, pilot, columns, goal } = pressHunt(t, doctrine);
    assert.ok(columns.some(c => blocked(ship.pos, pilot.pos, c, 0)));
    // The recorded hull is already touching the column. Its next command
    // must head out along the face, not aim at another point inside it.
    const next = goal();
    assert.ok(next.x < ship.pos.x && next.z > 208 + ship.radius);
    assert.ok(columns.every(c => !blocked(ship.pos, next, c, 0)));
    Object.assign(ship.pos, { x: 291, z: 120 });
    const leg = goal();
    assert.ok(columns.every(c => !blocked(ship.pos, leg, c, ship.radius)));
    Object.assign(ship.pos, leg);
    assert.deepEqual(goal(), { x: pilot.pos.x, z: pilot.pos.z });
  });
}

test('a second machine closing the corner makes the hunter take the other end', t => {
  const { ship, column, columns, goal } = pressHunt(t, 'brawler_commit');
  columns.push(column({ x: 281, z: 250 }, 10, 10));
  const next = goal();
  assert.ok(next.z < 132 - ship.radius);
  assert.ok(columns.every(c => !blocked(ship.pos, next, c, 0)));
});

test('the last Raider clears the Wasp wreck without steering into the neighbouring ingot stack', t => {
  const { ship, pilot, hall, sim, column, goal } = pressHunt(t, 'pack_pursuit');
  // Stock Hornet, 73311, R2 at tick 1800. In the full fight the hunter
  // kept ordering a sidestep straight into the steel for a further 23 s.
  const cargo = hall.solids.find(s => s.id === 'foundry_start_ingots_1');
  const steel = column(cargo.pos, cargo.halfX, cargo.halfZ);
  const here = (dx, dz) => ({ x: cargo.pos.x + dx, z: cargo.pos.z + dz });
  Object.assign(pilot.pos, here(-182.68, 21.90));
  Object.assign(ship.pos, here(28.33, -30.75));
  Object.assign(ship.vel, { x: 2.48, z: 5.87 });
  ship.rot = 2.897;
  for (const pos of [here(-5, -45), here(1, -79)]) {
    sim.spawn({ type: 'wreck', pos, mass: 16, radius: 12, hull: 1, collides: true });
  }
  const leg = goal();
  assert.ok(!blocked(ship.pos, leg, steel, 0), JSON.stringify(leg));
  assert.ok(leg.z < cargo.pos.z - cargo.halfZ - ship.radius, 'leave the blocked shoulder');
});
