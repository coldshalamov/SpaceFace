import assert from 'node:assert/strict';
import test from 'node:test';

import { createImpactHit } from '../src/combat/damage.js';
import { appendCombatTrace } from '../src/combat/trace.js';
import { combat } from '../src/systems/combat.js';
import { core } from '../src/core/coreSystem.js';
import { makeEntity } from '../src/core/entity.js';
import { setEntityType } from '../src/core/entityQuery.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ensureActivityClassified, getActivityOwnerEntities, requestActivityReclassify, setUnstampedClassifyScanProfile } from '../src/world/activityRuntime.js';

// fh2-perf-classify: after one seed pass the activity owner maintains tier buckets by
// event — spawn/retire/type queues from core, pin fact changes, due wakes, and movement
// out of the validity margin — instead of rebuilding every list each tick. Driven through
// the live core spawn/remove helpers and setEntityType, never by hand-setting stamps.

function setup() {
  const state = createGameState(2907);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const spawn = (type, x, options = {}) => ctx.helpers.spawnEntity({
    type, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
    mass: 20, hull: 100, hullMax: 100, collides: true, team: 1, ...options,
  });
  state.playerId = spawn('ship', 0).id;
  state.tick = 7;
  state.simTime = 7 / 60;
  return { state, ctx, spawn };
}

test('couriers retain stable tiers while a rescheduled world wake still enters the traffic view', () => {
  const { state, spawn } = setup();
  const step = () => { state.simTime = ++state.tick / 60; return ensureActivityClassified(state); };
  const route = { nextEventAtT: 9 };
  state.world.records = { byId: { haul: route } };
  const near = spawn('ship', 180, { data: { trafficRole: 'courier', ai: { passive: true } } });
  const far = spawn('ship', 9800, { data: { trafficRole: 'courier', worldRecordId: 'haul', ai: { passive: true } } });
  ensureActivityClassified(state);
  step();
  const runtime = step();
  assert.equal(runtime.classifyVisits, 1, 'only the moving frame of reference needs a fresh stamp');
  assert.ok(runtime.activeTrafficEntities.includes(near));
  assert.ok(!runtime.activeTrafficEntities.includes(far));
  route.nextEventAtT = (state.tick + 2) / 60;
  step();
  assert.equal(far.activity.nextEventAtT, route.nextEventAtT);
  assert.ok(!runtime.activeTrafficEntities.includes(far));
  step();
  assert.ok(runtime.activeTrafficEntities.includes(far));
});

test('real damage keeps both directions active across a full trace, without unrelated events renewing the pin', () => {
  const { state, ctx, spawn } = setup();
  const other = spawn('ship', 9700, { team: 2, data: { ai: { passive: true } } });
  const system = Object.create(combat);
  system.init({ ...ctx, registry: { get() { return null; } } });
  state.combat.trace.capacity = 12;
  const chatter = () => {
    for (let i = 0; i < 14; i++) appendCombatTrace(state.combat, state.tick, 'ready');
  };
  const step = () => { state.simTime = ++state.tick / 60; return ensureActivityClassified(state); };
  const hit = (ownerId, targetId) => system.onHit(createImpactHit({
    ownerId, targetId, damage: 4, damageType: 'kinetic', weaponId: 'wpn_autocannon_s',
    pos: state.entities.get(targetId).pos,
  }));
  chatter();
  ensureActivityClassified(state);
  hit(state.playerId, other.id);
  hit(other.id, state.playerId);
  step();
  assert.ok(other.activity.pins.includes('RECENTLY_DAMAGED_BY_PLAYER'));
  assert.ok(other.activity.pins.includes('RECENTLY_DAMAGED_PLAYER'));
  chatter();
  step();
  assert.ok(other.activity.pins.includes('RECENTLY_DAMAGED_PLAYER'));
  assert.ok(other.activity.pins.includes('RECENTLY_DAMAGED_BY_PLAYER'));
  state.tick += 119;
  step();
  assert.ok(!other.activity.pins.some(pin => pin.startsWith('RECENTLY_DAMAGED')));
});

