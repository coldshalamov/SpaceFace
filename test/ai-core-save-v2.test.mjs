import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { setEntityDoctrine } from '../src/ai/doctrine.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { save } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';

function lane(t) {
  const tactical = createTacticalAISystem();
  const sim = createSimulation({ seed: 47, systems: [tactical, aiPorts, save] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
  }));
  state.playerId = pilot.id;
  const spec = makeEnemySpawnSpec('reaver_pirate', 2, { x: 240, z: 0 }, { startedTick: 0 });
  spec.rot = Math.PI;
  const actor = sim.spawn(spec);
  actor.flags.persistent = true;
  sim.bus.emit('game:started', { source: 'sector-save' });
  return { actor, pilot, sim, state, tactical, saver: sim.registry.get('save') };
}

for (const version of [1, 2]) test(`Continue v${version} rebinds a mid-pass pilot and repaints only the remaining warning`, t => {
  const warm = lane(t);
  warm.sim.runTicks(11);
  const id = warm.actor.id;
  const order = warm.tactical.stack.combatDoctrine.byEntity.get(id);
  assert.equal(order.phase, 'engine_flare');
  const envelope = JSON.parse(JSON.stringify(warm.saver.serialize('lane')));
  assert.equal(envelope.data.tacticalAI.version, 2);
  if (version === 1) {
    // Captured at the same encounter tick from the previous production writer.
    envelope.data.tacticalAI = JSON.parse(readFileSync(new URL('./fixtures/tactical-v1.json', import.meta.url)));
    envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  }
  const cold = lane(t);
  assert.ok(cold.saver.loadEnvelope(envelope, 'lane'));
  const cues = [];
  cold.sim.bus.on('ai:telegraph', cue => { if (cue.entityId === id) cues.push(cue); });
  cold.sim.runTicks(1);
  const resumed = cold.sim.helpers.aiCore.records.get(id);
  assert.notEqual(resumed.generation, warm.actor.occupantGeneration);
  assert.equal(resumed.target, cold.state.entities.get(cold.state.playerId));
  assert.equal(resumed.fire.combatDoctrine.phaseStartedTick, order.phaseStartedTick);
  assert.equal(resumed.fire.combatDoctrine.aimCommit.bearing, order.aimCommitBearing);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].durationTicks, order.telegraph.startedTick + order.telegraph.durationTicks - cold.state.tick);
  assert.ok(!resumed.entity.data.intent?.fire);
  cold.sim.runTicks(6);
  assert.equal(cues.length, 1);
});

test('a wounded raider keeps its withdrawal and firing slot across a cold JSON save', t => {
  const warm = lane(t);
  const spec = makeEnemySpawnSpec('corsair_raider', 2, { x: 240, z: 90 }, { startedTick: 0 });
  const wounded = warm.sim.spawn(spec);
  wounded.flags.persistent = true;
  warm.sim.runTicks(8);
  warm.sim.helpers.removeEntity(warm.actor.id, { immediate: true });
  wounded.hull = 1;
  warm.sim.runTicks(3);
  const before = warm.sim.helpers.aiCore.records.get(wounded.id);
  assert.ok(before.woundedFallbackUntil > warm.state.tick);
  assert.equal(before.thinkSlot, 1, 'the original lead owned the first slot');
  const envelope = JSON.parse(JSON.stringify(warm.saver.serialize('withdrawal')));
  const cold = lane(t);
  assert.ok(cold.saver.loadEnvelope(envelope, 'withdrawal'));
  cold.sim.runTicks(1);
  const [after] = cold.sim.helpers.aiCore.records.values();
  assert.equal(after.entity.data.lootTableId, 'corsair_raider');
  assert.equal(after.thinkSlot, before.thinkSlot);
  assert.equal(after.phaseTick, before.phaseTick);
  assert.equal(after.cycle, before.cycle);
  assert.equal(after.woundedFallbackUntil, before.woundedFallbackUntil);
  assert.ok(!after.entity.data.intent?.fire);
});

test('a hail that takes precedence on Continue clears a stale crossing order', t => {
  const warm = lane(t);
  warm.sim.runTicks(11);
  const envelope = JSON.parse(JSON.stringify(warm.saver.serialize('hail')));
  const cold = lane(t);
  assert.ok(cold.saver.loadEnvelope(envelope, 'hail'));
  const actor = cold.state.entities.get(warm.actor.id);
  setEntityDoctrine(actor, { activity: { kind: 'hail_hold' }, roe: 'hold_fire' });
  cold.sim.runTicks(1);
  assert.ok(!cold.sim.helpers.aiCore.has(actor.id));
  assert.ok(!actor.data.ai.coreOwned);
  assert.ok(!actor.data.intent?.fire);
  assert.ok(cold.sim.helpers.aiRoster.liveListSquads(cold.state.tick)
    .some(s => s.members.some(member => member.id === actor.id)), 'the hailing pilot has a live planner');
});
