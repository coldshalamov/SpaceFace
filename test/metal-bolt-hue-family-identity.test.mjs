// fh2-metal-bolt-hue-family-identity: bolt colour alone tells which weapon family is firing.
// The hue is the one boltHue rule crossed on two axes — faction (warm hostile / cool friendly,
// pulse keeps the exact base hues) and weapon family (pulse / heavy / beam) — resolved once per
// recipe in recipes.js and read by the live presenters through flightColorsForEntity. Driven
// from the real weapon catalogue (wpn_* ids through resolveWeaponRecipe) and through the
// ordinary WeaponVfxPresenter bolt sync that feeds the energy-bolt pool in play.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  BOLT_HUE_COOL,
  BOLT_HUE_WARM,
  boltHueForWeapon,
  boltWeaponHueFamily,
} from '../src/render/weapons/boltHue.js';
import { flightColorsForEntity, resolveWeaponRecipe } from '../src/render/weapons/recipes.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';

const rgb = (hex) => {
  const n = Number.parseInt(String(hex).replace('#', ''), 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: (n & 0xff) };
};

const PULSE_ID = 'wpn_pulse_laser_s';
const HEAVY_ID = 'wpn_plasma_cannon_m';
const BEAM_ID = 'wpn_beam_laser_m';

test('recipes resolve a weapon hue family once: pulse, heavy and beam stay distinct', () => {
  const pulse = resolveWeaponRecipe(PULSE_ID);
  const heavy = resolveWeaponRecipe(HEAVY_ID);
  const beam = resolveWeaponRecipe(BEAM_ID);
  assert.equal(pulse.variant, 'pulse-bolt');
  assert.equal(heavy.variant, 'thermal-bolt');
  assert.equal(beam.variant, 'continuous-beam');
  assert.equal(pulse.weaponHueFamily, 'pulse');
  assert.equal(heavy.weaponHueFamily, 'heavy');
  assert.equal(beam.weaponHueFamily, 'beam');
  assert.equal(boltWeaponHueFamily(heavy), 'heavy');
  assert.equal(boltWeaponHueFamily('continuous-beam'), 'beam');
  assert.equal(boltWeaponHueFamily({ family: 'beam' }), 'beam');
});

test('flight colours tell pulse from heavy from beam by colour alone, per faction', () => {
  const recipes = {
    pulse: resolveWeaponRecipe(PULSE_ID),
    heavy: resolveWeaponRecipe(HEAVY_ID),
    beam: resolveWeaponRecipe(BEAM_ID),
  };
  for (const team of [1, 0]) {
    const seen = new Map();
    for (const [name, recipe] of Object.entries(recipes)) {
      const colors = flightColorsForEntity(recipe, { team });
      seen.set(name, `${colors.core}/${colors.sheath}`);
    }
    const keys = [...seen.values()];
    assert.equal(new Set(keys).size, 3, `team ${team}: pulse/heavy/beam cores+sheaths are pairwise distinct`);
    const [pulseCore, pulseSheath] = seen.get('pulse').split('/');
    assert.equal(pulseCore, team === 1 ? BOLT_HUE_WARM.core : BOLT_HUE_COOL.core, 'pulse keeps the exact base faction hue');
    assert.equal(pulseSheath, team === 1 ? BOLT_HUE_WARM.sheath : BOLT_HUE_COOL.sheath);
  }
  // The faction half survives the weapon shift: hostile hues stay red-dominant, friendly stay
  // blue/green-dominant, so colour never makes hostile fire read as friendly (or the reverse).
  for (const name of ['pulse', 'heavy', 'beam']) {
    const warm = flightColorsForEntity(recipes[name], { team: 1 });
    const warmCore = rgb(warm.core);
    const warmSheath = rgb(warm.sheath);
    assert.ok(warmCore.r > warmCore.b && warmSheath.r > warmSheath.b, `${name} hostile hue stays warm-dominant`);
    const cool = flightColorsForEntity(recipes[name], { team: 0 });
    const coolCore = rgb(cool.core);
    const coolSheath = rgb(cool.sheath);
    assert.ok(coolCore.b > coolCore.r && coolSheath.b > coolSheath.r, `${name} friendly hue stays cool-dominant`);
  }
});

