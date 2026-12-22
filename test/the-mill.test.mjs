import test from 'node:test';
import assert from 'node:assert/strict';

// SIM-THE-MILL: six rock halves ring the Cathedral's mouth at Ceres on the
// sim clock. Driven through the live environmentalMachinery update: halves
// spawn in-sector, rotate deterministically, seams grind loose rocks into
// ore, the open gap stays open, and the ring retires outside Ceres.

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import {
  THE_MILL, THE_MILL_GLOBAL_POS, THE_MILL_SECTOR_ID,
} from '../src/data/environmentalMachinery.js';
import {
  resolveCollisionProxyManifest, proxyOuterRadiusWu,
} from '../src/data/collisionProxyManifests.js';
import { save as saveDefinition } from '../src/save/saveSystem.js';

const DT = 1 / 60;

function makeHarness() {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  Object.create(core).init({ state, bus, helpers, registry: { get: () => null } });
  const machinery = Object.create(environmentalMachinery);
  // init is required: without it the Ceres branch of update throws.
  machinery.init({ state, bus, helpers, registry: { get: () => null } });
  state.mode = 'flight';
  state.world.currentSectorId = THE_MILL_SECTOR_ID;
  state.simTime = 0;
  // createGameState spawns no player: put the pilot at the vault centre.
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: THE_MILL_GLOBAL_POS.x, z: THE_MILL_GLOBAL_POS.z },
    vel: { x: 0, z: 0 },
    radius: 8,
    mass: 10,
    data: {},
  });
  state.playerId = player.id;
  const events = { ground: [], grinding: [] };
  bus.on('mill:ground', (p) => events.ground.push(p));
  bus.on('mill:grinding', (p) => events.grinding.push(p));
  return { state, bus, helpers, machinery, player, events };
}

function millHalves(state) {
  return state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.millId === THE_MILL.id,
  );
}

function halfBySlot(state, k) {
  return millHalves(state).find((e) => Number(e.data.millHalf) === k);
}

test('one update at simTime 0 spawns six alive halves, slots 0..5', () => {
  const { state, machinery } = makeHarness();
  state.simTime = 0;
  machinery.update(DT, state);
  const halves = millHalves(state);
  assert.equal(halves.length, 6, 'six halves alive');
  for (let k = 0; k < 6; k++) {
    const half = halfBySlot(state, k);
    assert.ok(half, `slot ${k} present`);
    assert.equal(half.radius, THE_MILL.halfRadius, `slot ${k} collider radius is the half radius`);
    const dist = Math.hypot(half.pos.x - THE_MILL_GLOBAL_POS.x, half.pos.z - THE_MILL_GLOBAL_POS.z);
    assert.ok(Math.abs(dist - THE_MILL.ringRadius) < 1e-6, `slot ${k} sits on the ring`);
  }
});

test('half a turn later half 0 is opposite, and the open gap measures 68.5 wu', () => {
  const { state, machinery } = makeHarness();
  state.simTime = 30;
  machinery.update(DT, state);
  const h0 = halfBySlot(state, 0);
  assert.ok(Math.abs(h0.pos.x - (THE_MILL_GLOBAL_POS.x - THE_MILL.ringRadius)) < 1e-6,
    'half 0 sits at centre minus ring radius after half a turn');
  assert.ok(Math.abs(h0.pos.z - THE_MILL_GLOBAL_POS.z) < 1e-6, 'half 0 stays on the centreline');
  const h5 = halfBySlot(state, 5);
  const centreDist = Math.hypot(h5.pos.x - h0.pos.x, h5.pos.z - h0.pos.z);
  const gap = centreDist - 2 * THE_MILL.halfRadius;
  assert.ok(Math.abs(gap - 68.5) < 0.5, `open gap between half 5 and half 0 is 68.5 wu (got ${gap})`);
  // A seam (half 0 to half 1) is the 6 wu pinch the gap is not.
  const h1 = halfBySlot(state, 1);
  const seam = Math.hypot(h1.pos.x - h0.pos.x, h1.pos.z - h0.pos.z) - 2 * THE_MILL.halfRadius;
  assert.ok(Math.abs(seam - THE_MILL.seamGap) < 1e-6, `landed seams measure the seam gap (got ${seam})`);
});

function resolvedCollisionRadius(e) {
  const manifest = resolveCollisionProxyManifest(e);
  return manifest ? proxyOuterRadiusWu(manifest, e) : Number(e.physicsBody && e.physicsBody.radius);
}

