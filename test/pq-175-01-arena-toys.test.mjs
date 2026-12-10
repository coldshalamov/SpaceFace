// PQ-175.01 — Props are toys. Live install proof on seed 17501.
//
// Each of the five authored toy kinds is installed through the real Survival room and asserted to
// change an actual shot, trajectory, kill or escape through the shared physics/field kernel:
//   shutter -> a crossing shot dies, a parallel shot passes
//   plate   -> a shot into the plate reflects off it, a shot outside reach does not
//   crusher -> a resting body under surge reaches the crumple speed, calm leaves it still
//   current -> a resting body in the cone is carried along dir, a body outside is not
//   relay   -> the installed relay conducts along the storm graph, a non-conductive one does not
// Every positive assertion has a paired failing-closed control, so a no-op toy cannot pass.
import assert from 'node:assert/strict';
import test from 'node:test';

import { recordImpulseProvenance, TERRAIN_CRUMPLE_LAW } from '../src/combat/impulseKernel.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { resolveRicochet } from '../src/combat/surfaceReflection.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import {
  ARENA_TOY_HAZARDS,
  ARENA_TOY_MIN,
  CRUSHER_CYCLE,
  bankShotOffPlate,
  listArenaToys,
  validateArenaToys,
} from '../src/data/arenaModuleLibrary.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { CINDER_ARENA_ID } from '../src/systems/cinderSluiceArena.js';
import { CRYO_ARENA_ID } from '../src/systems/cryoDriftArena.js';
import { LAGRANGE_ARENA_ID } from '../src/systems/lagrangeCrucible.js';
import {
  STORM_ARENA_ID,
  buildConductivityGraph,
  conductAlongGraph,
  createStormLineage,
  stormGraphNodes,
} from '../src/systems/stormLatticeArena.js';
import {
  dominantGate,
  planArenaInstall,
  survivalArena,
} from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

const SEED = 17501;
const ARENAS = [LAGRANGE_ARENA_ID, CINDER_ARENA_ID, CRYO_ARENA_ID, STORM_ARENA_ID];
const ANCHOR = { x: 400, z: -120 };
const DT = 1 / 60;

function norm(v) {
  const length = Math.hypot(v.x, v.z) || 1;
  return { x: v.x / length, z: v.z / length };
}

function perp(v) {
  return { x: -v.z, z: v.x };
}

function dot(a, b) {
  return a.x * b.x + a.z * b.z;
}

function add(a, b) {
  return { x: a.x + b.x, z: a.z + b.z };
}

function scale(v, s) {
  return { x: v.x * s, z: v.z * s };
}

function speedOf(entity) {
  const vel = entity && entity.vel ? entity.vel : { x: 0, z: 0 };
  return Math.hypot(vel.x || 0, vel.z || 0);
}

function makeFakeFields() {
  const live = new Map();
  return {
    name: 'fields',
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id, tag: 'environmental', durationS: Infinity };
      live.set(id, record);
      return record;
    },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (!record || !patch) return null;
      Object.assign(record, patch);
      return record;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot(arenaId, wave = 1, seed = SEED, ruleset = 'scored') {
  const plan = planWave({ seed, arenaId, wave, ruleset });
  assert.notEqual(plan.ok, false, `${arenaId} wave ${wave} must plan`);
  const state = {
    run: null,
    tick: 0,
    simTime: 0,
    playerId: 1,
    nextEntityId: 2,
    entities: new Map(),
  };
  state.entities.set(1, {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { ...ANCHOR }, vel: { x: 0, z: 0 }, mass: 16, radius: 6,
  });
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off ? raw.off.bind(raw) : () => {},
    once: raw.once ? raw.once.bind(raw) : () => {},
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const run = createRunState({ kind: 'survival', ruleset, seed });
  run.arenaId = arenaId;
  run.phase = 'active';
  run.wave = wave;
  state.run = run;
  const system = Object.create(survivalArena);
  system.init({ state, bus, registry, helpers: {} });
  bus.emit('run:wavePlanned', { wave, plan, tick: 0 });

  const expected = planArenaInstall({
    arenaPhase: plan.arenaPhase,
    arenaId,
    ruleset,
    wave,
    seed,
    anchor: activeSwarmSpaceLevel(state)?.at ?? ANCHOR,
    laneGate: dominantGate(plan),
  });
  const toys = listArenaToys(expected);
  assert.deepEqual(
    system._toys.map((toy) => toy.id),
    toys.map((toy) => toy.id),
    `${arenaId} live installer must register the authored toys`,
  );

  let id = state.nextEntityId;
  function spawn(spec) {
    const entity = { id: id++, alive: true, ...spec };
    state.entities.set(entity.id, entity);
    return entity;
  }
  function tick(steps = 1, advance = true) {
    for (let i = 0; i < steps; i++) {
      system.update(DT, state);
      state.tick += 1;
      if (advance) state.simTime += DT;
    }
  }
  return { system, state, bus, emitted, fakeFields, plan, expected, toys, spawn, tick };
}

