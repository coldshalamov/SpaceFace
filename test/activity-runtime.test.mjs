import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { PIN_REASON, PRESENTATION_TIER, SIM_TIER } from '../src/world/activityClassification.js';
import { shouldOwnerThink } from '../src/core/activityScheduler.js';
import { buildStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../src/core/spatialQuery.js';
import {
  ensureActivityClassified,
  entityNeedsAiThink,
  entityNeedsPhysics,
  simGlassHalfExtentsFromState,
  skipUnstampedRescan,
  requestActivityPhysicsInterest,
  releaseActivityPhysicsInterest,
  resetActivityRuntimeForRestore,
} from '../src/world/activityRuntime.js';
import { getActivityFrame } from '../src/core/worldActivityManager.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';

function makeState(entities, extras = {}) {
  const list = entities.slice();
  const map = new Map();
  for (const entity of list) map.set(entity.id, entity);
  return {
    tick: extras.tick == null ? 10 : extras.tick,
    simTime: extras.simTime == null ? 10 : extras.simTime,
    playerId: extras.playerId == null ? 1 : extras.playerId,
    mode: 'flight',
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
    entities: map,
    entityList: list,
    player: extras.player || {},
    combat: extras.combat || {},
    ...extras,
  };
}

function ship(id, x, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    collides: true,
    radius: 8,
    pos: { x, z: 0 },
    vel: { x: extras.vx || 0, z: 0 },
    rot: 0,
    angVel: 0,
    team: extras.team == null ? 1 : extras.team,
    isPlayer: extras.isPlayer === true,
    data: extras.data || {},
    flags: extras.flags || {},
    ...extras.rest,
  };
}

function rock(id, x, extras = {}) {
  return {
    id,
    type: 'asteroid',
    alive: true,
    collides: true,
    radius: 10,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    data: {
      oreHP: extras.oreHP == null ? 40 : extras.oreHP,
      oreHPMax: extras.oreHPMax == null ? 80 : extras.oreHPMax,
      fieldId: 'field_a',
      activityObjectSlotId: String(id),
      ...(extras.data || {}),
    },
    flags: extras.flags || {},
  };
}

function physicalInterestFixture() {
  const player = ship(1, 0, { isPlayer: true });
  const owner = ship(2, 8000, { data: { jobId: 'ordinary-salvor' }, rest: { occupantGeneration: 12 } });
  const target = { ...ship(3, 8010), type: 'wreck', occupantGeneration: 13,
    physicsBody: { dynamic: true, mass: 16, radius: 8 }, data: { salvagePool: { scrap: 1 } } };
  const state = makeState([player, owner, target], { world: { currentSectorId: 'ceres' },
    entityIndex: { __spacefaceEntityIndexV1: true, version: 1, ready: true, physicsStaticVersion: 0 } });
  return { state, owner, target };
}

