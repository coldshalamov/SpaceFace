import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import { EVENT_LIGHT_GAIN } from '../src/render/vfxColorLightDirector.js';

import { vfx } from '../src/render/vfx.js';
import { RICOCHET_COS_LIMIT, resolveRicochet } from '../src/render/vfx/handlers/shared.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import {
  BOLT_VARIANT,
  EnergyBoltPool,
  FLIGHT_MODE,
  HULL_SCORCH_CAPACITY,
  HullScorchPool,
  WEAPON_LIGHT_POOL_SIZE,
  WeaponLightPool,
  WeaponVfxPresenter,
  heatForWeaponVariant,
  resolveWeaponRecipe,
  scorchHeatForAge,
} from '../src/render/weapons/index.js';

test('kinetic and rail recipes resolve to sharpened Mach-tracer flight', () => {
  const auto = resolveWeaponRecipe('wpn_autocannon_m');
  assert.equal(auto.flight.mode, FLIGHT_MODE.ENERGY_CARD);
  assert.equal(auto.flight.boltVariant, BOLT_VARIANT.KINETIC);
  assert.ok(auto.flight.dashLength >= 9, `autocannon dash ${auto.flight.dashLength}`);
  assert.ok(auto.flight.width <= 1.1, `autocannon width ${auto.flight.width}`);
  assert.ok(auto.flight.intensity >= 2.2, `autocannon intensity ${auto.flight.intensity}`);
  assert.ok(auto.flight.pixelFloor >= 10, 'Mach tracer stays readable at combat distance');
  assert.ok(auto.flight.ribbonWidth <= 0.2, 'tracer wake is a needle, not a tube');

  const rail = resolveWeaponRecipe('wpn_railgun_m');
  assert.equal(rail.flight.boltVariant, BOLT_VARIANT.RAIL);
  assert.ok(rail.flight.dashLength >= 20, `rail dash ${rail.flight.dashLength}`);
  assert.ok(rail.flight.width <= 0.8, `rail width ${rail.flight.width}`);
  // 697c69f65 re-tuned the needle 4.2→1.85: the contract is the Look's bloom threshold
  // (1.0 — docs/visual-assets/LOOK.md), so the rail core still reads as a lamp.
  assert.ok(rail.flight.intensity > 1.0, `rail intensity ${rail.flight.intensity} clears the bloom threshold`);

  const siege = resolveWeaponRecipe('wpn_siege_lance_l');
  // The same rebuild made siege the fat lance (boltVariant SIEGE, shaft ~6x the rail needle),
  // not the longer needle it was — reach now belongs to the rail.
  assert.ok(siege.flight.width >= 4 && siege.flight.width > rail.flight.width,
    `siege lance carries a heavier shaft than the rail needle (siege ${siege.flight.width} vs rail ${rail.flight.width})`);
  assert.ok(siege.muzzle.lightPeak > rail.muzzle.lightPeak, 'siege seats harder light');
  assert.ok(rail.muzzle.lightDistance >= 20, 'rail light rakes nearby crags');
});

test('bolt shader carries Mach-tracer cores for kinetic and rail', () => {
  const pool = new EnergyBoltPool(null, { capacity: 2 });
  const frag = pool.material.fragmentShader;
  const kinetic = frag.slice(frag.indexOf('vVariant < 2.5'), frag.indexOf('vVariant < 3.5'));
  const rail = frag.slice(frag.indexOf('vVariant < 3.5')).split('} else')[0];
  assert.match(kinetic, /diamonds = .*uBoltFlicker.*boltWave.*boltClock/, 'kinetic shock-diamond flicker');
  assert.match(kinetic, /needle = core \* core;\s*body = .*needle.*diamonds/, 'kinetic needle core');
  assert.match(rail, /needle = pow\(.*across.*10\.0\)/, 'rail white-hot needle');
  assert.match(rail, /halo = pow\(.*across.*2\.6\)[\s\S]*body = .*needle.*halo/, 'rail ionized halo');
  pool.dispose();
});

