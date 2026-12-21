import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { killReplay, killReplayTailBuildCount, ADVENTURE_POSE_ACTORS, ADVENTURE_POSE_STRIDE } from '../src/systems/killReplay.js';
import { createSimulation } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { WEAPONS } from '../src/data/weapons.js';

test('kill bursts leave the ring alone; death builds the black box once', () => {
  const state = createGameState(4242);
  const bus = createBus();
  const ctx = { state, bus, registry: { get: () => null }, helpers: {} };
  runSession.init(ctx);
  survivalResults.init(ctx);
  killReplay.init(ctx);
  try {
    bus.emit('run:beginRequested', { kind: 'survival', seed: 4242, arenaId: 'helios_core' });
    bus.emit('run:transitionRequested', { to: 'arena_intro' });
    bus.emit('run:transitionRequested', { to: 'wave_intro' });
    bus.emit('run:transitionRequested', { to: 'active' });
    const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
    const victim = { id: 2, type: 'ship', alive: true, pos: { x: 40, z: 10 }, data: {} };
    state.world.currentSectorId = 'sector_helios_prime';
    state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
    state.playerId = 1;
    state.entities.set(1, player);
    state.entities.set(2, victim);
    state.entityList = [player, victim];
    for (let i = 0; i < 300; i += 1) {
      player.pos.x = i;
      victim.pos.x = i + 40;
      killReplay.update(1 / 60, state);
    }
    for (let i = 0; i < 100; i += 1) bus.emit('entity:killed', { id: 2, killerId: 1 });
    assert.equal(killReplayTailBuildCount(), 0);
    bus.emit('player:death', { attacker: 'Corsair', weapon: 'autocannon', tick: state.tick });
    assert.equal(killReplayTailBuildCount(), 1);
    const samples = survivalResults._deadHull.killReplay.samples;
    const expected = Array.from({ length: 150 }, (_, i) => ({
      x: 1 + 2 * i, z: 0, bx: 41 + 2 * i, bz: 10,
    }));
    expected.push({ x: 299, z: 0, bx: 299, bz: 0 });
    assert.equal(JSON.stringify(samples), JSON.stringify(expected));
  } finally {
    killReplay.destroy();
    survivalResults.destroy();
    runSession.destroy();
  }
});

// ── GP06 pose-selection cases, driven through the live killReplay producer ──

function poseActor(id, x, z) {
  const entity = {
    id, alive: true, type: 'ship', pos: { x, z }, rot: id * 0.25,
    occupantGeneration: id * 7, team: id % 3, radius: 5 + id, collisionRadius: 2 + id,
    data: {
      defId: `hull_${id}`, silhouette: `sil_${id}`, factionId: `fact_${id}`,
      placeId: `place_${id}`, name: `Actor ${id}`,
    },
    __visualData: { placeId: `place_${id}`, name: `Actor ${id}` },
  };
  if (id % 2) entity.data.weaponId = 'wpn_test';
  if (id % 3 === 0) {
    entity.data.visualRadius = 100 + id;
    entity.__visualData.visualRadius = 100 + id;
  }
  if (id % 4 === 0) entity.data.lootTableId = `loot_${id}`;
  return entity;
}

function expectedPose(entity, tick, player) {
  return {
    tick, id: String(entity.id), generation: entity.occupantGeneration || 0,
    x: Number(entity.pos.x) || 0, z: Number(entity.pos.z) || 0,
    heading: Number(entity.rot) || 0, type: String(entity.type || ''),
    player: entity === player, team: entity.team || 0,
    radius: entity.data?.visualRadius || entity.radius || entity.collisionRadius || 0,
    visual: entity.data?.lootTableId || entity.data?.defId || entity.data?.hullDefId || null,
    weaponId: entity.data?.weaponId || null,
    silhouette: entity.data?.silhouette || null,
    factionId: entity.factionId || entity.data?.factionId || null,
    visualData: entity.__visualData,
  };
}

function poseTapeState(entities, player, { useList = false, dressing = [] } = {}) {
  const state = {
    mode: 'flight', tick: 1000, simTime: 0, meta: { seed: 7 }, playerId: player.id,
    entities: new Map(entities.map((entity) => [entity.id, entity])),
    world: { currentSectorId: 'sector_test', dressing: { rows: dressing } },
  };
  if (useList) state.entityList = [...entities];
  return state;
}

