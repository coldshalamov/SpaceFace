import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { CombatDoctrineId } from '../src/ai/combatDoctrine.js';
import { AI_PHASE_TABLE } from '../src/data/aiPhaseTable.js';
import { phaseGeometry } from '../src/ai/core/geometry.js';

function encounter(t, kind, scripted) {
  const sim = createSimulation({ seed: 42, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  // Spawn on the shared think slot so both planner paths see the same clock.
  state.tick = 125;
  state.simTime = state.tick / 60;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 };
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, team: 0, mass: 38, radius: 12,
    hull: 100, hullMax: 100, pos: { x: 0, z: 0 } }).id;
  const spec = makeEnemySpawnSpec(kind, 2, { x: 235, z: 0 }, {
    motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
    startedTick: 0, noFireResponseWindowS: 1,
  });
  spec.rot = Math.PI;
  spec.data.runCohort = 'survival';
  Object.assign(spec.data.ai, { huntPlayer: true, forcePlayerTarget: true, hostileTeams: [0],
    wingId: 'gate', roe: 'weapons_free', activity: { kind: 'attack_run', startedTick: 0 } });
  if (scripted) spec.data.swarmBossWing = 'guard';
  const ship = sim.spawn(spec);
  const cues = [], phases = [], breaks = [];
  for (const [event, out] of [['ai:telegraph', cues], ['ai:doctrinePhase', phases], ['ai:flee', breaks]]) {
    sim.bus.on(event, value => { if (value.entityId === ship.id) out.push(structuredClone(value)); });
  }
  return { sim, ship, cues, phases, breaks };
}

test('a scripted and a free raider publish the same warning, phase and aim through the live AI', t => {
  const row = encounter(t, 'reaver_pirate', false);
  const wing = encounter(t, 'reaver_pirate', true);
  for (const { sim, ship, cues, phases, breaks } of [row, wing]) {
    sim.runTicks(60);
    assert.equal(cues[0]?.kind, 'engine_flare');
    const attack = phases.find(p => p.phase === 'strike');
    assert.ok(attack?.tick >= cues[0].tick + 36);
    assert.equal(attack.aimCommit?.bearing, cues[0].aimCommit?.bearing);
    assert.equal(attack.sourceGeneration, ship.occupantGeneration);
    assert.equal(attack.targetGeneration, sim.state.entities.get(sim.state.playerId).occupantGeneration);
    // Heat, unlike a critical wound, triggers the doctrine break without
    // invoking the pack's independent morale retreat.
    const combat = sim.state.combat;
    const runtime = combat.entities[ship.id] ??= {};
    runtime.heat = runtime.heatMax || 100;
    sim.runTicks(45);
    assert.equal(breaks.length, 1);
    assert.equal(breaks[0].reason, 'pressure_break');
    assert.equal(breaks[0].targetId, sim.state.playerId);
    assert.ok(!ship.data.intent?.fire);
  }
  assert.ok(row.sim.helpers.aiCore.has(row.ship.id));
  assert.ok(!wing.sim.helpers.aiCore.has(wing.ship.id));
  assert.deepEqual(row.cues, wing.cues);
  // The staggered squad planner can take its next turn after the pack.
  // Only the delivery tick differs, including on the break.
  for (const events of ['phases', 'breaks']) {
    assert.equal(row[events].length, wing[events].length);
    row[events].forEach((event, i) => {
      const other = wing[events][i];
      assert.ok(Math.abs(event.tick - other.tick) <= 6);
      assert.deepEqual(event, { ...other, tick: event.tick });
    });
  }
});

test('a dart lights the fuse once before committing and never claims a gun burst', t => {
  const { sim, ship, cues, phases } = encounter(t, 'detonator_dart', false);
  sim.runTicks(95);
  assert.ok(sim.helpers.aiCore.has(ship.id));
  assert.equal(cues.length, 1);
  assert.equal(cues[0].kind, 'detonator_fuse');
  const commit = phases.find(p => p.phase === 'commit');
  assert.ok(commit?.tick >= cues[0].tick + 36);
  assert.ok(commit.tick < cues[0].tick + cues[0].durationTicks);
  assert.equal(commit.fireWindow, false);
});

test('every authored doctrine has geometry, including the pursuit exception to reform', () => {
  assert.deepEqual(Object.keys(AI_PHASE_TABLE).sort(), Object.values(CombatDoctrineId).sort());
  for (const doctrineId of ['interceptor_flyby', 'brawler_commit', 'detonator_run']) {
    const record = { doctrineId, phase: 'reform' };
    assert.equal(phaseGeometry(record, false).kind, 'formation');
    assert.equal(phaseGeometry(record, true).kind, 'intercept');
    assert.equal(phaseGeometry(record, true).lock, false);
  }
  assert.equal(phaseGeometry({ doctrineId: 'scissorwake', phase: 'attach_window' }).range, 0);
  assert.equal(phaseGeometry({ doctrineId: 'tether_control_raider', phase: 'control' }).action, 'action_reel');
  assert.equal(phaseGeometry({ doctrineId: 'mine_layer_wake', phase: 'mine_drop' }).action, 'action_drop_bomb');
});
