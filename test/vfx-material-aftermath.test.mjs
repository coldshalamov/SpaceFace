import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { mining } from '../src/systems/mining.js';
import { vfx } from '../src/render/vfx.js';
import { createShardStreakCloud, resizeShardStreakCloud } from '../src/render/particleShards.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';

function fixture() {
  const solids = [], surfaces = [];
  const miner = { pos: { x: -20, z: 0 } };
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene);
  const system = Object.assign(Object.create(vfx), {
    _scene: scene, _leanEffects: pool, _burst: 1, _c0: new THREE.Color(), _c1: new THREE.Color(),
    _spawnLocalXZ: {}, state: { playerId: 1, simTime: 3 },
    helpers: { player: () => miner },
    _ent: () => miner,
    _posFrom: (p) => p.pos,
    _toLocalXZ: (x, z, out) => Object.assign(out, { x, z }),
    _spawnParticle: () => assert.fail('mineral matter uses lit solids and cutting heat uses the GPU spark family'),
    _spawnSprite: (...args) => surfaces.push(args),
    _flashLight() {}, _emitJuiceCue() {},
    _weaponPresenter: { quarks: {
      spawnMiningEjecta: (...args) => solids.push({ kind: 'ore', args }),
      spawnCollisionSpall: (...args) => solids.push({ kind: 'rock', args }),
      // The debris layer is now a SUPPORTING pass of the composed impact recipe rather than a
      // direct call: one contact fills an impact record and arcadeStructuralFx hands it to this
      // entry point. Recording by materialId keeps the assertions about MATTER, not about which
      // function happened to spawn it.
      emitFromImpact: (rec) => { solids.push({ kind: rec.materialId, args: [rec] }); return 1; },
    } },
  });
  return { system, pool, solids, surfaces };
}

test('mining contact feeds GPU sparks off the work face and delegates mineral mass to lit solids', (t) => {
  const { system, pool, solids, surfaces } = fixture();
  t.after(() => pool.dispose());
  system._onMiningTick({ pos: { x: 0, z: 0 }, oreType: 'iron', sourceEntityId: 1, targetId: 2 });
  // One contact, one composed recipe: the mineral yield AND the cut-face spall, which are
  // different materials, not the same burst emitted twice.
  assert.deepEqual(solids.map((s) => s.kind), ['ore', 'rock']);
  const ore = solids.find((s) => s.kind === 'ore');
  assert.ok(ore.args[3] < 0, 'chips leave the rock face toward the source, not through the rock');
  assert.equal(pool.liveCount('spark'), 5, 'the hot accent has its own bounded GPU family');
  for (let i = 0; i < 5; i++) {
    const velocityX = pool.families.spark.data[i * GPU_PARTICLE_RECORD_STRIDE + 4];
    assert.ok(velocityX < 0, 'each spark travels toward the miner');
  }
  assert.ok(surfaces.length >= 2, 'contact and evolving dust remain');
});

test('yield and asteroid fracture carry solid matter without duplicating it as luminous glitter', (t) => {
  const { system, pool, solids, surfaces } = fixture();
  t.after(() => pool.dispose());
  system._onMiningYield({ pos: { x: 4, z: 8 }, qty: 6 });
  system._onAsteroidShatter({ pos: { x: 4, z: 8 } }, false);
  assert.deepEqual(solids.map((s) => s.kind), ['ore', 'rock']);
  assert.equal(pool.liveCount('spark'), 0);
  assert.ok(surfaces.length >= 4, 'fracture contact and dust still articulate both events');
});

test('collection resolves through one native transfer from the pickup to the collector hull', (t) => {
  const { system, pool, surfaces } = fixture();
  const collector = { id: 1, alive: true, radius: 6, pos: { x: -20, z: 0 } };
  const pickup = { id: 2, alive: true, pos: { x: 8, z: 0 }, data: { kind: 'credits', amount: 2 } };
  system.state.entities = new Map([[collector.id, collector], [pickup.id, pickup]]);
  system.bus = createBus();
  system._subs = [];
  system._subscribe();
  t.after(() => {
    for (const off of system._subs) off();
    system._actionVfx?.dispose();
    pool.dispose();
  });

  const collectorSystem = Object.assign(Object.create(mining), { state: system.state, bus: system.bus });
  assert.equal(collectorSystem._collectPickupViaEvent(pickup, collector).accepted, 2);
  system.state.simTime += 0.12;
  system._actionVfx?.update(system.state);
  const action = system._actionVfx?.inspect();
  assert.equal(action?.instances.length, 1, 'the pickup produces one transfer effect');
  const [transfer] = action.instances;
  assert.equal(transfer.primitive, 'connection');
  assert.equal(transfer.id, collector.id);
  assert.deepEqual([transfer.sx, transfer.sz], [pickup.pos.x, pickup.pos.z]);
  assert.deepEqual([transfer.x, transfer.z], [collector.pos.x + collector.radius, collector.pos.z]);
  assert.ok(action.surfaces > 0, 'the approach and intake draw native transfer geometry');
  assert.equal(pool.liveCount('spark'), 0, 'collection does not emit a legacy spark burst');
  assert.equal(surfaces.length, 0, 'collection does not paint a second legacy flash or trail');
});

test('shared contact slivers have tapered folded depth and preserve the pooled buffer contract on resize', () => {
  const cloud = createShardStreakCloud(new THREE.Scene(), 4);
  for (const capacity of [4, 8]) {
    if (capacity !== 4) resizeShardStreakCloud(cloud, capacity);
    const geometry = cloud.geometry;
    geometry.computeBoundingBox();
    assert.ok(geometry.boundingBox.max.z > geometry.boundingBox.min.z, 'fold has real transverse depth');
    assert.equal(cloud.position.count, capacity);
    assert.equal(cloud.trailAxis.count, capacity);
    assert.ok(geometry.getAttribute('position').array.every(Number.isFinite));
  }
  assert.equal(cloud.material.forceSinglePass, true);
  cloud.geometry.dispose(); cloud.material.dispose();
});
