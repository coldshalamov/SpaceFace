import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_CONTRACT_VERSION, ManeuverKind } from '../src/ai/contracts.js';
import { authorizeAIEngagement } from '../src/ai/engagementAuthority.js';
import { consumePhysicsCommand, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { createSimulation } from '../src/core/sim.js';
import { SpatialHash } from '../src/core/spatialHash.js';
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
  state.spatialHash = new SpatialHash();
  state.spatialHash.rebuild(state.entityList);
  const step = () => { sim.runTicks(1); return consumePhysicsCommand(guard); };
  assert.ok(step()?.control);
  return { state, helpers, pilot, guard, wing, step, bus: sim.bus, brain: helpers.aiCore, cast: helpers.aiFighterCast };
}

test('a Choir guard moves to singer, back to its wing and into a fresh life without sharing a plan', t => {
  const { state, helpers, guard, wing, pilot, step, brain, cast } = arena(t);
  const before = brain.records.get(guard.id);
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
  assert.ok(step()?.control);
  assert.notEqual(brain.records.get(guard.id), before);
  const rejoined = brain.records.get(guard.id);
  guard.occupantGeneration++;
  step();
  assert.notEqual(brain.records.get(guard.id), rejoined);
  assert.notEqual(brain.records.get(guard.id).req, rejoined.req);
  assert.deepEqual(brain.squadShips, [pilot]);
});

test('an escort leaves both planners while its counterplay controller is live', t => {
  const { guard, wing, pilot, step, brain, cast } = arena(t);
  const old = brain.records.get(guard.id);
  wing.data.ai.counterplayDoctrineId = 'cp_cover_peel';
  guard.data.counterplayControllerId = wing.id;
  step();
  assert.deepEqual(cast.counterplay.map(e => e.id), [guard.id, wing.id]);
  assert.deepEqual(cast.squadShips, [pilot]);
  assert.equal(brain.has(guard.id), false);
  delete wing.data.ai.counterplayDoctrineId;
  assert.ok(step()?.control);
  assert.equal(cast.counterplay.length, 0);
  assert.notEqual(brain.records.get(guard.id), old);
});

test('gripping a guard cancels its stale squad order without eating a physical impulse', t => {
  const { state, helpers, guard, pilot, step, brain, bus } = arena(t);
  const previous = brain.records.get(guard.id);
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
  assert.ok(step()?.control);
  assert.notEqual(brain.records.get(guard.id), previous);
  assert.equal(brain.records.get(guard.id).req.tick, state.tick);
});