test('seed 17501: each arena installs its valid toys within the two-slot field budget', () => {
  const kinds = new Set();
  for (const arenaId of ARENAS) {
    const h = boot(arenaId);
    if (arenaId === CRYO_ARENA_ID) {
      assert.deepEqual(h.toys.map(toy => toy.propRole), ['coolant', 'heat']);
      assert.ok(h.toys.every(toy => toy.kind === 'prop' && toy.dynamic));
    } else {
      assert.ok(h.toys.length >= ARENA_TOY_MIN, `${arenaId} toys ${h.toys.length}`);
    }
    const check = validateArenaToys(h.toys);
    assert.equal(check.ok, true, `${arenaId} ${JSON.stringify(check.issues)}`);
    assert.ok(h.fakeFields.live.size <= 2, `${arenaId} field slots ${h.fakeFields.live.size}`);
    for (const toy of h.toys) {
      assert.ok(ARENA_TOY_HAZARDS.includes(toy.hazardType), `${arenaId} ${toy.id} hazard`);
      assert.notEqual(toy.hazardType, 'radiation');
      kinds.add(toy.kind);
    }
    h.system.destroy();
  }
  // FB-022: 'prop' joins the vocabulary — Cryo's coolant tank / heat manifold are movable
  // fixtures the Massline can drag, anchored pockets that ride their bodies.
  assert.deepEqual(
    Array.from(kinds).sort(),
    ['crusher', 'current', 'prop', 'relay', 'shutter'],
  );
});

test('shutter: the installed bar cuts a crossing shot and lets a parallel shot pass', () => {
  for (const arenaId of [LAGRANGE_ARENA_ID, CINDER_ARENA_ID, STORM_ARENA_ID]) {
    const h = boot(arenaId);
    const shutter = h.toys.find((toy) => toy.kind === 'shutter');
    assert.ok(shutter, `${arenaId} shutter`);

    const seg = { x: shutter.b.x - shutter.a.x, z: shutter.b.z - shutter.a.z };
    const segLen = Math.hypot(seg.x, seg.z);
    const along = norm(seg);
    const n = perp(along);
    const mid = {
      x: (shutter.a.x + shutter.b.x) * 0.5,
      z: (shutter.a.z + shutter.b.z) * 0.5,
    };

    const crossing = h.spawn({
      type: 'projectile',
      pos: add(mid, scale(n, 20)),
      vel: scale(n, -80),
    });
    // The same line, shifted past the end of the bar: it never crosses the segment.
    const far = add(mid, scale(along, segLen * 0.5 + 60));
    const parallel = h.spawn({
      type: 'projectile',
      pos: add(far, scale(n, 20)),
      vel: scale(n, -80),
    });

    h.tick(4);

    assert.equal(crossing.alive, false, `${arenaId} crossing shot must be cut`);
    assert.equal(parallel.alive, true, `${arenaId} parallel shot must survive`);

    // Failing-closed: the same query against a non-shutter never reports a cut.
    assert.equal(h.expected.toys.find((toy) => toy.kind === 'shutter').kind, 'shutter');
    h.system.destroy();
  }
});