function stepPoseSample(state, ticks = ADVENTURE_POSE_STRIDE) {
  for (let i = 0; i < ticks; i += 1) {
    state.tick += 1;
    killReplay.update(1 / 60, state);
  }
  return state.replay.recording.poseFrames.at(-1);
}

test('mixed crowd beyond the actor cap keeps the nearest twelve in rank order with every pose field', () => {
  const player = poseActor(0, 0, 0);
  const crowd = Array.from({ length: 20 }, (_, i) => (i === 0 ? player : poseActor(i, i * 10, 0)));
  const state = poseTapeState(crowd, player, { useList: true });
  killReplay.init({ state });
  try {
    const frame = stepPoseSample(state);
    assert.equal(frame.tick, 1006);
    assert.equal(frame.poses.length, ADVENTURE_POSE_ACTORS);
    const expected = crowd.slice(0, ADVENTURE_POSE_ACTORS)
      .map((entity) => expectedPose(entity, 1006, player));
    assert.deepEqual(frame.poses, expected);
    assert.deepEqual(state.replay.latestPoseSample.poses, expected);
    // A subsequent sample cannot mutate the earlier tape frame.
    const snapshot = JSON.stringify(frame.poses);
    player.pos.x = 777;
    crowd[2].pos.x = 999;
    const next = stepPoseSample(state);
    assert.equal(JSON.stringify(frame.poses), snapshot);
    assert.deepEqual(frame.poses, JSON.parse(snapshot));
    assert.ok(next.poses !== frame.poses);
    assert.equal(next.tick, 1012);
    assert.equal(next.poses[0].x, 777);
    assert.equal(next.poses[0].player, true);
  } finally {
    killReplay.destroy();
  }
});

test('tie at the final seat keeps visitation order and drops the later equal actor', () => {
  const player = poseActor(0, 0, 0);
  const adrift = poseActor(1, Number.NaN, 5);
  const crowd = Array.from({ length: 12 }, (_, i) => poseActor(i + 2, 100, 0));
  const entities = [player, adrift, ...crowd];
  // No entityList: the producer's fallback visits the entity map in insertion order.
  const state = poseTapeState(entities, player);
  killReplay.init({ state });
  try {
    const frame = stepPoseSample(state);
    const expectedActors = [player, adrift, ...crowd.slice(0, 10)];
    assert.equal(frame.poses.length, ADVENTURE_POSE_ACTORS);
    assert.deepEqual(
      frame.poses.map((pose) => pose.id),
      expectedActors.map((entity) => String(entity.id)),
    );
    assert.deepEqual(frame.poses, expectedActors.map((entity) => expectedPose(entity, 1006, player)));
    // Non-finite positions keep the old fallback copy: the row stays, x folds to 0.
    assert.equal(frame.poses[1].x, 0);
    assert.equal(frame.poses[1].z, 5);
  } finally {
    killReplay.destroy();
  }
});

test('authored landmark outranks nearer unauthored actors but not the pilot', () => {
  const player = poseActor(0, 0, 0);
  const near = [poseActor(1, 10, 0), poseActor(2, 20, 0), poseActor(3, 30, 0)];
  const landmark = {
    id: 'landmark_9', alive: true, type: 'station', pos: { x: 1300, z: 0 }, rot: 0.5,
    occupantGeneration: 3, team: 0, radius: 40, collisionRadius: 15,
    data: {
      worldSiteId: 'site_9', placeId: 'place_landmark_9', name: 'Landmark Nine',
      placeScale: 3, defId: 'station_landmark',
    },
    __visualData: {
      placeId: 'place_landmark_9', placeScale: 3, worldSiteId: 'site_9', name: 'Landmark Nine',
    },
  };
  const rock = {
    id: 'rock_1', alive: true, type: 'asteroid', pos: { x: 200, z: 0 }, rot: 1.25,
    occupantGeneration: 0, team: 0, radius: 4, collisionRadius: 4,
    data: { defId: 'rock_small' }, __visualData: {},
  };
  const state = poseTapeState([player, ...near], player, { dressing: [landmark, rock] });
  killReplay.init({ state });
  try {
    const frame = stepPoseSample(state);
    const expectedActors = [player, landmark, ...near, rock];
    assert.equal(frame.poses.length, expectedActors.length);
    assert.deepEqual(frame.poses, expectedActors.map((entity) => expectedPose(entity, 1006, player)));
  } finally {
    killReplay.destroy();
  }
});