function bucketOf(runtime, id) {
  if (runtime.exactIds.includes(id)) return 'exact';
  if (runtime.nearIds.includes(id)) return 'near';
  if (runtime.abstractIds.includes(id)) return 'abstract';
  if (runtime.dormantIds.includes(id)) return 'dormant';
  return null;
}

function assertAscending(list, label) {
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i - 1] < list[i], `${label} stays ascending by id: ${list}`);
  }
}

test('a mid-tick spawn gets its first AI update and physics lane the same tick it spawned', () => {
  const { state, spawn } = setup();
  const runtime = ensureActivityClassified(state);
  const visitsAtPrime = runtime.classifyVisits;

  // Spawned after this tick's classify (the weapons/wave case): queued by core, then the
  // next ensure this tick stamps, buckets and owner-views it — and only that body.
  const enemy = spawn('ship', 150, { data: { ai: { passive: false } } });
  assert.equal(ensureActivityClassified(state), runtime);
  assert.ok(enemy.activity && enemy.activity.simTier, 'spawned hull carries an activity stamp after ensure');
  const bucket = bucketOf(runtime, enemy.id);
  assert.ok(bucket === 'exact' || bucket === 'near', `near hull bucketed, got ${bucket}`);
  assert.ok(getActivityOwnerEntities(state, 'ai').includes(enemy),
    'mid-tick spawn is in this tick\'s AI owner view');

  const trafficShip = spawn('ship', 180, { data: { trafficRole: 'courier', ai: { passive: true } } });
  ensureActivityClassified(state);
  assert.ok(getActivityOwnerEntities(state, 'traffic').includes(trafficShip),
    'mid-tick traffic spawn is in this tick\'s traffic owner view');
  assert.ok(runtime.classifyVisits <= visitsAtPrime + 2,
    `mid-tick admission reclassified only the spawn (visits ${visitsAtPrime} -> ${runtime.classifyVisits})`);

  // A projectile followed by a mine in the same tick: both must reach the physics lanes
  // (the reverted first attempt lost the mine behind the projectile's version advance).
  const shot = spawn('projectile', 40);
  const mine = spawn('mine', 90);
  ensureActivityClassified(state);
  assert.ok(runtime.physicsDynamics.includes(shot), 'same-tick projectile in dynamics');
  assert.ok(runtime.physicsDynamics.includes(mine) || runtime.physicsStatics.includes(mine),
    'same-tick mine in a physics lane');
  assert.ok(bucketOf(runtime, mine.id), 'mine bucketed the same tick');
  for (const list of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    assertAscending(list, 'tier list');
  }
});

test('new projectiles reuse the settled boundary and a retired pilot leaves both owner lists', () => {
  const { state, ctx, spawn } = setup();
  const pilot = spawn('ship', 180, { data: { trafficRole: 'courier', ai: { passive: true } } });
  const rock = spawn('asteroid', 510, { data: {} });
  let reads = 0;
  Object.defineProperty(rock.data, 'missionPinned', { get() { reads++; return false; } });
  ensureActivityClassified(state);
  state.tick++;
  state.simTime += 1 / 60;
  const rt = ensureActivityClassified(state);
  assert.ok(rt.activeAiEntities.includes(pilot) && rt.activeTrafficEntities.includes(pilot));
  const baseline = reads;
  for (let i = 0; i < 3; i++) {
    const shot = spawn('projectile', 40 + i);
    assert.ok(ensureActivityClassified(state).physicsDynamics.includes(shot));
  }
  assert.equal(reads, baseline, 'a shot does not reopen an unrelated rock’s local mission fields');
  ctx.helpers.removeEntity(pilot.id, { immediate: true, reason: 'departure' });
  ensureActivityClassified(state);
  assert.ok(!rt.activeAiEntities.includes(pilot) && !rt.activeTrafficEntities.includes(pilot));
});