test('a weapon without hue family data keeps the base faction hue, warm for hostile teams', () => {
  const railgun = resolveWeaponRecipe('wpn_railgun_m');
  assert.equal(railgun.weaponHueFamily, null, 'railgun carries no weapon hue family');
  assert.equal(flightColorsForEntity(railgun, { team: 1 }).core, BOLT_HUE_WARM.core);
  assert.equal(flightColorsForEntity(railgun, { team: 1 }).sheath, BOLT_HUE_WARM.sheath);
  assert.equal(flightColorsForEntity(railgun, { team: 0 }).core, BOLT_HUE_COOL.core);

  // Unknown weapon ids resolve to the fallback recipe, whose fallback hue is the base faction
  // row — warm for a hostile shooter — applied through the same flight-colour read.
  const fallback = resolveWeaponRecipe('wpn_does_not_exist');
  assert.equal(fallback.weaponHueFamily, null);
  assert.equal(flightColorsForEntity(fallback, { team: 3 }).core, BOLT_HUE_WARM.core);
  assert.equal(flightColorsForEntity(fallback, { team: 2 }).core, BOLT_HUE_COOL.core);
  assert.equal(boltHueForWeapon(null, 1), BOLT_HUE_WARM);
  assert.equal(boltHueForWeapon('bogus-family', 1), BOLT_HUE_WARM);
  assert.equal(boltHueForWeapon(undefined, 0), BOLT_HUE_COOL);
});

test('the live presenter paints enemy pulse and heavy bolts their family hues', () => {
  const scene = new THREE.Scene();
  const state = {
    playerId: 'ship',
    entities: new Map([['ship', { id: 'ship', type: 'ship', alive: true, pos: { x: 0, z: 0 }, team: 2 }]]),
    settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({
    scene,
    state,
    helpers: {},
    toLocalXZ: (x, z, out) => { const t = out || { x: 0, z: 0 }; t.x = x; t.z = z; return t; },
  });
  const bolt = (id, weaponId, z) => ({
    id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 'foe', team: 1, radius: 0.5,
    pos: { x: 0, y: 0, z }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId },
  });
  state.weaponVfxProjectiles = [bolt(21, PULSE_ID, 8), bolt(22, HEAVY_ID, -8)];

  const specs = new Map();
  const write = presenter.bolts.writeBolt.bind(presenter.bolts);
  presenter.bolts.writeBolt = (spec) => { specs.set(spec.entityId, { ...spec }); return write(spec); };
  const ribbonHeads = new Map();
  const spawnRibbon = presenter.ribbons.spawn.bind(presenter.ribbons);
  presenter.ribbons.spawn = (spec) => { ribbonHeads.set(spec.entityId, spec.colorHead); return spawnRibbon(spec); };

  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 0, viewportHeight: 720 });

  assert.ok(specs.has(21) && specs.has(22), 'both enemy bolts reached the energy-bolt pool');
  const nearRgb = (spec, prefix, hex) => {
    const expected = new THREE.Color(hex);
    const actual = { r: spec[`${prefix}R`], g: spec[`${prefix}G`], b: spec[`${prefix}B`] };
    for (const ch of ['r', 'g', 'b']) {
      assert.ok(Math.abs(actual[ch] - expected[ch]) < 1e-6, `${prefix}${ch} matches ${hex}`);
    }
  };
  nearRgb(specs.get(21), 'core', BOLT_HUE_WARM.core);
  nearRgb(specs.get(21), 'sheath', BOLT_HUE_WARM.sheath);
  const heavyWarm = flightColorsForEntity(resolveWeaponRecipe(HEAVY_ID), { team: 1 });
  assert.notEqual(heavyWarm.core, BOLT_HUE_WARM.core, 'heavy hostile core is not the pulse core');
  nearRgb(specs.get(22), 'core', heavyWarm.core);
  nearRgb(specs.get(22), 'sheath', heavyWarm.sheath);
  assert.equal(ribbonHeads.get(22), heavyWarm.core, 'the heavy wake head takes the same family hue');
  presenter.dispose();
});