test('molten scars live in a 96-slot ring and carry blackbody heat', () => {
  assert.equal(HULL_SCORCH_CAPACITY, 96, 'W2-3 lasting enemy scars: the ring grew to 96 slots');
  const pool = new HullScorchPool(null);
  assert.equal(pool.capacity, 96);
  assert.equal(pool.slots.length, 96);
  for (let i = 0; i < 40; i++) {
    pool.spawn({
      targetId: null, localX: i, localY: 0.3, localZ: 0,
      nx: 0, ny: 1, nz: 0, width: 1.8, height: 1.15, life: 5, opacity: 1, heat: 1,
    });
  }
  assert.equal(pool.slots.filter((s) => s.alive).length, 40, 'the 96-slot ring holds the whole fight before evicting');
  const live = pool.update(0.016, null);
  assert.equal(live, 40);
  assert.equal(pool.mesh.count, 40);
  const heat = pool.size.getW(0);
  assert.ok(heat > 0.9 && heat <= 1, `fresh scar runs white-hot, got ${heat}`);
  assert.match(pool.material.fragmentShader, /scorchBlackbody/);
  pool.dispose();
});

test('scorch heat cools monotonically from white-hot to charcoal', () => {
  assert.equal(scorchHeatForAge(0, 5, 1), 1);
  const samples = [0, 0.5, 1, 2, 3, 4, 4.9].map((age) => scorchHeatForAge(age, 5, 1));
  for (let i = 1; i < samples.length; i++) {
    assert.ok(samples[i] < samples[i - 1], `heat falls: ${samples.join(',')}`);
  }
  assert.ok(samples[samples.length - 1] < 0.05, 'scars end as cold charcoal');
  assert.equal(heatForWeaponVariant('thermal-bolt'), 1.0);
  assert.equal(heatForWeaponVariant('concussion-slug'), 0.9);
  assert.ok(heatForWeaponVariant('pulse-bolt') < 0.8, 'pulse leaves a warm sting, not a forge mark');
  assert.equal(heatForWeaponVariant('unknown-dialect'), 0.8);
});

test('resolveRicochet skips only the acute grazing band', () => {
  assert.equal(RICOCHET_COS_LIMIT, 0.38);
  assert.equal(resolveRicochet(1, 0, -1, 0), null, 'head-on hits dig in');
  assert.equal(resolveRicochet(0, 0, 0, 1), null, 'degenerate approach never skips');
  assert.equal(resolveRicochet(0, 0, 0, 0), null, 'degenerate normal never skips');
  assert.equal(resolveRicochet(0.97, 0.24, 0, 1), null, 'separating contacts never skip');
  const graze = resolveRicochet(0.97, -0.24, 0, 1);
  assert.ok(graze, 'a 14-degree kiss of the plate skips');
  assert.ok(Math.abs(graze.rx - 0.97) < 0.02, `mirror x ${graze.rx}`);
  assert.ok(Math.abs(graze.rz - 0.24) < 0.02, `mirror z ${graze.rz}`);
  assert.ok(Math.abs(Math.hypot(graze.rx, graze.rz) - 1) < 1e-9, 'skip direction is unit');
  const scratch = { rx: 0, rz: 0, graze: 0 };
  assert.strictEqual(resolveRicochet(0.97, -0.24, 0, 1, scratch), scratch, 'hot path reuses scratch');
});

// Weapon flashes are requests to the shared dynamic pool; a fake runtime captures what is asked.
function captureLightRequests(scene) {
  const asked = [];
  bindNocturneScene(scene, {
    requestLight: (request) => { asked.push({ ...request }); return { registered: true, id: `dyn:${asked.length}` }; },
    registry: { unregister() {} }, shiftLights() {},
  });
  return asked;
}

test('weapon flashes become pool requests, are tracked until their ttl, and clear', () => {
  const scene = new THREE.Scene();
  const asked = captureLightRequests(scene);
  const pool = new WeaponLightPool(scene);
  assert.ok(pool.spawn({ x: 0, y: 0.4, z: 0, color: '#fff', intensity: 3, distance: 14, life: 1, priority: 0.9 }));
  assert.ok(pool.spawn({ x: 1, y: 0.4, z: 0, color: '#fff', intensity: 3, distance: 14, life: 1, priority: 0.8 }));
  assert.equal(pool.live, 2);
  assert.equal(asked.length, 2);
  assert.equal(asked[0].ttl, 1);
  assert.equal(asked[0].priority, 0.9);
  pool.update(2.0);
  assert.equal(pool.live, 0);
  pool.spawn({ x: 3, y: 0.4, z: 0, color: '#fff', intensity: 5, distance: 20, life: 1, priority: 1 });
  pool.clear();
  assert.equal(pool.live, 0);
  pool.dispose();
});

