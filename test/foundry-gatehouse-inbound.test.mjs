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

// Round two. The pilot flew away from the shed and left two Wasps behind
// its back wall. A shot and a hull come clear at different angles.
const across = { x: -1570, z: -2130 };
const rear = [
  { x: -2373, z: -2219, vx: 54, vz: 16 },
  { x: -2368, z: -2193, vx: -67, vz: -126 },
];

test('an outside pursuit rounds either end without crossing steel or calling for relocation', () => {
  for (const [start, target] of [
    [rear[0], across], [rear[1], across], [across, rear[0]],
    [at(-56, -155), at(-110, 165)], [at(-250, 0), at(-60, -150)],
    [at(69, 20), at(-605, -128)],
  ]) for (const radius of [12, 18]) for (const shot of [false, true]) {
    assert.ok(blocked(start, target, 0));
    const goal = {};
    assert.equal(foundryHallRoute(hall, start.x, start.z, target.x, target.z, goal), false);
    let p = start;
    for (let i = 0; i < 120; i++) {
      if (!foundryGateApproach(hall, p.x, p.z, target.x, target.z, goal, radius, shot)) break;
      const step = Math.min(1, 8 / Math.hypot(goal.x - p.x, goal.z - p.z));
      const next = { x: p.x + step * (goal.x - p.x), z: p.z + step * (goal.z - p.z) };
      assert.ok(!blocked(p, next, radius));
      p = next;
    }
    assert.ok(!blocked(p, target, shot ? 0 : radius), 'release to the normal attack on a clear line');
  }
});

function gateFight(t, kind, start, target) {
  const sim = createSimulation({ seed: 47, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { ...hall.start }, mass: 38, hull: 408, radius: 12 });
  state.playerId = player.id;
  state.run = { kind: 'survival', arenaId: hall.arenaId, ruleset: 'swarm', phase: 'active', wave: 2 };
  ensureFoundryHall(state);
  Object.assign(player.pos, target);
  const ship = sim.spawn(makeEnemySpawnSpec(kind, 2, start, { startedTick: state.tick }));
  ship.data.ai.hostileTeams = [0];
  ship.data.swarmFeel = true;
  ship.data.runCohort = 'survival';
  return { sim, player, ship, ai: sim.registry.get('tacticalAI') };
}

for (const [kind, doctrine, start] of [
  ['wasp_swarmer', null, rear[0]],
  ['wasp_swarmer', 'brawler_commit', rear[1]],
  ['corsair_raider', 'pack_pursuit', rear[1]],
]) {
  test(`${kind} (${doctrine || 'pack'}) turns off the back wall and rejoins the fight`, t => {
    const { sim, player, ship, ai } = gateFight(t, kind, { x: start.x, z: start.z }, across);
    Object.assign(ship.vel, { x: start.vx, z: start.vz });
    if (doctrine) Object.assign(ship.data.ai, {
      combatDoctrineId: doctrine, swarmLastStand: true, swarmHunt: true,
      activity: { kind: 'attack_run', reason: 'swarm_hunt:2', targetId: player.id },
    });
    for (const piece of hall.solids) if (piece.hallPiece === 'gatehouse') {
      sim.spawn({ type: 'station', pos: { ...piece.pos }, radius: piece.radius, collides: true, fixedBody: true,
        data: { foundryHallPiece: piece.hallPiece, foundryHallBox: { hx: piece.halfX, hz: piece.halfZ } } });
    }
    // AI-only steps at fixed poses. Check the actual helm in both planners.
    const helm = () => ai.brain.records.get(ship.id)?.req || ai.brain.maneuver.inspect(ship.id)?.lastRequest;
    for (let i = 0; i < 60; i++) sim.step();
    assert.ok(Math.sin(helm().targetHeading) * Math.sign(start.z - door.z) > 0.6);
    Object.assign(ship.pos, at(500, 70));
    Object.assign(ship.vel, { x: 0, z: 0 });
    const phases = new Set();
    for (let i = 0; i < 95; i++) {
      sim.step();
      phases.add(ai.brain.records.get(ship.id)?.phase ?? helm().kind);
    }
    if (kind === 'wasp_swarmer') {
      assert.ok(phases.has(PACK_PHASE.WINDUP) && phases.has(PACK_PHASE.STRIKE));
    } else assert.ok(phases.has('orbit'));
  });
}

