// Zero-g space-arena foundation contract.
//
// Pins the shared seam the two Cloud level packets build on:
//   * the three flagship rooms stand in the authored order: the Foundry open, the two space
//     levels earned (first Iron Maw kill, first clear of round 15);
//   * each space level is open space (no floor, no deck), fixes one anchor per run, and passes
//     the fast pure-Node layout audit;
//   * the measured setpiece catalog emits 1:1 collider footprints, not guessed discs;
//   * calm debris pockets have zero ambient pull and stay within the room cap.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SWARM_ARCADE_SEEDS,
  SWARM_LADDER_ARENA_ORDER,
  SWARM_ROOM_EARN_LAW,
  applySwarmRoomFacts,
  swarmArenaIsUnlocked,
  swarmArcadeSeedFor,
} from '../src/data/swarmLadder.js';
import {
  SPACE_LEVEL_ARENA_IDS,
  isSpaceLevelArena,
  planSpaceDebris,
  spaceDebrisPocketAt,
  spaceFieldPullAt,
  spaceGateForBearing,
  spaceLevelFor,
  spaceLevelRoute,
} from '../src/data/swarmSpaceLevels.js';
import { swarmFloorPlanFor } from '../src/data/swarmFloor.js';
import {
  footprintFor,
  renderedSizeFor,
  solidsForSetpiece,
} from '../src/data/spaceSetpieceCatalog.js';
import { auditSpaceLevel } from '../src/contracts/spaceLevelAudit.js';
import { LAGRANGE_FLOOR_PLAN, LAGRANGE_START } from '../src/data/lagrangeLevel.js';
import { CRYO_FLOOR_PLAN, CRYO_START } from '../src/data/cryoLevel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { mulberry32 } from '../src/core/rng.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { ARENA_ROCK_BODY_IDS } from '../src/data/swarmArenaLadder.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { clearanceFootprint } from '../src/systems/swarmSafety.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planLagrangeSpaceInstall } from '../src/systems/lagrangeCrucible.js';
import { planCryoSpaceInstall } from '../src/systems/cryoDriftArena.js';
import {
  activeSwarmSpaceLevel,
  ensureSwarmSpaceLevel,
  forgetSwarmSpaceLevel,
} from '../src/systems/swarmSpaceLevelRuntime.js';
import { stageGeometryKinds as lagrangeGeometryKinds } from '../src/render/arenaSets/lagrangeSet.js';
import { stageGeometryKinds as cryoGeometryKinds } from '../src/render/arenaSets/cryoSet.js';

const SPACE_IDS = ['lagrange_crucible', 'cryo_drift'];

test('the three flagship rooms stand in the authored order; the space levels are earned', () => {
  assert.deepEqual(
    SWARM_LADDER_ARENA_ORDER.slice(0, 3),
    ['helios_core', 'lagrange_crucible', 'cryo_drift'],
  );
  assert.equal(SWARM_ROOM_EARN_LAW.helios_core.kind, 'open');
  assert.equal(SWARM_ROOM_EARN_LAW.lagrange_crucible.kind, 'iron_maw_kill');
  assert.equal(SWARM_ROOM_EARN_LAW.cryo_drift.kind, 'round_15_clear');
  // fh2-x-swarm-rooms-cut: the law-only rooms left the course.
  assert.deepEqual(SWARM_LADDER_ARENA_ORDER, ['helios_core', 'lagrange_crucible', 'cryo_drift']);
  assert.equal(SWARM_ROOM_EARN_LAW.cinder_sluice, undefined);
  const earned = applySwarmRoomFacts({ arenas: {} }, { ironMawKilled: true, round15Cleared: true }).ladder;
  for (const id of SPACE_IDS) {
    assert.equal(swarmArenaIsUnlocked({ arenas: {} }, id), false, `${id} waits on its deed on a fresh profile`);
    assert.equal(swarmArenaIsUnlocked(earned, id), true, `${id} opens once earned`);
    assert.equal(swarmArcadeSeedFor(id), SWARM_ARCADE_SEEDS[id], `${id} keeps its authored seed`);
  }
  assert.equal(swarmArenaIsUnlocked({ arenas: {} }, 'cinder_sluice'), false);
});