test('halves collide as exact balls: no measured skin, vault clearance holds across a full turn', () => {
  const { state, machinery } = makeHarness();
  let minClearance = Infinity;
  for (const t of [0, 7.5, 15, 22.5, 30, 37.5, 45, 52.5]) {
    state.simTime = t;
    machinery.update(DT, state);
    for (let k = 0; k < 6; k++) {
      const half = halfBySlot(state, k);
      assert.ok(half, `slot ${k} present at t=${t}`);
      assert.equal(half.physicsBody.useMeasuredSkin, false, `slot ${k} opts out of the measured skin at t=${t}`);
      assert.equal(resolveCollisionProxyManifest(half), null,
        `slot ${k} resolves to the ball, not a proxy manifest, at t=${t}`);
      assert.ok(!String(half.data.collisionProxy || '').startsWith('skin:'),
        `slot ${k} carries no stamped skin id at t=${t}`);
      assert.equal(resolvedCollisionRadius(half), THE_MILL.halfRadius,
        `slot ${k} collision radius is the exact half radius at t=${t}`);
    }
    const h0 = halfBySlot(state, 0);
    const h5 = halfBySlot(state, 5);
    const clearance = Math.hypot(h5.pos.x - h0.pos.x, h5.pos.z - h0.pos.z)
      - resolvedCollisionRadius(h5) - resolvedCollisionRadius(h0);
    minClearance = Math.min(minClearance, clearance);
  }
  // Advertised entrance is 68.5 wu; allow 0.5 wu of float slack, never the
  // ~53 wu the measured common-rock outline used to leave at spawn.
  assert.ok(minClearance >= 68, `min 5-0 clearance across rotation is >= 68 wu (got ${minClearance})`);
});

test('a loose rock caught in a seam is ground into ore pods', () => {
  const { state, machinery, helpers, events } = makeHarness();
  state.simTime = 0;
  machinery.update(DT, state);
  const h1 = halfBySlot(state, 1);
  const h2 = halfBySlot(state, 2);
  const rock = helpers.spawnEntity({
    type: 'asteroid',
    radius: 12,
    pos: { x: (h1.pos.x + h2.pos.x) / 2, z: (h1.pos.z + h2.pos.z) / 2 },
    vel: { x: 0, z: 0 },
    data: {},
  });
  assert.ok(rock, 'the test rock spawns through the core spawner');
  for (let i = 0; i < 18; i++) {
    state.simTime += DT;
    machinery.update(DT, state);
  }
  assert.equal(rock.alive, false, 'the pinched rock is gone');
  assert.equal(events.ground.length, 1, 'one mill:ground fired');
  assert.equal(events.ground[0].rockId, rock.id, 'the ground event names the rock');
  assert.equal(events.ground[0].pods, 3, 'a radius-12 rock yields three pods');
  assert.equal(events.ground[0].ore, 9, 'three pods of 3 ore');
  const pods = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.originId === THE_MILL.id
      && e.data.commodityId === THE_MILL.orePerRock.commodityId,
  );
  assert.equal(pods.length, 3, 'three live ore pods carry the Mill stamp');
});

test('the player caught in a seam is ground on, and mill:grinding speaks', () => {
  const { state, machinery, player, events } = makeHarness();
  state.simTime = 0;
  machinery.update(DT, state);
  const h1 = halfBySlot(state, 1);
  const h2 = halfBySlot(state, 2);
  player.pos.x = (h1.pos.x + h2.pos.x) / 2;
  player.pos.z = (h1.pos.z + h2.pos.z) / 2;
  machinery.update(DT, state);
  assert.equal(events.grinding.length, 1, 'mill:grinding fired for the pinched player');
  assert.equal(player.alive !== false, true, 'the player is not removed by the grind');
});

test('leaving Ceres retires every half', () => {
  const { state, machinery } = makeHarness();
  state.simTime = 0;
  machinery.update(DT, state);
  assert.equal(millHalves(state).length, 6, 'six halves in Ceres');
  state.world.currentSectorId = 'sector_helios_prime';
  machinery.update(DT, state);
  assert.equal(millHalves(state).length, 0, 'no mill half is alive outside Ceres');
});

test('a dropped half map (save reload) adopts the live halves instead of duplicating', () => {
  const { state, machinery } = makeHarness();
  state.simTime = 0;
  machinery.update(DT, state);
  assert.equal(millHalves(state).length, 6, 'six halves after the first update');
  machinery._millHalves = new Map();
  machinery.update(DT, state);
  assert.equal(millHalves(state).length, 6, 'exactly six halves after adoption, no second ring');
});

function makeSaveHarness(h) {
  const save = Object.create(saveDefinition);
  save.state = h.state;
  save.bus = h.bus;
  save.registry = { get: () => null };
  save.helpers = h.helpers;
  save._restoring = false;
  return save;
}

