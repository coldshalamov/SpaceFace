import assert from 'node:assert/strict';
import test from 'node:test';

import { applyHeldSpecialistVerb } from '../src/ai/core/effects.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

test('no held specialist runs without a cast or a grip', t => {
  const sim = createSimulation({ seed: 77620, systems: [combat] });
  t.after(() => sim.dispose());
  const { ctx } = sim.registry.init();
  assert.equal(applyHeldSpecialistVerb(null, sim.state, 1, ctx), null);
  assert.equal(applyHeldSpecialistVerb({ gripped: null }, sim.state, 1, ctx), null);
});

test('the pilot’s Rope takes the Warden out of normal decisions without running its screen while held', async t => {
  const sim = createSimulation({ seed: 77620,
    systems: [createTacticalAISystem(), aiPorts, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  const bodies = registry.get('physics');
  t.after(() => {
    bodies._disableSg02DynamicAuthority();
    sim.dispose();
  });
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 11, arenaId: 'helios_core' };
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    radius: 12, mass: 28, hull: 500, hullMax: 500, data: { combatProfileId: 'combat_profile_standard_ship' } });
  state.playerId = pilot.id;
  const spec = makeEnemySpawnSpec('warden_escort', 1, { x: 150, z: 0 });
  spec.data.runCohort = 'survival';
  spec.data.runWave = state.run.wave;
  const warden = sim.spawn(spec);
  assert.ok(await bodies.prepareBackend(state));

  sim.runTicks(6);
  assert.equal(warden.data.swarmSpecialist?.kind, 'warden', 'normal decisions initialized the screen');
  state.input.aimWorld = { ...warden.pos };
  state.input.actions = { tetherFire: true };
  sim.step();
  assert.equal(state.player.tether.targetId, warden.id);
  const before = structuredClone(warden.data.swarmSpecialist);
  state.input.actions.tetherFire = false;
  sim.runTicks(4);
  const cast = sim.helpers.aiFighterCast;
  assert.ok(cast.gripped === warden && cast.excluded.has(warden));
  assert.equal(applyHeldSpecialistVerb(cast, state, state.tick, registry.ctx), null);
  assert.deepEqual(warden.data.swarmSpecialist, before);

  state.input.actions.tetherCut = true;
  sim.step();
  state.input.actions.tetherCut = false;
  sim.step();
  assert.ok(cast.gripped === null && !cast.excluded.has(warden));
});