test('both space levels are open space, fixed once per run, and never grow a Foundry hall', () => {
  for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
    assert.equal(isSpaceLevelArena(arenaId), true);
    const level = spaceLevelFor(arenaId, { x: 1200, z: -800 });
    assert.equal(level.isSpaceLevel, true);
    assert.equal(level.floorGravity, false);
    assert.equal(level.omitDeck, true);
    assert.deepEqual(level.at, { x: 1200, z: -800 });
    const authoredStart = arenaId === 'cryo_drift' ? CRYO_START : LAGRANGE_START;
    assert.equal(level.start.x, authoredStart.x + 1200);
    assert.equal(level.start.z, authoredStart.z - 800);
    assert.ok(level.gates.length >= 4);
    assert.ok(level.solids.length > 0);

    const state = {
      tick: 1,
      run: {
        kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId,
        retireToken: 7, seed: 4242, wave: 1,
      },
      playerId: 'p1',
      entities: new Map([['p1', { id: 'p1', pos: { x: 50, z: 60 } }]]),
    };
    const locked = ensureSwarmSpaceLevel(state);
    assert.equal(locked.arenaId, arenaId);
    assert.equal(locked.start.x, 50, 'the pilot launches on the authored start pocket');
    assert.equal(locked.start.z, 60, 'the pilot launches on the authored start pocket');
    assert.equal(activeSwarmSpaceLevel(state), locked);
    assert.equal(activeFoundryHall(state), null, 'space levels never create the closed hall');
    // A re-plan in the same run reads the same room; a new run's token rejects the stale one.
    state.run.wave = 2;
    assert.equal(ensureSwarmSpaceLevel(state), locked);
    state.run.retireToken = 8;
    assert.equal(activeSwarmSpaceLevel(state), null);
    state.entities.get('p1').pos = { x: 900, z: 900 };
    const reseated = ensureSwarmSpaceLevel(state);
    assert.equal(reseated.start.x, 900, 'a new run re-seats the room on the new pilot position');
    assert.equal(reseated.start.z, 900, 'a new run re-seats the room on the new pilot position');
    forgetSwarmSpaceLevel(state);
    assert.equal(activeSwarmSpaceLevel(state), null);
  }
});

test('the measured setpiece catalog reproduces the renderer scale and emits 1:1 footprints', () => {
  const keel = renderedSizeFor('place_ceres_second_measure_keel', { fit: 420 });
  assert.ok(Math.abs(keel.width - 420) < 0.001, 'the longest authored axis is fit exactly');
  assert.ok(keel.height < 100, 'the keel is a flat spine, not a tower');

  const piece = solidsForSetpiece({
    id: 'place_ceres_second_measure_keel', x: 100, z: -200, yaw: Math.PI / 2, fit: 420,
  });
  assert.equal(piece.toys.length, 1);
  const toy = piece.toys[0];
  assert.equal(toy.kind, 'plate');
  assert.equal(toy.solid, true);
  assert.ok(toy.halfWidth > 200 && toy.halfDepth > 50, 'collider follows the drawn hull');
  assert.ok(toy.levelBox.hx > 50 && toy.levelBox.hz > 200, 'yawed AABB for steering');

  const cathedral = solidsForSetpiece({
    id: 'place_landmark_wreck_cathedral', x: 0, z: 0, fit: 520, solidMode: 'corridor', corridorWidth: 220,
  });
  assert.equal(cathedral.toys.length, 2, 'a fly-through wreck is twin walls, not a sealed box');
  const gap = Math.abs(cathedral.toys[0].pos.z - cathedral.toys[1].pos.z);
  assert.ok(gap >= 220, 'the open corridor is at least the authored width');
  assert.ok(cathedral.footprint.hx > 250, 'the cathedral is a capital-sized piece');
});