test('each activity pass samples the collision authority once, including an empty result', () => {
  const player = ship(1, 0, { isPlayer: true, vx: 12 });
  const incoming = ship(2, 200, { vx: -360 });
  const watchTarget = rock(3, 8000);
  let lookahead = null;
  let reads = 0;
  const state = makeState([player, incoming, watchTarget], {
    physics: {
      get imminentCollisionIds() {
        reads++;
        return lookahead;
      },
    },
  });

  const first = ensureActivityClassified(state);
  assert.equal(reads, 1, 'absent authority is reused throughout the pass');
  assert.ok(incoming.activity.pins.includes(PIN_REASON.IMMINENT_COLLISION));
  assert.equal(first.physicsDynamics.includes(incoming), true);
  assert.equal(watchTarget.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(first.physicsDynamics.includes(watchTarget), false);
  assert.equal(ensureActivityClassified(state), first);
  assert.equal(reads, 1, 'same-tick readers use the classified frame');

  lookahead = new Set([watchTarget.id]);
  state.tick++;
  state.simTime += 1 / 60;
  const next = ensureActivityClassified(state);
  assert.equal(reads, 2);
  assert.ok(watchTarget.activity.pins.includes(PIN_REASON.IMMINENT_COLLISION));
  assert.equal(watchTarget.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(next.physicsDynamics.includes(watchTarget), true);
  assert.ok(next.changedIds.includes(watchTarget.id));
});

test('physical-interest admits a dormant NPC work target through the normal dynamics lane and expires absolutely', () => {
  const { state, owner, target } = physicalInterestFixture();
  const originalData = structuredClone(target.data), originalFlags = structuredClone(target.flags);
  let runtime = ensureActivityClassified(state);
  assert.equal(target.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(runtime.physicsDynamics.includes(target), false);
  const lease = requestActivityPhysicsInterest(state, owner, target, { expiresAt: 13, sectorId: 'ceres' });
  assert.ok(lease);
  runtime = ensureActivityClassified(state); // same tick and unchanged membership
  assert.equal(target.activity.simTier, SIM_TIER.S0_EXACT);
  assert.deepEqual(target.activity.pins, [PIN_REASON.PHYSICAL_INTEREST]);
  assert.equal(entityNeedsPhysics(target), true);
  assert.equal(target._physicsPartition, 2);
  assert.equal(runtime.physicsDynamics.includes(target), true);
  assert.equal(ensureActivityClassified(state).physicsDynamics.includes(target), true);
  assert.deepEqual(target.data, originalData);assert.deepEqual(target.flags, originalFlags);
  assert.equal(target.data.jobId, undefined);assert.equal(target.flags.tethered, undefined);
  assert.equal(requestActivityPhysicsInterest(state, owner, target, { expiresAt: 100, sectorId: 'ceres' }), lease);
  state.simTime = 12.999;state.tick++;
  assert.equal(ensureActivityClassified(state).physicsDynamics.includes(target), true);
  state.simTime = 13; // expiry must also defeat the same-tick cached/quiet result
  runtime = ensureActivityClassified(state);
  assert.equal(target.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(target.activity.graceUntilT, -1, 'ordinary demotion grace cannot extend a finite authority');
  assert.equal(target._physicsPartition, 0);assert.equal(runtime.physicsDynamics.includes(target), false);
  assert.equal(releaseActivityPhysicsInterest(state, owner, lease), false);
});

test('physical-interest receipts isolate owners and withdrawal publishes in the same tick', () => {
  const { state, owner, target } = physicalInterestFixture();
  const other = ship(4, 8020);state.entities.set(other.id, other);state.entityList.push(other);
  ensureActivityClassified(state);
  const a = requestActivityPhysicsInterest(state, owner, target, { expiresAt: 13, sectorId: 'ceres' });
  const b = requestActivityPhysicsInterest(state, other, target, { expiresAt: 14, sectorId: 'ceres' });
  assert.notEqual(a, b);
  assert.equal(releaseActivityPhysicsInterest(state, other, a), false);
  assert.equal(releaseActivityPhysicsInterest(state, owner, {}), false);
  assert.equal(releaseActivityPhysicsInterest({}, owner, a), false);
  ensureActivityClassified(state);
  assert.equal(releaseActivityPhysicsInterest(state, owner, a), true);
  assert.equal(ensureActivityClassified(state).physicsDynamics.includes(target), true);
  assert.equal(releaseActivityPhysicsInterest(state, other, b), true);
  assert.equal(ensureActivityClassified(state).physicsDynamics.includes(target), false);
  assert.equal(target.activity.simTier, SIM_TIER.S3_DORMANT);
});

test('physical-interest expiry wakes an otherwise retained parked frame', () => {
  const { state, owner, target } = physicalInterestFixture();
  ensureActivityClassified(state);
  requestActivityPhysicsInterest(state, owner, target, { expiresAt: 13, sectorId: 'ceres' });
  const modes = new Set();
  for (let i = 0; i < 8; i++) {
    state.tick++;state.simTime += 1 / 60;
    const runtime = ensureActivityClassified(state);
    modes.add(runtime.classifyMode);
    assert.equal(runtime.physicsDynamics.includes(target), true);
  }
  assert.ok(modes.has('incremental'), [...modes].join(','));
  const membership = state.entityIndex.version;
  state.simTime = 13;
  const runtime = ensureActivityClassified(state);
  assert.equal(state.entityIndex.version, membership);
  assert.equal(target.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(runtime.physicsDynamics.includes(target), false);
});

test('physical-interest rejects stale lives and withdraws on owner, target or sector invalidation', () => {
  for (const invalidate of [
    ({ owner }) => { owner.alive = false; },
    ({ target }) => { target.alive = false; },
    ({ owner }) => { owner.occupantGeneration++; },
    ({ target }) => { target.occupantGeneration++; },
    ({ state, owner }) => {
      const replacement = { ...owner };state.entities.set(owner.id, replacement);
      state.entityList[state.entityList.indexOf(owner)] = replacement;state.entityIndex.version++;
    },
    ({ state, target }) => {
      const replacement = { ...target };state.entities.set(target.id, replacement);
      state.entityList[state.entityList.indexOf(target)] = replacement;state.entityIndex.version++;
    },
    ({ owner }) => { owner.id = 99; },
    ({ target }) => { target.id = 99; },
    ({ state }) => { state.world.currentSectorId = 'other'; },
    ({ target }) => { target.physicsBody = false; },
  ]) {
    const fixture = physicalInterestFixture(), { state, owner, target } = fixture;
    ensureActivityClassified(state);
    const lease = requestActivityPhysicsInterest(state, owner, target, { expiresAt: 13, sectorId: 'ceres' });
    assert.ok(lease);ensureActivityClassified(state);
    invalidate(fixture);
    const runtime = ensureActivityClassified(state);
    assert.equal(runtime.physicsDynamics.includes(target), false, invalidate.toString());
    assert.equal(runtime.pinFacts.physicalInterest.size, 0);
    assert.equal(releaseActivityPhysicsInterest(state, owner, lease), false);
  }
  const { state, owner, target } = physicalInterestFixture();
  assert.equal(requestActivityPhysicsInterest(state, { ...owner }, target, { expiresAt: 13, sectorId: 'ceres' }), null);
  assert.equal(requestActivityPhysicsInterest(state, owner, { ...target }, { expiresAt: 13, sectorId: 'ceres' }), null);
});

test('physical-interest has no serialized/restored authority and validates finite sector-bound demand', () => {
  const { state, owner, target } = physicalInterestFixture();
  for (const options of [{ expiresAt: NaN, sectorId: 'ceres' }, { expiresAt: Infinity, sectorId: 'ceres' },
    { expiresAt: 10, sectorId: 'ceres' }, { expiresAt: 13, sectorId: 'wrong' }, { expiresAt: 13 }]) {
    assert.equal(requestActivityPhysicsInterest(state, owner, target, options), null);
  }
  // Hand-built minimal owners may lack generation stamps; exact references still bind them.
  delete owner.occupantGeneration;delete target.occupantGeneration;
  const lease = requestActivityPhysicsInterest(state, owner, target, { expiresAt: 13, sectorId: 'ceres' });
  assert.ok(lease);ensureActivityClassified(state);
  assert.equal(JSON.stringify(state).includes('PHYSICAL_INTEREST'), false);
  assert.equal(resetActivityRuntimeForRestore(state), true);
  assert.equal(ensureActivityClassified(state).physicsDynamics.includes(target), false);
  assert.equal(releaseActivityPhysicsInterest(state, owner, lease), false);
});

test('far rocks and haulers leave the Rapier set without being deleted', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const nearRock = rock(2, 20);
  const farRock = rock(3, 4000);
  const farHauler = ship(4, 3500, { data: { itinerary: { routeId: 'lane_a' } }, team: 2 });
  const state = makeState([player, nearRock, farRock, farHauler]);
  const runtime = ensureActivityClassified(state);
  assert.equal(player.alive, true);
  assert.equal(farRock.alive, true);
  assert.equal(farHauler.alive, true);
  assert.equal(state.entityList.length, 4);
  assert.equal(player.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(farHauler.activity.simTier, SIM_TIER.S2_ABSTRACT);
  assert.equal(farRock.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(entityNeedsPhysics(farRock), false);
  assert.equal(entityNeedsPhysics(farHauler), false);
  assert.equal(entityNeedsPhysics(player), true);
  assert.equal(entityNeedsAiThink(farHauler), false);
  assert.ok(runtime.physicsDynamics.includes(player));
  assert.equal(runtime.physicsStatics.includes(farRock), false);
  assert.equal(runtime.counts.physics < 4, true);
  assert.equal(Object.keys(player).includes('activity'), false, 'activity stamp is runtime-only');
});

test('later ticks do not reclassify the full live list', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const nearRock = rock(2, 20);
  const farRocks = [];
  for (let i = 0; i < 40; i++) farRocks.push(rock(100 + i, 4000 + i * 10));
  const state = makeState([player, nearRock, ...farRocks], {
    runtime: { profileId: 'production' },
  });
  const first = ensureActivityClassified(state);
  assert.equal(first.classifyMode, 'full');
  assert.equal(first.classifyVisits, state.entityList.length);
  assert.equal(farRocks[0].activity.simTier, SIM_TIER.S3_DORMANT);
  state.tick = (state.tick | 0) + 1;
  state.simTime = (state.simTime || 0) + 1 / 60;
  const second = ensureActivityClassified(state);
  assert.equal(second.classifyMode, 'incremental');
  assert.ok(second.classifyVisits < state.entityList.length / 2,
    `expected a neighborhood classify, got ${second.classifyVisits} of ${state.entityList.length}`);
  assert.equal(farRocks[0].activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(entityNeedsPhysics(farRocks[0]), false);
});

test('stable entity-index membership skips the fat unstamped rescan', () => {
  assert.equal(skipUnstampedRescan(7, 7), true);
  assert.equal(skipUnstampedRescan(8, 7), false);
  assert.equal(skipUnstampedRescan(null, 7), false);
  assert.equal(skipUnstampedRescan(undefined, undefined), false);
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const nearRock = rock(2, 20);
  const farRocks = [];
  for (let i = 0; i < 40; i++) farRocks.push(rock(100 + i, 4000 + i * 10));
  const list = [player, nearRock, ...farRocks];
  const state = makeState(list, {
    runtime: { profileId: 'production' },
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 3,
      ready: true,
      shipLike: [player],
      asteroids: [nearRock, ...farRocks],
    },
  });
  const first = ensureActivityClassified(state);
  assert.equal(first.classifyMode, 'full');
  assert.equal(first.classifiedMembership, 3);
  state.tick = (state.tick | 0) + 1;
  state.simTime = (state.simTime || 0) + 1 / 60;
  const second = ensureActivityClassified(state);
  assert.equal(second.classifyMode, 'incremental');
  assert.equal(second.classifiedMembership, 3);
  assert.ok(second.classifyVisits < list.length / 2,
    `expected neighborhood classify after membership-stable skip, got ${second.classifyVisits}`);
  assert.equal(skipUnstampedRescan(second.classifiedMembership, first.classifiedMembership), true);
});

test('same-tick projectile spawns are admitted without reclassifying the world', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const farRocks = [];
  for (let i = 0; i < 24; i++) farRocks.push(rock(100 + i, 4000 + i * 10));
  const list = [player, ...farRocks];
  const state = makeState(list, {
    runtime: { profileId: 'production' },
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 4,
      ready: true,
      shipLike: [player],
      asteroids: farRocks,
      projectiles: [],
    },
  });
  const first = ensureActivityClassified(state);
  const visits = first.classifyVisits;
  const shot = {
    id: 9001,
    type: 'projectile',
    alive: true,
    collides: true,
    radius: 1,
    pos: { x: 2, z: 0 },
    vel: { x: 40, z: 0 },
    data: {},
    flags: {},
  };
  state.entityList.push(shot);
  state.entities.set(shot.id, shot);
  state.entityIndex.projectiles.push(shot);
  state.entityIndex.version = 5;
  const afterShot = ensureActivityClassified(state);
  assert.equal(afterShot.classifyMode, 'incremental');
  assert.equal(afterShot.classifyVisits, visits + 1, 'only the shot is evaluated mid-tick');
  assert.equal(entityNeedsPhysics(shot), true);
  assert.equal(afterShot.physicsDynamics.includes(shot), true);
  assert.ok(afterShot.exactIds.includes(shot.id), 'shot bucketed exact the same tick');
});

test('same-tick retirement and recycling cannot masquerade as a projectile append', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const shot = (id, occupantGeneration) => ({
    id, occupantGeneration, type: 'projectile', alive: true, collides: true, radius: 1,
    pos: { x: 2, z: 0 }, vel: { x: 40, z: 0 }, data: {}, flags: {},
  });
  const original = shot(7, 1);
  const state = makeState([player, original], {
    runtime: { profileId: 'production' },
    entityIndex: { __spacefaceEntityIndexV1: true, version: 4, ready: true,
      shipLike: [player], asteroids: [], projectiles: [original] },
  });
  const first = ensureActivityClassified(state);
  assert.ok(first.physicsDynamics.includes(original));

  const recycled = shot(original.id, 2);
  const fresh = shot(8, 1);
  original.alive = false;
  state.entityList.splice(1, 1, recycled, fresh);
  state.entities.set(recycled.id, recycled);
  state.entities.set(fresh.id, fresh);
  state.entityIndex.projectiles.splice(0, 1, recycled, fresh);
  state.entityIndex.version += 3;

  const current = ensureActivityClassified(state);
  assert.ok(current.physicsDynamics.includes(recycled), 'the replacement life enters physics this tick');
  assert.ok(current.physicsDynamics.includes(fresh), 'the fresh projectile enters physics this tick');
  assert.ok(!current.physicsDynamics.includes(original), 'the old life leaves physics this tick');
});

test('off-glass pursuer stays exact and in physics', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const pirate = ship(2, 2500, {
    team: 1,
    data: { combat: { targetId: 1 }, ai: { combatant: true, passive: false } },
  });
  const state = makeState([player, pirate]);
  const runtime = ensureActivityClassified(state);
  assert.equal(pirate.activity.simTier, SIM_TIER.S0_EXACT);
  assert.notEqual(pirate.activity.presentationTier, 'R0_GLASS');
  assert.ok(runtime.physicsDynamics.includes(pirate));
  assert.equal(entityNeedsAiThink(pirate), true);
});

test('tethered payload stays exact after leaving the glass', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const chunk = rock(9, 3000, { flags: { tethered: true } });
  const state = makeState([player, chunk], {
    combat: { attachments: { byId: { t1: { ownerId: 1, targetId: 9, state: 'active' } } } },
  });
  ensureActivityClassified(state);
  assert.equal(chunk.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsPhysics(chunk), true);
});

