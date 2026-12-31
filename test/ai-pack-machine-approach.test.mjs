import assert from 'node:assert/strict';
import test from 'node:test';
import { machineApproach } from '../src/ai/core/geometry.js';
import { primitiveBlocksSegment } from '../src/combat/lineOfSight.js';
import { physics } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, canonicalSystemId } from '../src/sim/schedule.js';
import { actions } from '../src/systems/actions.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../src/systems/tacticalAI.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { weapons } from '../src/systems/weapons.js';

const machine = (x, z, hx = 30, hz = 24) => ({ pos: { x, z }, alive: true, collides: true,
  data: { foundryHallPiece: 'obstacle', foundryHallBox: { hx, hz } } });

function blocked(a, b, body, pad = 0) {
  const { hx, hz } = body.data.foundryHallBox;
  return primitiveBlocksSegment(a, b, { kind: 'obb', ...body.pos, rot: 0, hx: hx + pad, hz: hz + pad });
}

test('a fixed stack and its neighbour leave one clear shoulder, on either axis', () => {
  for (const swap of [false, true]) for (const sign of [-1, 1]) {
    const pose = (x, z) => swap ? { x: z * sign, z: x } : { x, z: z * sign };
    const stack = (x, z) => ({ ...machine(0, 0, swap ? 24 : 30, swap ? 30 : 24), pos: pose(x, z) });
    const row = { hzCount: 3, hzBodies: [stack(240, 100), stack(300, 30), stack(290, 190)] };
    const pilot = pose(-52, 3);
    let p = pose(293, 88);
    for (let i = 0; i < 3; i++) {
      const next = {};
      if (!machineApproach(row, p.x, p.z, pilot.x, pilot.z, 16, next)) break;
      assert.ok(row.hzBodies.every(body => !blocked(p, next, body, 12)), 'a hull must fit through the gap');
      p = next;
    }
    assert.ok(row.hzBodies.every(body => !blocked(p, pilot, body, 12)));
  }
});

test('a closed lane is never routed through its neighbour and an opening takes effect immediately', () => {
  const blocker = machine(0, 0);
  const row = { hzCount: 3, hzBodies: [blocker, machine(0, 70), machine(0, -70)] };
  const out = {};
  const route = () => machineApproach(row, 90, 0, -90, 0, 16, out);
  assert.equal(route(), false);
  row.hzBodies[1].collides = false;
  assert.ok(route() && out.z > 0);
  blocker.alive = false;
  assert.equal(route(), false);
  blocker.alive = true;
  blocker.data.roomDynamic = true;
  assert.equal(route(), false, 'loose cargo keeps its existing response');
  blocker.data.roomDynamic = false;
  blocker.data.foundryHallPiece = 'wall';
  assert.equal(route(), false, 'only the hall can choose a partition gap');
});

// Two of the live rear pack's starts behind the opening pallet, in coordinates
// relative to the starting pocket. Use the actual hall colliders, drive and gun.
for (const [x, z] of [[293, 88], [330, 112]]) test(`the Wasp at ${x},${z} gets round the pallet and signals its pass`, async t => {
  const seed = 73311, wave = 2;
  const ai = createTacticalAISystem({ seed, config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } });
  const systems = [actions, aiPorts, ai, combat, flightV3, physics, survivalArena, weapons];
  const byId = new Map(systems.map(s => [canonicalSystemId(s.name), s]));
  const ordered = ids => ids.map(id => byId.get(id)).filter(Boolean);
  const sim = createSimulation({ seed, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER) });
  const { state, bus, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const pilot = sim.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0 }));
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId: 'helios_core',
    phase: 'active', wave };
  const hall = ensureFoundryHall(state);
  Object.assign(pilot.pos, { x: -52, z: 3 });
  noteSwarmPilotAction(state);
  const area = registry.get('survivalArena');
  const boxes = hall.solids.filter(e => e.id.startsWith('foundry_start_ingots_'))
    .map(e => area._spawnRoomSolid(e, e.id, { clearPilot: false, hall }));
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x, z });
  const wasp = sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(state)));
  Object.assign(wasp.data, { runCohort: 'survival', runWave: wave });
  Object.assign(wasp.data.ai, { wingId: 'swarm:2:rear', huntPlayer: true, forcePlayerTarget: true, swarmLastStand: true,
    activity: { kind: 'attack_run', targetId: pilot.id, reason: 'swarm_hunt:2' } });
  assert.ok(boxes.some(body => blocked(wasp.pos, pilot.pos, body, wasp.radius)));
  const phases = [], shots = [];
  bus.on('ai:doctrinePhase', e => { if (e.entityId === wasp.id) phases.push([state.tick, e.phase]); });
  bus.on('combat:fire', e => { if (e.ownerId === wasp.id) shots.push(state.tick); });
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  for (let i = 0; i < 300 && !shots.length; i++) {
    const prev = { ...wasp.pos };
    sim.step();
    assert.ok(boxes.every(body => !blocked(prev, wasp.pos, body)), 'no crossing the steel');
  }
  assert.ok(wasp.data.ai.coreOwned && wasp.alive);
  assert.deepEqual(phases.map(([, phase]) => phase), ['engine_flare', 'strike']);
  assert.ok(shots[0] - phases[0][0] >= 15, 'the attack still gives the pilot its tell');
  assert.ok(boxes.every(body => !blocked(wasp.pos, pilot.pos, body)), 'a real firing lane');
});
