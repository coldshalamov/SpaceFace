import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { activityForEncounterSpawn, setEntityDoctrine } from '../src/ai/doctrine.js';
import { adventurePilotEngaged } from '../src/ai/adventureSenses.js';

function sector(t) {
  const tactical = createTacticalAISystem();
  const sim = createSimulation({ seed: 87, systems: [tactical, aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.tick = 120;
  state.simTime = 2;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, mass: 38 });
  state.playerId = pilot.id;
  function raider(x, z, kind = 'reaver_pirate') {
    const spec = makeEnemySpawnSpec(kind, 2, { x, z }, { startedTick: 0 });
    spec.rot = Math.atan2(-z, -x);
    return sim.spawn(spec);
  }
  return { sim, state, pilot, tactical, raider };
}

test('a lane ambush warns before attacking, then hands a cargo assignment back to its controller', t => {
  const { sim, pilot, raider } = sector(t);
  const predator = raider(250, 0);
  const order = targetId => setEntityDoctrine(predator, { activity: activityForEncounterSpawn(
    { id: 'snare', phase: 'conflict', shapeId: 'ambush_snare', anchor: { x: 250, z: 0 } },
    { targetId, role: 'squad' }, { tick: 0 }) });
  predator.data.encounterId = 'snare';
  order(pilot.id);
  const cues = [];
  sim.bus.on('ai:telegraph', cue => { if (cue.entityId === predator.id) cues.push(cue); });
  sim.runTicks(8);
  const brain = sim.helpers.aiCore;
  assert.ok(brain.has(predator.id));
  assert.equal(cues[0]?.kind, 'engine_flare');
  assert.ok(!predator.data.intent?.fire);
  for (let i = 0; i < 65 && !predator.data.intent?.fire; i++) sim.runTicks(1);
  assert.ok(predator.data.intent?.fire);
  assert.ok(sim.state.tick >= cues[0].tick + 36);
  const freighter = sim.spawn({ type: 'ship', team: 0, pos: { x: 120, z: 220 }, radius: 20 });
  order(freighter.id);
  sim.runTicks(1);
  assert.ok(!brain.has(predator.id));
  assert.equal(predator.data.ai.activity.targetId, freighter.id);
  assert.ok(!predator.data.intent?.fire, 'a crew changing prey cannot inherit the prior burst');
});

test('ordinary corsairs need a real sighting, and a reused hull slot does not inherit a hunt', t => {
  const { sim, state, raider } = sector(t);
  const original = raider(340, 20, 'corsair_raider');
  sim.runTicks(1);
  assert.equal(adventurePilotEngaged(state, original), true);
  assert.ok(sim.helpers.aiCore.has(original.id));
  const id = original.id;
  sim.helpers.removeEntity(id, { immediate: true });
  const replacement = raider(1100, 0, 'corsair_raider');
  assert.equal(replacement.id, id);
  assert.equal(adventurePilotEngaged(state, replacement), false);
  sim.runTicks(1);
  assert.ok(!sim.helpers.aiCore.has(id));
  replacement.pos.x = 350;
  sim.runTicks(1);
  assert.equal(adventurePilotEngaged(state, replacement), true);
  assert.ok(sim.helpers.aiCore.has(id));
  setEntityDoctrine(replacement, { activity: { kind: 'hail_hold' }, roe: 'hold_fire' });
  sim.runTicks(1);
  assert.ok(!sim.helpers.aiCore.has(id));
  assert.ok(!replacement.data.intent?.fire);
});

test('a river flies separate lanes while an ordinary pursuer uses the crossing motor', t => {
  const { sim, pilot, tactical, raider } = sector(t);
  const members = Array.from({ length: 6 }, (_, i) => {
    const hull = raider(420 + (i % 2) * 90, (i - 2.5) * 40, 'wasp_swarmer');
    Object.assign(hull.data.ai, { cohortId: 'river', cohortRecipe: 'fodder_river', forcePlayerTarget: true });
    hull.data.combat = { targetId: pilot.id };
    return hull;
  });
  const wing = raider(280, -260);
  sim.runTicks(3);
  assert.ok(sim.helpers.aiCore.has(wing.id));
  const plans = members.map(e => tactical.stack.fodderCohorts.planFor(e.id));
  assert.ok(plans.every(plan => plan?.squadId === 'river' && Number.isFinite(plan.slotError)));
  assert.ok(new Set(plans.map(p => p.laneId)).size > 1);
  assert.ok(members.every(e => !sim.helpers.aiCore.has(e.id) && !e.data.intent?.fire));
});
