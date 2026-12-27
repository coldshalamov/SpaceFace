// fh2 damage stages on hull: ONE ladder (bodyDamageTier 60/30/10) drives the named body states
// (shipDamage + kestrelDamage share it), tierEmitRates keeps the particle rates, and damage
// emissions are capped to the DAMAGE_EMIT_CAP damaged hulls nearest the camera — through the
// live _emitDamageSmoke path, not a hand-fed flag.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import {
  BODY_TIER_CLEAN, BODY_TIER_FIRE, BODY_TIER_SMOKE, BODY_TIER_SPARKS,
  DAMAGE_EMIT_CAP, bodyDamageTier, tierEmitRates,
} from '../src/render/vfx/bodyHitRead.js';
import { damageStateFor as shipDamageStateFor, isAnimatedDamageState, attachDamageStateDriver } from '../src/render/ships/shipDamage.js';
import { damageStateFor as kestrelDamageStateFor } from '../src/render/ships/kestrelDamage.js';

test('the named body states fold onto the 60/30/10 ladder, identically in both drivers', () => {
  // Thresholds through the live tier function on live hull fractions.
  assert.equal(bodyDamageTier(61, 100), BODY_TIER_CLEAN, '61% clean');
  assert.equal(bodyDamageTier(60, 100), BODY_TIER_SMOKE, '60% begins');
  assert.equal(bodyDamageTier(31, 100), BODY_TIER_SMOKE);
  assert.equal(bodyDamageTier(30, 100), BODY_TIER_SPARKS);
  assert.equal(bodyDamageTier(11, 100), BODY_TIER_SPARKS);
  assert.equal(bodyDamageTier(10, 100), BODY_TIER_FIRE);
  assert.equal(bodyDamageTier(1, 100), BODY_TIER_FIRE);
  assert.equal(bodyDamageTier(0, 100), BODY_TIER_CLEAN, 'death has its own owner');

  for (const [frac, name] of [
    [1.0, 'operational'], [0.61, 'operational'],
    [0.60, 'damaged'], [0.45, 'damaged'], [0.31, 'damaged'],
    [0.30, 'critical'], [0.20, 'critical'], [0.11, 'critical'], [0.10, 'critical'], [0.01, 'critical'],
    [0, 'destruction'],
  ]) {
    assert.equal(shipDamageStateFor(frac), name, `shipDamage ${frac} -> ${name}`);
    assert.equal(kestrelDamageStateFor(frac), name, `kestrelDamage ${frac} -> ${name} (one driver, no second table)`);
  }

  const ship = (frac) => ({ hull: frac * 100, hullMax: 100 });
  assert.equal(isAnimatedDamageState(ship(0.6)), true, 'smoke tier flickers every frame');
  assert.equal(isAnimatedDamageState(ship(0.61)), false, 'clean hull pays no per-frame write');
  assert.equal(isAnimatedDamageState(ship(0)), false, 'dead hull is the death path');

  // FX-39 contract change. Old rule: source-less tier rates climbed the ladder
  // (smoke tier {9,0,0}, sparks {14,7,0}, fire {18,9,12}). New rule: hull tier alone
  // emits nothing at any tier — a generic hit cannot name a failed engine; rates
  // key off a confirmed failed port source instead.
  assert.deepEqual({ ...tierEmitRates(BODY_TIER_SMOKE) }, { smoke: 0, spark: 0, fire: 0 },
    'FX-39 new rule: smoke tier hull-only is quiet (old rule smoke: 9)');
  assert.deepEqual({ ...tierEmitRates(BODY_TIER_SPARKS) }, { smoke: 0, spark: 0, fire: 0 },
    'FX-39 new rule: sparks tier hull-only is quiet (old rule smoke: 14, spark: 7)');
  assert.deepEqual({ ...tierEmitRates(BODY_TIER_FIRE) }, { smoke: 0, spark: 0, fire: 0 },
    'FX-39 new rule: fire tier hull-only is quiet (old rule smoke: 18, spark: 9, fire: 12)');
  assert.deepEqual({ ...tierEmitRates(BODY_TIER_CLEAN) }, { smoke: 0, spark: 0, fire: 0 },
    'clean tier stays quiet under both rules');
  // Still true: a confirmed failed port still supplies rates, now by source not tier.
  assert.deepEqual(
    { ...tierEmitRates(BODY_TIER_CLEAN, { subsystemId: 'subsystem_drive', destroyed: true, fault: true, fuelFed: true, ageS: 1 }) },
    { smoke: 1, spark: 2, fire: 3 },
    'FX-39 new rule: fed faulting drive source supplies smoke/spark/fire regardless of hull tier');
});

test('the Hornet sheds and repairs its port marker with the wingtip', () => {
  const root = new THREE.Group();
  const lamp = side => Object.assign(new THREE.Mesh(), { name: 'Hull_LOD0_HOOK_NAV_' + side + '_1' });
  const pod = Object.assign(new THREE.Mesh(), { name: 'Hull_LOD0_MOTION_HORNET_TIPPOD_P_HOOK_SECONDARY_TIPPOD_Armor_1' });
  const port = lamp('PORT'), starboard = lamp('STARBOARD');
  attachDamageStateDriver(root, root, { navLights: [port, starboard], secondary: [pod] });
  for (const hull of [100, 40, 20, 5, 100]) {
    root.userData.updateDamageState({ id: 'hornet', hull, hullMax: 100 }, 0);
    assert.equal(port.visible, hull > 30);
    assert.equal(pod.visible, port.visible);
    assert.equal(starboard.visible, true);
  }
});