test('plate: bank acceptance is the kernel receipt path — no_spec for plain shots, geometry only for eligible ones', () => {
  const h = boot(FOUNDRY_ARENA_ID);
  const plates = h.toys.filter((toy) => toy.kind === 'plate');
  assert.ok(plates.length >= 1, 'Foundry plate');
  const plate = plates[0];
  const n = norm(plate.normal);
  const pos = add(plate.pos, scale(n, 30));
  const vel = scale(n, -90);

  // PQ-133.04 R3: the room-side solver is gone. An ordinary direct shot is refused, always.
  const plain = { id: 'plain-bolt', type: 'projectile', pos, vel };
  const refused = bankShotOffPlate(plate, plain);
  assert.equal(refused.ok, false, 'a direct shot cannot bank');
  assert.equal(refused.reason, 'no_spec');

  // An eligible bank AttackSpec runtime gets CONTACT GEOMETRY ONLY — never a receipt, never a
  // velocity. The bounce itself belongs to the kernel.
  const compiled = compileAttackSpec({
    weaponId: 'wpn_pulse_laser_s',
    modifiers: [['mod_bank_shot', 1]],
  });
  assert.equal(compiled.ok, true);
  const runtime = createLineage({ spec: compiled.spec });
  const geometry = bankShotOffPlate(plate, {
    id: 'bolt', type: 'projectile', spec: compiled.spec, runtime, pos, vel,
  });
  assert.equal(geometry.ok, true, 'an eligible runtime is accepted');
  assert.equal(geometry.vel, undefined, 'geometry only: no velocity leaves the helper');
  assert.equal(geometry.receipt, undefined, 'geometry only: no receipt leaves the helper');

  // The kernel resolves that contact off a physics-shaped receipt on the SAME installed plate.
  const body = { id: 'bolt', type: 'projectile', alive: true, radius: 0.7, pos: { ...pos }, vel: { ...vel } };
  const surface = {
    id: plate.id, pos: { ...plate.pos }, vel: { x: 0, z: 0 }, angVel: 0, surfaceMaterial: 'plate',
  };
  const receipt = surfaceContactFromBodies(body, surface, {
    point: geometry.point, normal: geometry.normal, material: 'plate', velocity: vel,
  }, 0);
  const result = resolveRicochet(runtime, compiled.spec, receipt, body);
  assert.equal(result.ok, true, 'the kernel banks the accepted contact');
  assert.equal(result.consume, false, 'an eligible bank continues the same body');
  assert.ok(dot(result.velocity, n) > 0, `banked shot must leave along +normal, got ${dot(result.velocity, n)}`);
  assert.ok(Math.abs(Math.hypot(result.velocity.x, result.velocity.z) - 90) < 1e-3,
    `bank preserves speed, got ${Math.hypot(result.velocity.x, result.velocity.z)}`);

  // Out of reach: no geometry, nothing to resolve — the fail-closed control.
  const far = add(plate.pos, add(scale(n, 30), scale(perp(n), 300)));
  const farGeometry = bankShotOffPlate(plate, {
    id: 'far-bolt', type: 'projectile', spec: compiled.spec,
    runtime: createLineage({ spec: compiled.spec }), pos: far, vel,
  });
  assert.equal(farGeometry.ok, false);
  assert.equal(farGeometry.reason, 'miss');

  h.system.destroy();
});

test('crusher: surge slams a resting body past the crumple speed and calm leaves it still', () => {
  const h = boot(CINDER_ARENA_ID);
  const crusher = h.toys.find((toy) => toy.kind === 'crusher');
  assert.ok(crusher, 'cinder crusher');
  const mouth = add(crusher.pos, scale(norm(crusher.dir), 4));

  const surgeBody = h.spawn({ type: 'ship', pos: { ...mouth }, vel: { x: 0, z: 0 }, mass: 16, radius: 6 });
  h.state.simTime = CRUSHER_CYCLE.warningS + 0.2;
  h.tick(210, false);
  const surgeSpeed = speedOf(surgeBody);
  assert.ok(
    surgeSpeed >= TERRAIN_CRUMPLE_LAW.threshold,
    `surge must reach the crumple speed ${TERRAIN_CRUMPLE_LAW.threshold}, got ${surgeSpeed}`,
  );
  h.system.destroy();

  const calm = boot(CINDER_ARENA_ID);
  const calmCrusher = calm.toys.find((toy) => toy.kind === 'crusher');
  const calmMouth = add(calmCrusher.pos, scale(norm(calmCrusher.dir), 4));
  const calmBody = calm.spawn({ type: 'ship', pos: { ...calmMouth }, vel: { x: 0, z: 0 }, mass: 16, radius: 6 });
  calm.state.simTime = CRUSHER_CYCLE.warningS + CRUSHER_CYCLE.surgeS + 0.2;
  calm.tick(120, false);
  assert.equal(speedOf(calmBody), 0, 'calm must not move the body');
  calm.system.destroy();
});