test('broken tether receipt does not pin a far payload', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const snapped = rock(9, 3000);
  const live = rock(10, 3000);
  const state = makeState([player, snapped, live], {
    combat: {
      attachments: {
        byId: {
          // Dead receipt-ledger records hold no joint and are not serialized on save —
          // they must not act as residency pins (47a sim-v3 reload divergence, D145).
          t_dead: { ownerId: 1, targetId: 9, state: 'broken' },
          t_live: { ownerId: 1, targetId: 10, state: 'active' },
        },
      },
    },
  });
  const runtime = ensureActivityClassified(state);
  assert.notEqual(snapped.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsPhysics(snapped), false);
  assert.equal(runtime.physicsDynamics.includes(snapped), false);
  assert.equal(live.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsPhysics(live), true);
});

test('duplicate tether endpoints preserve pins and apply missing or replacement pins next tick', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0, vx: 40 });
  const first = rock(9, 3000);
  const second = rock(10, 3000);
  const replacement = rock(11, 3000);
  const links = {
    first: { ownerId: 1, targetId: 9, state: 'active' },
    second: { ownerId: 1, targetId: 10, state: 'active' },
  };
  const state = makeState([player, first, second, replacement], {
    combat: { attachments: { byId: links } },
  });
  const step = () => {
    state.tick++;
    state.simTime += 1 / 60;
    return ensureActivityClassified(state);
  };
  const pinned = (entity) => entity.activity.pins.includes('TETHER_OR_ATTACHMENT_COMPONENT');
  const runtime = ensureActivityClassified(state);
  assert.equal(pinned(first), true);
  assert.equal(pinned(second), true);
  assert.equal(pinned(replacement), false);

  const revision = runtime.pinFacts._revision;
  step();
  assert.equal(runtime.pinFacts._revision, revision,
    'repeated owner endpoints must compare equal without rebuilding pin facts');

  // Four endpoint entries now name only two distinct ids. All entries belong to the old
  // set, but id 10 disappeared: checking only list membership would retain its stale pin.
  links.second.targetId = 9;
  step();
  assert.equal(pinned(first), true);
  assert.equal(pinned(second), false, 'removed endpoint loses its pin immediately');
  assert.equal(pinned(replacement), false);

  // The attachment bag is unchanged and the distinct count stays two; fresh content must
  // still wake classification, rather than relying on length or object-identity changes.
  links.first.targetId = 11;
  links.second.targetId = 11;
  step();
  assert.equal(pinned(first), false);
  assert.equal(pinned(second), false);
  assert.equal(pinned(replacement), true, 'new endpoint receives its pin immediately');
  assert.equal(replacement.activity.simTier, SIM_TIER.S0_EXACT);
});

