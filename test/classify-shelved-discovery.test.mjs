// Shelved-member rediscovery under the incremental activity owner: every live body
// (partition-0 shelved tiers included) carries an owner record from the seed pass, and
// the per-tick liveness/settle sweep re-reads its live pose, so a far member is
// rediscovered the tick the player returns — and a silently-moved member the tick after
// its pose leaves the margin its last evaluation measured.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureActivityClassified,
  setClassifyEarlyQuietLatchForBench,
  setClassifyFrameQuietRetainForBench,
} from '../src/world/activityRuntime.js';

const FAR_WU = 50000;

function makeWorld(rockCount = 24) {
  const rocks = [];
  for (let i = 0; i < rockCount; i++) {
    const a = (i / rockCount) * Math.PI * 2;
    const r = 80 + (i % 7) * 30;
    rocks.push({
      id: 200 + i,
      type: 'asteroid',
      alive: true,
      pos: { x: Math.cos(a) * r, z: Math.sin(a) * r },
      vel: { x: 0, z: 0 },
      radius: 10,
      data: {},
      flags: {},
    });
  }
  const far = {
    id: 999,
    type: 'asteroid',
    alive: true,
    pos: { x: FAR_WU, z: FAR_WU },
    vel: { x: 0, z: 0 },
    radius: 10,
    data: {},
    flags: {},
  };
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    isPlayer: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 6,
    maxSpeed: 120,
    data: { combat: {} },
    flags: {},
  };
  const list = [player, ...rocks, far];
  const entities = new Map(list.map((e) => [e.id, e]));
  return {
    tick: 1,
    simTime: 1,
    playerId: 1,
    entities,
    entityList: list,
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      physicsStaticVersion: 1,
      projectiles: [],
      closedFormMovers: [],
    },
    camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } },
    runtime: { profileId: 'production' },
    rocks,
    far,
    player,
  };
}

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
  return ensureActivityClassified(state);
}

function warm(state, max = 12) {
  let rt = step(state);
  for (let i = 0; i < max; i++) rt = step(state);
  return rt;
}

test('the cold build records partition-0 members in the owner', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  const rt = warm(state);
  assert.ok(rt.owner && rt.owner.records.has(state.far),
    'the far partition-0 member carries an owner record from the seed');
  assert.equal(state.far.activity.simTier, 'S3_DORMANT');
});

test('a far shelved member is rediscovered through the cells query when the player returns', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  warm(state);
  const far = state.far;
  assert.ok(far.activity && far.activity.simTier, 'far member carries a stamp');
  // Fly the player to the rock — no membership movement; the settle sweep spends the
  // rock's margin and reclassifies it on the return tick itself.
  state.player.pos.x = FAR_WU;
  state.player.pos.z = FAR_WU;
  let rtNow = null;
  for (let i = 0; i < 4; i++) {
    rtNow = step(state);
    if (far.activity && (far.activity.simTier === 'S0_EXACT' || far.activity.simTier === 'S1_NEAR')) break;
  }
  void rtNow;
  assert.ok(
    far.activity && (far.activity.simTier === 'S0_EXACT' || far.activity.simTier === 'S1_NEAR'),
    `returned player should re-discover the shelved rock, got ${far.activity && far.activity.simTier}`,
  );
});

test('a silently-moved shelved member is recovered inside the audit cadence', () => {
  // Under the quiet latches classify skips selectClassify entirely — the discovery walk
  // (and audit) only runs when a pass executes, same as the walk's own reach before F1.
  // Disarm them so the cadence itself is what gets measured.
  setClassifyEarlyQuietLatchForBench(false);
  setClassifyFrameQuietRetainForBench(false);
  const state = makeWorld();
  ensureActivityClassified(state);
  warm(state);
  const far = state.far;
  // Silent pos write — no index version, no partition flip, no restamp hook. This is the
  // exact miss the audit cadence exists to bound.
  far.pos.x = 100;
  far.pos.z = 100;
  let discoveredAt = -1;
  for (let i = 0; i < 9; i++) {
    step(state);
    if (far.activity && (far.activity.simTier === 'S0_EXACT' || far.activity.simTier === 'S1_NEAR')) {
      discoveredAt = i + 1;
      break;
    }
  }
  assert.ok(
    discoveredAt >= 0 && discoveredAt <= 9,
    `audit sweep must recover a silently-moved shelved member within the cadence (got ${discoveredAt})`,
  );
});

test('a tier flip republishes the bucket on the next pass', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  warm(state);
  const far = state.far;
  assert.equal(far.activity.simTier, 'S3_DORMANT');
  state.player.pos.x = FAR_WU;
  state.player.pos.z = FAR_WU;
  let rt = null;
  for (let i = 0; i < 6; i++) rt = step(state);
  assert.ok(
    far.activity.simTier === 'S0_EXACT' || far.activity.simTier === 'S1_NEAR',
    `tier flip must publish near/exact, got ${far.activity.simTier}`,
  );
  assert.ok(rt.dormantIds.includes(far.id) === false, 'the flipped rock leaves the dormant bucket');
});