test('every debris pocket rests with zero ambient pull and the loose cap is respected', () => {
  for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
    const level = spaceLevelFor(arenaId, { x: -300, z: 400 });
    const planInstall = arenaId === 'cryo_drift' ? planCryoSpaceInstall : planLagrangeSpaceInstall;
    const install = planInstall({ arenaPhase: 'idle', at: level.at, laneGate: 'front' });
    for (const pocket of level.debrisPockets) {
      const pull = spaceFieldPullAt(install.fields, pocket);
      assert.ok(pull.magnitude < 1e-6, `${arenaId} ${pocket.id} must rest (got ${pull.magnitude})`);
    }
    const spots = planSpaceDebris(level, { want: 12, rng: () => 0.5 });
    assert.ok(spots.length > 0);
    for (const spot of spots) {
      const pocket = level.debrisPockets.find((candidate) => (
        Math.hypot(spot.x - candidate.x, spot.z - candidate.z) + spot.radius <= candidate.radius
      ));
      assert.ok(pocket, `${arenaId} debris spot ${spot.x},${spot.z} is outside every pocket`);
      assert.equal(level.fieldSpot(spot.x, spot.z, spot.radius), true);
    }
    assert.ok(spots.length <= 14, 'the loose debris cap is 14 or fewer');
  }
});

test('space debris tracks each pocket quota and places serialized native footprints in authored order', () => {
  const level = spaceLevelFor('lagrange_crucible', { x: 1200, z: -800 });
  const [north, south] = level.debrisPockets;
  north.count = 3;
  south.count = 1;
  level.maxDebris = 4;
  const plan = (occupied = new Map()) => planSpaceDebris(level, {
    occupied, want: 12, rng: mulberry32(4242), radiusFor: size => size * 1.5,
  });
  const initial = plan();
  assert.deepEqual(initial.map(spot => spot.pocketId), [north.id, south.id, north.id, north.id]);
  assert.deepEqual(plan(), initial);
  for (const [index, spot] of initial.entries()) {
    const radius = spot.radius * 1.5;
    assert.equal(spaceDebrisPocketAt(level, spot.x, spot.z, radius)?.id, spot.pocketId);
    assert.equal(level.fieldSpot(spot.x, spot.z, radius), true);
    for (const prior of initial.slice(0, index)) {
      assert.ok(Math.hypot(spot.x - prior.x, spot.z - prior.z) >= radius + prior.radius * 1.5 + 26);
    }
  }
  const refill = plan(new Map([[north.id, 3]]));
  assert.deepEqual(refill.map(spot => [spot.pocketId, spot.material]), [[south.id, south.material]]);
  assert.deepEqual(plan(new Map([[north.id, 3], [south.id, 1]])), []);
});

test('the audit passes both rooms and rejects a closed room', () => {
  for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    const floorPlan = swarmFloorPlanFor(arenaId);
    assert.ok(floorPlan, `${arenaId} carries its own shop plan`);
    const report = auditSpaceLevel({
      levelPlan: level,
      planInstall: arenaId === 'cryo_drift' ? planCryoSpaceInstall : planLagrangeSpaceInstall,
      floorPlan,
      createStage: () => ({
        geometryKinds: arenaId === 'cryo_drift' ? cryoGeometryKinds() : lagrangeGeometryKinds(),
      }),
    });
    assert.equal(report.ok, true, report.issues.join('\n'));
    assert.ok(report.metrics.solids > 0);
    assert.ok(report.metrics.gates >= 4);
    assert.ok(report.metrics.fieldSlots <= 2);
    assert.ok(report.metrics.toys <= 12);
    // The same audit must pass at the fixed world anchor the run actually uses.
    const moved = spaceLevelFor(arenaId, { x: 1600, z: -900 });
    const movedReport = auditSpaceLevel({
      levelPlan: moved,
      planInstall: arenaId === 'cryo_drift' ? planCryoSpaceInstall : planLagrangeSpaceInstall,
      floorPlan: moved.floorPlan,
    });
    assert.equal(movedReport.ok, true, `${arenaId} at anchor: ${movedReport.issues.join('\n')}`);
  }
  const closed = { ...spaceLevelFor('lagrange_crucible'), floorGravity: true, omitDeck: false };
  const report = auditSpaceLevel({
    levelPlan: closed,
    planInstall: planLagrangeSpaceInstall,
    floorPlan: LAGRANGE_FLOOR_PLAN,
  });
  assert.equal(report.ok, false);
  assert.ok(report.issues.some((issue) => /floorGravity/.test(issue)));
  assert.ok(report.issues.some((issue) => /omitDeck/.test(issue)));
  void CRYO_FLOOR_PLAN;
});

