import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import { ForceParticleFlow } from '../src/render/vfx/forceParticleFlow.js';

import { projectileHitPayload } from '../src/core/physics.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { createFoundrySet, FOUNDRY_DECK_Y } from '../src/render/arenaSets/foundrySet.js';
import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';
import { vfx } from '../src/render/vfx.js';
import { createBus } from '../src/core/eventBus.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { createWeaponVfxPresenter } from '../src/render/weapons/presenter.js';

function combatVfxFixture(t, scene) {
  const pool = createGpuParticlePool(scene, { fragments: true });
  t.after(() => pool.dispose());
  const system = Object.assign(Object.create(vfx), {
    state: { entities: new Map(), playerId: 1, tick: 60, simTime: 1 },
    bus: createBus(), _scene: scene, _leanEffects: pool, _spawnLocalXZ: {},
    _trailStreakColor: new THREE.Color(),
    _toLocalXZ: (x, z, out) => Object.assign(out, { x, z }),
    _spawnParticle: () => assert.fail('the hot particle burst must use its GPU family'),
    _spawnSprite() {}, _eventLight() {}, _emitJuiceCue() {},
    _admitAndSpawnArcadeStructural() {}, _composeImpact() {},
  });
  return { system, pool };
}

test('weapon hits and deck contacts feed the bounded GPU spark family using the mounted Foundry plane', (t) => {
  const scene = new THREE.Scene();
  const hall = createFoundrySet(scene);
  t.after(() => hall.dispose());
  const { system, pool } = combatVfxFixture(t, scene);
  assert.deepEqual(pool.families.spark.material.uniforms.uGpFloor.value.toArray(), [FOUNDRY_DECK_Y, 1]);
  system._emitCombatContact = () => true;
  system._noteHullScarFromContact = () => {};
  const target = { id: 2, type: 'ship', pos: { x: 5, z: 0 }, vel: { x: 0, z: 0 } };
  system.state.entities.set(target.id, target);
  system._weaponPresenter = createWeaponVfxPresenter({ state: system.state, scene });
  t.after(() => system._weaponPresenter.dispose());
  const hit = projectileHitPayload({ id: 8, ownerId: 1, vel: { x: 300, z: 0 },
    data: { weaponId: 'wpn_autocannon_s', damage: 400 } }, target, { x: 4, z: 0 });
  system._onProjectileHit(hit);
  assert.equal(pool.liveCount('spark'), 24, 'the presenter route emits one bounded fan');
  pool.clear();

  system._onFloorLanding({ entityId: target.id, x: 0, y: FOUNDRY_DECK_Y, z: 0, speed: 100, mass: 140 });
  const lightContact = pool.liveCount('spark');
  const lightRadiance = pool.families.spark.data[16];
  pool.clear();
  system._onFloorLanding({ entityId: target.id, x: 0, y: FOUNDRY_DECK_Y, z: 0, speed: 100, mass: 210 });
  assert.equal(lightContact, 6);
  assert.equal(pool.liveCount('spark'), 9, '50% more mass at the same speed gives 50% more sparks');
  assert.ok(pool.families.spark.data[16] > lightRadiance, 'heavier contact starts at a higher radiance');
  hall.dispose();
  assert.deepEqual(pool.families.spark.material.uniforms.uGpFloor.value.toArray(), [0, 0]);
});

