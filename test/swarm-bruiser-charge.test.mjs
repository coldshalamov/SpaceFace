import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRunState } from '../src/core/runState.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, canonicalSystemId } from '../src/sim/schedule.js';
import { actions } from '../src/systems/actions.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../src/systems/tacticalAI.js';
import { weapons } from '../src/systems/weapons.js';

test('the last-three order keeps the fourth-round Bruiser charging, firing and showing its flank', async t => {
  const seed = 73311, wave = 4, arenaId = 'helios_core';
  const ai = createTacticalAISystem({ seed, config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } });
  const systems = [actions, aiPorts, ai, combat, flightV3, physics, spawnBudget, survivalWave, weapons];
  const byId = new Map(systems.map(s => [canonicalSystemId(s.name), s]));
  const ordered = ids => ids.map(id => byId.get(id)).filter(Boolean);
  const sim = createSimulation({ seed, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER) });
  const { state, bus, registry } = sim;
  const solver = registry.get('physics'), owner = registry.get('survivalWave');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', lightSwarm: false });
  const pilot = sim.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0 }));
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId, phase: 'active', wave };
  const plan = planWave({ seed, arenaId, wave, ruleset: 'swarm', playerOrigin: pilot.pos });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  // Resolve the escorts on the wave clock. Only the final pass needs flight and gun simulation.
  const announced = [];
  bus.on('swarm:lastThree', e => announced.push(e.ids));
  let bruiser;
  for (let t = 0; t < 1200 && (!announced.length || owner._resolved + 1 < owner._plannedBodies); t++) {
    state.tick++;
    state.simTime += SIM_DT;
    owner.update();
    for (const e of [...state.entityList]) {
      if (!e.alive || e.type !== 'ship' || e.data?.runCohort !== 'survival') continue;
      if (e.data.lootTableId === 'bruiser_brawler') {
        if (bruiser === e) continue;
        // Keep the closer off-screen until it receives the same order as any other straggler.
        bruiser = e;
        e.pos.x = 320;
        e.pos.z = 0;
        e.rot = Math.PI;
        e.vel.x = 0;
        e.vel.z = 0;
        continue;
      }
      e.alive = false;
      bus.emit('entity:killed', { id: e.id, killerId: pilot.id });
      sim.helpers.removeEntity(e.id);
    }
  }
  assert.equal(owner._resolved + 1, owner._plannedBodies);
  assert.ok(bruiser?.data.ai.swarmLastStand);
  assert.ok(announced[0]?.includes(bruiser.id));

  const phases = [], shots = [];
  bus.on('ai:doctrinePhase', e => { if (e.entityId === bruiser.id) phases.push([state.tick, e.phase]); });
  bus.on('combat:fire', e => { if (e.ownerId === bruiser.id) shots.push(state.tick); });
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  let exposed = false, nearest = Infinity;
  for (let t = 0; t < 720 && !exposed; t++) {
    sim.step();
    const dx = pilot.pos.x - bruiser.pos.x, dz = pilot.pos.z - bruiser.pos.z;
    nearest = Math.min(nearest, Math.hypot(dx, dz));
    if (phases.at(-1)?.[1] === 'breakaway' && dx * Math.cos(bruiser.rot) + dz * Math.sin(bruiser.rot) < 0) exposed = true;
  }
  const at = phase => phases.find(([, name]) => name === phase)?.[0];
  assert.ok(at('engine_flare') < at('commit'), 'the pilot sees the charge coming');
  assert.ok(shots.length && shots.every(tick => tick >= at('commit') && tick < at('breakaway')),
    'the Bruiser actually fires during the charge');
  assert.ok(nearest < 150 && exposed, 'it passes the pilot and exposes the unplated side');
  assert.equal(announced.length, 1);
});
