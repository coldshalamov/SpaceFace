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
import { PACK_PHASE } from '../src/ai/core/brain.js';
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
  const order = warm.tactical.brain.combatDoctrine.byEntity.get(id);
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
  assert.equal(cold.sim.helpers.aiFighterCast.rows.get(resumed.entity), resumed);
  assert.notEqual(resumed, warm.sim.helpers.aiCore.records.get(id));
  assert.equal(resumed.generation, resumed.entity.occupantGeneration);
  assert.equal(resumed.target, cold.state.entities.get(cold.state.playerId));
  assert.equal(resumed.fire.combatDoctrine.phaseStartedTick, order.phaseStartedTick);
  assert.equal(resumed.fire.combatDoctrine.aimCommit.bearing, order.aimCommitBearing);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].durationTicks, order.telegraph.startedTick + order.telegraph.durationTicks - cold.state.tick);
  assert.ok(!resumed.entity.data.intent?.fire);
  cold.sim.runTicks(6);
  assert.equal(cues.length, 1);
  assert.ok(!resumed.entity.data.intent?.fire, 'Continue cannot add a shot during the warning');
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

function waspLane(t) {
  const tactical = createTacticalAISystem();
  const sim = createSimulation({ seed: 47, systems: [tactical, aiPorts, save] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.tick = 120;
  state.simTime = 2;
  // Continue is the Adventure save path: the Swarm checkpoint/Resume record
  // (survivalRun._writeSwarmResume) carries only round-start run metadata and
  // the ship loadout, never entities or tacticalAI fighter rows, so an
  // Adventure fight is the live path that can resume a Wasp comb pass.
  state.run = { kind: 'adventure' };
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
  }));
  state.playerId = pilot.id;
  const wasps = [];
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 70;
    const spec = makeEnemySpawnSpec('wasp_swarmer', 2, { x: 250, z }, {
      motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
      startedTick: 0, noFireResponseWindowS: 1,
    });
    spec.rot = Math.atan2(-z, -250);
    spec.data.runCohort = 'survival';
    Object.assign(spec.data.ai, { wingId: 'comb-save', huntPlayer: true, forcePlayerTarget: true,
      hostileTeams: [0], roe: 'weapons_free', activity: { kind: 'attack_run', startedTick: 0 } });
    const wasp = sim.spawn(spec);
    wasp.flags.persistent = true;
    wasps.push(wasp);
  }
  sim.bus.emit('game:started', { source: 'sector-save' });
  return { sim, state, tactical, wasps, pilot, saver: sim.registry.get('save') };
}

for (const handoff of ['recovery', 'cooldown']) test(`a Wasp keeps its ${handoff} across a siege order`, t => {
  const { sim, state, wasps, pilot } = waspLane(t);
  const wasp = wasps[0];
  const cargo = sim.spawn({ type: 'ship', team: 0, pos: { x: 900, z: 120 }, radius: 16 });
  let row;
  for (let i = 0; i < 400; i++) {
    sim.runTicks(1);
    row = sim.helpers.aiCore.records.get(wasp.id);
    if (row.cycle && (handoff === 'recovery' ? row.phase === PACK_PHASE.RECOVER : row.cooldownUntil > state.tick)) break;
  }
  const { cycle, cooldownUntil, phase, phaseTick, mind } = row;
  assert.ok(cycle);
  if (handoff === 'recovery') assert.equal(phase, PACK_PHASE.RECOVER);
  else assert.ok(cooldownUntil > state.tick + 2);
  const assign = targetId => setEntityDoctrine(wasp, {
    activity: { kind: 'attack_run', reason: 'swarm_fortify:siege', targetId },
  });
  assign(cargo.id);
  sim.runTicks(1);
  assert.equal(row.owner, 'squad');
  assign(pilot.id);
  sim.runTicks(1);
  assert.equal(sim.helpers.aiCore.records.get(wasp.id), row);
  assert.equal(row.mind, mind, 'keep the delayed decision and bait clocks');
  assert.equal(row.phase, phase);
  if (handoff === 'recovery') assert.equal(row.phaseTick, phaseTick);
  assert.equal(row.cooldownUntil, cooldownUntil);
  assert.equal(row.cycle, cycle);
  assert.ok(!wasp.data.intent?.fire);
});

test('a Wasp comb pass under way resumes its seats and approach axis on Continue, and bad pass fields are harmless', t => {
  const warm = waspLane(t);
  const brain = () => warm.sim.helpers.aiCore;
  const underway = () => warm.wasps
    .map(w => brain().records.get(w.id))
    .filter(r => r?.pass?.slot >= 0 && r.phase === PACK_PHASE.STRIKE
      && warm.state.tick - r.phaseTick < 25 && (r.strikeX || r.strikeZ));
  for (let n = 0; n < 600; n++) {
    warm.sim.runTicks(1);
    if (underway().length >= 3) break;
  }
  const before = underway().map(r => ({
    id: r.id, pass: { ...r.pass }, phase: r.phase, phaseTick: r.phaseTick,
    cycle: r.cycle, strikeX: r.strikeX, strikeZ: r.strikeZ,
  }));
  assert.ok(before.length >= 3, 'at least three sibling Wasps reach a live comb strike');
  assert.equal(new Set(before.map(b => b.pass.slot)).size, before.length, 'sibling seats are distinct');

  // The real producer, not a hand-built brain row: the captured fighter
  // rows themselves must carry the pass that resumes below.
  const envelope = JSON.parse(JSON.stringify(warm.saver.serialize('wasp-comb')));
  const savedRows = envelope.data.tacticalAI.data.fighters;
  for (const b of before) {
    assert.deepEqual(savedRows.find(row => row.entityId === b.id)?.pass, b.pass);
  }

  for (const variant of ['live', 'older-no-pass', 'invalid-pass']) {
    const copy = JSON.parse(JSON.stringify(envelope));
    if (variant !== 'live') {
      for (const row of copy.data.tacticalAI.data.fighters) {
        if (!before.some(b => b.id === row.entityId)) continue;
        if (variant === 'older-no-pass') delete row.pass;
        else row.pass = { slot: 99, axisX: 2, axisZ: 'sideways', exitSide: 5 };
      }
      copy.checksum = fnv1a(JSON.stringify(copy.data));
    }
    const cold = waspLane(t);
    assert.ok(cold.saver.loadEnvelope(copy, 'wasp-comb'), variant);
    cold.sim.runTicks(1);
    const resumed = cold.sim.helpers.aiCore;
    for (const b of before) {
      const r = resumed.records.get(b.id);
      assert.ok(r, `${variant}: row for ${b.id} still resumes`);
      assert.equal(r.phase, b.phase, variant);
      assert.equal(r.phaseTick, b.phaseTick, variant);
      assert.equal(r.cycle, b.cycle, variant);
      assert.equal(r.strikeX, b.strikeX, `${variant}: committed strike line survives`);
      assert.equal(r.strikeZ, b.strikeZ, `${variant}: committed strike line survives`);
      if (variant === 'live') {
        assert.deepEqual({ ...r.pass }, b.pass, 'seat, approach axis and exit side resume unchanged');
      } else {
        assert.deepEqual({ ...r.pass }, { slot: -1, axisX: 0, axisZ: 0, exitSide: 0 },
          `${variant}: absent/invalid pass is ignored, never adopted`);
      }
    }
    if (variant === 'live') {
      const seats = before.map(b => resumed.records.get(b.id).pass.slot);
      assert.equal(new Set(seats).size, seats.length, 'sibling seats stay distinct after Continue');
    }
  }
});
