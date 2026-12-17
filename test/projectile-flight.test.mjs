import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEntity } from '../src/core/entity.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { telekinesisImpulse } from '../src/data/telekinesis.js';
import { getAsteroidFieldRock, insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import {
  PROJECTILE_FLIGHT_SECONDS,
  PROJECTILE_LIVE_CAP,
  projectileFlightPlan,
  projectileTravelLimit,
  refreshFlightAfterBounce,
  reserveProjectileCapacity,
} from '../src/combat/projectileFlight.js';

function sweepHost(state, bus, helpers) {
  const host = Object.create(physics);
  host.init({ state, bus, helpers });
  return host;
}

test('a fired round outlives the engagement range and still ends', () => {
  const plan = projectileFlightPlan(240, 320);
  assert.ok(plan.seconds >= PROJECTILE_FLIGHT_SECONDS);
  assert.ok(plan.flightDistance >= 320 * PROJECTILE_FLIGHT_SECONDS);
  assert.equal(plan.ttl, plan.seconds);
  assert.equal(projectileTravelLimit({ maxDistance: 240, flightDistance: plan.flightDistance }), plan.flightDistance);
  assert.equal(projectileTravelLimit({ maxDistance: 240 }), 240);
  const slow = projectileFlightPlan(1400, 80);
  assert.ok(slow.flightDistance >= 1400, 'an authored range longer than the clock stays reachable');
});

test('the live cap retires the oldest rounds and keeps a bounded set', () => {
  const entityList = [];
  for (let i = 0; i < PROJECTILE_LIVE_CAP; i++) {
    entityList.push({ id: i, type: 'projectile', alive: true });
  }
  const state = { entityList };
  const retired = reserveProjectileCapacity(state, 1);
  assert.equal(retired, 1);
  assert.equal(entityList[0].alive, false);
  assert.equal(entityList[1].alive, true);
  assert.equal(reserveProjectileCapacity(state, 0), 0);
});

test('the indexed cap admits rounds past spent rows and still retires the oldest live one when full', () => {
  const projectiles = Array.from({ length: PROJECTILE_LIVE_CAP - 1 }, (_, id) =>
    ({ id, type: 'projectile', alive: id !== 0 }));
  const state = { entityIndex: { __spacefaceEntityIndexV1: true, projectiles } };

  assert.equal(reserveProjectileCapacity(state, 1), 0);
  projectiles.push({ id: PROJECTILE_LIVE_CAP - 1, type: 'projectile', alive: true });
  assert.equal(reserveProjectileCapacity(state, 1), 0);
  projectiles.push({ id: PROJECTILE_LIVE_CAP, type: 'projectile', alive: true });
  assert.equal(reserveProjectileCapacity(state, 1), 1);
  assert.equal(projectiles[1].alive, false);
  assert.equal(projectiles[2].alive, true);
});

test('the live-count memo agrees across repeated reserves and lane churn invalidates it', () => {
  const laneVersions = { projectiles: 7 };
  const projectiles = Array.from({ length: PROJECTILE_LIVE_CAP }, (_, id) =>
    ({ id, type: 'projectile', alive: true }));
  projectiles[0].alive = false;
  projectiles[1].alive = false;
  const state = { entityIndex: { __spacefaceEntityIndexV1: true, projectiles, laneVersions } };
  // CAP-2 live: two more fit exactly; a third overflows by one and retires the oldest live row.
  assert.equal(reserveProjectileCapacity(state, 2), 0);
  assert.equal(reserveProjectileCapacity(state, 2), 0, 'the memo path returns the same verdict');
  assert.equal(reserveProjectileCapacity(state, 3), 1);
  assert.equal(projectiles[2].alive, false);
  assert.equal(projectiles[3].alive, true);
  // The exact bound left by the scan serves the next reserve without a rescan.
  assert.equal(reserveProjectileCapacity(state, 3), 0);
  assert.equal(reserveProjectileCapacity(state, 4), 1);
  assert.equal(projectiles[3].alive, false);
  // A silent death only lowers the true count — the cached bound stays conservative.
  projectiles[4].alive = false;
  assert.equal(reserveProjectileCapacity(state, 4), 0);
  // A structural lane change (spawn push / corpse sweep analogue) forces a rescan.
  laneVersions.projectiles += 1;
  projectiles.push({ id: PROJECTILE_LIVE_CAP + 5, type: 'projectile', alive: true });
  assert.equal(reserveProjectileCapacity(state, 5), 1);
  assert.equal(projectiles[5].alive, false);
});

test('banking early keeps the unspent path past the ordinary return allowance', () => {
  const bolt = { pos: { x: 300, z: 400 }, vel: { x: -100, z: 0 }, ttl: 95,
    data: { spawnPos: { x: 0, z: 0 }, flightDistance: 10000 } };
  assert.ok(refreshFlightAfterBounce(bolt, { x: 0, z: 0 }));
  assert.equal(bolt.data.flightDistance, 9500);
  assert.equal(bolt.ttl, 95);
});

test('a bounce refreshes enough travel to come back, then stops refreshing', () => {
  const projectile = {
    pos: { x: 900, z: 0 },
    vel: { x: -320, z: 0 },
    ttl: 0.4,
    data: {
      spawnPos: { x: 0, z: 0 },
      maxDistance: 240,
      flightDistance: 240,
      bounceRefreshes: 0,
    },
  };
  assert.equal(refreshFlightAfterBounce(projectile, { x: 0, z: 0 }), true);
  assert.ok(projectile.ttl >= 0.4);
  assert.ok(projectile.data.flightDistance > 240);
  assert.deepEqual(projectile.data.spawnPos, { x: 900, z: 0 });
  projectile.data.bounceRefreshes = 3;
  const frozen = projectile.data.flightDistance;
  assert.equal(refreshFlightAfterBounce(projectile, { x: 0, z: 0 }), false);
  assert.equal(projectile.data.flightDistance, frozen);
});

test('engagement range no longer deletes a round that is still inside its flight budget', () => {
  const kept = makeEntity({
    id: 1,
    type: 'projectile',
    pos: { x: 300, z: 0 },
    vel: { x: 320, z: 0 },
    radius: 1,
    collides: true,
    data: { spawnPos: { x: 0, z: 0 }, maxDistance: 240, flightDistance: 4000 },
  });
  kept.prevPos.x = 280;
  kept.prevPos.z = 0;
  const spent = makeEntity({
    id: 2,
    type: 'projectile',
    pos: { x: 300, z: 4 },
    vel: { x: 320, z: 0 },
    radius: 1,
    collides: true,
    data: { spawnPos: { x: 0, z: 4 }, maxDistance: 240 },
  });
  spent.prevPos.x = 280;
  spent.prevPos.z = 4;
  const state = {
    tick: 1,
    simTime: 0,
    playerId: null,
    entityList: [kept, spent],
    entities: new Map([[1, kept], [2, spent]]),
  };
  const host = sweepHost(state, { emit() {} });
  host.sweepProjectiles(1 / 60, state);
  assert.equal(kept.alive, true, 'flight budget keeps the round past the engagement range');
  assert.equal(spent.alive, false, 'a round with only maxDistance still ends at that range');
});

test('a round hits a dormant field rock past the old engagement range', () => {
  const state = {
    tick: 1,
    simTime: 0,
    playerId: null,
    entityList: [],
    entities: new Map(),
    nextEntityId: 1,
    freeIds: [],
  };
  const spawnEntity = (spec) => {
    const entity = makeEntity(spec);
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const rock = insertAsteroidFieldRock(state, {
    pos: { x: 400, z: 0 },
    radius: 14,
    hull: 40,
    hullMax: 40,
  });
  const proj = spawnEntity({
    id: 50,
    type: 'projectile',
    pos: { x: 390, z: 0 },
    vel: { x: 400, z: 0 },
    radius: 1,
    collides: true,
    team: 0,
    ownerId: 90,
    data: { spawnPos: { x: 0, z: 0 }, maxDistance: 240, flightDistance: 8000, damage: 5 },
  });
  proj.prevPos.x = 360;
  proj.prevPos.z = 0;
  const hits = [];
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name === 'projectile:hit') hits.push(payload);
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].targetId, rock.id);
  assert.equal(proj.alive, false);
  assert.equal(getAsteroidFieldRock(state, rock.id), null, 'the rock leaves the dormant field when it is hit');
  const live = state.entities.get(rock.id);
  assert.equal(live && live.type, 'asteroid');
  assert.equal(live.alive !== false, true);
});

