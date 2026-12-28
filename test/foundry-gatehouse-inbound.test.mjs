import test from 'node:test';
import assert from 'node:assert/strict';
import { primitiveBlocksSegment } from '../src/combat/lineOfSight.js';
import { PACK_PHASE } from '../src/ai/core/brain.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import {
  foundryGateApproach, foundryGatehouseBay, foundryHallAnchorForStart,
  foundryHallRoute, planFoundryHall,
} from '../src/data/foundryHall.js';

// Round two after two short forward burns. The pilot slid into the spent bay.
const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: -1900, z: -2200 }) });
const pilot = { x: -2318.37, z: -2165.72 };
const door = hall.gateDoor.pos;
const at = (x, z) => ({ x: door.x + x, z: door.z + z });
const blocked = (a, b, radius) => hall.solids.some(piece => piece.hallPiece === 'gatehouse'
  && primitiveBlocksSegment(a, b, { kind: 'obb', ...piece.pos, rot: 0,
    hx: piece.halfX + radius, hz: piece.halfZ + radius }));

function checkApproach(pilot) {
  assert.equal(foundryGatehouseBay(hall, pilot.x, pilot.z), true);
  for (const start of [at(-210, 0), at(-230, -40), at(-100, 125), at(-125, -150), at(45, 220)]) {
    const radius = 12;
    assert.ok(blocked(start, pilot, 0));
    // This shares a room with the pilot. No straggler relocation, even behind the shed.
    assert.equal(foundryHallRoute(hall, start.x, start.z, pilot.x, pilot.z, {}), false);
    let p = start;
    for (let i = 0; i < 200; i++) {
      const goal = {};
      if (!foundryGateApproach(hall, p.x, p.z, pilot.x, pilot.z, goal, radius)) break;
      const distance = Math.hypot(goal.x - p.x, goal.z - p.z);
      assert.ok(distance > 0);
      const step = Math.min(1, 4 / distance);
      const next = { x: p.x + step * (goal.x - p.x), z: p.z + step * (goal.z - p.z) };
      assert.ok(!blocked(p, next, radius), 'a hull must fit around each corner');
      p = next;
    }
    assert.ok(!blocked(p, pilot, 0), 'the approach ends with a clear shot through the doorway');
  }
}

for (const target of [pilot, { x: -2318.37, z: -2194.94 }]) {
  test(`pursuit from the sides and rear clears the bay walls for pilot z=${target.z}`, () => checkApproach(target));
}

test('a clear line, a shared bay, an exit and a different room keep their existing orders', () => {
  const apron = at(120, 0);
  const inside = at(-70, -25);
  const wing = at(1800, 0);
  for (const [a, b] of [[apron, pilot], [inside, pilot], [inside, apron], [wing, pilot]]) {
    assert.equal(foundryGateApproach(hall, a.x, a.z, b.x, b.z, {}, 10), false);
  }
  const out = {};
  assert.equal(foundryHallRoute(hall, inside.x, inside.z, apron.x, apron.z, out), true);
  assert.deepEqual(out, at(60, -25));
});

test('a Wasp steers around the back wall and can wind up and strike from the doorway', t => {
  const sim = createSimulation({ seed: 47, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { ...hall.start }, mass: 38, hull: 408, radius: 12 });
  state.playerId = player.id;
  state.run = { kind: 'survival', arenaId: hall.arenaId, ruleset: 'swarm', phase: 'active', wave: 2 };
  ensureFoundryHall(state);
  player.pos.x = -2318.37;
  player.pos.z = -2194.94;
  const wasp = sim.spawn(makeEnemySpawnSpec('wasp_swarmer', 2, at(-210, 10), { startedTick: state.tick }));
  wasp.data.ai.hostileTeams = [0];
  wasp.data.swarmFeel = true;
  wasp.data.runCohort = 'survival';
  const ai = sim.registry.get('tacticalAI');
  // Only the AI ticks. Compare its orders from two fixed poses, independent of physics.
  const phases = () => {
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      sim.step();
      seen.add(ai.brain.records.get(wasp.id).phase);
    }
    return [...seen];
  };
  assert.deepEqual(phases(), [PACK_PHASE.APPROACH]);
  assert.ok(Math.sin(ai.brain.records.get(wasp.id).req.targetHeading) > 0.8, 'turn toward the flank');
  wasp.pos.x = door.x + 4;
  assert.deepEqual(phases().slice(-2), [PACK_PHASE.WINDUP, PACK_PHASE.STRIKE]);
});