test('job-pinned far actor stays exact', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const courier = ship(8, 5000, { data: { jobId: 'job_courier_1' } });
  ensureActivityClassified(makeState([player, courier]));
  assert.equal(courier.activity.simTier, SIM_TIER.S0_EXACT);
});

test('a hull inside a live field keeps its physics body for the field duration', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const caught = ship(30, 2500, { team: 1 });
  const spare = ship(31, 2501, { team: 1 });
  const fieldsRuntime = { affectedIds: new Set([30]) };
  const state = makeState([player, caught, spare], { fieldsRuntime });
  const runtime = ensureActivityClassified(state);
  assert.equal(caught.activity.simTier, SIM_TIER.S0_EXACT);
  assert.ok(caught.activity.pins.includes('FIELD_DRIVEN'));
  assert.ok(runtime.physicsDynamics.includes(caught));
  assert.equal(entityNeedsPhysics(caught), true);
  // The untouched neighbour stays aggregate — the pin is per-body, not per-field.
  assert.equal(spare.activity.simTier, SIM_TIER.S4_AGGREGATE);
  assert.equal(entityNeedsPhysics(spare), false);
  // When the field lets go (fields clears the set before sampling each tick), the hull
  // dematerializes once the demotion grace window expires instead of holding a body forever.
  fieldsRuntime.affectedIds.clear();
  state.tick = 400;
  state.simTime = 40;
  ensureActivityClassified(state);
  state.tick = 600;
  state.simTime = 50;
  ensureActivityClassified(state);
  assert.notEqual(caught.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsPhysics(caught), false);
});

test('an authored hunter keeps distance tiers instead of aggregating at spawn', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const hunter = ship(40, 2500, { team: 1, data: { ai: { huntPlayer: true } } });
  const ambient = ship(41, 2500, { team: 1 });
  ensureActivityClassified(makeState([player, hunter, ambient]));
  assert.notEqual(hunter.activity.simTier, SIM_TIER.S4_AGGREGATE);
  assert.equal(ambient.activity.simTier, SIM_TIER.S4_AGGREGATE);
});

test('mined rock keeps remaining ore after leaving and returning', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const ast = rock(12, 30, { oreHP: 17, oreHPMax: 80 });
  const state = makeState([player, ast], { tick: 1, simTime: 1 });
  ensureActivityClassified(state);
  assert.ok(entityNeedsPhysics(ast));
  ast.pos.x = 5000;
  state.tick = 2;
  state.simTime = 1.2;
  ensureActivityClassified(state);
  ast.pos.x = 5000;
  state.tick = 400;
  state.simTime = 8;
  ensureActivityClassified(state);
  assert.equal(ast.data.oreHP, 17);
  assert.equal(ast.alive, true);
  assert.equal(entityNeedsPhysics(ast), false);
  ast.pos.x = 20;
  ast.vel.x = 12;
  ast.activity.lastExactT = 4;
  ast.activity.simTier = SIM_TIER.S3_DORMANT;
  ast.activity.graceUntilT = -1;
  state.tick = 401;
  state.simTime = 10;
  ensureActivityClassified(state);
  assert.equal(ast.data.oreHP, 17);
  assert.ok(entityNeedsPhysics(ast));
  assert.ok(ast.pos.x > 20, 'catch-up must drift the returning body from lastExactT');
});

test('destroyed records are not the same as dematerialized far actors', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const pirate = ship(6, 4000, { data: { worldRecordId: 'wr_dead' } });
  pirate.alive = false;
  const state = makeState([player, pirate]);
  const runtime = ensureActivityClassified(state);
  assert.equal(runtime.physicsDynamics.includes(pirate), false);
  assert.equal(state.entityList.includes(pirate), true);
});

test('stamped dormant owners never think; unstamped hostiles still do', () => {
  const dormant = ship(20, 4000, { data: { itinerary: { routeId: 'x' } } });
  dormant.activity = { simTier: SIM_TIER.S3_DORMANT, pinnedExact: false };
  const opts = { playerId: 1, playerTeam: 0, origin: { x: 0, z: 0 }, authorityRadius: 120 };
  for (let tick = 0; tick < 16; tick++) {
    assert.equal(shouldOwnerThink(tick, dormant, opts), false);
  }
  const unstampedHostile = {
    id: 21,
    team: 3,
    ai: { combatant: true, passive: false },
    pos: { x: 8000, z: 0 },
  };
  assert.equal(shouldOwnerThink(0, unstampedHostile, { ...opts, playerTeam: 1 }), true);
});

test('consecutive ticks demote a far hauler after grace instead of restarting it', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const hauler = ship(4, 20, { data: { itinerary: { routeId: 'lane_a' } }, team: 2 });
  const state = makeState([player, hauler], { tick: 0, simTime: 0 });
  ensureActivityClassified(state);
  assert.equal(entityNeedsPhysics(hauler), true);
  hauler.pos.x = 4000;
  let stillExact = 0;
  for (let i = 1; i <= 150; i++) {
    state.tick = i;
    state.simTime = i / 60;
    ensureActivityClassified(state);
    if (entityNeedsPhysics(hauler)) stillExact++;
  }
  assert.ok(stillExact > 0 && stillExact < 150, 'grace holds briefly then releases');
  assert.equal(hauler.activity.simTier, SIM_TIER.S2_ABSTRACT);
  assert.equal(entityNeedsPhysics(hauler), false);
  assert.equal(entityNeedsAiThink(hauler), false);
});

test('mining lock and authored activity slots stay exact off the table', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const locked = rock(12, 4000);
  const clast = rock(13, 4500, { data: { activityObjectSlotId: 'ceres_seam_ore_clast', fieldId: 'f_ceres_1' } });
  // mining.js writes the lock on the player record, not the entity's data (D173).
  const state = makeState([player, locked, clast], { player: { miningTargetId: 12 } });
  ensureActivityClassified(state);
  assert.equal(locked.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(clast.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsPhysics(locked), true);
  assert.equal(entityNeedsPhysics(clast), true);
});

