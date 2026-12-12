import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';

test('mixed flights steer in ship order without cloning their formations and retire their last links', () => {
  const tactical = createTacticalAISystem();
  const sim = createSimulation({ seed: 47, systems: [tactical, aiPorts] });
  try {
    sim.state.mode = 'flight';
    const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, radius: 12, pos: { x: 0, z: 0 } });
    sim.state.playerId = pilot.id;
    const spawn = (z, formation) => sim.spawn({ type: 'ship', team: 1, radius: 12, mass: 50,
      pos: { x: 350, z }, rot: Math.PI, hull: 100, hullMax: 100,
      data: { combat: { targetId: pilot.id }, ai: {
        activity: { kind: 'attack_run', startedTick: 0 }, forcePlayerTarget: true, hostileTeams: [0],
        roe: 'weapons_free', motive: 'assigned_interdiction', engagementTrigger: 'authorized_hostile_spawn',
        ...formation,
      } },
    });
    const squad = { squadId: 'cutters', squadRecipe: 'pincer_sweep' };
    const cohort = { cohortId: 'convoy', cohortRecipe: 'fodder_crescent' };
    const left = spawn(-90, squad), fore = spawn(-30, cohort);
    const right = spawn(90, squad), aft = spawn(30, cohort);
    sim.runTicks(1);
    const { maneuver: { squadFrames }, fodderCohorts, ports } = tactical.stack;
    const sent = [];
    const submit = ports.maneuver.request.bind(ports.maneuver);
    ports.maneuver.request = (request) => { sent.push(request.entityId); return submit(request); };
    squadFrames.inspect = fodderCohorts.inspect = () => assert.fail('steering should not build inspection copies');
    sim.runTicks(1);
    assert.deepEqual(sent.slice(-2), [fore.id, aft.id], 'cohort motor requests retain their encounter order');
    left.data.ai.squadFrameId = 'relief';
    sim.runTicks(1);
    assert.equal(squadFrames.planFor(left.id)?.squadId, 'relief', 'the old wing cannot reclaim its missing pilot');
    right.data.ai.squadFrameId = 'relief';
    sim.runTicks(1);
    assert.equal(squadFrames.activeSquadCount(), 1);
    assert.equal(squadFrames.planFor(right.id)?.squadId, 'relief', 'retiring the old wing preserves the transfer');
    right.flags.disabled = true;
    sim.runTicks(1);
    assert.equal(squadFrames.planFor(right.id), null, 'a disabled ship leaves a hole and loses its orders');
    right.flags.disabled = false;
    sim.runTicks(1);
    assert.equal(squadFrames.planFor(right.id)?.squadId, 'relief', 'the repaired hull can fly again');
    for (const ship of [left, right]) {
      const plan = squadFrames.planFor(ship.id);
      assert.equal(ship.data.ai.squadFrame.phase, plan.phase);
      assert.equal(ship.data.ai.squadFrame.cycle, squadFrames.frames.get(plan.squadId).cycle);
      delete ship.data.ai.squadRecipe;
      ship.data.ai.roe = 'hold_fire';
    }
    for (const ship of [fore, aft]) {
      assert.equal(ship.data.ai.fodderCohort.shape, 'crescent');
      delete ship.data.ai.cohortRecipe;
    }
    sim.runTicks(1);
    assert.equal(squadFrames.activeSquadCount(), 0);
    assert.equal(fodderCohorts.activeCohortCount(), 0);
    for (const ship of [left, right, fore, aft]) {
      assert.equal(squadFrames.planFor(ship.id), null, 'a former wing must not steer a solo hull');
    }
  } finally { sim.dispose(); }
});