test('retirement, a direct alive=false write and a type flip each move only their own bucket', () => {
  const { state, ctx, spawn } = setup();
  const runtime = ensureActivityClassified(state);

  const far = spawn('ship', 9000);
  ensureActivityClassified(state);
  assert.ok(bucketOf(runtime, far.id), 'far hull bucketed on spawn');
  assert.equal(runtime.s3MobileCount, 1, 'a far movable hull counts toward s3Mobile');

  // Type flip through the live lane sync: queued, then re-stamped in place at next ensure.
  setEntityType(state, far, 'station');
  ensureActivityClassified(state);
  assert.equal(far.type, 'station');
  assert.equal(runtime.s3MobileCount, 0, 'a station body no longer counts toward s3Mobile');
  assert.equal(bucketOf(runtime, far.id), 'dormant', 'far station stays in the dormant bucket');

  // Retirement through the live remove path drops bucket and counts at once.
  const near = spawn('ship', 160);
  ensureActivityClassified(state);
  const nearBucket = bucketOf(runtime, near.id);
  assert.ok(nearBucket === 'exact' || nearBucket === 'near');
  const countsBefore = { ...runtime.counts };
  ctx.helpers.removeEntity(near.id, { immediate: true, reason: 'test-retire' });
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, near.id), null, 'retired id leaves every tier list');
  assert.equal(runtime.glassIds.has(near.id), false);
  assert.equal(runtime.runwayIds.has(near.id), false);
  const field = nearBucket === 'exact' ? 's0' : 's1';
  assert.equal(runtime.counts[field], countsBefore[field] - 1, 'tier count follows the bucket out');

  // A direct alive=false write (no retire call) is caught by the liveness sweep next tick.
  const doomed = spawn('ship', 200);
  ensureActivityClassified(state);
  assert.ok(bucketOf(runtime, doomed.id), 'doomed hull bucketed before the direct write');
  doomed.alive = false;
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, doomed.id), null, 'direct alive=false write swept out of its bucket');
  assert.equal(runtime.physicsDynamics.includes(doomed), false);
});

test('the next classification sees a pilot turn into a previously quiet collision course', () => {
  const { state, spawn } = setup();
  const player = state.entities.get(state.playerId);
  const ahead = spawn('asteroid', 510);
  const abeam = spawn('asteroid', 510, { pos: { x: 510, z: 110 } });
  const runtime = ensureActivityClassified(state);
  assert.notEqual(bucketOf(runtime, ahead.id), 'exact');
  player.vel.x = 1000;
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, ahead.id), 'exact');
  assert.notEqual(bucketOf(runtime, abeam.id), 'exact');
});

test('pin, wake and movement events reclassify only the body they name', () => {
  const { state, spawn } = setup();
  const runtime = ensureActivityClassified(state);

  // Movement: teleporting a dormant rock beside the player spends its validity margin.
  const rock = spawn('asteroid', 9000);
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, rock.id), 'dormant');
  rock.pos.x = 30;
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
  assert.ok(bucketOf(runtime, rock.id) === 'exact' || bucketOf(runtime, rock.id) === 'near',
    `teleported rock reclassified near, got ${bucketOf(runtime, rock.id)}`);

  // Pin: the collision authority naming a far rock pins it exact on the next tick.
  const farRock = spawn('asteroid', 9500);
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, farRock.id), 'dormant');
  state.physics = { imminentCollisionIds: new Set([farRock.id]) };
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
  assert.equal(bucketOf(runtime, farRock.id), 'exact', 'collision-pinned rock is exact');
  assert.ok(runtime.changedIds.includes(farRock.id), 'pin flip publishes a changed id');
  delete state.physics;

  // Timed wake: a far itinerary hull whose wake is due joins the AI view that tick.
  const sleeper = spawn('ship', 9800, {
    data: {
      itinerary: { route: 'test' },
      nextEventAtT: state.simTime,
      ai: { passive: true },
    },
  });
  ensureActivityClassified(state);
  assert.ok(getActivityOwnerEntities(state, 'ai').includes(sleeper),
    'due-wake hull is in this tick\'s AI owner view');
});