test('weapon muzzle light retains the resolved socket height', () => {
  let height = 0;
  const heightScene = new THREE.Scene();
  const heightAsked = captureLightRequests(heightScene);
  const presenter = new WeaponVfxPresenter({ scene: heightScene,
    helpers: { socketWorldPose: () => ({ x: 5, y: height, z: 6, forwardX: 1, forwardY: 0, forwardZ: 0 }) } });
  presenter.state = { playerId: 'pilot', entities: new Map(), settings: {}, render: { meshes: new Map() } };
  try {
    for (const y of [0, 2, -2, undefined, NaN]) {
      height = y;
      assert.equal(presenter.handleFire({ weaponId: 'wpn_autocannon_m', ownerId: 'pilot' }, { x: 5, z: 6 }, 0), true);
      assert.equal(heightAsked.at(-1).y, Number.isFinite(y) ? y : 0.4);
      presenter.lights.clear();
    }
    for (const y of [undefined, NaN]) {
      presenter.lights.spawn({ y });
      assert.equal(heightAsked.at(-1).y, 0.4);
      presenter.lights.clear();
    }
  } finally { presenter.dispose(); }
});

test('presenter seats heavy hits with harder light and culls off-table skirmish light', () => {
  const fire = (weaponId, targetId, pos) => {
    const hitScene = new THREE.Scene();
    const asked = captureLightRequests(hitScene);
    const presenter = new WeaponVfxPresenter({ scene: hitScene });
    // FX-37B (c0f8ab5711): scars seat on the attached hull plate, so the foe
    // needs its presentation mesh at the struck surface like the live game.
    const foeMesh = new THREE.Group();
    foeMesh.position.set(pos.x + 8, 0, pos.z);
    hitScene.add(foeMesh);
    presenter.state = {
      playerId: 'pilot',
      entities: new Map([
        ['pilot', { id: 'pilot', pos: { x: 0, z: 0 } }],
        [targetId, { id: targetId, type: 'ship', pos: { x: pos.x + 8, z: pos.z }, radius: 8 }],
      ]),
      settings: {},
      render: { meshes: new Map([[targetId, foeMesh]]) },
    };
    presenter.handleHit({
      weaponId, targetId, pos, normal: { x: -1, z: 0 }, approach: { x: 1, z: 0 },
    }, false);
    const peaks = asked.map((r) => r.intensity / EVENT_LIGHT_GAIN);
    const scar = presenter.scorches.slots.find((s) => s.alive);
    const out = { peaks, scorchHeat: scar && scar.heat0 };
    presenter.dispose();
    return out;
  };
  const auto = fire('wpn_autocannon_m', 'foe', { x: 10, z: 0 });
  assert.equal(auto.peaks.length, 1);
  assert.ok(Math.abs(auto.peaks[0] - 2.56) < 1e-9,
    `autocannon contact peak ${auto.peaks[0]} pins the real 2.0 x 1.28 contact gain`);
  assert.equal(auto.scorchHeat, 0.8);
  const siege = fire('wpn_siege_lance_l', 'foe', { x: 10, z: 0 });
  assert.equal(siege.peaks.length, 1);
  assert.ok(siege.peaks[0] > auto.peaks[0] * 1.5, `siege peak ${siege.peaks[0]}`);
  const plasma = fire('wpn_plasma_cannon_m', 'foe', { x: 10, z: 0 });
  assert.equal(plasma.scorchHeat, 1.0, 'plasma strikes white-hot');
  const far = fire('wpn_autocannon_m', 'foe', { x: 5000, z: 0 });
  assert.equal(far.peaks.length, 0, 'nobody sees that light; the pool stays free');
  assert.equal(far.scorchHeat, 0.8, 'the scar still stamps');
  const playerHit = fire('wpn_autocannon_m', 'pilot', { x: 5000, z: 0 });
  assert.equal(playerHit.peaks.length, 1, 'player-involved beats always survive the cull');
});