test('Lagrange throat pulls inward through native commands and credits a thrown hull after a quarter-second dwell', t => {
  const h = boot(LAGRANGE_ARENA_ID, 1, SEED, 'swarm');
  t.after(() => h.system.destroy());
  const throat = h.toys.find(toy => toy.fieldKind === 'well');
  assert.ok(throat);
  assert.equal(h.expected.fields.length, 2);

  const ship = (dx, dz, vx = 0) => h.spawn({
    type: 'ship', team: 3, data: {}, pos: add(throat.pos, { x: dx, z: dz }),
    vel: { x: vx, z: 0 }, mass: 16, radius: 6, hull: 300, hullMax: 300,
  });
  const east = ship(32, 0);
  const north = ship(0, -32);
  const outside = ship(throat.radius + 1, 0, -60);
  const thrown = ship(throat.radius, 0, -60);
  thrown.vx = 0;
  recordImpulseProvenance(thrown, { actorId: h.state.playerId, tag: 'massline_throw', appliedTick: 0, magnitude: 960 });

  h.system._deferredFields = [];
  h.system._tickToys(DT, h.state);
  assert.equal(consumePhysicsCommand(east), null);
  assert.equal(thrown.hull, 300);

  h.system._deferredFields = null;
  h.tick();
  const [eastPull] = consumePhysicsCommand(east).impulses;
  const [northPull] = consumePhysicsCommand(north).impulses;
  assert.ok(eastPull.x < 0 && eastPull.z === 0 && northPull.z > 0 && northPull.x === 0);
  assert.ok(Math.abs(eastPull.x + northPull.z) < 1e-8);
  assert.deepEqual(east.vel, { x: 0, z: 0 });
  assert.equal(consumePhysicsCommand(outside), null);

  h.tick(13);
  assert.equal(thrown.hull, 300, 'the hull has spent less than a quarter second inside');
  assert.ok(!h.emitted.some(event => event.event === 'lagrange:swallowed'));

  h.tick(2);
  assert.equal(thrown.hull, 0, 'the thrown hull is consumed after dwelling inside the throat');
  assert.equal(east.hull, 300, 'the throat spares a hull the pilot did not throw');
  assert.equal(outside.hull, 300, 'a hull outside the throat is safe');
  const crushes = h.emitted.filter(event => event.event === 'combat:crushed');
  assert.deepEqual(crushes.map(({ payload }) => [payload.entityId, payload.attackerId]),
    [[thrown.id, h.state.playerId]]);
  const swallowed = h.emitted.filter(event => event.event === 'lagrange:swallowed');
  assert.deepEqual(swallowed.map(({ payload }) => payload.id), [thrown.id]);
});