test('SG-06 pursuit activity pins a far hostile', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const pirate = ship(2, 2500, {
    team: 1,
    data: { ai: { activity: { targetId: 1 }, combatant: true, passive: false } },
  });
  const state = makeState([player, pirate]);
  ensureActivityClassified(state);
  assert.equal(pirate.activity.simTier, SIM_TIER.S0_EXACT);
  assert.equal(entityNeedsAiThink(pirate), true);
});

test('demoting a durable hauler writes the world ledger without deleting it', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const hauler = ship(4, 20, {
    team: 2,
    data: { itinerary: { routeId: 'lane_a' }, homeSectorId: 'sec_helios' },
    rest: { homeSectorId: 'sec_helios' },
  });
  const state = makeState([player, hauler], {
    tick: 0,
    simTime: 0,
    world: { currentSectorId: 'sec_helios' },
    meta: { seed: 47 },
  });
  ensureActivityClassified(state);
  hauler.pos.x = 4000;
  for (let i = 1; i <= 150; i++) {
    state.tick = i;
    state.simTime = i / 60;
    ensureActivityClassified(state);
  }
  assert.equal(hauler.alive, true);
  assert.equal(state.entityList.includes(hauler), true);
  const rec = state.world.records && state.world.records.byId[hauler.data.worldRecordId];
  assert.ok(rec, 'dematerialize must capture a durable record');
  assert.equal(rec.alive, true);
  assert.equal(rec.pos.x, 4000);
  assert.ok(rec.lastExactT > 0);
});

test('activity physics membership is the Rapier active set, not the whole sector', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const nearRock = rock(2, 20);
  const farRock = rock(3, 4000);
  const farHauler = ship(4, 3500, { data: { itinerary: { routeId: 'lane_a' } }, team: 2 });
  const state = makeState([player, nearRock, farRock, farHauler]);
  const layers = ensureActivityClassified(state);
  assert.ok(layers);
  assert.equal(layers.physicsStatics.includes(farRock), false);
  assert.equal(layers.physicsDynamics.includes(farHauler), false);
  assert.ok(layers.physicsDynamics.includes(player));
  assert.equal(state.entityList.includes(farRock), true);
  buildStepSpatialQuery(state);
  const found = queryStepCandidates(state, { x: 0, z: 0 }, 80, [], STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT);
  assert.equal(found.includes(farRock), false);
  assert.ok(found.includes(player) && found.includes(nearRock));
});

test('production physics, AI, and traffic call the activity runtime', async () => {
  const physics = await readFile(new URL('../src/core/physics.js', import.meta.url), 'utf8');
  const tactical = await readFile(new URL('../src/systems/tacticalAI.js', import.meta.url), 'utf8');
  const ports = await readFile(new URL('../src/systems/aiPorts.js', import.meta.url), 'utf8');
  const traffic = await readFile(new URL('../src/systems/traffic.js', import.meta.url), 'utf8');
  const bark = await readFile(new URL('../src/systems/barkDirector.js', import.meta.url), 'utf8');
  const stack = await readFile(new URL('../src/ai/core/brain.js', import.meta.url), 'utf8');
  const save = await readFile(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8');
  assert.match(physics, /ensureActivityClassified/);
  assert.match(physics, /syncStepSpatialQuery/);
  assert.match(physics, /activity\.physicsStatics/);
  assert.match(physics, /activity\.physicsDynamics/);
  assert.match(tactical, /ensureActivityClassified/);
  assert.match(tactical, /entityNeedsAiThink/);
  assert.match(ports, /entityNeedsAiThink/);
  assert.match(traffic, /entityNeedsAiThink/);
  assert.match(bark, /ensureActivityClassified/);
  assert.match(stack, /owner\.activity = member\.activity/);
  assert.match(save, /['"]activity['"]/);
  const sg02 = await readFile(new URL('../src/core/sg02DynamicBodyOwner.js', import.meta.url), 'utf8');
  assert.match(sg02, /if \(live\) return false;/);
  assert.match(sg02, /return;/);
  const mining = await readFile(new URL('../src/systems/mining.js', import.meta.url), 'utf8');
  assert.match(mining, /miningTargetId/);
});

test('S1 near actors think on a reduced cadence, not every tick', () => {
  const near = ship(30, 400, { data: { itinerary: { routeId: 'lane_b' } }, team: 2 });
  near.activity = { simTier: SIM_TIER.S1_NEAR, pinnedExact: false };
  const hits = [];
  for (let tick = 0; tick < 8; tick++) {
    hits.push(entityNeedsAiThink(near, { tick, playerId: 1, simTime: tick / 60 }));
  }
  assert.equal(hits.some(Boolean), true);
  assert.equal(hits.every(Boolean), false);
});

test('generic unobserved far ships become aggregate population, not 60 Hz bodies', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const extra = ship(40, 5000, { team: 2, data: {} });
  const state = makeState([player, extra]);
  const runtime = ensureActivityClassified(state);
  assert.equal(extra.alive, true);
  assert.equal(extra.activity.simTier, SIM_TIER.S4_AGGREGATE);
  assert.equal(entityNeedsPhysics(extra), false);
  assert.equal(entityNeedsAiThink(extra, state), false);
  assert.ok(runtime.counts.s4 >= 1);
});

test('activity manager publishes glass and exact sets from the live classifier', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const far = ship(4, 4000, { data: { itinerary: { routeId: 'lane_a' } }, team: 2 });
  const frame = getActivityFrame(makeState([player, far]));
  assert.ok(frame.exactIds.includes(1));
  assert.equal(frame.exactIds.includes(4), false);
  assert.ok(frame.renderGlassIds.includes(1));
  assert.equal(player.alive, true);
  assert.equal(far.alive, true);
});

test('a recycled entity id is stamped when its holder is replaced between passes', () => {
  // Entity ids recycle through state.freeIds: a dead actor's id can land on a fresh spawn before
  // the classifier's end-of-pass cleanup runs, so the new object sits in seenEntityIds with no
  // stamp. If "unstamped" meant only "id unseen" the replacement would be skipped forever —
  // survival wasps drifted inert outside every owner view (D38). The rescan must treat a live
  // entity with no activity stamp as unstamped regardless of its id's history.
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const nearRock = rock(2, 20);
  const farRocks = [];
  for (let i = 0; i < 40; i++) farRocks.push(rock(100 + i, 4000 + i * 10));
  // The previous holder of id 50: a far dormant rock, stamped then culled off-screen.
  const staleHolder = rock(50, 6000);
  const state = makeState([player, nearRock, staleHolder, ...farRocks], {
    runtime: { profileId: 'production' },
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 3,
      ready: true,
      shipLike: [player],
      asteroids: [nearRock, staleHolder, ...farRocks],
      projectiles: [],
    },
  });
  const first = ensureActivityClassified(state);
  assert.equal(first.classifyMode, 'full');
  assert.equal(staleHolder.activity.simTier, SIM_TIER.S3_DORMANT);
  // Despawn the holder and respawn a hostile reusing its id before the next classify pass —
  // the cleanup never sees a dead entity at id 50, so the stale "seen" record survives.
  staleHolder.alive = false;
  state.entities.delete(50);
  state.entityList.splice(state.entityList.indexOf(staleHolder), 1);
  const recycled = ship(50, 120, {
    team: 1,
    data: {
      ai: {
        combatant: true, passive: false,
        activity: { kind: 'attack_run', targetId: 1 },
      },
    },
  });
  state.entityList.push(recycled);
  state.entities.set(50, recycled);
  state.entityIndex.shipLike.push(recycled);
  state.entityIndex.version = 4;
  state.tick = (state.tick | 0) + 1;
  state.simTime = (state.simTime || 0) + 1 / 60;
  const second = ensureActivityClassified(state);
  assert.equal(second.classifyMode, 'incremental');
  assert.ok(recycled.activity, 'recycled-id spawn must receive an activity stamp');
  assert.equal(recycled.activity.simTier, SIM_TIER.S0_EXACT);
  assert.ok(second.exactIds.includes(50));
  assert.ok(second.activeAiEntities.includes(recycled),
    'a stamped hostile must be visible to the tactical owner view');
});