function bootSpaceArena(arenaId, seed = 4242) {
  const state = createGameState(seed);
  const bus = createBus();
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        radius: spec.radius ?? 10, mass: spec.mass ?? 10,
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) { const e = state.entities.get(id); if (e) e.alive = false; },
  };
  const fields = {
    registerEnvironmental(spec) { return spec; },
    unregisterExternal() { return true; },
    updateExternal() { return null; },
    hasExternal() { return false; },
  };
  const ctx = {
    state, bus, helpers,
    registry: { get: (name) => name === 'fields' ? fields : null },
  };
  survivalArena.init(ctx);
  const pilot = helpers.spawnEntity({
    type: 'ship', team: 1, mass: 60, radius: 10, hull: 200, hullMax: 200,
    pos: { x: 0, z: 0 }, data: { defId: 'ship_hornet' },
  });
  state.playerId = pilot.id;
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed });
  run.arenaId = arenaId;
  run.wave = 1;
  run.phase = 'active';
  state.run = run;
  const built = [];
  bus.on('survivalArena:spaceLevelBuilt', (payload) => built.push(payload));
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed, arenaId, wave: 1 }) });
  return { state, run, pilot, built, bus, survivalArena, ctx };
}

test('the live space census uses native pocket coverage and keeps the room cap', (t) => {
  const { ctx, state, run, bus } = bootSpaceArena('lagrange_crucible');
  t.after(() => { swarmArena.destroy(); survivalArena.destroy(); });
  const level = activeSwarmSpaceLevel(state);
  const [north, south] = level.debrisPockets;
  north.count = south.count = 1;
  level.maxDebris = 4;
  const add = (x, z, material, radius = 16, nativeRadius = 18) => ctx.helpers.spawnEntity({
    type: 'asteroid', pos: { x, z }, radius, physicsBody: { radius: nativeRadius },
    data: { [SWARM_DEBRIS_TAG]: true, material },
  });
  const settled = add(north.x, north.z - north.radius + 19, 'rock');
  add(south.x, south.z, 'metal');
  const edge = add(south.x, south.z + south.radius - 12, 'rock', 10, 24);
  assert.ok(Math.hypot(settled.pos.x - level.at.x, settled.pos.z - level.at.z) > 900);
  assert.equal(spaceDebrisPocketAt(level, settled.pos.x, settled.pos.z, clearanceFootprint(settled)), north);
  assert.equal(spaceDebrisPocketAt(level, edge.pos.x, edge.pos.z, edge.radius), south);
  assert.equal(spaceDebrisPocketAt(level, edge.pos.x, edge.pos.z, clearanceFootprint(edge)), null);
  const touches = [];
  bus.on('swarmArena:debris', receipt => touches.push(receipt.added));
  swarmArena.init(ctx);
  const refill = () => bus.emit('run:wavePlanned', {
    wave: run.wave, plan: planWave({ seed: run.seed, arenaId: run.arenaId, wave: run.wave }),
  });
  const tagged = () => state.entityList.filter(entity => entity.alive && entity.data?.[SWARM_DEBRIS_TAG]);

  refill();
  const spawned = tagged().at(-1);
  assert.equal(tagged().length, 4);
  assert.deepEqual(touches, [1]);
  // fh2-look-world-arena-rock-themes: a refill mints the room's own family, not one fixed
  // substance; the pocket still receives it.
  const spawnedBodyId = String(spawned.data.placeId || '').replace(/^place_/, '');
  assert.ok(ARENA_ROCK_BODY_IDS.lagrange_crucible.includes(spawnedBodyId),
    `the refill mints one of the room's themed bodies (got ${spawnedBodyId})`);
  assert.equal(spaceDebrisPocketAt(level, spawned.pos.x, spawned.pos.z, clearanceFootprint(spawned)), south);
  refill();
  assert.equal(tagged().length, 4);
  assert.deepEqual(touches, [1]);
});