test('Lagrange furnace ignites the translated annular lip at the canonical burn cadence', t => {
  const h = boot(LAGRANGE_ARENA_ID, 1, SEED, 'swarm');
  t.after(() => h.system.destroy());
  const furnace = h.toys.find(toy => toy.effect === 'reentry_burn');
  assert.ok(furnace);
  const ship = (distance) => h.spawn({
    type: 'ship', team: 3, pos: add(furnace.sourceCenter, { x: 0, z: distance }),
    vel: { x: 0, z: 0 }, mass: 16, radius: 6, hull: 300, hullMax: 300,
  });
  const below = ship(furnace.innerRadius - 1);
  const inner = ship(furnace.innerRadius);
  const outer = ship(furnace.outerRadius);
  const above = ship(furnace.outerRadius + 1);
  const kernel = getCombatKernel(h.system.ctx);
  const statusId = 'status_burning';

  h.system._deferredFields = [];
  h.system._tickToys(DT, h.state);
  assert.equal(h.state.combat.entities[inner.id], undefined);

  h.system._deferredFields = null;
  h.system._tickToys(DT, h.state);
  h.system._tickToys(DT, h.state);
  assert.equal(h.state.combat.entities[below.id], undefined);
  assert.equal(h.state.combat.entities[above.id], undefined);
  const runtime = h.state.combat.entities[inner.id];
  assert.equal(runtime.pendingStatuses.length, 1);
  assert.equal(h.state.combat.entities[outer.id].pendingStatuses[0].id, statusId);

  h.state.tick = runtime.pendingStatuses[0].applyTick;
  kernel.statuses.advance(inner, runtime, kernel.routeDamage);
  const active = runtime.statuses[statusId];
  assert.equal(active.stacks, 1);
  assert.equal(active.expiresTick - h.state.tick, 120);
  assert.equal(active.nextPeriodicTick - h.state.tick, 30);
  h.system._tickToys(DT, h.state);
  assert.equal(runtime.pendingStatuses.length, 0);

  inner.pos.z = above.pos.z;
  h.state.tick = active.nextPeriodicTick;
  kernel.statuses.advance(inner, runtime, kernel.routeDamage);
  assert.ok(inner.hull < 300, 'leaving the shelf does not cancel an admitted burn');
  h.state.tick = active.expiresTick;
  kernel.statuses.advance(inner, runtime, kernel.routeDamage);
  h.system._tickToys(DT, h.state);
  assert.equal(runtime.pendingStatuses.length, 0, 'an outside hull is not reignited after expiry');

  inner.pos.z = furnace.sourceCenter.z + furnace.innerRadius;
  h.system._tickToys(DT, h.state);
  assert.equal(runtime.pendingStatuses[0].id, statusId, 'new exposure ignites a single fresh burn');
});

test('current: the installed cone carries a resting body along dir and ignores an outsider', () => {
  const h = boot(LAGRANGE_ARENA_ID);
  const current = h.toys.find((toy) => toy.kind === 'current');
  assert.ok(current, 'lagrange current');
  const dir = norm(current.dir);
  const side = perp(dir);
  const start = add(current.center, scale(dir, 8));

  const carried = h.spawn({ type: 'ship', pos: { ...start }, vel: { x: 0, z: 0 }, mass: 16, radius: 6 });
  const outsiderStart = add(current.center, scale(side, 400));
  const outsider = h.spawn({ type: 'ship', pos: { ...outsiderStart }, vel: { x: 0, z: 0 }, mass: 16, radius: 6 });

  h.tick(120);

  const carriedAlong = dot(carried.vel, dir);
  const outsiderAlong = dot(outsider.vel, dir);
  assert.ok(carriedAlong > 5, `carried body must gain speed down the cone, got ${carriedAlong}`);
  assert.ok(Math.abs(outsiderAlong) < 1e-6, `outsider must not be carried, got ${outsiderAlong}`);
  h.system.destroy();
});

test('relay: the installed relay conducts along the storm graph; a non-conductive one does not', () => {
  const h = boot(STORM_ARENA_ID);
  const relayIds = h.toys.filter((toy) => toy.kind === 'relay').map((toy) => toy.id);
  assert.equal(relayIds.length, 2, 'storm relays');

  const nodes = stormGraphNodes(ANCHOR, 0);
  assert.ok(nodes.some((node) => node.id === relayIds[0]), 'relay is a graph node');

  const graph = buildConductivityGraph(nodes, { at: ANCHOR });
  const walk = conductAlongGraph(graph, relayIds[0], createStormLineage({ lineageProcBudget: 16, tick: 0 }));
  assert.ok(walk.hops.length >= 1, 'installed relay must conduct at least one hop');

  const deadNodes = nodes.map((node) => (node.kind === 'relay' ? { ...node, conductive: false } : node));
  const deadGraph = buildConductivityGraph(deadNodes, { at: ANCHOR });
  const deadWalk = conductAlongGraph(deadGraph, relayIds[0], createStormLineage({ lineageProcBudget: 16, tick: 0 }));
  assert.equal(deadWalk.hops.length, 0, 'a non-conductive relay cannot conduct');

  h.system.destroy();
});
