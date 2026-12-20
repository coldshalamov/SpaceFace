import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, hasStepSpatialQuery,
  queryStepCandidates, queryStepColliders, STEP_MASK, syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { makeEntity } from '../src/core/entity.js';
import { physics } from '../src/core/physics.js';

// FB-088 — the step grid publishes once per core pre-step and later readers in the
// same tick refit bounds instead of rebuilding the counting sort. Harness mirrors
// the quiet-clock suite: a bare game state, core prelude for index/journal
// maintenance, then the physics authority tick.

function boot(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  core._publishPresentation = () => {};
  physics.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 12, hull: 100, hullMax: 100, collides: true, team: 1,
  });
  player.ttl = Infinity;
  state.playerId = player.id;
  if (state.entityIndex) state.entityIndex.ready = true;
  return { state, bus, helpers, player };
}

function spawn(ctx, spec) {
  const e = ctx.helpers.spawnEntity({
    ttl: Infinity,
    ...spec,
  });
  return e;
}

function step(ctx, dt = 1 / 60) {
  core.preStep(dt, ctx.state);
  physics.update(dt, ctx.state);
}

function flushCounts(state) {
  let counts = null;
  flushStepSpatialCounters(state, { recordSpatialQuery(c) { counts = { ...c }; } });
  return counts;
}

function neighbourIds(state, x, z, r) {
  return queryStepColliders(state, { x, z }, r, [])
    .map((e) => e.id)
    .sort((a, b) => a - b);
}

test('idle sector: grid rebuilds stay under 5% of ticks over 600 ticks', () => {
  const ctx = boot(4242);
  // Two drifting rocks (the packet's idle Helios example) — they move every tick but
  // only cross a cell boundary rarely.
  const driftA = spawn(ctx, { type: 'asteroid', pos: { x: 200, z: 0 }, vel: { x: 0.4, z: 0 }, radius: 4, mass: 5, collides: true });
  spawn(ctx, { type: 'asteroid', pos: { x: -300, z: 150 }, vel: { x: 0, z: -0.25 }, radius: 5, mass: 5, collides: true });
  spawn(ctx, { type: 'station', pos: { x: 800, z: 800 }, vel: { x: 0, z: 0 }, radius: 40, mass: 0, collides: true });
  for (let i = 0; i < 20; i++) step(ctx); // settle: first builds record grid state
  flushCounts(ctx.state);
  for (let i = 0; i < 600; i++) step(ctx);
  const counts = flushCounts(ctx.state);
  assert.ok(counts.builds >= 600, `expected one published build per tick, got ${counts.builds}`);
  assert.ok(
    counts.rebuilds <= 600 * 0.05,
    `expected ≤30 counting-sort rebuilds on an idle field, got ${counts.rebuilds}`,
  );
  assert.equal(hasStepSpatialQuery(ctx.state), true, 'the final tick stays published');
  assert.ok(neighbourIds(ctx.state, driftA.pos.x, driftA.pos.z, 20).includes(driftA.id),
    'a drifting body still answers at its live pose');
});

test('a body crossing a cell answers at its new pose on the next physics tick', () => {
  const ctx = boot(4242);
  const rock = spawn(ctx, {
    type: 'asteroid', pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 5, collides: true,
  });
  for (let i = 0; i < 10; i++) step(ctx);
  flushCounts(ctx.state);
  // Parked: the grid refits bounds each tick without a counting-sort rebuild.
  for (let i = 0; i < 10; i++) step(ctx);
  const parked = flushCounts(ctx.state);
  assert.ok(parked.rebuilds <= 2, `parked field should not rebuild, got ${parked.rebuilds} in 10 ticks`);

  // Silent pose write that dodges the dirty journal entirely — the next published
  // build must still place the crossing on the very next physics tick.
  const oldX = rock.pos.x;
  rock.pos.x += 200;
  step(ctx);
  assert.ok(neighbourIds(ctx.state, rock.pos.x, rock.pos.z, 20).includes(rock.id),
    'moved body must query at its new cell');
  assert.ok(!neighbourIds(ctx.state, oldX, rock.pos.z, 20).includes(rock.id),
    'the old cell no longer answers for the crossed body');
});

test('spawn and despawn are visible on the next published build', () => {
  const ctx = boot(4242);
  for (let i = 0; i < 5; i++) step(ctx);
  const drifter = spawn(ctx, {
    type: 'pickup', pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, radius: 2, mass: 1, collides: true,
  });
  step(ctx);
  assert.ok(neighbourIds(ctx.state, 500, 500, 10).includes(drifter.id), 'spawn joins the next build');
  ctx.helpers.removeEntity(drifter.id, { immediate: true });
  step(ctx);
  assert.ok(!neighbourIds(ctx.state, 500, 500, 10).includes(drifter.id),
    'despawned body must not remain a neighbour');
});

