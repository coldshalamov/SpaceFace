import test from 'node:test';
import assert from 'node:assert/strict';

import { COLLISION_PROXY_MANIFESTS, proxyWorldPrimitives } from '../src/data/collisionProxyManifests.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { automation } from '../src/systems/automation.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { buildStepSpatialQuery, hasStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';

const HELIOS = 'sector_helios_prime';

function entity(id, spec = {}) {
  return {
    id,
    type: 'drone',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 2.4,
    collides: false,
    data: {},
    ...spec,
  };
}

function group(id, entityIds = []) {
  return {
    id,
    defId: 'drone_mk1',
    count: 1,
    sectorId: HELIOS,
    originPos: { x: 0, z: 0 },
    entityIds: [...entityIds],
  };
}

function boot(entries = []) {
  const entities = new Map(entries.map((row) => [row.id, row]));
  const state = {
    simTime: 10,
    playerId: 1,
    player: { cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 } },
    entities,
    entityList: [...entities.values()],
    world: { currentSectorId: HELIOS },
    automation: { drones: [] },
  };
  const spawned = [];
  const inst = Object.create(automation);
  Object.assign(inst, {
    state,
    bus: { emit() {} },
    helpers: {
      getEntity: (id) => entities.get(id),
      spawnEntity(spec) {
        const fresh = entity(900 + spawned.length, {
          ...spec,
          alive: true,
          pos: { ...spec.pos },
          data: { ...spec.data },
        });
        entities.set(fresh.id, fresh);
        state.entityList.push(fresh);
        spawned.push(fresh);
        return fresh;
      },
    },
    _droneFieldOrigin: () => ({ x: 40, z: 20 }),
    _syncProgrammedOperation() {},
  });
  return { state, inst, spawned };
}

for (const [label, recycled] of [
  ['asteroid', entity(333, { type: 'asteroid', radius: 18, collides: true, data: { oreHP: 100 } })],
  ['another group\'s drone', entity(333, {
    data: {
      kind: 'mining_drone',
      groupId: 'drone-b',
      intent: { moveX: 0.25, moveZ: -0.5, boost: false, brake: false, fire: false, aimAngle: 1 },
    },
  })],
]) {
  test(`recycled ${label} id is not steered, parked, released, or adopted by another group`, () => {
    const { state, inst, spawned } = boot([recycled]);
    const owner = group('drone-a', [333]);
    state.automation.drones.push(owner);
    const before = structuredClone(recycled);

    assert.equal(inst._steerGroupTo(owner, {}, { x: 100, z: 0 }, 1 / 60, HELIOS), false);
    inst._parkDroneEntities(owner);
    assert.deepEqual(recycled, before, 'identity mismatch keeps the recycled live entity untouched');

    inst._onContinuousDroneMembership({ continuous: true, noTeleport: true, sectorId: 'sector_ceres_belt' });
    assert.equal(owner.sectorId, HELIOS, 'a recycled id cannot make its former owner adopt a new sector');
    assert.deepEqual(owner.entityIds, [], 'identity mismatch is pruned before a later live update');

    owner.entityIds = [333];
    inst._runProgrammedGroup(owner, { durabilityMax: 40 }, 1 / 60, HELIOS);
    assert.deepEqual(owner.entityIds, [900], 'the programmed group replaces only its missing visible hull');
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].data.groupId, owner.id, 'replacement retains the owner identity');
    assert.deepEqual(recycled, before, 'respawn never mutates the recycled entity');

    owner.entityIds = [333];
    inst._releaseDroneEntities(owner);
    assert.equal(recycled.alive, true, 'recalling one group cannot destroy a recycled entity');
    assert.deepEqual(recycled, before, 'release does not mutate another owner or an asteroid');
  });
}

function maxProxyRadius(primitives, center) {
  return Math.max(...primitives.map((primitive) => {
    if (primitive.kind === 'circle') return Math.hypot(primitive.x - center.x, primitive.z - center.z) + primitive.r;
    if (primitive.kind === 'capsule') {
      return Math.max(
        Math.hypot(primitive.ax - center.x, primitive.az - center.z),
        Math.hypot(primitive.bx - center.x, primitive.bz - center.z),
      ) + primitive.r;
    }
    return Math.hypot(primitive.x - center.x, primitive.z - center.z)
      + Math.hypot(primitive.hx, primitive.hz);
  }));
}

