// FND-PLAY-TUG-BARGE — through the live dispatcher: the Tug fetches the nearest loose wreck,
// pushes it as cover, and lets go into recovery the moment the pilot ropes that barge.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { applySpecialistCounterplay } from '../src/ai/specialistCounterplay.js';
import { swarmSpecialistKind, swarmSpecialistBriefForEnemy } from '../src/data/swarmSpecialists.js';
import { combat } from '../src/systems/combat.js';

function tugSim(wreckMass) {
  const sim = createSimulation({ seed: 77610, systems: [combat] });
  sim.registry.init();
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 16, arenaId: 'helios_core' };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -300, z: 0 }, hull: 170, hullMax: 170, data: {} });
  state.playerId = player.id;
  const tug = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, hull: 160, hullMax: 160, data: { runCohort: 'survival', lootTableId: 'tug' } });
  const wreck = sim.spawn({ type: 'wreck', pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 }, mass: wreckMass, radius: 8 });
  const seen = [];
  const bus = { emit(n, p) { seen.push([n, p]); } };
  const drive = (tick) => applySpecialistCounterplay({ state, specialist: tug, tick, bus });
  return { sim, state, player, tug, wreck, seen, drive };
}

test('idle -> windup with tugReel, active at tick + 48, then recovery + tugBargeLost when roped', () => {
  const { state, tug, wreck, seen, drive } = tugSim(120);

  const windup = drive(0);
  assert.equal(windup.verb, 'tow');
  assert.equal(windup.phase, 'windup');
  assert.equal(tug.data.swarmSpecialist.phase, 'windup');
  assert.equal(tug.data.swarmSpecialist.targetId, wreck.id);
  const reel = seen.find(([n]) => n === 'swarm:tugReel');
  assert.ok(reel, 'swarm:tugReel emitted at fetch');
  assert.equal(reel[1].entityId, tug.id);
  assert.equal(reel[1].targetId, wreck.id);
  assert.deepEqual(reel[1].pos, { x: 0, z: 0 });

  assert.equal(drive(24).phase, 'windup', 'still winding up before phaseEndsAt');
  const active = drive(48);
  assert.equal(active.phase, 'active', 'active at tick + 48');
  assert.equal(tug.data.swarmSpecialist.lastPushTick, 48);

  const pushed = drive(49);
  assert.equal(pushed.phase, 'active');
  assert.equal(tug.data.swarmSpecialist.lastPushTick, 49, 'active pushes the barge toward cover');

  state.player.tether = { active: true, targetId: wreck.id };
  const lost = drive(50);
  assert.equal(lost.phase, 'recovery', 'roping the barge sends the Tug to recovery');
  assert.equal(tug.data.swarmSpecialist.phase, 'recovery');
  const lostEvent = seen.find(([n]) => n === 'swarm:tugBargeLost');
  assert.ok(lostEvent, 'swarm:tugBargeLost emitted');
  assert.equal(lostEvent[1].entityId, tug.id);
  assert.equal(lostEvent[1].targetId, wreck.id);
});

test('a wreck over the mass cap never leaves idle', () => {
  const { tug, seen, drive } = tugSim(500);
  for (const tick of [0, 60, 120, 180]) {
    assert.equal(drive(tick), null, `tick ${tick} stays idle`);
  }
  assert.equal(tug.data.swarmSpecialist.phase, 'idle');
  assert.equal(seen.some(([n]) => n === 'swarm:tugReel'), false);
});

test('work-kind registry names the new kinds and their briefs', () => {
  assert.equal(swarmSpecialistKind('tug'), 'tug');
  assert.equal(swarmSpecialistKind('stamp'), 'stamp');
  assert.equal(swarmSpecialistKind('scale'), 'scale');
  assert.equal(swarmSpecialistKind('welder'), 'welder');
  assert.equal(swarmSpecialistBriefForEnemy('tug').name, 'Tug');
  assert.equal(swarmSpecialistBriefForEnemy('welder').name, 'Welder');
});