function seamRock(h) {
  const h1 = halfBySlot(h.state, 1);
  const h2 = halfBySlot(h.state, 2);
  return h.helpers.spawnEntity({
    type: 'asteroid',
    radius: 12,
    pos: { x: (h1.pos.x + h2.pos.x) / 2, z: (h1.pos.z + h2.pos.z) / 2 },
    vel: { x: 0, z: 0 },
    data: {},
  });
}

test('pinch progress survives a real save/restore and pays the same ore', () => {
  const a = makeHarness();
  a.state.simTime = 0;
  a.machinery.update(DT, a.state);
  const rock = seamRock(a);
  assert.ok(rock, 'the part-pinched rock spawns through the core spawner');
  for (let i = 0; i < 12; i++) {
    a.state.simTime += DT;
    a.machinery.update(DT, a.state);
  }
  assert.notEqual(rock.alive, false, 'rock still alive after 12 ticks');
  assert.equal(a.events.ground.length, 0, 'no grind before the 0.25 s pinch completes');
  assert.ok(Number(rock.data.millPinchS) > 0.19 && Number(rock.data.millPinchS) < 0.21,
    `pinch seconds mirror onto the rock (got ${rock.data.millPinchS})`);

  // Real save seam: entity rows out, JSON round trip, fresh world in.
  const saved = makeSaveHarness(a)._serializeEntities({ carriers: new Map() });
  const rockRow = saved.persistent.find((r) => r.id === rock.id);
  assert.ok(rockRow, 'the part-pinched rock is kept by the save like a stunt body');
  assert.ok(Math.abs(Number(rockRow.data.millPinchS) - 12 * DT) < 0.01,
    `saved row carries the pinch seconds (got ${rockRow.data.millPinchS})`);
  const rows = JSON.parse(JSON.stringify(saved.persistent));

  const b = makeHarness();
  b.state.simTime = a.state.simTime;
  makeSaveHarness(b)._spawnPersistentEntities(rows, new Map());
  const restored = b.state.entityList.find(
    (e) => e && e.alive !== false && e.type === 'asteroid' && Number(e.data && e.data.millPinchS) > 0.15,
  );
  assert.ok(restored, 'the pinched rock restores with its pinch progress');
  // 12 ticks banked + 2 more is still short of 0.25 s; the grind must land
  // within 6 post-load ticks (total 18), paying the same ore as uninterrupted.
  for (let i = 0; i < 2; i++) {
    b.state.simTime += DT;
    b.machinery.update(DT, b.state);
  }
  assert.notEqual(restored.alive, false, 'restored rock not ground at 14 ticks total');
  assert.equal(b.events.ground.length, 0, 'no grind yet after restore');
  for (let i = 0; i < 4 && restored.alive !== false; i++) {
    b.state.simTime += DT;
    b.machinery.update(DT, b.state);
  }
  assert.equal(restored.alive, false, 'restored rock is ground within 6 post-load ticks');
  assert.equal(b.events.ground.length, 1, 'one mill:ground after restore');
  assert.equal(b.events.ground[0].pods, 3, 'same three pods as an uninterrupted grind');
  assert.equal(b.events.ground[0].ore, 9, 'same ore payout across save/restore');
});

test('an old-save rock (no pinch field) starts at zero, separation clears the mirror', () => {
  const h = makeHarness();
  h.state.simTime = 0;
  h.machinery.update(DT, h.state);
  const rock = seamRock(h);
  for (let i = 0; i < 5; i++) {
    h.state.simTime += DT;
    h.machinery.update(DT, h.state);
  }
  assert.ok(Number(rock.data.millPinchS) > 0, 'pinch seconds accrue on the rock');
  // Separation clears progress, exactly as the in-memory timer always did.
  rock.pos.x = THE_MILL_GLOBAL_POS.x;
  rock.pos.z = THE_MILL_GLOBAL_POS.z;
  h.state.simTime += DT;
  h.machinery.update(DT, h.state);
  assert.equal(rock.data.millPinchS, undefined, 'separation clears the saved pinch mirror');
  // Back in the seam with no field (the old-save shape): a full 0.25 s is owed.
  const h1 = halfBySlot(h.state, 1);
  const h2 = halfBySlot(h.state, 2);
  rock.pos.x = (h1.pos.x + h2.pos.x) / 2;
  rock.pos.z = (h1.pos.z + h2.pos.z) / 2;
  for (let i = 0; i < 14; i++) {
    h.state.simTime += DT;
    h.machinery.update(DT, h.state);
  }
  assert.notEqual(rock.alive, false, 'fieldless rock not ground before 0.25 s of fresh pinch');
  assert.equal(h.events.ground.length, 0, 'no grind for the fieldless rock yet');
  for (let i = 0; i < 3 && rock.alive !== false; i++) {
    h.state.simTime += DT;
    h.machinery.update(DT, h.state);
  }
  assert.equal(rock.alive, false, 'fieldless rock grounds after a full fresh pinch');
});