test('a heavy bore breathes gas and carbon; a small gun and an energy gun stay clean', () => {
  const runFire = (weaponId, family, variant) => {
    const system = Object.create(vfx);
    system._scene = {};
    system._burst = 1;
    system._ent = () => ({ id: 'ship', rot: 0 });
    system._posFrom = () => ({ x: 4, z: 2 });
    system._dirAngle = () => 0;
    system._muzzleProfile = () => ({
      family, variant, lane: 'ballistic', sizeMul: 1, coreColor: '#ffffff',
    });
    const sprites = [];
    system._spawnSprite = (...args) => sprites.push(args);
    system._spawnProjectileTrailStreak = () => {};
    system._flashLight = () => {};
    system._weaponPresenter = { handleFire() { return true; } };
    system._onFire({ weaponId, ownerId: 'ship', origin: { x: 4, z: 2 }, dir: { x: 1, z: 0 } });
    return sprites;
  };
  const auto = runFire('wpn_autocannon_m', 'kinetic', 'autocannon');
  assert.equal(auto.length, 1, 'an autocannon fires hundreds of rounds: one hot slit each, never smoke');
  const rail = runFire('wpn_railgun_m', 'rail', 'railgun');
  assert.ok(rail.length >= 3, `rail muzzle breathes, got ${rail.length} sprites`);
  assert.ok(rail.some((args) => args[9] === '#14100d'), 'carbon flecks ride the muzzle');
  const pulse = runFire('wpn_pulse_laser_s', 'plasma', 'pulse-bolt');
  assert.equal(pulse.length, 0, 'energy ignition stays fully presenter-owned');
});

