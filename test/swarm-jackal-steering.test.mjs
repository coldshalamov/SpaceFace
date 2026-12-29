import assert from 'node:assert/strict';
import test from 'node:test';
import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { SWARM_PACK_ARCHETYPES, PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';

// Round 8, seed 4242 at tick 732, in the Jackal's local frame.
function jackalHeading(phase, swarm = true) {
  const brain = new AICoreBrain({ seed: 4242 });
  const tick = 732;
  const player = { id: 1, alive: true, pos: { x: 141, z: -5 }, vel: { x: 2, z: 1 }, radius: 16 };
  const state = { tick, simTime: tick / 60, playerId: 1, run: { wave: 8 }, entities: new Map([[1, player]]) };
  const entity = { id: 357, alive: true, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 62, z: 30 },
    radius: 18, data: { ai: {} } };
  const roles = swarm ? SWARM_PACK_ARCHETYPES : PACK_ARCHETYPES;
  const rec = { id: entity.id, entity, arch: roles.mine_layer_jackal, slotIndex: 0, side: 1,
    phase: phase === 'mine_drop' ? PACK_PHASE.STRIKE : phase === 'wake_cue' ? PACK_PHASE.WINDUP : PACK_PHASE.APPROACH,
    phaseTick: 726, farTick: -1, dirX: 0, dirZ: 1, fire: { combatDoctrine: { phase } } };
  brain._samplePilot(player);
  brain._think(state, {}, rec, tick, player, false, { ok: true });
  return { heading: rec.req.targetHeading, crossing: brain.choice.z };
}

test('a Swarm Jackal keeps sweeping laterally while bringing the gun to bear through warning and release', () => {
  for (const phase of ['wake_cue', 'mine_drop']) {
    const { heading, crossing } = jackalHeading(phase);
    assert.ok(crossing > 0.9, phase + ' still sweeps across the flank');
    assert.ok(Math.abs(heading) < 0.1, phase + ' should track the pilot to the right');
    assert.ok(jackalHeading(phase, false).heading > 1, 'Adventure keeps its original flight heading');
  }
  assert.ok(jackalHeading('flank').heading > 1, 'an uncommitted pass still faces the wake');
});