test('a Wasp steers around the back wall and can wind up and strike from the doorway', t => {
  const { sim, ship: wasp, ai } = gateFight(t, 'wasp_swarmer', at(-210, 10), { x: -2318.37, z: -2194.94 });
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

// Round two, a Corsair opposite a parked pilot. The wave can transfer
// it from the pack to either of the squad planner's last-stand orders.
const parked = { x: -2315.84, z: -2126.31 };
const outside = { x: -2257.37, z: -2316.75 };
for (const doctrine of ['interceptor_flyby', 'brawler_commit', 'pack_pursuit']) {
  test(`${doctrine} takes the flank before attacking a pilot behind steel`, t => {
    const { sim, player, ship, ai } = gateFight(t, 'corsair_raider', { ...outside }, parked);
    Object.assign(ship.data.ai, {
      combatDoctrineId: doctrine, swarmLastStand: doctrine !== 'interceptor_flyby',
      activity: { kind: 'attack_run', reason: 'survival_pursuit', targetId: player.id },
    });
    const phases = new Set();
    const sample = () => {
      sim.step();
      const pack = ai.brain.records.get(ship.id);
      const order = pack?.fire.combatDoctrine || ai.brain.lastDecisionByEntity.get(ship.id)?.combatDoctrine;
      if (order) phases.add(order.phase);
      return pack?.req || ai.brain.maneuver.inspect(ship.id)?.lastRequest;
    };
    assert.ok(blocked(ship.pos, player.pos, 0));
    let request;
    for (let i = 0; i < 48; i++) request = sample();
    assert.deepEqual([...phases], [doctrine === 'pack_pursuit' ? 'press' : 'ingress']);
    assert.ok(Math.cos(request.targetHeading) > 0.9, 'steer along the wall toward the apron');
    Object.assign(ship.pos, at(61, 0));
    assert.ok(!blocked(ship.pos, player.pos, 0));
    for (let i = 0; i < 52; i++) request = sample();
    if (doctrine === 'pack_pursuit') {
      assert.equal(request.kind, 'orbit');
      assert.ok(Math.cos(request.targetHeading) < -0.9);
    } else {
      assert.ok(phases.has('engine_flare'));
      assert.ok(phases.has(doctrine === 'brawler_commit' ? 'commit' : 'strike'));
    }
  });
}

test('a gun keeps a narrow shot across the jamb even when the hull cannot fit', () => {
  const start = { x: -2081.5, z: -2412.9 };
  const target = { x: -2208.1, z: -2126.31 };
  assert.ok(!blocked(start, target, 0) && blocked(start, target, 18));
  assert.equal(foundryGateApproach(hall, start.x, start.z, target.x, target.z, {}, 18, true), false);
});

test('ducking behind the wall cannot bend an announced Corsair pass', t => {
  const { sim, player, ship, ai } = gateFight(t, 'corsair_raider', at(61, 69), parked);
  assert.ok(!blocked(ship.pos, player.pos, 0));
  for (let i = 0; i < 8; i++) sim.step();
  const row = ai.brain.records.get(ship.id);
  assert.equal(row.phase, PACK_PHASE.WINDUP);
  const bearing = row.fire.combatDoctrine.aimCommit.bearing;
  player.pos.z = door.z + 79;
  assert.ok(blocked(ship.pos, player.pos, 0));
  for (let i = 0; i < 6; i++) sim.step();
  assert.equal(row.fire.combatDoctrine.aimCommit?.bearing, bearing);
});