test('Cryo fills its launch pocket with ice and a hull plate within the room cap', (t) => {
  const { ctx, state, run, bus } = bootSpaceArena('cryo_drift', SWARM_ARCADE_SEEDS.cryo_drift);
  t.after(() => { swarmArena.destroy(); survivalArena.destroy(); });
  swarmArena.init(ctx);
  bus.emit('run:wavePlanned', { wave: run.wave, plan: planWave({ seed: run.seed, arenaId: run.arenaId, wave: run.wave }) });
  const level = activeSwarmSpaceLevel(state);
  const bodies = state.entityList.filter(entity => entity.alive && entity.data?.[SWARM_DEBRIS_TAG]);
  const counts = new Map();
  for (const body of bodies) {
    // fh2-look-world-arena-rock-themes: Cryo's family is ice with silicate as the second
    // pebble family; every body is the room's own, never a Foundry or generic family.
    const bodyId = String(body.data.placeId || '').replace(/^place_/, '');
    if (body.type !== 'wreck') assert.ok(ARENA_ROCK_BODY_IDS.cryo_drift.includes(bodyId),
      `Cryo's pocket body is the room's family (got ${bodyId})`);
    assert.ok(body.type === 'wreck' || body.data.material === 'cryo' || body.data.material === 'rock');
    const pocket = spaceDebrisPocketAt(level, body.pos.x, body.pos.z, clearanceFootprint(body));
    assert.ok(pocket);
    counts.set(pocket.id, (counts.get(pocket.id) ?? 0) + 1);
  }
  assert.deepEqual(level.debrisPockets.map(pocket => counts.get(pocket.id)), [7, 4, 3]);
  assert.equal(bodies.filter(body => body.type === 'wreck').length, 1);
  assert.equal(bodies.length, 14);
});

test('a space run materializes its static level once and tears it down with the run', () => {
  for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
    const harness = bootSpaceArena(arenaId);
    const level = ensureSwarmSpaceLevel(harness.state);
    assert.ok(level, `${arenaId} fixes its level`);
    assert.equal(harness.built.length, 1, `${arenaId} announces the built level once`);
    assert.ok(harness.built[0].solids > 0, `${arenaId} builds static hulls`);
    const solids = harness.state.entityList.filter((entity) => (
      entity.alive !== false && String(entity.data?.roomSolidId || '').startsWith('space-level-')
    ));
    assert.equal(solids.length, level.solids.length, `${arenaId} materializes every authored hull`);
    assert.equal(survivalArena.diagnostics().hall, null, `${arenaId} never grows a Foundry hall`);
    // A second round keeps the same bodies (no re-spawn, no drift).
    harness.run.wave = 2;
    harness.state.tick = 120;
    harness.bus.emit('run:wavePlanned', { wave: 2, plan: planWave({ seed: 4242, arenaId, wave: 2 }) });
    const after = harness.state.entityList.filter((entity) => (
      entity.alive !== false && String(entity.data?.roomSolidId || '').startsWith('space-level-')
    ));
    assert.equal(after.length, level.solids.length, `${arenaId} keeps its level across waves`);
    survivalArena.newGame();
    assert.equal(harness.state.entityList.some((entity) => (
      entity.alive !== false && String(entity.data?.roomSolidId || '').startsWith('space-level-')
    )), false, `${arenaId} tears the level down on a new game`);
  }
});

