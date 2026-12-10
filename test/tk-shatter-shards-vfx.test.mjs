import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { shatterFrozen } from '../src/combat/emergentPrimitives.js';
import { createBus } from '../src/core/eventBus.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { spawnShatterShards } from '../src/systems/hullFracture.js';
import { createFloorMarksSystem, FLOOR_MARK_KIND } from '../src/render/floorMarks.js';
import { vfx } from '../src/render/vfx.js';
import { QuarksVfxSystem } from '../src/render/vfx/quarksSystem.js';
import { FRAGMENT_FAMILY } from '../src/render/vfx/fragmentFamilies.js';

function fixture(t, arenaId) {
  const scene = new THREE.Scene();
  const bus = createBus();
  const victim = { id: 1, pos: { x: 12, z: -6 }, vel: { x: 30, z: 0 }, mass: 16, radius: 12, hull: 100 };
  const state = { tick: 1, simTime: 1, run: { arenaId }, world: {}, entityList: [victim] };
  const floor = createFloorMarksSystem(scene);
  floor.bindBus(bus, state);
  floor.setActive(arenaId === FOUNDRY_ARENA_ID);
  const fragments = new QuarksVfxSystem({ scene });
  const flashes = [];
  const owner = Object.assign(Object.create(vfx), {
    state, bus, _scene: scene, _subs: [],
    _weaponPresenter: { quarks: fragments },
    _weaponPresenterLocalizer: (x, z, out) => Object.assign(out, { x: x - 10, z: z + 10 }),
    _spawnSprite: (...args) => flashes.push(args),
  });
  owner._subscribe();
  t.after(() => { bus.clear(); floor.dispose(); fragments.dispose(); });
  const impact = (damage) => spawnShatterShards({
    state, bus, helpers: { spawnEntity: (spec) => spec },
  }, { victim, plan: shatterFrozen(victim, damage) });
  return { impact, floor, flashes, shards: fragments.crystalShards, fragments };
}

test('the live shatter receipt bursts six half-second crystal fragments, with an 80 ms flash', (t) => {
  const { impact, flashes, shards, fragments } = fixture(t, FOUNDRY_ARENA_ID);
  assert.equal(impact(101).length, 6);
  assert.equal(shards.particleNum, 6);
  assert.equal(shards.instancingGeometry.userData.fragmentFamily, FRAGMENT_FAMILY.CRYSTAL);
  for (const shard of shards.particles.slice(0, 6)) {
    assert.equal(shard.life, 0.5);
    assert.ok(Math.abs(Math.hypot(shard.position.x - 2, shard.position.z - 4) - 6) < 0.3);
  }
  assert.equal(flashes.length, 1);
  assert.deepEqual(flashes[0].slice(1, 5), [12, 1.2, -6, 0.08]);
  for (let frame = 0; frame < 31; frame++) fragments.update(1 / 60);
  assert.equal(shards.particleNum, 0);
});

test('the deck blooms frost only on shatter, then clears it after a second', (t) => {
  const { impact, floor, flashes, shards } = fixture(t, FOUNDRY_ARENA_ID);
  assert.equal(impact(80), null);
  assert.equal(shards.particleNum, 0);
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
  assert.equal(shards.particleNum, 6);
  assert.equal(flashes.length, 1);
  assert.equal(floor.ring.activeCount, 0);
});