test('recycled projectile pose resolves the live occupant slot at capture', (t) => {
  const sim = createSimulation({ seed: 49, systems: [weapons, killReplay], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 6 });
  const fighter = sim.spawn({ type: 'ship', team: 1, pos: { x: 125, z: 0 }, radius: 6 });
  state.playerId = pilot.id;
  const gun = sim.registry.get('weapons');
  const def = WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');
  const fire = (owner) => {
    gun._spawnProjectile(owner, { ...def, defId: def.id }, def, 0, null, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const store = projectileStoreFor(state);
  const sampleProjectiles = () => {
    for (let i = 0; i < ADVENTURE_POSE_STRIDE; i += 1) {
      state.tick += 1;
      sim.registry.get('killReplay').update(1 / 60, state);
    }
    return state.replay.latestPoseSample.poses.filter((pose) => pose.type === 'projectile');
  };
  const visualKeys = ['placeId', 'archetypeGlb', 'landmarkGlb', 'assetId', 'assetRef',
    'storyPropKind', 'worldSiteId', 'worldOneOff', 'oneOffId', 'landmark', 'poi',
    'placeScale', 'placeRadius', 'placeTargetRadius', 'visualRadius', 'stationTypeId', 'isGate',
    'isWormhole', 'kilnback', 'name', 'scanLabel', 'kind', 'homeSectorId'];
  const expectedProjectile = (entity, captured) => {
    const visualData = {};
    for (const key of visualKeys) {
      const value = entity.data?.[key];
      if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
        visualData[key] = value;
      }
    }
    return {
      tick: state.tick, id: captured.id, generation: captured.generation,
      x: captured.x, z: captured.z, heading: Number(entity.rot) || 0,
      type: 'projectile', player: false, team: captured.team || 0,
      radius: entity.data?.visualRadius || captured.radius || entity.collisionRadius || 0,
      visual: entity.data?.lootTableId || entity.data?.defId || entity.data?.hullDefId || null,
      weaponId: entity.data?.weaponId || null,
      silhouette: entity.data?.silhouette || null,
      factionId: entity.factionId || entity.data?.factionId || null,
      visualData,
    };
  };
  const captureOf = (entity) => ({
    slot: entity._slot, id: String(entity.id), generation: entity.occupantGeneration || 0,
    x: Number(entity.pos.x) || 0, z: Number(entity.pos.z) || 0,
    team: store.team[entity._slot], radius: store.radius[entity._slot],
  });

  const first = fire(pilot);
  const firstCapture = captureOf(first);
  const firstRows = sampleProjectiles();
  assert.equal(firstRows.length, 1);
  assert.deepEqual(firstRows[0], expectedProjectile(first, firstCapture));
  const firstSnapshot = JSON.parse(JSON.stringify(firstRows[0]));

  sim.helpers.removeEntity(first.id, { immediate: true });
  const next = fire(fighter);
  assert.equal(next.id, first.id);
  assert.equal(next._slot, firstCapture.slot);
  const nextCapture = captureOf(next);
  const nextRows = sampleProjectiles();
  assert.equal(nextRows.length, 1);
  assert.deepEqual(nextRows[0], expectedProjectile(next, nextCapture));
  assert.equal(nextRows[0].generation, nextCapture.generation);
  assert.notEqual(nextRows[0].generation, firstSnapshot.generation);
  // The recycled occupant's slot values are what the new row carries...
  assert.equal(nextRows[0].team, nextCapture.team || 0);
  // ...and the earlier tape frame still shows the retired occupant untouched.
  assert.deepEqual(firstRows[0], firstSnapshot);
  const firstFrameRow = state.replay.recording.poseFrames[0].poses
    .find((pose) => pose.type === 'projectile');
  assert.deepEqual(firstFrameRow, firstSnapshot);
});
