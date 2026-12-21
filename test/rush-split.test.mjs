import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_CONTRACT_VERSION, ManeuverKind } from '../src/ai/contracts.js';
import { authorizeAIEngagement } from '../src/ai/engagementAuthority.js';
import { consumePhysicsCommand, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { createSimulation } from '../src/core/sim.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

function arena(t) {
  const sim = createSimulation({ seed: 44, systems: [createTacticalAISystem(), aiPorts, combat, tetherGameplay],
    helpers: { combatPhysics: {
      createAttachment(input) { return { id: input.attachmentId }; },
      cutAttachment() { return true; }, setAttachmentReel() { return true; }, getAttachmentTelemetry() { return null; },
    } } });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.physicsRuntime = { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } };
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 3 };
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, mass: 38, radius: 12 });
  state.playerId = pilot.id;
  const [guard, wing] = [0, 70].map(z => sim.spawn({ type: 'ship', team: 1, pos: { x: 115, z },
    radius: 10, mass: 18, rot: Math.PI, hull: 100, hullMax: 100,
    data: { runCohort: 'survival', lootTableId: 'choir_zealot', ai: { wingId: 'choir',
      activity: { kind: 'attack_run', startedTick: 0 }, huntPlayer: true, forcePlayerTarget: true,
      hostileTeams: [0], roe: 'weapons_free', motive: 'arena_contract',
      engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry', approachTelegraph: 'engine_flare' } } }));
  primeCoreRows(state); // publish the step grid on the real roster; core preStep republishes it every tick
  const step = () => { sim.runTicks(1); return consumePhysicsCommand(guard); };
  assert.ok(step()?.control);
  return { state, helpers, pilot, guard, wing, step, bus: sim.bus, brain: helpers.aiCore, cast: helpers.aiFighterCast };
}

test('a Choir guard moves to singer, back to its wing and into a fresh life without sharing a plan', t => {
  const { state, helpers, guard, wing, pilot, step, brain, cast } = arena(t);
  const before = brain.records.get(guard.id);
  const beforeReq = before.req;
  const beforePlan = before.mind?.plan;
  const beforeTiming = { cooldownUntil: before.cooldownUntil, woundedFallbackUntil: before.woundedFallbackUntil,
    cycle: before.cycle, phase: before.phase };
  const oldRow = cast.rows.get(guard);
  step();
  assert.equal(cast.rows.get(guard), oldRow, 'stable pilot reuses admission');
  guard.data.swarmChoirSinger = true;
  step();
  assert.deepEqual(brain.squadShips.map(e => e.id), [pilot.id, guard.id]);
  assert.deepEqual(brain.units.map(r => r.id), [wing.id]);
  assert.ok(!guard.data.ai.coreOwned);
  assert.ok(helpers.aiRoster.listSquads(state.tick).some(s => s.members.some(m => m.id === guard.id)));
  delete guard.data.swarmChoirSinger;
  const rejoinedStep = step();
  assert.ok(rejoinedStep?.control, 'SIM-22: back under its wing control once the singer handoff ends');
  const rejoined = brain.records.get(guard.id);
  assert.equal(rejoined, before, 'SIM-22: the same pilot keeps its brain row across a singer handoff');
  assert.equal(rejoined.req.tick, state.tick, 'SIM-22: the rejoined request is fresh this tick, not a pre-handoff order');
  assert.notEqual(rejoined.req, beforeReq, 'SIM-22: the rejoined pilot does not resubmit its pre-handoff request');
  assert.notEqual(rejoined.mind?.plan, beforePlan, 'SIM-22: the rejoined pilot does not share the plan it left for the singer');
  assert.equal(rejoined.mind?.order, null, 'SIM-22: the pre-handoff mind order is cleared on release');
  assert.equal(rejoined.cooldownUntil, beforeTiming.cooldownUntil, 'SIM-22: attack cooldown survives the singer handoff');
  assert.equal(rejoined.woundedFallbackUntil, beforeTiming.woundedFallbackUntil, 'SIM-22: the recovery clock survives the singer handoff');
  assert.equal(rejoined.cycle, beforeTiming.cycle, 'SIM-22: the attack cycle survives the singer handoff');
  assert.equal(rejoined.phase, beforeTiming.phase, 'SIM-22: the phase (recovery state) survives the singer handoff');
  guard.occupantGeneration++;
  step();
  assert.notEqual(brain.records.get(guard.id), rejoined, 'a new occupant is a new pilot: a fresh record after occupantGeneration++');
  assert.notEqual(brain.records.get(guard.id).req, rejoined.req, 'a new occupant does not inherit the previous pilot request');
  assert.deepEqual(brain.squadShips, [pilot]);
});

test('an escort leaves both planners while its counterplay controller is live', t => {
  const { state, guard, wing, pilot, step, brain, cast } = arena(t);
  const old = brain.records.get(guard.id);
  const oldReq = old.req;
  const oldPlan = old.mind?.plan;
  const oldTiming = { cooldownUntil: old.cooldownUntil, woundedFallbackUntil: old.woundedFallbackUntil,
    cycle: old.cycle, phase: old.phase };
  wing.data.ai.counterplayDoctrineId = 'cp_cover_peel';
  guard.data.counterplayControllerId = wing.id;
  step();
  assert.deepEqual(cast.counterplay.map(e => e.id), [guard.id, wing.id]);
  assert.deepEqual(cast.squadShips, [pilot]);
  assert.equal(brain.has(guard.id), false);
  delete wing.data.ai.counterplayDoctrineId;
  const rejoinedStep = step();
  assert.ok(rejoinedStep?.control, 'SIM-22: back under its wing control once the counterplay controller ends');
  assert.equal(cast.counterplay.length, 0);
  const rejoined = brain.records.get(guard.id);
  assert.equal(rejoined, old, 'SIM-22: the same pilot keeps its brain row across a counterplay handoff');
  assert.equal(rejoined.req.tick, state.tick, 'SIM-22: the rejoined request is fresh this tick, not a pre-handoff order');
  assert.notEqual(rejoined.req, oldReq, 'SIM-22: the rejoined pilot does not resubmit its pre-handoff request');
  assert.notEqual(rejoined.mind?.plan, oldPlan, 'SIM-22: the rejoined pilot does not share the plan it left for counterplay');
  assert.equal(rejoined.mind?.order, null, 'SIM-22: the pre-handoff mind order is cleared on release');
  assert.equal(rejoined.cooldownUntil, oldTiming.cooldownUntil, 'SIM-22: attack cooldown survives the counterplay handoff');
  assert.equal(rejoined.woundedFallbackUntil, oldTiming.woundedFallbackUntil, 'SIM-22: the recovery clock survives the counterplay handoff');
  assert.equal(rejoined.cycle, oldTiming.cycle, 'SIM-22: the attack cycle survives the counterplay handoff');
  assert.equal(rejoined.phase, oldTiming.phase, 'SIM-22: the phase (recovery state) survives the counterplay handoff');
});

test('gripping a guard cancels its stale squad order without eating a physical impulse', t => {
  const { state, helpers, guard, pilot, step, brain, bus } = arena(t);
  const previous = brain.records.get(guard.id);
  const previousReq = previous.req;
  const previousPlan = previous.mind?.plan;
  const previousMind = previous.mind;
  const previousTiming = { woundedFallbackUntil: previous.woundedFallbackUntil, cycle: previous.cycle, phase: previous.phase };
  let denied;
  bus.on('tether:latchDenied', e => { denied = e.reason; });
  state.player.targetId = guard.id;
  state.player.targetKind = 'ship';
  state.input.aimWorld = { ...guard.pos };
  state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  step();
  state.input.actions.tetherFire = false;
  const queueOldOrder = () => assert.ok(helpers.aiManeuver.request({
    version: AI_CONTRACT_VERSION, kind: ManeuverKind.HOLD, entityId: guard.id, brake: true, tick: state.tick,
  }));
  queueOldOrder();
  assert.ok(queuePhysicsImpulse(guard, { x: 10, z: -25 }));
  const held = step();
  assert.equal(state.player.tether.targetId, guard.id, denied);
  assert.ok(!held?.control);
  assert.ok(held?.impulses.some(p => p.x === 10 && p.z === -25));
  assert.equal(brain.has(guard.id), false);
  assert.ok(!guard.data.intent?.fire);
  assert.equal(authorizeAIEngagement({ state, self: guard, target: pilot }).reason, 'pilot_grip');
  assert.ok(!helpers.aiRoster.listSquads(state.tick).some(s => s.members.some(m => m.id === guard.id)));
  state.input.actions.massline = { cut: true };
  step();
  assert.equal(state.player.tether.active, false);
  state.input.actions.massline = { cut: false };
  queueOldOrder();
  const rejoinedStep = step();
  assert.ok(rejoinedStep?.control, 'SIM-22: back under its wing control once the grip is cut');
  const rejoined = brain.records.get(guard.id);
  assert.equal(rejoined, previous, 'SIM-22: the same pilot keeps its brain row across a grip cut');
  assert.equal(rejoined.req.tick, state.tick, 'SIM-22: the rejoined request is fresh this tick, not the queued HOLD');
  assert.notEqual(rejoined.req, previousReq, 'SIM-22: the rejoined pilot does not resubmit its pre-grip request');
  assert.notEqual(rejoined.req.kind, ManeuverKind.HOLD, 'the HOLD queued before/during the grip is not obeyed after the cut');
  assert.equal(rejoined.req.brake, false, 'the queued HOLD brake order does not survive the grip');
  assert.notEqual(rejoined.mind?.plan, previousPlan, 'SIM-22: the rejoined pilot does not share the plan it left to be gripped');
  assert.notEqual(rejoined.mind, previousMind, 'SIM-22: a catch cancels the sortie, so the pilot rejoins with a fresh mind, not the pre-grip plan');
  assert.equal(rejoined.mind?.order, null, 'SIM-22: the pre-grip mind order is cleared on release');
  assert.equal(rejoined.woundedFallbackUntil, previousTiming.woundedFallbackUntil, 'SIM-22: the recovery clock is not reset by a grip cut');
  assert.equal(rejoined.cycle, previousTiming.cycle, 'SIM-22: the attack cycle is not reset by a grip cut');
  assert.equal(rejoined.phase, previousTiming.phase, 'SIM-22: the phase is not reset by a grip cut');
  assert.ok(rejoined.cooldownUntil > state.tick, 'SIM-22: a cancelled sortie owes a fresh first-strike cooldown on rejoin (brain.js: a catch cancels the sortie)');
});