test('incremental classify revisits fast non-physics movers the hash cannot see', () => {
  // Travel-lane traffic repositions itself every tick at 420 WU/s and opted out of physics
  // bodies, so the production broad-phase hash never contains it. The incremental classifier
  // must still revisit it once it closes, or its spawn-time R3 stamp survives the whole pass
  // through the player's glass and the hull never earns a mesh.
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const laneHauler = {
    id: 7,
    type: 'freighter',
    alive: true,
    collides: false,
    physicsBody: false,
    radius: 12,
    pos: { x: 3000, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: {},
    flags: {},
  };
  const state = makeState([player, laneHauler], { runtime: { profileId: 'production' } });
  // Physics-only broad-phase membership: the opted-out hauler stays absent from the
  // physics lanes even though the step grid itself is published.
  buildStepSpatialQuery(state);
  const first = ensureActivityClassified(state);
  assert.equal(first.classifyMode, 'full');
  assert.equal(laneHauler.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(laneHauler.activity.presentationTier, PRESENTATION_TIER.R3_UNLOADED);
  // The hauler closes to the glass between ticks; the next classify must pick it up.
  state.tick = (state.tick | 0) + 1;
  state.simTime = (state.simTime || 0) + 1 / 60;
  laneHauler.pos.x = 40;
  const second = ensureActivityClassified(state);
  assert.equal(second.classifyMode, 'incremental');
  assert.equal(laneHauler.activity.presentationTier, PRESENTATION_TIER.R0_GLASS);
  assert.ok(second.glassIds.includes(7), 'revisited hauler joins the glass set');
});

test('incremental classify rediscovers a station and a rock the player flies back to', () => {
  // The production loop feeds the spatial hash from the PREVIOUS pass's physics
  // set. An entity that drops to S3/R3 leaves the hash, so the hash radius query
  // can never find it again — the classifier's list walk is the only authority
  // that can rediscover it when the player returns. Player flies away from a
  // station at the origin, dwells on a rock at x=3000, then comes back.
  const player = {
    id: 1, type: 'ship', alive: true, collides: true, radius: 8, isPlayer: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {}, flags: {},
  };
  const station = {
    id: 2, type: 'station', alive: true, collides: true, radius: 260,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {}, flags: {},
  };
  const farRock = {
    id: 3, type: 'asteroid', alive: true, collides: true, radius: 30,
    pos: { x: 3000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {}, flags: {},
  };
  const state = makeState([player, station, farRock], {
    tick: 1,
    simTime: 1 / 60,
    runtime: { profileId: 'production' },
    entityIndex: { __spacefaceEntityIndexV1: true, version: 1, ready: true, physicsStaticVersion: 0 },
  });
  const step = (x) => {
    player.pos.x = x;
    state.tick += 180;
    state.simTime += 3;
    const runtime = ensureActivityClassified(state);
    buildStepSpatialQuery(state);
    return runtime;
  };
  let runtime = null;
  // The runtime arrays are reused scratch — membership must be sampled inside
  // the step, not from the returned object after later passes overwrite it.
  let rockInPhysicsAt3000 = false;
  let rockGlassAt3000 = false;
  for (const x of [0, 500, 1500, 3000, 3000, 1500, 500, 100, 0]) {
    runtime = step(x);
    if (x === 3000) {
      rockInPhysicsAt3000 = runtime.physicsDynamics.includes(farRock);
      rockGlassAt3000 = runtime.glassIds.has(3);
    }
  }
  assert.equal(runtime.classifyMode, 'incremental');
  assert.ok(rockInPhysicsAt3000,
    'the rock under the player at x=3000 must be in physics');
  assert.ok(rockGlassAt3000, 'the rock under the player must be on the glass');
  assert.ok(
    station.activity.simTier === SIM_TIER.S0_EXACT || station.activity.simTier === SIM_TIER.S1_NEAR,
    `station must be exact on return, got ${station.activity.simTier}`,
  );
  assert.ok(runtime.physicsStatics.includes(station),
    'the station the player returned to must be a physics static');
  assert.ok(runtime.glassIds.has(2), 'the station the player returned to must be on the glass');
});

test('station glass membership uses its dock envelope', () => {
  // The drawn station extends to data.dockRadius (60-90) while its collision
  // radius is 26-42. A hull whose centre sits just off the glass but whose dock
  // envelope reaches it is on screen — it must classify R0_GLASS or the
  // renderer evicts a visible body.
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const glass = simGlassHalfExtentsFromState(makeState([player]));
  const station = {
    id: 2, type: 'station', alive: true, collides: true, radius: 34,
    pos: { x: glass.halfX + 60, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { dockRadius: 90 }, flags: {},
  };
  const runtime = ensureActivityClassified(makeState([player, station]));
  assert.equal(station.activity.presentationTier, PRESENTATION_TIER.R0_GLASS);
  assert.ok(runtime.glassIds.has(2));
});

test('quiet sweep wakes stationary craft on their own deadlines and never reads untimed ttl', (t) => {
  const sim = createSimulation({ seed: 23, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const core = sim.registry.get('core');
  const player = sim.spawn({ type: 'ship', pos: { x: -100, z: 0 } });
  state.playerId = player.id;
  const resting = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, data: {} });
  const sleeper = sim.spawn({ type: 'ship', pos: { x: 10, z: 0 }, data: {} });
  sleeper.physicsSleeping = true;
  sleeper.data.despawnAt = state.simTime;
  const untimed = sim.spawn({ type: 'ship', pos: { x: 20, z: 0 } });
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: 30, z: 0 }, ttl: SIM_DT,
    physicsBody: { dynamic: true, mass: 10, radius: 8 },
  });
  assert.ok(state.entityIndex.movables.includes(wreck), 'the timed wreck rides the mover lane');
  let ttlReads = 0;
  const ttlLife = Object.getOwnPropertyDescriptor(untimed, 'ttl');
  let ttlStored = ttlLife.value;
  Object.defineProperty(untimed, 'ttl', {
    enumerable: ttlLife.enumerable,
    configurable: ttlLife.configurable,
    get() { ttlReads++; return ttlStored; },
    set(v) { ttlStored = v; },
  });
  const events = [];
  sim.bus.on('entity:destroyed', ({ id }) => events.push(id));
  ttlReads = 0;
  core.lifetimeSweep(SIM_DT, state);
  assert.equal(ttlReads, 0, 'quiet sweep leaves an untimed ship ttl getter untouched');
  assert.equal(state.entities.has(sleeper.id), false, 'sleeping ship wakes on its due despawnAt');
  assert.equal(state.entities.has(wreck.id), false, 'finite-ttl wreck expires on the quiet path');
  assert.equal(state.entities.has(resting.id), true, 'a future deadline does not fire early');
  resting.data.despawnAt = state.simTime + 2 * SIM_DT;
  ttlReads = 0;
  sim.step(SIM_DT);
  assert.equal(state.entities.has(resting.id), true, 'resting craft is alive before its deadline');
  sim.step(SIM_DT);
  assert.equal(state.entities.has(resting.id), false, 'resting craft is removed on its deadline tick');
  assert.deepEqual(
    events.filter((id) => [sleeper.id, wreck.id, resting.id].includes(id)).length,
    3,
    'every due craft retires exactly once',
  );
  assert.equal(untimed.alive, true);
  assert.equal(state.entities.get(player.id), player);
  // Body removal frees the id; the next occupant starts clean, with no inherited deadline.
  const fresh = sim.spawn({ type: 'ship', pos: { x: 40, z: 0 } });
  if (fresh.id === resting.id) {
    assert.notEqual(fresh.occupantGeneration, resting.occupantGeneration, 'a recycled id is a new life');
  }
  sim.step(SIM_DT);
  sim.step(SIM_DT);
  assert.equal(fresh.alive, true, 'the new occupant is not killed by its predecessor deadline');
});

test('cancelled deadlines never fire, and a deadline set on the last quiet tick does', (t) => {
  const sim = createSimulation({ seed: 29, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const core = sim.registry.get('core');
  const shipMover = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, data: {} });
  shipMover.data.despawnAt = state.simTime;
  delete shipMover.data.despawnAt;
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: 10, z: 0 }, ttl: SIM_DT,
    physicsBody: { dynamic: true, mass: 10, radius: 8 },
  });
  wreck.ttl = Infinity;
  sim.step(SIM_DT);
  sim.step(SIM_DT);
  assert.equal(shipMover.alive, true, 'a deleted despawnAt is cancelled');
  assert.equal(wreck.alive, true, 'a wreck restored to Infinity outlives its old ttl');
  shipMover.data.despawnAt = state.simTime;
  core.lifetimeSweep(SIM_DT, state);
  assert.equal(shipMover.alive, false, 'a deadline assigned after spawn fires in that same sweep');
  assert.equal(state.entities.has(shipMover.id), false);
});

