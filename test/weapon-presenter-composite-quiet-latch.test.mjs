/**
 * #126 weapon-presenter-composite-quiet-latch — quiet all-pools residual skips
 * ageShield+a11y+setCamera+syncBolts+nearMiss+N pool.update; dirty-wake on
 * pool live / shields / fields.active / entityIndexVersion.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

import { FIELD_KINDS } from '../src/data/fields.js';
import {
  addShieldContact,
  clearShieldContacts,
  WeaponVfxPresenter,
} from '../src/render/weapons/index.js';

function makePresenter(state) {
  return new WeaponVfxPresenter({ scene: new THREE.Scene(), state });
}

function quietState(overrides = {}) {
  return {
    playerId: 1,
    simTime: 1,
    settings: { video: { motionReduce: false, flashReduce: false }, accessibility: {} },
    fields: { active: [] },
    entities: new Map([[1, { id: 1, alive: true, pos: { x: 0, z: 0 } }]]),
    entityList: [],
    entityIndex: {
      ready: true,
      version: 1,
      projectiles: [],
      __spacefaceEntityIndexV1: true,
    },
    ...overrides,
  };
}

test('composite quiet latch arms after first all-quiet update and skips residual', () => {
  clearShieldContacts();
  const state = quietState();
  const presenter = makePresenter(state);
  let boltBegins = 0;
  const origBegin = presenter.bolts.beginFrame.bind(presenter.bolts);
  presenter.bolts.beginFrame = (...args) => {
    boltBegins += 1;
    return origBegin(...args);
  };
  let dischargeUpdates = 0;
  const origDisc = presenter.discharges.update.bind(presenter.discharges);
  presenter.discharges.update = (...args) => {
    dischargeUpdates += 1;
    return origDisc(...args);
  };

  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true, 'arms composite latch');
  assert.equal(presenter.bolts._quietEmpty, true);

  assert.ok(boltBegins >= 1, 'first tick still runs syncBolts begin');
  assert.ok(dischargeUpdates >= 1, 'first tick still runs discharges.update');

  boltBegins = 0;
  dischargeUpdates = 0;
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(boltBegins, 0, 'latched ticks skip syncBolts begin');
  assert.equal(dischargeUpdates, 0, 'latched ticks skip discharges.update');
  assert.equal(presenter._presenterQuietEmpty, true);
  presenter.dispose();
  clearShieldContacts();
});

test('a particle-only burst can draw while the weapon presenter stays asleep', () => {
  clearShieldContacts();
  const state = quietState();
  const presenter = makePresenter(state);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true);

  let boltBegins = 0;
  const origBegin = presenter.bolts.beginFrame.bind(presenter.bolts);
  presenter.bolts.beginFrame = (...args) => {
    boltBegins += 1;
    return origBegin(...args);
  };

  const pool = createGpuParticlePool(presenter.scene, { fragments: true });
  pool.fragments.spawnMuzzle(0, 0.3, 0, 1, 0, 0, 2, true);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  pool.advance(1 / 60);
  pool.commit();
  assert.equal(boltBegins, 0);
  assert.equal(presenter._presenterQuietEmpty, true);
  assert.equal(pool.families.casing.mesh.count, 1);
  assert.ok(pool.families.shard.mesh.count > 0);
  pool.dispose();
  presenter.dispose();
  clearShieldContacts();
});

test('dirty-wake: addShieldContact wakes composite', () => {
  clearShieldContacts();
  const state = quietState();
  const presenter = makePresenter(state);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true);

  let disc = 0;
  const orig = presenter.discharges.update.bind(presenter.discharges);
  presenter.discharges.update = (...args) => {
    disc += 1;
    return orig(...args);
  };

  addShieldContact(1, 1, 0, 0, 1);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.ok(disc >= 1, 'shield contact wakes');
  assert.equal(presenter._presenterQuietEmpty, false);

  // Age out contacts. b65b2a52dc derives presenter dt from presented world time, so the
  // fixture clock must advance with each update or contacts never age.
  for (let i = 0; i < 40; i++) {
    state.simTime += 1 / 60;
    presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  }
  assert.equal(presenter._presenterQuietEmpty, true, 're-latches after shield drain');
  presenter.dispose();
  clearShieldContacts();
});

test('dirty-wake: fields.active push wakes (well path)', () => {
  clearShieldContacts();
  const active = [];
  const state = quietState({ fields: { active } });
  const presenter = makePresenter(state);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true);

  let wellUpdates = 0;
  const field = presenter.wellDistortion;
  const orig = field.update.bind(field);
  field.update = (...args) => {
    wellUpdates += 1;
    return orig(...args);
  };

  active.push({
    id: 'w1',
    kind: FIELD_KINDS.WELL,
    center: { x: 10, z: -4 },
    distortionRadius: 190,
    distortionStrength: 240,
  });
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.ok(wellUpdates >= 1, 'well push wakes composite + well sync');
  assert.equal(field.live, 1);
  assert.equal(presenter._presenterQuietEmpty, false);

  active.length = 0;
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(field.live, 0);
  assert.equal(presenter._presenterQuietEmpty, true);
  presenter.dispose();
  clearShieldContacts();
});

test('idle lanes and absent fields sleep, pooled wells wake in place even at a held clock', () => {
  clearShieldContacts();
  const state = quietState({ fields: undefined });
  const presenter = makePresenter(state);
  const field = presenter.wellDistortion;
  let bolts = 0, lenses = 0;
  const begin = presenter.bolts.beginFrame.bind(presenter.bolts);
  presenter.bolts.beginFrame = (...args) => { bolts++; return begin(...args); };
  const update = field.update.bind(field);
  field.update = (...args) => { lenses++; return update(...args); };
  const step = () => presenter.update(0, { state });
  function settled() {
    const before = [bolts, lenses];
    for (let i = 0; i < 5; i++) step();
    assert.deepEqual([bolts, lenses], before);
    assert.equal(field.mesh.count, 0);
  }
  try {
    step();
    settled();
    const row = { kind: FIELD_KINDS.LANE, center: { x: 4, z: 12 }, radius: 42, strength: 0 };
    state.fields = { active: [row] };
    step();
    settled();
    row.kind = FIELD_KINDS.WELL;
    settled();
    row.strength = 20;
    step();
    assert.equal(field.mesh.count, 1);
    state.settings.video.motionReduce = true;
    step();
    settled();
    state.settings.video.motionReduce = false;
    step();
    assert.equal(field.mesh.count, 1);
    state.fields.active[0] = { ...row, kind: FIELD_KINDS.CONE };
    step();
    settled();
    presenter.resetTransientMatter();
    step();
    settled();
    state.fields.active[0] = { ...row, radius: 91 };
    step();
    assert.equal(field.mesh.count, 1);
    assert.equal(field.radius.getX(0), 91);
  } finally {
    presenter.dispose();
    clearShieldContacts();
  }
});

test('a recycled projectile in the fallback list wakes the presenter without fields or an index', () => {
  clearShieldContacts();
  const row = { id: 99, type: 'projectile', alive: false, occupantGeneration: 1,
    pos: { x: 1, z: 2 }, prevPos: { x: 0, z: 0 },
    vel: { x: 10, z: 0 }, data: { weaponId: 'pulse-cannon' } };
  const state = quietState({ fields: undefined, entityIndex: null, entityList: [row] });
  const presenter = makePresenter(state);
  try {
    presenter.update(1 / 60, { state });
    assert.equal(presenter._presenterQuietEmpty, true);
    row.alive = true;
    row.occupantGeneration++;
    presenter.update(1 / 60, { state });
    assert.equal(presenter.projectileSample.count, 1);
  } finally {
    presenter.dispose();
    clearShieldContacts();
  }
});

test('dirty-wake: entityIndexVersion / projectiles lane wakes', () => {
  clearShieldContacts();
  const projectiles = [];
  const state = quietState({
    entityIndex: {
      ready: true,
      version: 3,
      projectiles,
      __spacefaceEntityIndexV1: true,
    },
  });
  const presenter = makePresenter(state);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true);

  let begins = 0;
  const orig = presenter.bolts.beginFrame.bind(presenter.bolts);
  presenter.bolts.beginFrame = (...args) => {
    begins += 1;
    return orig(...args);
  };

  state.entityIndex.version = 4;
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.ok(begins >= 1, 'index version bump wakes');
  // Empty projectiles → re-latch.
  assert.equal(presenter._presenterQuietEmpty, true);

  begins = 0;
  projectiles.push({
    id: 99, type: 'projectile', alive: true,
    pos: { x: 1, z: 2 }, prevPos: { x: 0, z: 0 },
    vel: { x: 10, z: 0 }, data: { weaponId: 'pulse-cannon' },
  });
  state.entityIndex.version = 5;
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.ok(begins >= 1, 'projectile push wakes');
  assert.equal(presenter._presenterQuietEmpty, false);

  projectiles.length = 0;
  state.entityIndex.version = 6;
  // Ribbon linger keeps live>0 for a few frames after release; drain then re-latch.
  for (let i = 0; i < 30; i++) presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter.ribbons.live, 0, 'ribbon linger drained');
  assert.equal(presenter._presenterQuietEmpty, true);
  presenter.dispose();
  clearShieldContacts();
});

test('dispose clears composite latch', () => {
  clearShieldContacts();
  const state = quietState();
  const presenter = makePresenter(state);
  presenter.update(1 / 60, { state, interpolationAlpha: 1 });
  assert.equal(presenter._presenterQuietEmpty, true);
  presenter.dispose();
  assert.equal(presenter._presenterQuietEmpty, false);
  clearShieldContacts();
});


test('world-boundary reset clears weapon transients while retaining hull history and live fields', () => {
  // 2c303c5c8d clips scars to real plate fragments: a bare Group has no triangles to seat
  // a mark on, so both receivers carry real plate meshes (target 1 for the durable scar,
  // target 2 where the transient hits land).
  const plate = (x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 8), new THREE.MeshBasicMaterial()); m.position.set(x, -0.45, 0); return m; };
  const state = quietState({ render: { meshes: new Map([[1, plate(0)], [2, plate(24)]]) } });
  const field = { id: 'well', kind: FIELD_KINDS.WELL, center: { x: 10, z: -4 },
    distortionRadius: 190, distortionStrength: 240 };
  state.fields.active.push(field);
  const projectiles = state.entityIndex.projectiles;
  projectiles.push({ id: 99, type: 'projectile', alive: true,
    pos: { x: 5, z: 0 }, prevPos: { x: 0, z: 0 }, vel: { x: 10, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_s' } });
  const presenter = makePresenter(state);
  const activeLights = new Set();
  bindNocturneScene(presenter.scene, {
    requestLight(request) {
      activeLights.add(request);
      return { id: request, registered: true };
    },
    registry: { unregister: request => activeLights.delete(request) },
  });
  try {
    presenter.retainHullMark(1, 0, 0.35, 0, 0, 1, 0, 'durable-scar');
    presenter.handleFire({ ownerId: 1, weaponId: 'wpn_pulse_laser_s' }, { x: 0, z: 0 }, 0);
    for (const weaponId of ['wpn_pulse_laser_s', 'wpn_railgun_m']) {
      presenter.handleHit({ weaponId, ownerId: 1, targetId: 2, pos: { x: 20, z: 0 },
        normal: { x: -1, z: 0 }, approach: { x: 1, z: 0 } }, false);
    }
    presenter.update(1 / 60, { state });
    assert.ok(presenter.discharges.mesh.count > 0);
    assert.ok(presenter.heavyImpacts.live > 0);
    assert.ok(presenter.scorches.live > 1);
    assert.ok(presenter.lights.live > 0);
    assert.ok(presenter.distortion.live > 0);
    assert.equal(presenter.bolts.live, 1);
    assert.equal(presenter.ribbons.live, 1);

    projectiles.length = 0;
    presenter.resetTransientMatter();
    assert.equal(presenter.discharges.mesh.count, 0);
    assert.equal(presenter.heavyImpacts.mesh.count, 0);
    assert.equal(presenter.bolts.mesh.count, 0);
    assert.equal(presenter.bolts.byEntity.size, 0);
    assert.equal(presenter.ribbons.live, 0);
    assert.equal(presenter.ribbons.geometry.drawRange.count, 0);
    assert.equal(presenter.ribbons.byEntity.size, 0);
    assert.equal(presenter.distortion.mesh.count, 0);
    assert.equal(presenter.wellDistortion.mesh.count, 0);
    assert.equal(presenter.lights.live, 0);
    assert.equal(activeLights.size, 0, 'old light registrations are released');
    assert.equal(presenter.scorches.live, 1, 'durable damage history survives transient cleanup');
    assert.equal(presenter.scorches.slots.find((slot) => slot.alive)?.scarId, 'durable-scar');
    assert.equal(state.fields.active[0], field, 'the authoritative field is retained');

    presenter.handleFire({ ownerId: 1, weaponId: 'wpn_pulse_laser_s' }, { x: 30, z: 0 }, 0);
    presenter.update(1 / 60, { state });
    assert.ok(presenter.discharges.mesh.count > 0, 'the cleared source pool can fire again');
    assert.equal(presenter.wellDistortion.live, 1, 'live field distortion is rebuilt from current state');
  } finally { presenter.dispose(); clearShieldContacts(); }
});