test('a quiet hull reclassifies when its existing AI changes posture without a spawn', () => {
  const { state, spawn } = setup();
  const craft = spawn('ship', 9800, { data: { ai: { passive: true, activity: { kind: 'travel' } } } });
  ensureActivityClassified(state);
  const step = () => { state.tick++; state.simTime += 1 / 60; ensureActivityClassified(state); };
  step();
  assert.equal(craft.activity.simTier, 'S4_AGGREGATE');
  craft.data.ai.combatant = true;
  step();
  assert.equal(craft.activity.simTier, 'S3_DORMANT');
  step();
  craft.data.ai.combatant = false;
  step();
  assert.equal(craft.activity.simTier, 'S4_AGGREGATE');
});

test('same-step activity requests retain one wake, expose late changes and never double-drive a ship', () => {
  const { state, spawn } = setup();
  const sleeper = spawn('ship', 9900, { data: { nextEventAtT: state.simTime, ai: { passive: true } } });
  const rock = spawn('asteroid', 9100);
  const runtime = ensureActivityClassified(state);
  for (let n = 0; n < 3; n++) {
    requestActivityReclassify(state, sleeper);
    ensureActivityClassified(state);
  }
  assert.equal(runtime.activeAiEntities.filter(e => e === sleeper).length, 1);
  assert.equal(runtime.wakeCandidates.filter(e => e === sleeper).length, 1);
  assert.equal(runtime.changedIds.filter(id => id === sleeper.id).length, 1);
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
  assert.ok(!runtime.changedIds.includes(rock.id));
  rock.pos.x = 32;
  requestActivityReclassify(state, rock);
  ensureActivityClassified(state);
  assert.equal(runtime.changedIds.filter(id => id === rock.id).length, 1);
  assert.notEqual(bucketOf(runtime, rock.id), 'dormant');
});

test('core spawns and retirements reach physics and AI without a second membership scan', () => {
  const { state, ctx, spawn } = setup();
  const runtime = ensureActivityClassified(state);
  const counters = { scans: 0, visits: 0, candidates: 0 };
  setUnstampedClassifyScanProfile(counters);
  try {
    const shot = spawn('projectile', 40);
    ensureActivityClassified(state);
    assert.ok(runtime.physicsDynamics.includes(shot), 'projectile admitted to physics');
    const hull = spawn('ship', 150, { data: { ai: { passive: false } } });
    ensureActivityClassified(state);
    assert.ok(getActivityOwnerEntities(state, 'ai').includes(hull), 'hull admitted to AI view');
    ctx.helpers.removeEntity(hull.id, { immediate: true, reason: 'test-retire' });
    ensureActivityClassified(state);
    assert.ok(!getActivityOwnerEntities(state, 'ai').includes(hull), 'retired hull left AI view');
    assert.equal(bucketOf(runtime, hull.id), null, 'retired hull left tier buckets');
    assert.equal(counters.scans, 0, 'no unstamped membership discovery scan');

    // A foreign loader can bypass the queues. Core rebuilds its lanes on the next prelude,
    // and the classifier must discover the replacement even when the size matches again.
    assert.equal(state.entityList.pop(), shot);
    state.entities.delete(shot.id);
    core.preStep(1 / 60, state);
    const replacement = makeEntity({ id: 9001, type: 'projectile', radius: 1, collides: true,
      pos: { x: 36, z: 0 }, vel: { x: 40, z: 0 } });
    state.entityList.push(replacement);
    state.entities.set(replacement.id, replacement);
    core.preStep(1 / 60, state);
    ensureActivityClassified(state);
    assert.equal(counters.scans, 1);
    assert.ok(runtime.physicsDynamics.includes(replacement));
    assert.ok(!runtime.physicsDynamics.includes(shot));
  } finally {
    setUnstampedClassifyScanProfile(null);
  }
});