test('quiet sweep walks the mover lane once and publishes first movement in its own step', (t) => {
  const journal = createPresentationJournal(256);
  const record = journal.recordTransformIfChanged;
  const published = [];
  const spy = { ...journal, recordTransformIfChanged(tick, entity) {
    const sequence = record(tick, entity);
    if (sequence) published.push(entity.id);
    return sequence;
  } };
  let write = null;
  const sim = createSimulation({
    seed: 7, systems: [{ name: 'writer', update: () => { write?.(); write = null; } }],
    presentationJournal: spy,
  });
  t.after(() => sim.dispose());
  const { state } = sim;
  const core = sim.registry.get('core');
  const moved = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
  const still = sim.spawn({ type: 'ship', pos: { x: 100, z: 0 } });
  const sleeping = sim.spawn({ type: 'ship', pos: { x: 200, z: 0 } });
  sleeping.physicsSleeping = true;
  for (let i = 0; i < 3; i++) sim.step(SIM_DT);
  published.length = 0;
  // Count mover-lane element reads across one real sweep (the step writer below
  // moves a body between preStep and the sweep, exactly as flight does).
  const raw = state.entityIndex.movables;
  let laneReads = 0;
  state.entityIndex.movables = new Proxy(raw, {
    get(target, prop) {
      if (prop === 'indexOf' || prop === 'splice' || prop === 'push') return (...a) => target[prop](...a);
      if (typeof prop === 'string' && /^\d+$/.test(prop)) laneReads++;
      return Reflect.get(target, prop);
    },
  });
  core.lifetimeSweep(SIM_DT, state);
  state.entityIndex.movables = raw;
  assert.equal(laneReads, raw.length, 'one lane read per mover on the quiet sweep');
  write = () => { moved.pos.x += 2; };
  sim.step(SIM_DT);
  assert.ok(published.includes(moved.id), 'first movement publishes in the step that made it');
  assert.equal(published.includes(still.id), false, 'a stationary craft publishes no pose');
  assert.equal(published.includes(sleeping.id), false, 'a sleeping stationary craft publishes no pose');
});