test('a sweep caps dormant-rock promotion and defers the overflow to later sweeps', () => {
  const state = {
    tick: 1,
    simTime: 0,
    playerId: null,
    entityList: [],
    entities: new Map(),
    nextEntityId: 1,
    freeIds: [],
  };
  const spawnEntity = (spec) => {
    const entity = makeEntity(spec);
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  // Rocks are 200 WU apart so each round's short segment admits exactly one — the promoted
  // set is the first-cap rows in deterministic union order, and nothing else can leak in.
  const rocks = [];
  for (let i = 0; i < 12; i++) {
    rocks.push(insertAsteroidFieldRock(state, {
      pos: { x: 400 + i * 200, z: 0 },
      radius: 14,
      hull: 40,
      hullMax: 40,
    }));
  }
  const projs = [];
  for (let i = 0; i < 12; i++) {
    const p = spawnEntity({
      id: 50 + i,
      type: 'projectile',
      pos: { x: 390 + i * 200, z: 0 },
      vel: { x: 400, z: 0 },
      radius: 1,
      collides: true,
      team: 0,
      ownerId: 90,
      data: { spawnPos: { x: 0, z: 0 }, maxDistance: 2400, flightDistance: 99999, damage: 5 },
    });
    p.prevPos.x = 360 + i * 200;
    p.prevPos.z = 0;
    projs.push(p);
  }
  const hits = [];
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name === 'projectile:hit') hits.push(payload);
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  const promoted = (i) => !getAsteroidFieldRock(state, rocks[i].id);
  // SWEEP_ADMIT_PROMOTE_CAP: at most 8 dormant bodies wake per sweep call.
  assert.equal(rocks.filter((_, i) => promoted(i)).length, 8, 'the sweep caps dormant promotion at 8');
  assert.equal(hits.length, 8, 'promoted rocks are hit in the same pass');
  for (let i = 0; i < 8; i++) {
    assert.equal(promoted(i), true, `rock ${i} is inside the first-cap promotion window`);
    assert.equal(projs[i].alive, false);
  }
  for (let i = 8; i < 12; i++) {
    assert.equal(promoted(i), false, `rock ${i} stays dormant past the cap`);
    assert.equal(projs[i].alive, true, 'its round keeps flying past the un-promoted rock');
  }
  // The survivors re-sweep next tick: the deferred four promote then.
  host.sweepProjectiles(1 / 60, state);
  assert.equal(rocks.filter((_, i) => promoted(i)).length, 12, 'deferred rocks promote on the next sweep');
});

