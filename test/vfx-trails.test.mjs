// One trail system: the legacy CPU-integrated streak pool is deleted from
// vfx.js; every streak spawn (projectile wisps, projectile-trail plans and
// engine-trail streaks) goes to the GPU-aged lean streak family exactly once.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { POOL_CAPS } from '../src/core/poolCaps.js';
import { vfx } from '../src/render/vfx.js';

function makeOwner() {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, rot: 0,
    radius: 8, maxSpeed: 200, hull: 100, hullMax: 100, flags: {},
  };
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    mode: 'flight',
    simTime: 2,
    settings: { video: { particleQuality: 'high', engineTrails: true }, accessibility: {} },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => player } });
  return { system, state, scene };
}

test('vfx init builds no legacy CPU trail pool next to the GPU trails', () => {
  const { system, scene } = makeOwner();
  try {
    assert.equal(system._trailStreakPool, undefined, 'legacy CPU streak pool must not be initialised');
    assert.equal(system._ts, undefined, 'legacy CPU streak slots must not be allocated');
    assert.equal(system._liveTrailStreakCount || 0, 0, 'no CPU streaks are live');
    const legacyMeshes = [];
    scene.traverse((obj) => {
      if (obj.name === 'SF_TrailStreakInstances') legacyMeshes.push(obj);
    });
    assert.deepEqual(legacyMeshes, [], 'the scene must not carry the legacy instanced streak mesh');
    assert.ok(system._leanEffects, 'the GPU-aged lean pool is the one trail system');
    assert.equal(system._leanEffects.families.streak.activeCapacity, POOL_CAPS.particles.families.streak);
  } finally {
    system.destroy();
  }
});

test('live streak producers spawn once into the lean family and age out on the GPU clock', () => {
  const { system } = makeOwner();
  try {
    const pool = system._leanEffects;
    const before = pool.liveCount('streak');

    // The live producer every projectile/engine wisp caller rides.
    const receipt = system._spawnProjectileTrailStreak(10, 0, 20, 1, 0.3, 5, 0.6, '#ffb36a', 12, -4, 1, 0);
    assert.ok(receipt, 'a projectile trail streak is admitted');
    assert.equal(pool.liveCount('streak'), before + 1, 'exactly one lean streak, no doubled trail');
    assert.equal(system._liveTrailStreakCount, before + 1,
      'the legacy live-count name now reports the lean family, the one trail system');

    const engineReceipt = system._spawnTrailStreak(30, 0, 40, 1, 0.22, 6, 0.5, '#88aaff', -8, 2);
    assert.ok(engineReceipt, 'an engine-trail streak is admitted');
    assert.equal(pool.liveCount('streak'), before + 2, 'the engine streak also lands once, in the same family');

    // The projectile-trail plan executor is the per-round live path.
    const diag = system._projectileTrailDiag;
    const streaksBefore = diag.streaksSpawned;
    system._executeProjectileTrailPlan({
      class: 'kinetic', mode: 'streak',
      origin: { x: 5, z: 6 }, vel: { x: 260, z: 0 }, backVel: { x: -1, z: 0 },
      trailAxis: 0, life: 0.4, coreColor: '#ffd9a0', tailColor: '#ff6a20', drag: 3,
      streak: { width: 0.2, length: 5, opacity: 0.8 },
    }, diag);
    assert.equal(diag.streaksSpawned, streaksBefore + 1, 'the plan executor reports its one streak');
    assert.equal(pool.liveCount('streak'), before + 3, 'and the plan streak is the same single system');

    // No CPU integration step is needed (or available) for records to age out.
    assert.equal(system._integrateTrailStreaks, undefined);
    pool.advance(2);
    assert.equal(pool.liveCount('streak'), 0, 'streaks retire by age on the GPU clock');
  } finally {
    system.destroy();
  }
});

test('clearing trails empties the lean streak family', () => {
  const { system } = makeOwner();
  try {
    system._spawnProjectileTrailStreak(0, 0, 0, 5, 0.3, 5, 0.6, '#ffb36a', 10, 0);
    system._spawnProjectileTrailStreak(4, 0, 4, 5, 0.3, 5, 0.6, '#ffb36a', 10, 0);
    assert.equal(system._leanEffects.liveCount('streak'), 2);
    assert.equal(system._clearTrailStreaks(), true);
    assert.equal(system._leanEffects.liveCount('streak'), 0, 'sector/save clears drop every lean streak');
  } finally {
    system.destroy();
  }
});