test('the ship body driver presents the folded states on real meshes', () => {
  const mat = () => new THREE.MeshStandardMaterial({ emissiveIntensity: 2 });
  const nav = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat());
  const armor = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat());
  const secondary = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat());
  const armorBaseZ = armor.position.z;
  const root = new THREE.Group();
  attachDamageStateDriver(root, new THREE.Group(), { navLights: [nav], secondary: [secondary], armor: [armor] });
  const tick = (frac) => root.userData.updateDamageState({ id: 't', hull: frac * 100, hullMax: 100 }, 0);

  tick(0.9);
  assert.equal(root.userData.damageState, 'operational');
  assert.equal(nav.material.emissiveIntensity, 2, 'clean hull keeps its lamps');
  tick(0.5);
  assert.equal(root.userData.damageState, 'damaged', '50% is the smoke tier = damaged');
  assert.ok(armor.position.z > armorBaseZ, 'damaged displaces armor');
  tick(0.2);
  assert.equal(root.userData.damageState, 'critical', '20% is the sparks tier = critical');
  assert.equal(secondary.visible, false, 'critical sheds the secondary part');
  tick(0.9);
  assert.equal(root.userData.damageState, 'operational', 'recovery restores (reversible)');
  assert.equal(secondary.visible, true);
});

// --- the emission cap, through the live _emitDamageSmoke path -------------------------------

function hull(id, x, frac) {
  return {
    id, type: 'ship', alive: true, team: 1,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 10,
    hull: frac * 100, hullMax: 100, flags: {},
  };
}

function makeHarness(hulls) {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 6, mass: 10, hull: 100, hullMax: 100,
  };
  const all = [player, ...hulls];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 10, 0);
  const state = {
    playerId: 1,
    mode: 'flight',
    entities: new Map(all.map((e) => [e.id, e])),
    entityList: all,
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, projectiles: [], ships: all },
    simTime: 1,
    tick: 60,
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: { scene, camera, viewport: { height: 720 }, interpolationAlpha: 1 },
    player: {
      heatZone: { active: false, center: { x: 0, z: 0 }, radius: 0, level: 0, untilS: 0, clearAfterS: 0 },
      nav: { autopilot: { active: false, target: null }, waypoint: null },
      tether: { phase: 'idle', targetId: null, active: false },
      masslineTelemetry: { payloadReleaseGhost: null },
    },
    lawSecurity: { customsWeir: null },
    fields: { active: [] },
    combat: { entities: {}, statusNextPendingSeq: 0 },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => player } });
  let spawned = 0;
  system._spawnParticle = () => { spawned += 1; };
  system._spawnProjectileTrailStreak = () => { spawned += 1; };
  return { system, state, count: () => spawned, reset: () => { spawned = 0; } };
}

test('only the 12 damaged hulls nearest the camera emit; the 13th is silent', () => {
  const far = hull(113, 130, 0.5);
  const hulls = [];
  for (let i = 1; i <= 12; i++) hulls.push(hull(100 + i, i * 10, 0.5));
  const { system, count, reset } = makeHarness([...hulls, far]);

  // Call the farthest hull FIRST: the cap is distance-ranked, not call-order.
  reset();
  system._emitDamageSmoke(far, 0.5, 0.05);
  assert.equal(count(), 0, '13th-nearest damaged hull emits nothing');

  reset();
  system._emitDamageSmoke(far, 0.5, 0.05);
  system._emitDamageSmoke(far, 0.5, 0.05);
  assert.equal(count(), 0, 'and stays silent on repeat calls');

  for (let i = 0; i < hulls.length; i++) {
    reset();
    system._emitDamageSmoke(hulls[i], 0.5, 0.05);
    assert.ok(count() > 0, `nearest-${i + 1} hull emits smoke (spawned ${count()})`);
  }

  // A clean hull nearer than all of them takes no slot: rank 13 damaged stays silent.
  const cleanNear = hull(200, 1, 1.0);
  const h2 = makeHarness([cleanNear, ...hulls, far]);
  h2.system._emitDamageSmoke(far, 0.5, 0.05);
  assert.equal(h2.count(), 0, 'clean hulls do not consume emission slots');
});

test('when a nearer hull recovers, the next damaged hull takes its emission slot', () => {
  const far = hull(113, 130, 0.5);
  const hulls = [];
  for (let i = 1; i <= 12; i++) hulls.push(hull(100 + i, i * 10, 0.5));
  const { system, count, reset } = makeHarness([...hulls, far]);

  system._emitDamageSmoke(far, 0.5, 0.05);
  assert.equal(count(), 0, 'rank 13 silent while all 12 nearer hulls are damaged');

  hulls[0].hull = 100; // nearest hull recovers to clean
  reset();
  system._emitDamageSmoke(far, 0.5, 0.05);
  assert.ok(count() > 0, 'rank 13 now emits — the freed slot goes to the next nearest');
});

test('dying wrecks keep their stage-4 smoke seam past the cap', () => {
  const hulls = [];
  for (let i = 1; i <= 13; i++) hulls.push(hull(100 + i, i * 10, 0.5));
  const { system, count, reset } = makeHarness(hulls);
  const wreck = {
    id: 900, type: 'wreck', alive: true, pos: { x: 5000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0.4,
    radius: 12, mass: 16, hull: 0, hullMax: 100,
  };
  system._emitDamageSmoke(wreck, 0.1, 0.05);
  assert.ok(count() > 0, 'dying-hull smoke is exempt from the ship cap');
  reset();
  system._emitDamageSmoke(hulls[12], 0.5, 0.05);
  assert.equal(count(), 0, 'while the 13th ship hull is still capped');
});

test('the cap constant is the brief budget', () => {
  assert.equal(DAMAGE_EMIT_CAP, 12);
});