test('programmed depot arrival physically settles outside the Helios compound collision envelope', async () => {
  const sim = createSimulation({ seed: 333, systems: [flightV3, physics, automation] });
  const physicsSystem = sim.registry.get('physics');
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.player.credits = 10_000;

  const helios = sim.spawn({
    type: 'station',
    pos: { x: 0, z: 0 },
    radius: 42,
    mass: 1e6,
    hull: 1e6,
    hullMax: 1e6,
    collides: true,
    data: { stationId: 'station_helios', dockRadius: 90, collisionProxy: 'helios_trade_hub', corridorBearingDeg: 0 },
  });
  const drone = sim.spawn({
    type: 'drone',
    pos: { x: 500, z: 0 },
    vel: { x: 0, z: 0 },
    rot: Math.PI,
    radius: 2.4,
    mass: 6,
    hull: 40,
    hullMax: 40,
    maxSpeed: 130,
    collides: false,
    data: { kind: 'mining_drone', groupId: 'drone-inbound', targetAstId: null },
  });
  const owner = {
    ...group('drone-inbound', [drone.id]),
    status: 'program',
    oreType: 'cmdty_ore_iron',
    bufferCap: 40,
    fuel: 240,
    fuelMax: 240,
    shipment: { items: {}, usedVolume: 0, usedMass: 0 },
    program: { templateId: 'mine_to_depot' },
    programState: { pc: 1, waitT: 0, cargoWasFull: false },
  };
  state.automation.drones.push(owner);
  const manifest = COLLISION_PROXY_MANIFESTS.helios_trade_hub;
  const outerSolidRadius = maxProxyRadius(proxyWorldPrimitives(helios, manifest), helios.pos);
  const impacts = [];
  sim.bus.on('physics:impact', (impact) => {
    if (impact.aId === drone.id || impact.bId === drone.id) impacts.push(impact);
  });

  try {
    assert.equal(await physicsSystem.prepareBackend(state), true, 'the regression uses the production Rapier owner');
    let minimumDistance = Infinity;
    let arrived = false;
    for (let tick = 0; tick < 1_000; tick += 1) {
      sim.step(SIM_DT);
      minimumDistance = Math.min(minimumDistance, Math.hypot(drone.pos.x - helios.pos.x, drone.pos.z - helios.pos.z));
      if (owner.programState.pc !== 1) {
        arrived = true;
        owner.status = 'distressed'; // preserve the reached public handoff and let canonical parking brake settle it.
        break;
      }
    }
    assert.equal(arrived, true, 'the incoming drone reaches the depot handoff from 500 WU out');

    for (let tick = 0; tick < 360; tick += 1) {
      sim.step(SIM_DT);
      minimumDistance = Math.min(minimumDistance, Math.hypot(drone.pos.x - helios.pos.x, drone.pos.z - helios.pos.z));
    }

    assert.equal(drone.data.intent.brake, true, 'the reached group parks through the canonical brake intent');
    assert.equal(drone.alive, true, 'the physical arrival preserves the drone hull');
    assert.equal(drone.hull, drone.hullMax, 'the station never damages the incoming drone');
    assert.equal(impacts.length, 0, 'the incoming flight creates no station contact receipt');
    assert.ok(minimumDistance > outerSolidRadius + drone.radius,
      `the physical path stays outside Helios solids (${minimumDistance.toFixed(1)} WU > ${(outerSolidRadius + drone.radius).toFixed(1)} WU)`);
  } finally {
    if (physicsSystem && typeof physicsSystem._disableSg02DynamicAuthority === 'function') {
      physicsSystem._disableSg02DynamicAuthority();
    }
    sim.dispose();
  }
});

