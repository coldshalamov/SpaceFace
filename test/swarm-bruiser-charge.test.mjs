import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { SWARM_PACK_ARCHETYPES, PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../src/data/wreckClasses.js';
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

test('a Swarm Bruiser shoulders loose light wrecks, and still turns away from real threats', () => {
  // Seed 73311, first step out of the gate. A resting Wasp wreck 48 ahead
  // and 21 across closes the forward heading even though the door is open.
  const brain = new AICoreBrain({ seed: 73311 });
  const body = { id: 402, occupantGeneration: 9, type: 'wreck', mass: 13, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: true }, data: {} };
  const rec = { arch: SWARM_PACK_ARCHETYPES.bruiser_brawler, phase: PACK_PHASE.APPROACH,
    hzTick: 888, hzCount: 1, hz: [48, -21, 11], hzBodies: [body] };
  const state = {};
  brain.cast.world = state;
  const forwardDanger = () => {
    brain.danger.fill(0);
    brain._steerHazards(rec, 888, 0, 0, 0, 0, 34, 75, Infinity, 75);
    return brain.danger[0];
  };
  assert.equal(forwardDanger(), 0);
  body.vel.x = -140;
  assert.ok(forwardDanger() > 0.9, 'a flying wreck');
  body.vel.x = 0;
  body.mass = 80;
  assert.ok(forwardDanger() > 0.9, 'a heavy wreck');
  body.mass = 13;
  body.physicsBody.mass = 80;
  assert.ok(forwardDanger() > 0.9, 'the solver is carrying ballast');
  body.physicsBody.mass = 13;
  body.physicsBody.dynamic = false;
  assert.ok(forwardDanger() > 0.9, 'anchored cover');
  body.physicsBody.dynamic = true;
  body.data.craneHeld = true;
  assert.ok(forwardDanger() > 0.9, 'a crane still supporting its load');
  body.data.craneHeld = false;
  body._haul = 'core';
  assert.ok(forwardDanger() > 0.9, 'the core of a haul');
  body._haul = null;
  brain.cast.gripId = body.id;
  brain.cast.gripGeneration = body.occupantGeneration;
  assert.ok(forwardDanger() > 0.9, 'a live Rope');
  body.occupantGeneration++;
  assert.equal(forwardDanger(), 0, 'the Rope is on another life');
  state.fields = { plow: { held: [{ id: body.id, generation: body.occupantGeneration }] } };
  assert.ok(forwardDanger() > 0.9, 'a scoop');
  state.fields.plow.held.length = 0;
  rec.arch = PACK_ARCHETYPES.bruiser_brawler;
  assert.ok(forwardDanger() > 0.9, 'Adventure retains its original hazard rule');
  rec.arch = SWARM_PACK_ARCHETYPES.picket;
  assert.ok(forwardDanger() > 0.9, 'the much lighter missile boat keeps its distance');
});

test('the last-three order keeps the fourth-round Bruiser charging, firing and showing its flank', t => charge(t, false));

test('a level Wasp wreck moves out of the Bruiser’s path by real contact', t => charge(t, true));

async function charge(t, obstructed) {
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

  // At flight height the near shoulder must make contact. Author the same
  // solver mass as a fracture piece, or the fallback infers it from volume.
  const plate = obstructed && sim.spawn({ type: 'wreck', mass: 13, radius: 11, collides: true,
    pos: { x: 270, z: -10 }, hull: 100, hullMax: 100,
    physicsBody: { shape: 'capsule', radius: 11, mass: 13, dynamic: true, material: 'debris' },
    data: { parentType: 'ship', proportions: WRECK_COLLIDER_PROPORTIONS } });
  let touched = false, shoved = 0;
  if (plate) bus.on('physics:impact', e => {
    if ((e.aId === plate.id && e.bId === bruiser.id) || (e.bId === plate.id && e.aId === bruiser.id)) touched = true;
  });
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
    if (plate && touched) shoved = Math.max(shoved, Math.hypot(plate.pos.x - 270, plate.pos.z + 10));
    if (phases.at(-1)?.[1] === 'breakaway' && dx * Math.cos(bruiser.rot) + dz * Math.sin(bruiser.rot) < 0) exposed = true;
  }
  const at = phase => phases.find(([, name]) => name === phase)?.[0];
  assert.ok(at('engine_flare') < at('commit'), 'the pilot sees the charge coming');
  assert.ok(shots.length && shots.every(tick => tick >= at('commit') && tick < at('breakaway')),
    'the Bruiser actually fires during the charge');
  assert.ok(nearest < 150 && exposed, 'it passes the pilot and exposes the unplated side');
  assert.equal(announced.length, 1);
  if (plate) assert.ok(touched && shoved > 22, 'a real hit moves the wreck beyond its own diameter');
}