test('projectile coverage follows sleeping collider changes and recycled lives', () => {
  const ctx = boot(4242);
  const host = physics;
  const rock = (x) => spawn(ctx, {
    type: 'asteroid', pos: { x, z: 215 }, vel: { x: 0, z: 0 }, radius: 4, mass: 5, collides: true,
  });
  const first = rock(212);
  const second = rock(222);
  const colliders = (x, r) => queryStepColliders(ctx.state, { x, z: 215 }, r, []);
  const ordered = () => colliders(218, 24);
  host._syncProjectileBroadphase(ctx.state);
  assert.deepEqual(ordered().map(entity => entity.id), [first.id, second.id]);

  first.pos.x = 214;
  first.radius += 1 / 2048;
  host._syncProjectileBroadphase(ctx.state);
  assert.deepEqual(ordered().map(entity => entity.pos.x), [214, 222]);

  // A retained sleeper can receive a restored center or radius with no wake or index change.
  first.physicsSleeping = true;
  first.flags.noInterp = false;
  first.pos.x = 326;
  host._syncProjectileBroadphase(ctx.state);
  assert.deepEqual(ordered().map(entity => entity.id), [second.id]);
  assert.ok(!colliders(318, 1).includes(first));

  first.radius = 8;
  host._syncProjectileBroadphase(ctx.state);
  assert.ok(colliders(318, 1).includes(first));
  assert.equal(first.physicsSleeping, true);
  const shot = makeEntity({ type: 'projectile', pos: { x: 328, z: 215 }, radius: 1, collides: true });
  const candidates = colliders(322, 7);
  assert.equal(host._bestProjectileTarget(shot, { x: 316, z: 215 }, shot.pos, candidates, null, true), first);

  ctx.helpers.removeEntity(second.id, { immediate: true });
  const replacement = rock(223);
  spawn(ctx, { type: 'projectile', pos: { x: 220, z: 215 }, radius: 1, collides: true });
  host._syncProjectileBroadphase(ctx.state);
  assert.deepEqual(ordered(), [replacement], 'same-step respawn is visible once and the projectile is excluded');
  assert.equal(colliders(318, 1)[0], first, 'the sleeping rock remains in range');
});

test('an unchanged footprint cannot hide a same-id hull replacement or a small radius change', () => {
  const { state, player } = boot();
  buildStepSpatialQuery(state);
  const replacement = makeEntity({ type: 'ship', id: player.id, pos: { x: player.pos.x, z: player.pos.z }, radius: player.radius, collides: true });
  const slot = state.entityList.indexOf(player);
  assert.ok(slot >= 0, 'boot player sits in the entity list');
  state.entityList[slot] = replacement;
  if (state.entities && typeof state.entities.set === 'function') state.entities.set(replacement.id, replacement);
  state.tick++;
  buildStepSpatialQuery(state);
  assert.equal(queryStepColliders(state, { x: 0, z: 0 }, 4, [])[0], replacement);
  replacement.radius += 0.0001;
  syncStepSpatialQuery(state);
  assert.ok(queryStepCandidates(state, { x: 0, z: 0 }, 4, [], STEP_MASK.ENTITIES).includes(replacement),
    'a same-step radius change stays queryable after refit');
});

test('300-tick combat scene: incremental ticks and freshly rebuilt grids yield identical neighbours', () => {
  const run = (gated) => {
    const ctx = boot(4242);
    const movers = [];
    for (let i = 0; i < 6; i++) {
      movers.push(spawn(ctx, {
        type: 'ship', pos: { x: 100 + i * 30, z: -80 }, vel: { x: 6 + i, z: 2 - i },
        radius: 6, mass: 10, hull: 50, hullMax: 50, collides: true, team: 2,
      }));
    }
    const shots = [];
    const snapshots = [];
    for (let i = 0; i < 300; i++) {
      // Scripted spawn/despawn churn mid-scene.
      if (i === 80 || i === 160) {
        shots.push(spawn(ctx, {
          type: 'projectile', pos: { x: 50, z: 50 }, vel: { x: 30, z: 0 },
          radius: 1, mass: 1, collides: true,
        }));
      }
      if (i === 200 && shots.length) {
        ctx.helpers.removeEntity(shots[0].id, { immediate: true });
      }
      step(ctx);
      if (!gated) {
        // Force a from-scratch binning of the same roster instead of the
        // incremental refit the gated run keeps.
        buildStepSpatialQuery(ctx.state);
      }
      snapshots.push(neighbourIds(ctx.state, 0, 0, 400).join(','));
    }
    return snapshots;
  };
  const gated = run(true);
  const ungated = run(false);
  assert.equal(gated.length, ungated.length);
  for (let i = 0; i < gated.length; i++) {
    assert.equal(gated[i], ungated[i], `neighbour sets diverged at tick ${i}`);
  }
});
