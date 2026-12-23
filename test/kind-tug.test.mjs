// FND-PLAY-TUG-BARGE — through the live dispatcher: the Tug fetches the nearest loose wreck,
// pushes it as cover, shoves it at the pilot, and lets go the moment he ropes that barge.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { applySpecialistCounterplay } from '../src/ai/specialistCounterplay.js';
import { swarmSpecialistKind, swarmSpecialistBriefForEnemy } from '../src/data/swarmSpecialists.js';
import { combat } from '../src/systems/combat.js';
import { doctrineTellKind } from '../src/ui/hud.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

function tugSim(wreckMass) {
  const sim = createSimulation({ seed: 77610, systems: [combat] });
  sim.registry.init();
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 16, arenaId: 'helios_core' };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -300, z: 0 }, hull: 170, hullMax: 170, data: {} });
  state.playerId = player.id;
  const tug = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, hull: 160, hullMax: 160, data: { runCohort: 'survival', lootTableId: 'load_tug' } });
  const wreck = sim.spawn({ type: 'wreck', pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 }, mass: wreckMass, radius: 8 });
  const seen = [];
  const bus = { emit(n, p) { seen.push([n, p]); } };
  const drive = (tick) => applySpecialistCounterplay({ state, specialist: tug, tick, bus });
  return { sim, state, player, tug, wreck, seen, drive };
}

test('idle -> windup, active at tick + 48, then it lets go and says so once when the load is roped', () => {
  const { state, tug, wreck, seen, drive } = tugSim(120);

  const windup = drive(0);
  assert.equal(windup.verb, 'tow');
  assert.equal(windup.phase, 'windup');
  assert.equal(tug.data.swarmSpecialist.phase, 'windup');
  assert.equal(tug.data.swarmSpecialist.targetId, wreck.id);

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
  assert.equal(seen.filter(([n]) => n === 'swarm:announce').length, 1, 'the pilot is told the load is his');
});

test('a wreck over the mass cap never leaves idle', () => {
  const { tug, drive } = tugSim(500);
  for (const tick of [0, 60, 120, 180]) {
    assert.equal(drive(tick), null, `tick ${tick} stays idle`);
  }
  assert.equal(tug.data.swarmSpecialist.phase, 'idle');
});

test('work-kind registry names the new kinds and their briefs', () => {
  assert.equal(swarmSpecialistKind('load_tug'), 'tug');
  assert.equal(swarmSpecialistKind('stamp'), 'stamp');
  assert.equal(swarmSpecialistKind('scale'), 'scale');
  assert.equal(swarmSpecialistKind('welder'), 'welder');
  assert.equal(swarmSpecialistBriefForEnemy('load_tug').name, 'Tug');
  assert.equal(swarmSpecialistBriefForEnemy('welder').name, 'Welder');
});

test('round four fields one Tug: it brings a loose rock, warns, and shoves it at the pilot', { timeout: 200_000 }, async (t) => {
  const { runtime, state, player, bus } = await bootFoundrySwarm({ startWave: 4 });
  t.after(() => runtime.dispose());
  const at = { x: player.pos.x, z: player.pos.z };
  const live = () => state.entityList.filter((e) => e.alive !== false && e.data?.lootTableId === 'load_tug');
  let drawn = null;
  let warned = 0;
  let fastest = 0;
  let shots = 0;
  bus.on('ai:telegraph', (p) => {
    if (p.entityId !== live()[0]?.id) return;
    warned = p.durationTicks;
    assert.equal(doctrineTellKind(p), 'LOAD', 'the chip says to rope the load');
    drawn = state.entities.get(live()[0].data.swarmSpecialist.targetId);
  });
  bus.on('combat:fire', (p) => { if (p.ownerId === live()[0]?.id) shots += 1; });
  for (let i = 0; i < 22 * 60; i++) {
    player.pos.x = at.x; player.pos.z = at.z; player.vel.x = 0; player.vel.z = 0;
    runtime.step(DT);
    player.hull = player.hullMax;
    if (drawn) {
      const dx = at.x - drawn.pos.x, dz = at.z - drawn.pos.z;
      fastest = Math.max(fastest, (drawn.vel.x * dx + drawn.vel.z * dz) / (Math.hypot(dx, dz) || 1));
    }
  }
  assert.equal(live().length, 1);
  assert.ok(warned >= 36, `the draw is warned (${warned} ticks)`);
  assert.ok(fastest > 130, `the load comes at the pilot at ${Math.round(fastest)}`);
  assert.equal(shots, 0, 'it carries no gun');
});
