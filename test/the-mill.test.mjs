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