test('gate choice and corridor routing are deterministic', () => {
  const lagrange = spaceLevelFor('lagrange_crucible');
  const north = spaceGateForBearing(lagrange, { x: 0, z: -1 });
  assert.equal(north.gate, 'front');
  const west = spaceGateForBearing(lagrange, { x: -1, z: 0 });
  assert.equal(west.gate, 'diagonal_a');

  const cryo = spaceLevelFor('cryo_drift');
  const out = { x: 0, z: 0 };
  // The cathedral corridor sits on the x axis at z = -940; a lane from one side to the other
  // cannot go straight through its middle wall set.
  const routed = spaceLevelRoute(cryo, -400, -940, 400, -940, out);
  assert.equal(routed, false, 'a lane already through the open corridor flies straight');
  assert.equal(out.x, 0, 'no waypoint is written when the line is clear');
});

// e1c590442a replaced corridor-mouth routing with hull-corner routing (ROUTE_CORNER_WU=110
// off the hull edge): the cathedral waypoint is the hull corner at x=-370, not the old
// corridor mouth at -300. Compare rounded — corner math leaves float dust in z.
function assertWaypoint(actual, expected) {
  assert.equal(Math.round(actual.x), expected.x, `waypoint x ${actual.x} != ${expected.x}`);
  assert.equal(Math.round(actual.z), expected.z, `waypoint z ${actual.z} != ${expected.z}`);
}

test('corridor obstruction and waypoint follow the same room translation', () => {
  const anchor = { x: 600, z: 700 };
  const local = spaceLevelFor('cryo_drift');
  const shifted = spaceLevelFor('cryo_drift', anchor);
  const localWaypoint = {};
  const shiftedWaypoint = {};

  assert.equal(spaceLevelRoute(local, -400, -820, 400, -820, localWaypoint), true);
  assertWaypoint(localWaypoint, { x: -370, z: -940 });
  assert.equal(spaceLevelRoute(shifted, 200, -120, 1000, -120, shiftedWaypoint), true);
  assertWaypoint(shiftedWaypoint, { x: 230, z: -240 });

  // e1c590442a: corridors carry a/b endpoints (the old padded box left with corridor routing).
  assert.deepEqual(shifted.corridors[0].a, { x: local.corridors[0].a.x + anchor.x, z: local.corridors[0].a.z + anchor.z });
  assert.deepEqual(shifted.corridors[0].b, { x: local.corridors[0].b.x + anchor.x, z: local.corridors[0].b.z + anchor.z });
  assert.equal(spaceLevelRoute(shifted, 200, -240, 1000, -240, {}), false);
});

test('Cryo cathedral routes a diagonal that crosses both walls through the near and far mouths', () => {
  for (const at of [{ x: 0, z: 0 }, { x: 600, z: 700 }]) {
    const level = spaceLevelFor('cryo_drift', at);
    const route = (x0, z0, x1, z1) => {
      const waypoint = {};
      return spaceLevelRoute(level, x0 + at.x, z0 + at.z, x1 + at.x, z1 + at.z, waypoint)
        ? waypoint : null;
    };
    // Hull corners (e1c590442a), not the retired corridor mouths at ±300.
    const west = { x: at.x - 370, z: at.z - 940 };
    const east = { x: at.x + 370, z: at.z - 940 };
    // The midpoint is in the passage, but the line hits both walls before and after it.
    assertWaypoint(route(-400, -1140, 400, -740), west);
    assertWaypoint(route(400, -740, -400, -1140), east);
    assertWaypoint(route(west.x - at.x, west.z - at.z, 400, -740), east);
    assertWaypoint(route(east.x - at.x, east.z - at.z, -400, -1140), west);

    assert.equal(route(-400, -1040, 400, -840), null, 'the full clipped diagonal fits');
    assert.equal(route(-1000, -940, 100, -940), null, 'a clear approach need not have a centered route midpoint');
  }
});
