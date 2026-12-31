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
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { foundryPlateProxy, foundryPlateShape } from '../src/data/foundryPlate.js';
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

test('the last-three order keeps the fourth-round Bruiser charging, firing and showing its flank', t => charge(t, 'stay'));

test('a level Wasp wreck moves out of the Bruiser’s path by real contact', t => charge(t, 'wreck'));

test('a dodge in the flare leaves the charge on its marked line', t => charge(t, 'flare'));
test('a dodge at commitment leaves the Bruiser to hit the bank behind the pilot', t => charge(t, 'bank'));
test('a Bruiser that misses the pilot can bowl its own pack', t => charge(t, 'pack'));

async function charge(t, choice) {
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
  const plate = choice === 'wreck' && sim.spawn({ type: 'wreck', mass: 13, radius: 11, collides: true,
    pos: { x: 270, z: -10 }, hull: 100, hullMax: 100,
    physicsBody: { shape: 'capsule', radius: 11, mass: 13, dynamic: true, material: 'debris' },
    data: { parentType: 'ship', proportions: WRECK_COLLIDER_PROPORTIONS } });
  let behind;
  if (choice === 'bank') {
    const shape = foundryPlateShape({ halfWidth: 10, halfDepth: 85, halfHeight: 25 });
    behind = sim.spawn({ type: 'station', mass: 10000, collides: true, radius: shape.radius,
      pos: { x: -52, z: 0 }, hull: 100000, hullMax: 100000,
      physicsBody: { radius: shape.radius, dynamic: false, mass: 10000, material: 'station',
        collisionProxyManifest: foundryPlateProxy(shape) },
      data: { roomDynamic: false, roomKind: 'plate', foundryHallPiece: 'wall', foundryPlate: shape,
        foundryHallBox: { hx: shape.halfWidth, hz: shape.halfDepth } } });
  } else if (choice === 'pack') {
    // A drifting packmate takes the same place. Leave its own helm off.
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: -52, z: 0 });
    spec.data.ai = null;
    behind = sim.spawn(spec);
  }
  let touched = false, shoved = 0, impact = 0, ram = 0, line;
  bus.on('ai:telegraph', e => {
    if (e.entityId === bruiser.id && e.kind === 'engine_flare') line ??= e.attackLine;
  });
  bus.on('physics:impact', e => {
    const other = e.aId === bruiser.id ? e.bId : e.bId === bruiser.id ? e.aId : null;
    if (plate && other === plate.id) touched = true;
    if (behind && other === behind.id) impact = Math.max(impact, e.preSolveClosingSpeed);
    if (other === pilot.id) ram = Math.max(ram, e.preSolveClosingSpeed);
  });
  const phases = [], shots = [];
  bus.on('ai:doctrinePhase', e => { if (e.entityId === bruiser.id) phases.push([state.tick, e.phase]); });
  bus.on('combat:fire', e => { if (e.ownerId === bruiser.id) shots.push(state.tick); });
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const dodgeAt = choice === 'flare' ? 'engine_flare' : behind ? 'commit' : null;
  let exposed = false, nearest = Infinity, stepped = false, crossing;
  for (let i = 0; i < 720; i++) {
    const phase = phases.at(-1);
    if (phase?.[1] === 'breakaway' && state.tick > phase[0] + 80) break;
    if (dodgeAt && !stepped && phase?.[1] === dodgeAt && state.tick >= phase[0] + (behind ? 0 : 12)) {
      // Pure lateral dodge. Change the pilot's motion once, never the Bruiser's.
      queuePhysicsImpulse(pilot, { x: 0, y: 0, z: pilot.physicsBody.mass * 145 });
      stepped = true;
    }
    sim.step();
    if (line && !crossing && bruiser.pos.x <= 0) {
      const x = bruiser.pos.x - line.origin.x, z = bruiser.pos.z - line.origin.z;
      crossing = [Math.abs(x * line.dir.z - z * line.dir.x), -bruiser.vel.x];
    }
    const dx = pilot.pos.x - bruiser.pos.x, dz = pilot.pos.z - bruiser.pos.z;
    nearest = Math.min(nearest, Math.hypot(dx, dz));
    if (plate && touched) shoved = Math.max(shoved, Math.hypot(plate.pos.x - 270, plate.pos.z + 10));
    if (phases.at(-1)?.[1] === 'breakaway' && dx * Math.cos(bruiser.rot) + dz * Math.sin(bruiser.rot) < 0) exposed = true;
  }
  const at = phase => phases.find(([, name]) => name === phase)?.[0];
  assert.ok(at('engine_flare') < at('commit'), 'the pilot sees the charge coming');
  t.diagnostic(`Closest pass ${nearest.toFixed(1)} WU, pilot contact ${ram.toFixed(1)} WU/s, impact behind ${impact.toFixed(1)} WU/s`);
  assert.ok(shots.every(tick => tick >= at('commit') && tick < at('breakaway')));
  if (dodgeAt) {
    assert.ok(stepped && line && crossing && crossing[0] < 12 && crossing[1] > 75,
      'the charge crosses the original mark at speed');
    assert.equal(ram, 0, 'the pilot evaded the ram');
    if (choice === 'flare') assert.equal(shots.length, 0, 'leaving the marked line beats the volley too');
    else assert.ok(shots.length && shots.every(tick => tick === at('commit')), 'only the volley at commitment got away');
    if (behind) assert.ok(impact > 45, 'a real impact with what the pilot was hiding');
    if (choice === 'pack') assert.ok(behind.pos.x < -72, 'the packmate moves');
  } else {
    assert.ok(shots.length, 'the Bruiser actually fires during the charge');
    assert.ok(nearest < 150 && exposed, 'it passes the pilot and exposes the unplated side');
    if (choice === 'stay') assert.ok(ram > 45, 'holding the centerline has a cost');
  }
  assert.equal(announced.length, 1);
  if (plate) assert.ok(touched && shoved > 22, 'a real hit moves the wreck beyond its own diameter');
}