test('a deflected then grabbed plain shot keeps its store row and view', () => {
  const sim = createSimulation({ seed: 4243, systems: [weapons, physics] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 2 });
    state.playerId = shooter.id;
    const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
    const shot = state.entityIndex.projectiles.at(-1);
    const store = projectileStoreFor(state);
    const slot = shot._slot;
    const integrate = () => sim.registry.get('physics')._integrateProjectiles(state, {
      world: { integrationParameters: { numSolverIterations: 4 } },
      fixedDt: 1 / 60, _frameOrigin: { x: 0, z: 0 },
    }, 1);
    // Deflection: an authored pose/velocity jump resyncs the bound row in place.
    shot.pos.set(500, 0, 0); shot.prevPos.set(500, 0, 0); shot.vel.set(-320, 0, 0); shot.rot = Math.PI;
    integrate();
    assert.equal(shot._slot, slot, 'deflection keeps the same store row');
    assert.equal(store.vx[slot], Math.fround(-320), 'deflection velocity reaches the row');
    assert.ok(shot.pos.x > 400 && shot.pos.x < 500, 'the shot flies on from the deflected pose');
    // Grab: a telekinesis throw impulse (the cast's own maths) lands on the same row.
    const impulse = telekinesisImpulse(1, [{ x0: 0, z0: 0, x1: 10, z1: 10 }], shot, { x: 1, z: 0 }, { x: 0, z: 0 });
    assert.ok(impulse.x > 0, 'TK maths gives the plain view a throw impulse');
    queuePhysicsImpulse(shot, impulse, { provenance: 'telekinesis', tick: state.tick, kind: 'telekinesis', actorId: shooter.id });
    const before = shot.vel.x;
    integrate();
    assert.ok(shot.vel.x > before, 'the grab impulse added to the bound shot');
    assert.equal(shot.vel.x, store.vx[slot]);
    assert.equal(shot._slot, slot);
    assert.equal(shot.ownerId, shooter.id, 'ownership survives deflection and grab');
    assert.equal(shot.data.kind, 'bullet');
  } finally { sim.dispose(); }
});

test('a field impulse lands on a bound shot in the ordered active span', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 2 });
    state.playerId = shooter.id;
    const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    sim.registry.get('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
    const shot = state.entityIndex.projectiles.at(-1);
    const store = projectileStoreFor(state);
    const slot = shot._slot;
    const before = shot.vel.x;
    const seen = [];
    store.visitOrdered(entity => seen.push(entity));
    assert.deepEqual(seen, [shot]);
    queuePhysicsImpulse(shot, { x: 40, z: 0 }, { provenance: 'field', tick: state.tick, kind: 'field' });
    sim.registry.get('physics')._integrateProjectiles(state, {
      world: { integrationParameters: { numSolverIterations: 4 } },
      fixedDt: 1 / 60, _frameOrigin: { x: 0, z: 0 },
    }, 1);
    assert.ok(shot.vel.x > before, 'the field impulse added to the bound shot row');
    assert.equal(store.vx[slot], Math.fround(shot.vel.x));
    assert.equal(shot.vel.x, store.vx[slot]);
  } finally { sim.dispose(); }
});
