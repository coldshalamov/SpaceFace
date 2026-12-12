import assert from 'node:assert/strict';
import test from 'node:test';
import { ManeuverKind } from '../src/ai/contracts.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';

test('a route pilot steers off a rock and rejoins a clear course without overwriting the squad view', t => {
  const sim = createSimulation({ seed: 42, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const pilot = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, radius: 14 });
  const mate = sim.spawn({ type: 'ship', team: 2, pos: { x: -180, z: 100 }, radius: 14 });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 72, z: 3 }, radius: 23, mass: 350 });
  const sensors = sim.helpers.aiSensors;
  const atEntry = sensors.liveFramesFor([pilot.id, mate.id], sim.state.tick, { ephemeral: true });
  const course = { slot: { x: 400, z: 0 }, velocity: { x: 0, z: 0 }, bound: 0, breakFormation: true };
  const maneuver = { kind: ManeuverKind.FORMATION, enemyMindOwned: true, formationSlot: course.slot,
    formationVelocity: course.velocity, formationBound: 0, breakFormation: true, reason: 'ilex-seed-voyage' };
  const reads = [];
  const planner = new ManeuverPlanner({ trace: { emit(e) { reads.push(e.context.obstacleAvoidance); } } });
  function plan() {
    const tick = sim.state.tick;
    const perception = sensors.liveFrameFor(pilot.id, tick);
    planner.plan({ tick, entityId: pilot.id, perception, behavior: { maneuver }, directive: { formation: course } });
  }
  plan();
  sim.step(1 / 60);
  rock.pos.z = 210;
  plan();
  assert.deepEqual(reads, [true, false]);
  assert.equal(atEntry.get(pilot.id).contacts.find(c => c.id === rock.id).pos.z, 3);
});