test('grazing kinetic hits skip; head-on hits dig in', () => {
  const capture = (weaponId, approach, normal, shield = 0) => {
    const calls = { sprites: [], streaks: [], cones: [], lights: [] };
    const host = Object.create(vfx);
    host._scene = new THREE.Scene();
    host._burst = 1;
    // The live init owns these scratch colours; the hit also emits ordinary armour spall.
    // Keep that path active while this fixture observes the grazing-specific cone.
    host._c0 = new THREE.Color();
    host._c1 = new THREE.Color();
    host._spawnParticle = () => {};
    // FX-37 payload contract: physics producers supply pos plus a surface-contact receipt
    // whose relative velocity the impact read consumes. Build the payload through those real
    // helpers. A real ricochet no longer arrives as a `bounced` flag on the hit (it lands on
    // the projectile:bounced lane), so this fixture carries no such flag.
    const target = { id: 17, type: 'ship', factionId: 'test', alive: true,
      pos: { x: 10, z: 20 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, shield, occupantGeneration: 1 };
    const point = { x: 10, z: 20 };
    const projectile = { id: 91, type: 'projectile', ownerId: 1, team: 0,
      pos: { ...point }, vel: { x: approach.x * 60, z: approach.z * 60 },
      rot: Math.atan2(approach.z, approach.x),
      data: { weaponId, damage: 20, damageType: 'kinetic' } };
    const receipt = surfaceContactFromBodies(projectile, target,
      { point, normal, velocity: projectile.vel }, 720);
    const payload = projectileHitPayload(projectile, target, point, receipt);
    host.state = { tick: 720, simTime: 12, playerId: 1,
      entities: new Map([[1, { id: 1, type: 'ship', pos: { x: 0, z: 0 }, alive: true }], [17, target]]),
      settings: { video: { particleQuality: 'high', motionReduce: false },
        accessibility: { flashReduce: false } },
      render: { meshes: new Map() } };
    host.helpers = {};
    host._ent = () => target;
    host._shieldColor = () => '#66ccff';
    host._spawnSprite = (...args) => calls.sprites.push(args);
    host._spawnProjectileTrailStreak = (...args) => calls.streaks.push(args);
    host._impactParticleCone = (...args) => calls.cones.push(args);
    host._flashLight = (...args) => calls.lights.push(args);
    host._eventLight = (...args) => calls.lights.push(args);
    host._onProjectileHit(payload);
    return calls;
  };
  const grazeApproach = { x: 0.97, z: -0.24 };
  const grazeNormal = { x: 0, z: 1 };
  const headOn = capture('wpn_autocannon_m', { x: 1, z: 0 }, { x: -1, z: 0 });
  assert.equal(headOn.cones.length, 1, 'head-on keeps only the incidence fan');
  // FX-37 retired the inferred ricochet: the old bounced/spent split (a `bounced` flag on the
  // hit earning an outgoing leader streak) is gone. A graze is a terminating contact here —
  // it throws the tight tangent fan and no leader; a real bounce arrives on the
  // projectile:bounced lane and draws its discharge there.
  const graze = capture('wpn_autocannon_m', grazeApproach, grazeNormal);
  assert.equal(graze.cones.length, 1, 'one directed fan per contact');
  assert.equal(graze.cones[0][3], 0.42, 'skip burst is a tight directional fan');
  assert.equal(graze.streaks.length, 0, 'no approach-only ricochet leader streak');
  const shielded = capture('wpn_autocannon_m', grazeApproach, grazeNormal, 40);
  assert.equal(shielded.cones.length, 0, 'an intact field emits no bare-hull sparks');
  const plasma = capture('wpn_plasma_cannon_m', grazeApproach, grazeNormal);
  assert.equal(plasma.cones.length, 1, 'plasma splashes; only slugs skip');
});

test('mining carves a molten scar at a slow cadence', () => {
  const system = Object.create(vfx);
  system._scene = {};
  system.state = { simTime: 0 };
  system._t = 0;
  system._burst = 1;
  system._c0 = new THREE.Color();
  system._c1 = new THREE.Color();
  system._miningBeam = { targetId: 'rock-1' };
  system._posFrom = () => ({ x: 30, z: 40 });
  system._ent = () => null;
  system.helpers = {};
  system._toLocalXZ = (x, z, out) => {
    const target = out || { x: 0, z: 0 };
    target.x = x;
    target.z = z;
    return target;
  };
  system._spawnParticle = () => {};
  system._spawnSprite = () => {};
  system._flashLight = () => {};
  const scars = [];
  system._weaponPresenter = {
    quarks: null,
    stampMiningScar: (...args) => { scars.push(args); return true; },
  };
  system._onMiningTick({ oreType: 'ore_iron' });
  system._onMiningTick({ oreType: 'ore_iron' });
  assert.equal(scars.length, 1, 'one scar per cadence window');
  system.state.simTime = 1.0;
  system._onMiningTick({ oreType: 'ore_iron' });
  assert.equal(scars.length, 2);
  assert.equal(scars[0][0], 'rock-1', 'scar stays retained to the rock');
  assert.equal(scars[0][8], 1.0, 'mining strikes white-hot');
});

test('pools stay bounded under sustained weapon fire', () => {
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  presenter.state = {
    playerId: 'pilot',
    entityList: [],
    entities: new Map(),
    settings: {},
    render: { meshes: new Map() },
  };
  const ids = [
    'wpn_autocannon_m',
    'wpn_railgun_m',
    'wpn_plasma_cannon_m',
    'wpn_siege_lance_l',
    'wpn_pulse_laser_s',
  ];
  for (let i = 0; i < 150; i++) {
    const weaponId = ids[i % ids.length];
    presenter.handleFire({ weaponId, ownerId: 'pilot', origin: { x: i, z: 0 } }, { x: i, z: 0 }, 0);
    presenter.handleHit({
      weaponId, targetId: 'foe', pos: { x: i, z: 0 },
      normal: { x: -1, z: 0 }, approach: { x: 1, z: 0 },
    }, false);
    if (i % 10 === 0) {
      presenter.update(1 / 60, { state: presenter.state, interpolationAlpha: 1, viewportHeight: 1000 });
    }
  }
  presenter.update(1, { state: presenter.state, interpolationAlpha: 1, viewportHeight: 1000 });
  assert.equal(presenter.discharges.slots.length, 48);
  assert.equal(presenter.scorches.slots.length, 96, 'W2-3: the scorch pool carries the 96-slot ring');
  assert.ok(presenter.scorches.slots.filter((s) => s.alive).length <= 96);
  assert.ok(presenter.lights.live <= WEAPON_LIGHT_POOL_SIZE);
  assert.ok(presenter.bolts.live <= 256);
  presenter.dispose();
});
