import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { shatterFrozen } from '../src/combat/emergentPrimitives.js';
import { createSimulation } from '../src/core/sim.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { spawnShatterShards } from '../src/systems/hullFracture.js';
import { createFloorMarksSystem, FLOOR_MARK_KIND } from '../src/render/floorMarks.js';
import { vfx } from '../src/render/vfx.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { FRAGMENT_FAMILY } from '../src/render/vfx/fragmentFamilies.js';

function fixture(t, arenaId) {
  const scene = new THREE.Scene();
  const sim = createSimulation({ seed: 1 });
  t.after(() => sim.dispose());
  const { bus, state, helpers } = sim;
  const victim = { id: 1, pos: { x: 12, z: -6 }, vel: { x: 30, z: 0 }, mass: 16, radius: 12, hull: 100 };
  state.tick = state.simTime = 1;
  state.run = { arenaId };
  sim.spawn({ ...victim, type: 'ship' });
  const floor = createFloorMarksSystem(scene);
  floor.bindBus(bus, state);
  floor.setActive(arenaId === FOUNDRY_ARENA_ID);
  const fragments = createGpuParticlePool(scene, { fragments: true });
  const flashes = [];
  const owner = Object.assign(Object.create(vfx), {
    state, bus, _scene: scene, _subs: [],
    _leanEffects: fragments,
    _weaponPresenterLocalizer: (x, z, out) => Object.assign(out, { x: x - 10, z: z + 10 }),
    _spawnSprite: (...args) => flashes.push(args),
  });
  owner._subscribe();
  t.after(() => { bus.clear(); floor.dispose(); fragments.dispose(); });
  const impact = (damage) => spawnShatterShards({
    state, bus, helpers,
  }, { victim, plan: shatterFrozen(victim, damage) });
  return { impact, floor, flashes, shards: fragments.families.crystal, fragments };
}

test('the live shatter receipt bursts six half-second crystal fragments, with an 80 ms flash', (t) => {
  const { impact, flashes, shards, fragments } = fixture(t, FOUNDRY_ARENA_ID);
  assert.equal(impact(101).length, 6);
  fragments.advance(0);
  fragments.commit();
  assert.equal(shards.mesh.count, 6);
  assert.equal(shards.geometry.userData.fragmentFamily, FRAGMENT_FAMILY.CRYSTAL);
  for (let i = 0; i < 6; i++) {
    const pos = fragments.evaluate('crystal', i);
    assert.ok(Math.abs(Math.hypot(pos.x - 2, pos.z - 4) - 6) < 0.3);
  }
  fragments.advance(0.49);
  assert.equal(fragments.liveCount('crystal'), 6);
  assert.equal(flashes.length, 1);
  assert.deepEqual(flashes[0].slice(1, 5), [12, 1.2, -6, 0.08]);
  fragments.advance(0.02);
  assert.equal(fragments.liveCount('crystal'), 0);
});

test('the deck blooms frost only on shatter, then clears it after a second', (t) => {
  const { impact, floor, flashes, shards } = fixture(t, FOUNDRY_ARENA_ID);
  assert.equal(impact(80), null);
  assert.equal(shards.highWater, 0);
  assert.equal(flashes.length, 0);
  assert.equal(floor.ring.activeCount, 0);

  impact(101);
  const slot = floor.ring.active.indexOf(1);
  assert.equal(floor.ring.kind[slot], FLOOR_MARK_KIND.frost);
  assert.equal(floor.ring.worldX[slot], 12);
  assert.equal(floor.ring.worldZ[slot], -6);
  floor.ring.step(0.2);
  assert.equal(floor.ring.computeSlotVisual(slot, {}).alpha, 1);
  floor.ring.step(0.5);
  assert.ok(floor.ring.computeSlotVisual(slot, {}).alpha < 1);
  floor.ring.step(0.31);
  assert.equal(floor.ring.activeCount, 0);
});

test('open space still gets the crystal burst and flash', (t) => {
  const { impact, floor, flashes, shards } = fixture(t, null);
  impact(101);
  assert.equal(shards.highWater, 6);
  assert.equal(flashes.length, 1);
  assert.equal(floor.ring.activeCount, 0);
});