test('the player skips mover clocks while a due neighbour retires', (t) => {
  const sim = createSimulation({ seed: 11, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const player = sim.spawn({ type: 'ship', ttl: 0, pos: { x: 0, z: 0 }, data: {} });
  state.playerId = player.id;
  player.data.despawnAt = 0;
  const neighbour = sim.spawn({ type: 'ship', pos: { x: 10, z: 0 }, data: {} });
  neighbour.data.despawnAt = 0;
  sim.step(SIM_DT);
  assert.equal(player.alive, true, 'the player hull is not a timed entity');
  assert.equal(state.entities.get(player.id), player);
  assert.equal(state.entities.has(neighbour.id), false, 'the due neighbour still expires');
});

test('bound shot clock expires in order and a reused slot starts a fresh life', (t) => {
  const sim = createSimulation({ seed: 31, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const store = projectileStoreFor(state);
  const hull = sim.spawn({ type: 'ship', pos: { x: -50, z: 0 } });
  const timed = sim.spawn({ type: 'pickup', ttl: SIM_DT, pos: { x: 0, z: 0 } });
  const bolt = sim.helpers.spawnGunBolt({ pos: {}, vel: {}, ttl: SIM_DT, radius: 1, data: { kind: 'bullet' } });
  assert.equal(store.boundCount, 1);
  const events = [];
  sim.bus.on('entity:destroyed', ({ id }) => events.push(id));
  sim.step(SIM_DT);
  assert.deepEqual(events, [bolt.id, timed.id], 'same-tick expiry retires in descending list order');
  assert.equal(store.boundCount, 0, 'the expired shot frees its store row');
  assert.equal(state.entities.has(bolt.id), false);
  const next = sim.helpers.spawnGunBolt({ pos: {}, vel: {}, ttl: 2 * SIM_DT, radius: 1, data: { kind: 'bullet' } });
  assert.equal(store.boundCount, 1, 'the freed slot carries the next shot');
  sim.step(SIM_DT);
  assert.equal(state.entities.get(next.id), next, 'the reused slot does not inherit the old life');
  sim.step(SIM_DT);
  assert.equal(state.entities.has(next.id), false, 'the next shot expires on its own clock');
  assert.equal(store.boundCount, 0);
  assert.equal(state.entities.get(hull.id), hull);
});

test('quiet path: a finite-ttl ship does not tick on a due neighbour, while admitted wreck and asteroid expire (sim.step)', (t) => {
  const sim = createSimulation({ seed: 41, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const player = sim.spawn({ type: 'ship', pos: { x: -100, z: 0 } });
  state.playerId = player.id;
  const borrower = sim.spawn({ type: 'ship', ttl: SIM_DT, pos: { x: 0, z: 0 }, data: {} });
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: 10, z: 0 }, ttl: SIM_DT,
    physicsBody: { dynamic: true, mass: 10, radius: 8 },
  });
  const asteroid = sim.spawn({
    type: 'asteroid', pos: { x: 20, z: 0 }, ttl: SIM_DT,
    physicsBody: { dynamic: true, mass: 10, radius: 8 },
  });
  const dueNeighbour = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 }, data: {} });
  dueNeighbour.data.despawnAt = state.simTime;
  assert.equal(wreck.data?.despawnAt, undefined, 'wreck is admitted by finite ttl, not despawnAt');
  assert.equal(asteroid.data?.despawnAt, undefined, 'asteroid is admitted by finite ttl, not despawnAt');
  assert.equal(borrower.data?.despawnAt, undefined, 'borrower carries finite ttl only');
  for (const e of [borrower, wreck, asteroid, dueNeighbour]) {
    assert.ok(state.entityIndex.movables.includes(e), `${e.type} rides the mover lane`);
  }
  for (const lane of ['projectiles', 'fx', 'bombs', 'charges', 'pickups', 'payloads', 'mines', 'vectorMines', 'snares']) {
    assert.equal(state.entityIndex[lane]?.length ?? 0, 0, `${lane} lane empty: quiet path`);
  }
  const events = [];
  sim.bus.on('entity:destroyed', ({ id }) => events.push(id));
  sim.step(SIM_DT);
  assert.equal(state.entities.has(wreck.id), false, 'admitted finite-ttl wreck expires on the quiet step');
  assert.equal(state.entities.has(asteroid.id), false, 'admitted finite-ttl asteroid expires on the quiet step');
  assert.equal(state.entities.has(dueNeighbour.id), false, 'due despawnAt neighbour expires on the same quiet step');
  assert.equal(borrower.alive, true, 'non-admitted finite-ttl ship does not borrow the neighbour clock');
  assert.equal(state.entities.get(borrower.id), borrower);
  assert.equal(borrower.ttl, SIM_DT, 'borrower ttl is untouched: advanceLifetime never ran for it');
  sim.step(SIM_DT);
  assert.equal(borrower.alive, true, 'borrower still does not tick once the due neighbours are gone');
  assert.equal(borrower.ttl, SIM_DT);
  assert.deepEqual(
    events.filter((id) => [wreck.id, asteroid.id, dueNeighbour.id].includes(id)).sort((a, b) => a - b),
    [wreck.id, asteroid.id, dueNeighbour.id].sort((a, b) => a - b),
    'each due neighbour retires exactly once',
  );
  assert.equal(state.entities.get(player.id), player);
});

test('boundCount alone clocks a store-only bound shot on the quiet path (sim.step)', (t) => {
  const sim = createSimulation({ seed: 43, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const store = projectileStoreFor(state);
  const player = sim.spawn({ type: 'ship', pos: { x: -100, z: 0 } });
  state.playerId = player.id;
  const witness = sim.spawn({ type: 'ship', ttl: SIM_DT, pos: { x: 0, z: 0 }, data: {} });
  const bolt = sim.helpers.spawnGunBolt({ pos: {}, vel: {}, ttl: SIM_DT, radius: 1, data: { kind: 'bullet' } });
  assert.equal(store.boundCount, 1, 'real spawnGunBolt producer bound the shot row');
  // Manufactured isolation (labelled): spawnGunBolt always joins the
  // projectiles lane, which would mask boundCount by running every mover
  // clock. Remove only that lane membership so the row is store-only and
  // boundCount is the sole clock trigger; the row, the entity and the
  // removal stay on the live producers.
  const projectiles = state.entityIndex.projectiles;
  const at = projectiles.indexOf(bolt);
  assert.ok(at >= 0, 'spawnGunBolt joined the projectiles lane before isolation');
  projectiles.splice(at, 1);
  assert.equal(store.boundCount, 1, 'lane isolation leaves the bound row live');
  for (const lane of ['projectiles', 'fx', 'bombs', 'charges', 'pickups', 'payloads', 'mines', 'vectorMines', 'snares']) {
    assert.equal(state.entityIndex[lane]?.length ?? 0, 0, `${lane} lane empty: boundCount is the only trigger`);
  }
  assert.ok(state.entityIndex.movables.includes(witness), 'witness rides the mover lane');
  assert.equal(witness.data?.despawnAt, undefined, 'witness carries finite ttl only');
  const events = [];
  sim.bus.on('entity:destroyed', ({ id }) => events.push(id));
  sim.step(SIM_DT);
  assert.equal(state.entities.has(bolt.id), false, 'store-only bound shot expires on boundCount alone');
  assert.equal(store.boundCount, 0, 'expiry frees the store row');
  assert.equal(witness.alive, true, 'witness finite ttl did not tick: no short lane ran the mover clocks');
  assert.equal(witness.ttl, SIM_DT, 'witness ttl untouched proves clocksRunning was false at the sweep');
  assert.deepEqual(events.filter((id) => id === bolt.id), [bolt.id], 'bolt retires exactly once');
  assert.equal(state.entities.get(player.id), player);
});

test('fixed and pickup-only dormant bodies do not suspend the Swarm classify stride', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const farRock = rock(2, 9000);
  const pickup = { id: 3, type: 'pickup', alive: true, collides: false, radius: 4,
    pos: { x: 9000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data: {}, flags: {} };
  const setPiece = { id: 4, type: 'station', alive: true, collides: true, radius: 40,
    pos: { x: 9000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {},
    physicsBody: { dynamic: false }, flags: {} };
  const runtime = ensureActivityClassified(makeState([player, farRock, pickup, setPiece], {
    run: { kind: 'survival', phase: 'active' },
  }));
  assert.ok(runtime.counts.s3 >= 3, 'the far bodies are dormant');
  assert.equal(runtime.s3MobileCount, 1, 'only the dynamic rock can move itself');
});