test('the kill lifecycle publishes the staged phased body across the kill delay, with no debris-ember burst', (t) => {
  // FX-41 (ae4a84d220) deleted the mass-scaled debris-ember burst (the old
  // 10 + 8*massScale spawnEmber fan) with director acceptance: kills now run
  // the staged ignition/rupture/debris/residue presentation instead.
  const scene = new THREE.Scene();
  const { system, pool } = combatVfxFixture(t, scene);
  system._explosions = new PhasedExplosionLifecycle();
  system._pendingDetonations = [];
  system._explosionRupture = new ExplosionRupture(scene);
  t.after(() => system._explosionRupture.dispose());
  system._noteKillHandoff = () => {};
  system._ensurePowerFx = () => null;
  for (const [id, mass] of [[2, 16], [3, 220]]) {
    const target = { id, type: 'ship', mass, radius: 12, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    system.state.entities.set(id, target);
    system._onKilled({ id, type: target.type, killerId: 1, pos: target.pos,
      presentation: buildKillPresentationReceipt(system.state, target, 1) });
    system.state.entities.delete(id);
    system.state.simTime += 1;
    system._updatePendingDetonations();
    const phases = [];
    system._explosions.update(1.1, (phase, entry) => { phases.push(phase); system._emitExplosionPhase(phase, entry); });
    pool.advance(1 / 60);
    pool.commit();
    assert.ok(phases.includes('ignition') && phases.includes('rupture') && phases.includes('debris'),
      `staged kill phases publish, got ${phases.join(',')}`);
    assert.ok(system._explosionRupture.activeCount > 0, 'rupture phase seats live rupture sheets');
    assert.equal(pool.families.ember.mesh.count, 0, 'FX-41 deleted the debris-ember burst at every mass');
    system._explosions.clear();
    pool.clear();
  }
});

const sample = flow => flow.system.particles.slice(0, flow.live).map(p => [
  p.position.x, p.position.y, p.position.z, p.life, p.size.x, p.size.y,
  p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w,
]);
const radius = p => Math.hypot(p.position.x, p.position.z);

test('first burst uploads immediately and zero dt preserves that first visible frame', () => {
  const scene = new THREE.Scene();
  const f = new ForceParticleFlow(scene, { capacity: 8 });
  try {
    assert.equal(f.batch.geometry.instanceCount, 0);
    assert.equal(f.emit({ kind: 'well', x: 120, z: -80, count: 3, seed: 2 }), 3);
    assert.equal(f.batch.geometry.instanceCount, 3, 'draw count is ready before the next update');
    assert.equal(f.renderer.visible, true);
    const offsets = f.batch.geometry.getAttribute('offset');
    const p = f.system.particles[0];
    assert.equal(offsets.getX(0), Math.fround(p.position.x));
    assert.equal(offsets.getZ(0), Math.fround(p.position.z));
    const before = sample(f);
    f.update(0);
    assert.deepEqual(sample(f), before);
    assert.equal(p.age, 0);
    assert.equal(f.batch.geometry.instanceCount, 3);
  } finally { f.dispose(); }
});

test('a long frame advances every transport substep but packs only the final picture', () => {
  const scene = new THREE.Scene();
  const flow = new ForceParticleFlow(scene, { capacity: 12 });
  const stepped = new ForceParticleFlow(scene, { capacity: 12 });
  try {
    const event = { kind: 'well', x: 14, z: -8, radius: 65, seed: 92, count: 6, life: 1.5 };
    flow.emit(event);
    stepped.emit(event);
    const pack = flow.batch.update.bind(flow.batch);
    let packs = 0;
    flow.batch.update = () => { packs++; pack(); };

    const elapsed = 0.35;
    const maxStep = 0.1;
    flow.update(elapsed);
    assert.equal(packs, 1);
    for (const dt of [maxStep, maxStep, maxStep, elapsed - maxStep - maxStep - maxStep]) stepped.update(dt);
    assert.deepEqual(sample(flow), sample(stepped));
    const attrs = flow.batch.geometry.attributes;
    const { aFlowShape, aFlowTail, aFlowMid } = attrs;
    assert.deepEqual([aFlowShape.offset, aFlowTail.offset, aFlowMid.offset], [0, 4, 7]);
    for (const name of ['offset', 'size', 'rotation', 'color', 'uvTile', 'aFlowShape', 'aFlowTail', 'aFlowMid']) {
      assert.ok(attrs[name].data === flow.flowStream, name + ' shares the transport upload');
    }
    assert.deepEqual(flow.flowStream.array, stepped.flowStream.array);
    assert.equal(flow.batch.geometry.instanceCount, 6);
    assert.deepEqual(flow.flowStream.updateRanges, [{ start: 0, count: 6 * 25 }]);
    for (let i = 0; i < flow.live; i++) {
      const particle = flow.system.particles[i];
      for (const name of ['offset', 'size', 'rotation', 'color']) {
        const v = name === 'offset' ? particle.position : particle[name];
        const a = attrs[name];
        assert.equal(a.getX(i), Math.fround(v.x));
        assert.equal(a.getY(i), Math.fround(v.y));
        assert.equal(a.getZ(i), Math.fround(v.z));
        if (a.itemSize === 4) assert.equal(a.getW(i), Math.fround(v.w));
      }
      assert.equal(attrs.uvTile.getX(i), Math.fround(particle.uvTile));
    }

    flow.update(0.35, { deferUpload: true });
    assert.equal(packs, 1);
    flow.publish();
    assert.equal(packs, 2);
    flow.update(1.5);
    assert.equal(packs, 3);
    assert.equal(flow.batch.geometry.instanceCount, 0);
    assert.equal(flow.renderer.visible, false);
  } finally { flow.dispose(); stepped.dispose(); }
});

test('seeded Quarks transport varies by event and ordinal, reuses bounded particle objects', () => {
  const scene = new THREE.Scene();
  const a = new ForceParticleFlow(scene, { capacity: 12 });
  const b = new ForceParticleFlow(scene, { capacity: 12 });
  try {
    const cached = new Set(a.system.particles);
    const event = { kind: 'heat', x: 0, z: 0, seed: 482, count: 24, radius: 18 };
    assert.equal(a.emit(event), 12);
    assert.equal(b.emit(event), 12);
    assert.equal(a.emit(event), 0);
    a.update(0.05); b.update(0.05);
    assert.equal(a.system.particles[0].age, 0.05, 'first update advances exactly once');
    assert.deepEqual(sample(a), sample(b));
    assert.notDeepEqual(sample(a)[0], sample(a)[1], 'individual parcels have stable different trajectories');
    b.clear(); b.emit({ ...event, seed: 483 }); b.update(0.05);
    assert.notDeepEqual(sample(a), sample(b));
    a.update(3.5);
    assert.equal(a.live, 0, 'a time jump retires all particles rather than advancing only .1 seconds');
    a.emit(event);
    assert.ok(a.system.particles.every(p => cached.has(p)));
    assert.equal(a.batch.maxParticles, 12);
    assert.equal(a.renderer.batches.length, 1);
  } finally { a.dispose(); b.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('families follow their actual force and tool footprint, not shared radial expansion', () => {
  const scene = new THREE.Scene();
  const f = new ForceParticleFlow(scene, { capacity: 24 });
  try {
    for (const kind of ['well', 'repulsor', 'cone', 'skim', 'seed', 'heat', 'current', 'repair', 'transfer']) {
      f.clear(); f.emit({ kind, x: 0, z: 0, radius: 40, halfAngle: 0.04, halfWidth: 0.3, seed: 66, life: 1.2, count: 16 });
      const before = radius(f.system.particles[0]);
      for (let step = 0; step < 6; step++) {
        f.update(0.05);
        for (let i = 0; i < f.live; i++) {
          const p = f.system.particles[i];
          assert.ok(sample(f)[i].every(Number.isFinite));
          assert.ok(p.size.x > p.size.y * 7, 'parcels remain streaks rather than square sparks');
          if (kind === 'cone') assert.ok(Math.abs(p.position.z) <= p.position.x * Math.tan(0.04) + 1e-7);
          if (kind === 'skim') assert.ok(Math.abs(p.position.z) < 0.3);
        }
      }
      const after = radius(f.system.particles[0]);
      if (['well', 'seed', 'repair'].includes(kind)) assert.ok(after < before, `${kind} converges`);
      else assert.ok(after > before, `${kind} transports away from its source`);
    }
  } finally { f.dispose(); }
});

test('pause, reduced motion and flash preserve lifetime and floating origin contracts', () => {
  const scene = new THREE.Scene();
  const f = new ForceParticleFlow(scene, { capacity: 4 });
  try {
    f.emit({ kind: 'well', x: 12, z: 44, seed: 71, life: 1, count: 2 });
    f.update(0.1);
    const frozen = sample(f), p = f.system.particles[0], age = p.age;
    for (const dt of [0, -1, NaN]) f.update(dt);
    assert.deepEqual(sample(f), frozen);
    assert.equal(p.age, age);
    const bright = p.color.x;
    f.update(0.1, { reducedMotion: true, reducedFlash: true });
    assert.deepEqual(sample(f), frozen, 'reduced motion freezes size and orientation as well as transport');
    assert.deepEqual([p.position.x, p.position.y, p.position.z], frozen[0].slice(0, 3));
    assert.ok(p.color.x < bright * 0.5);
    assert.ok(p.age > age, 'reduced motion still permits finite retirement');
    const beforeShift = p.position.clone();
    f.reproject(-800, 350);
    f.update(0.05, { reducedMotion: true });
    assert.equal(p.position.x, beforeShift.x - 800);
    assert.equal(p.position.z, beforeShift.z + 350);
    f.update(3.1, { reducedMotion: true });
    assert.equal(f.live, 0);
    assert.equal(f.renderer.visible, false);
    f.dispose(); f.dispose();
    assert.equal(f.emit({ kind: 'heat', x: 0, z: 0 }), 0);
  } finally { f.dispose(); }
});

test('a rupture seats the solid batch in the same clock, preserving pause and rebase without per-frame uploads', () => {
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { fragments: true });
  try {
    pool.fragments.spawnExplosion(0, 0, 0, 20, { radius: 18, seed: 112 });
    pool.advance(0);
    pool.commit();
    const before = pool.evaluate('metal', 0);
    assert.equal(before.age, 0);
    const uploads = pool.stats.uploadFloats;
    pool.advance(0.1);
    pool.commit();
    const moving = pool.evaluate('metal', 0);
    assert.notEqual(moving.x, before.x);
    assert.notEqual(moving.roll, before.roll);
    pool.advance(0);
    pool.reproject(120, -50);
    pool.commit();
    const after = pool.evaluate('metal', 0);
    assert.equal(after.age, moving.age);
    assert.equal(after.x, moving.x + 120);
    assert.equal(after.z, moving.z - 50);
    assert.equal(pool.stats.uploadFloats, uploads);
    pool.clear();
    assert.equal(pool.fragments.count(), 0);
    assert.ok(pool.fragments.families.every(f => f.mesh.count === 0));
  } finally { pool.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('goo creeps, stretches upward and rejoins with a thicker cooling neck, distinct from inward repair', () => {
  const scene = new THREE.Scene(), f = new ForceParticleFlow(scene, { capacity: 4 });
  const event = { kind: 'goo', x: 0, y: 0.8, z: 0, radius: 70, seed: 19, count: 1, life: 2 };
  try {
    f.emit(event);
    const p = f.system.particles[0], life = p.life, initial = sample(f)[0];
    const startColor = p.color.y;
    f.clear(); f.emit({ ...event, age: life * 0.5 });
    const lifted = sample(f)[0];
    assert.ok(lifted[1] > initial[1] + 2, 'a lifted parcel visibly clears its surface');
    assert.ok(lifted[4] > initial[4] * 1.5 && lifted[5] < initial[5], 'viscosity stretches and narrows the neck');
    assert.ok(initial[5] > initial[4] * 0.15, 'matter is thicker than an energy filament');
    f.clear(); f.emit({ ...event, age: life * 0.97 });
    const rejoined = sample(f)[0], last = f.system.particles[0];
    assert.ok(rejoined[1] < initial[1] + 0.1, 'the parcel settles back instead of becoming an outward spark');
    assert.ok(Math.hypot(rejoined[0], rejoined[2]) > Math.hypot(initial[0], initial[2]), 'slow creep stays distinct from repair convergence');
    assert.ok(last.color.y < startColor && last.color.w < 0.02, 'rejoined material cools and retires');
    f.clear(); f.emit({ ...event, kind: 'repair', age: life * 0.5 });
    assert.notDeepEqual(sample(f)[0], lifted);
  } finally { f.dispose(); }
});

test('absolute-age emission matches stepped transport and publishes one shared batch after sampling', () => {
  const scene = new THREE.Scene(), a = new ForceParticleFlow(scene, { capacity: 12 }),
    b = new ForceParticleFlow(scene, { capacity: 12 });
  try {
    for (const kind of ['well', 'goo']) {
      const event = { kind, x: 14, z: -8, radius: 65, seed: 92, count: 6, life: 1.5 };
      a.clear(); b.clear(); a.emit(event); a.update(0.25);
      assert.equal(b.emit({ ...event, age: 0.25, deferUpload: true }), 6);
      assert.equal(b.batch.geometry.instanceCount, 0, 'several fields can share one final upload');
      b.publish();
      assert.equal(b.batch.geometry.instanceCount, 6);
      const sampled = sample(b);
      for (const [i, values] of sample(a).entries()) values.forEach((v, j) => {
        assert.ok(Math.abs(v - sampled[i][j]) < 1e-9, `sampled ${kind} component ${j} matches native integration`);
      });
      b.clear();
      assert.equal(b.emit({ ...event, age: 2 }), 0, 'expired sampled parcels are returned to the pool');
      assert.equal(b.live, 0); assert.equal(b.renderer.visible, false);
    }
  } finally { a.dispose(); b.dispose(); }
});

test('field transport packs once after advancing and emitting, with the same particle output', () => {
  const state = {
    simTime: 0,
    // Skim: the folded-surface field presenter still owns its particle transport (Pull moved to the kit).
    fields: { active: [{ id: 'test-well', kind: 'sheet', center: { x: 2, z: 4 }, dir: { x: 1, z: 0 }, halfWidth: 40, radius: 95, strength: 60 }] },
    settings: { video: {}, accessibility: {} },
  };
  const reference = new FieldForcePresentation(new THREE.Scene());
  const current = new FieldForcePresentation(new THREE.Scene());
  reference.particleOptions.deferUpload = false;
  const countPublicationWork = ({ particles }) => {
    const calls = { batch: 0, shape: 0, builtInstances: 0 };
    const packBatch = particles.batch.update.bind(particles.batch);
    const packShape = particles._publishShape.bind(particles);
    particles.batch.update = () => {
      calls.batch++;
      calls.builtInstances += particles.live;
      packBatch();
    };
    particles._publishShape = () => { calls.shape++; packShape(); };
    return calls;
  };
  const a = reference.particles;
  const b = current.particles;
  const snapshot = (flow) => {
    const geometry = flow.batch.geometry;
    const stream = flow.flowStream;
    const rows = stream.array.slice(0, geometry.instanceCount * stream.stride);
    return { rows, count: geometry.instanceCount, visible: flow.renderer.visible, particles: sample(flow),
      state: flow.system.particles.slice(0, flow.live).map((p) => [p.age, ...p.forceKinematics]),
      light: { ...flow.contactLight } };
  };
  try {
    for (const owner of [reference, current]) owner.update(0, state);
    state.simTime = 0.24;
    for (const owner of [reference, current]) owner.update(0.24, state);
    assert.ok(b.live > 0);
    assert.deepEqual(snapshot(b), snapshot(a));

    const baseline = countPublicationWork(reference);
    const deferred = countPublicationWork(current);
    state.simTime = 0.49;
    for (const owner of [reference, current]) owner.update(0.25, state);
    assert.equal(baseline.batch, 2, 'the transport and the new field emission each publish once');
    assert.equal(deferred.batch, 1);
    assert.equal(baseline.shape, 2);
    assert.equal(deferred.shape, 1);
    assert.ok(deferred.builtInstances < baseline.builtInstances);
    assert.deepEqual(snapshot(b), snapshot(a));

    state.fields.active = [];
    for (const dt of [0.05, 0, 0.18, 0.33, 0.25]) {
      state.simTime += dt;
      for (const owner of [reference, current]) owner.update(dt, state);
      assert.deepEqual(snapshot(b), snapshot(a));
    }
    assert.equal(b.live, 0);
  } finally { reference.dispose(); current.dispose(); }
});

test('environment snapshots never invent contacts outside the surface footprint', () => {
  const scene = new THREE.Scene(), a = new ForceParticleFlow(scene, { capacity: 8 }),
    b = new ForceParticleFlow(scene, { capacity: 8 });
  const event = { kind: 'cone', x: 0, z: 0, radius: 40, halfAngle: 0.04, seed: 66, count: 8, life: 1.2 };
  try {
    a.emit(event);
    // A snapshot body far outside the parcel path contributes a snapshot but no deflection.
    b.emit({ ...event, environment: { count: 1, records: [
      { x: 500, z: 500, radius: 4, vx: 0, vz: 0, material: 1, strength: 1 }] } });
    a.update(0.1); b.update(0.1);
    assert.equal(b.system.particles[0].forceContactCount, 1);
    assert.deepEqual(sample(b), sample(a), 'distant bodies leave the transported pose untouched');
    b.clear(); b.emit(event);
    assert.equal(b.system.particles[0].forceContactCount, 0, 'a later emit without an environment carries no stale contacts');
  } finally { a.dispose(); b.dispose(); }
});