test('Q01: published grid picks same asteroid, threat and detour as cold fallback without enumerating the asteroid lane', () => {
  const lead = entity(2, {
    type: 'drone',
    team: 0,
    pos: { x: 0, z: 0 },
    data: { kind: 'mining_drone', groupId: 'drone-q01', targetAstId: null },
  });
  const depleted = entity(10, {
    type: 'asteroid',
    radius: 18,
    collides: true,
    pos: { x: 10, z: 0 },
    data: { oreHP: 0, oreHPMax: 100, respawnAt: 999 },
  });
  const viableEast = entity(20, {
    type: 'asteroid',
    radius: 12,
    collides: true,
    pos: { x: 100, z: 0 },
    data: { oreHP: 100, oreHPMax: 100 },
  });
  const viableWest = entity(30, {
    type: 'asteroid',
    radius: 12,
    collides: true,
    pos: { x: -100, z: 0 },
    data: { oreHP: 100, oreHPMax: 100 },
  });
  const farRock = entity(40, {
    type: 'asteroid',
    radius: 12,
    collides: true,
    pos: { x: 10000, z: 0 },
    data: { oreHP: 100, oreHPMax: 100 },
  });
  const hostile = entity(60, {
    type: 'ship',
    team: 1,
    radius: 6,
    collides: true,
    pos: { x: 500, z: 0 },
    data: {},
  });
  // Roster ids ascend in list order, so cold (list order) and published
  // (stable-id order) share first-winner tie traversal.
  const { state, inst } = boot([lead, depleted, viableEast, viableWest, farRock, hostile]);
  state.tick = 7;
  delete inst._droneFieldOrigin; // boot stub shadows the real deploy-origin consumer
  const owner = group('drone-q01', [lead.id]);
  state.automation.drones.push(owner);
  const def = { deployRange: 400, mineRate: 0.8 };
  const origin = { x: 0, z: 0 };
  const resetLeadForSteer = () => {
    lead.pos = { x: 0, z: 0 };
    lead.vel = { x: 0, z: 0 };
    lead.rot = 0;
    lead.data.targetAstId = null;
    delete lead.data.intent;
    delete lead.data.grinding;
  };

  assert.equal(hasStepSpatialQuery(state), false, 'no grid is published before buildStepSpatialQuery');
  const coldDiagBefore = { ...inst._diag };
  assert.equal(inst._nearestAsteroid(origin, 400), viableEast,
    'cold: depleted rock excluded, first of two equally distant viable rocks wins');
  assert.equal(inst._diag.asteroidSpatialQueries, coldDiagBefore.asteroidSpatialQueries || 0,
    'cold fallback does not count as a spatial query');
  assert.equal(inst._diag.asteroidCandidates - (coldDiagBefore.asteroidCandidates || 0), 4,
    'cold fallback enumerates the whole asteroid lane including the far rock');
  assert.equal(inst._nearestAsteroid(origin, 100), null,
    'cold: rocks at exactly range are excluded by strict <');
  assert.deepEqual(inst._droneFieldOrigin(owner, def), { x: 100, z: 0 },
    'cold deploy origin is the winning viable rock');
  assert.equal(inst._isDroneThreatNear(owner), true, 'cold threat check sees the hostile at 500 WU');
  resetLeadForSteer();
  inst._steerDroneEntities(owner, def, 1 / 60, false);
  const coldIntent = { ...lead.data.intent };
  assert.equal(lead.data.targetAstId, viableEast.id, 'cold steer acquires the winning rock');
  assert.ok(coldIntent.aimAngle > 0.5,
    'cold detour offsets around the depleted rock blocking the standoff line');

  buildStepSpatialQuery(state);
  assert.equal(hasStepSpatialQuery(state), true, 'grid is published after the real roster is in place');
  const publishedDiagBefore = { ...inst._diag };
  assert.equal(inst._nearestAsteroid(origin, 400), viableEast,
    'published: same depleted exclusion and same first equally distant viable winner');
  assert.equal(inst._diag.asteroidSpatialQueries, publishedDiagBefore.asteroidSpatialQueries + 1,
    'published pass counts one spatial query');
  assert.equal(inst._diag.asteroidCandidates - publishedDiagBefore.asteroidCandidates, 3,
    'published MASS disc holds depleted+east+west only; the far rock outside the padded disc is not enumerated from the fallback lane');
  assert.equal(inst._asteroidFallback.length, 0, 'published pass never builds the asteroid fallback lane');
  assert.equal(inst._nearestAsteroid(origin, 100), null,
    'published: rocks at exactly range are excluded by strict <');
  assert.deepEqual(inst._droneFieldOrigin(owner, def), { x: 100, z: 0 },
    'published deploy origin is the winning viable rock');
  assert.equal(inst._isDroneThreatNear(owner), true, 'published threat check sees the hostile at 500 WU');
  resetLeadForSteer();
  inst._steerDroneEntities(owner, def, 1 / 60, false);
  assert.equal(lead.data.targetAstId, viableEast.id, 'published steer acquires the winning rock');
  assert.deepEqual({ ...lead.data.intent }, coldIntent,
    'published detour intent is identical to the cold fallback intent');

  hostile.pos.x = 700;
  viableWest.pos.x = -50;
  syncStepSpatialQuery(state, 1 / 60);
  assert.equal(inst._isDroneThreatNear(owner), false,
    'after same-step motion and sync the hostile at 700 WU no longer threatens');
  assert.equal(inst._nearestAsteroid(origin, 400), viableWest,
    'after same-step motion and sync the moved west rock is now nearest');
  assert.deepEqual(state.entityList.map((row) => row.id), [2, 10, 20, 30, 40, 60],
    'borrowed roster array is never mutated or reordered');
});
