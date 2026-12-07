import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// FH1-FIGHT-READ-1 part B — one faction -> bolt-hue rule read by every projectile presenter.
// Warm = hostile teams (1 Vael, 3 bounty hunters); cool = player, allies (2) and neutral.
// Shape, timing and trail identity stay per weapon: only the hue family is owned here.

import {
  BOLT_HUE_COOL,
  BOLT_HUE_WARM,
  boltHueFamily,
  boltHueFor,
} from '../src/render/weapons/boltHue.js';
import {
  flightColorsForEntity,
  listWeaponRecipes,
  resolveWeaponRecipe,
} from '../src/render/weapons/recipes.js';
import {
  buildProjectileTrailSpawnPlan,
  resolveProjectileTrailProfile,
} from '../src/render/vfxProfiles.js';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';

function rgb(hex) {
  const n = Number.parseInt(String(hex).replace('#', ''), 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

function hexOf(color) {
  return `#${color.getHexString()}`;
}

test('bolt hue family: hostile teams are warm, everyone else is cool', () => {
  assert.equal(boltHueFor(1).family, 'warm');
  assert.equal(boltHueFor(3).family, 'warm');
  assert.equal(boltHueFor(0).family, 'cool');
  assert.equal(boltHueFor(2).family, 'cool');
  assert.equal(boltHueFor(null).family, 'cool');
  assert.equal(boltHueFor(undefined).family, 'cool');
  assert.equal(boltHueFamily(1), 'warm');
  assert.equal(boltHueFamily(3), 'warm');
  assert.equal(boltHueFamily(0), 'cool');
  assert.equal(boltHueFamily(2), 'cool');
  assert.equal(boltHueFamily(4), 'cool', 'an unknown team is never treated as hostile fire');

  const warmCore = rgb(BOLT_HUE_WARM.core);
  const warmSheath = rgb(BOLT_HUE_WARM.sheath);
  const coolCore = rgb(BOLT_HUE_COOL.core);
  const coolSheath = rgb(BOLT_HUE_COOL.sheath);
  assert.ok(warmCore.r > warmCore.b, 'warm core is red-dominant');
  assert.ok(warmSheath.r > warmSheath.b, 'warm sheath is red-dominant');
  assert.ok(coolCore.b > coolCore.r, 'cool core is blue-dominant');
  assert.ok(coolSheath.b > coolSheath.r, 'cool sheath is blue-dominant');
});

test('flight colours read the faction rule, forged hero forms included', () => {
  const pulse = resolveWeaponRecipe('wpn_pulse_laser_m');
  const enemy = flightColorsForEntity(pulse, { team: 1, data: {} });
  assert.equal(enemy.core, BOLT_HUE_WARM.core);
  assert.equal(enemy.sheath, BOLT_HUE_WARM.sheath);

  const player = flightColorsForEntity(pulse, { team: 0, data: {} });
  const ally = flightColorsForEntity(pulse, { team: 2, data: {} });
  assert.equal(player.core, BOLT_HUE_COOL.core);
  assert.equal(player.sheath, BOLT_HUE_COOL.sheath);
  assert.equal(ally.core, BOLT_HUE_COOL.core);
  assert.equal(ally.sheath, BOLT_HUE_COOL.sheath);

  const forgedEnemy = flightColorsForEntity(pulse, { team: 1, data: { forgedStyle: 'sunlance' } });
  const forgedPlayer = flightColorsForEntity(pulse, { team: 0, data: { forgedStyle: 'sunlance' } });
  assert.equal(forgedEnemy.core, BOLT_HUE_WARM.core, 'a forged hostile round is still warm');
  assert.equal(forgedEnemy.sheath, BOLT_HUE_WARM.sheath);
  assert.equal(forgedPlayer.core, BOLT_HUE_COOL.core, 'a forged player round stays cool');
  assert.equal(forgedPlayer.sheath, BOLT_HUE_COOL.sheath);

  for (const [variant, recipe] of Object.entries(listWeaponRecipes())) {
    assert.equal(recipe.flight.coreColor, undefined, `${variant} flight must not own a core colour`);
    assert.equal(recipe.flight.sheathColor, undefined, `${variant} flight must not own a sheath colour`);
    assert.equal(recipe.flight.enemyCoreColor, undefined, `${variant} must not special-case an enemy colour`);
  }
});

test('trail plans take the faction hue while keeping their own shapes', () => {
  const plasmaProfile = resolveProjectileTrailProfile('wpn_plasma_cannon_m');
  const enemyPlasma = buildProjectileTrailSpawnPlan(plasmaProfile, {
    pos: { x: 10, z: 20 }, vel: { x: 80, z: 12 }, radius: 0.7, team: 1,
  });
  const playerPlasma = buildProjectileTrailSpawnPlan(plasmaProfile, {
    pos: { x: 10, z: 20 }, vel: { x: 80, z: 12 }, radius: 0.7, team: 0,
  });
  assert.equal(enemyPlasma.coreColor, BOLT_HUE_WARM.core);
  assert.equal(enemyPlasma.tailColor, BOLT_HUE_WARM.tail);
  assert.equal(playerPlasma.coreColor, BOLT_HUE_COOL.core);
  assert.equal(playerPlasma.tailColor, BOLT_HUE_COOL.tail);
  assert.equal(enemyPlasma.mode, 'thermal-wake', 'the plasma wake keeps its thermal shape');
  assert.ok(enemyPlasma.streak, 'the plasma wake still carries a connected streak');
  assert.ok(enemyPlasma.streak.width > 0, 'the plasma wake still has real width');

  const kineticProfile = resolveProjectileTrailProfile('wpn_autocannon_m');
  const enemyKinetic = buildProjectileTrailSpawnPlan(kineticProfile, {
    pos: { x: 10, z: 20 }, vel: { x: 180, z: 0 }, radius: 0.7, team: 1,
  });
  const playerKinetic = buildProjectileTrailSpawnPlan(kineticProfile, {
    pos: { x: 10, z: 20 }, vel: { x: 180, z: 0 }, radius: 0.7, team: 0,
  });
  assert.equal(enemyKinetic.coreColor, BOLT_HUE_WARM.core);
  assert.equal(enemyKinetic.tailColor, BOLT_HUE_WARM.tail);
  assert.equal(playerKinetic.coreColor, BOLT_HUE_COOL.core);
  assert.equal(enemyKinetic.mode, 'tracer', 'the autocannon keeps its short tracer shape');
  assert.ok(enemyKinetic.streak && enemyKinetic.streak.width > 0);
  assert.notEqual(enemyKinetic.mode, enemyPlasma.mode, 'two weapon shapes still differ under one hue rule');
  assert.notEqual(enemyKinetic.streak.width, enemyPlasma.streak.width);
});

test('missile exhaust meshes take the faction hue from the rule', () => {
  const buildMissile = (team) => createVisualFactory().build({
    id: `test:missile:${team}`,
    type: 'projectile',
    team,
    radius: 0.7,
    data: { weaponId: 'wpn_missile_rack_m', kind: 'missile' },
  });

  const enemy = buildMissile(1);
  const enemySheath = enemy.getObjectByName('ProjectileMissileExhaustSheath');
  assert.ok(enemySheath, 'missile still carries its exhaust sheath mesh');
  assert.equal(hexOf(enemySheath.material.uniforms.uColorA.value), BOLT_HUE_WARM.core);
  assert.equal(hexOf(enemySheath.material.uniforms.uColorB.value), BOLT_HUE_WARM.sheath);

  const player = buildMissile(0);
  const playerSheath = player.getObjectByName('ProjectileMissileExhaustSheath');
  assert.ok(playerSheath, 'missile still carries its exhaust sheath mesh');
  assert.equal(hexOf(playerSheath.material.uniforms.uColorA.value), BOLT_HUE_COOL.core);
  assert.equal(hexOf(playerSheath.material.uniforms.uColorB.value), BOLT_HUE_COOL.sheath);
});

test('every projectile presenter reads the one rule and no shader keeps a fixed family tint', () => {
  const recipes = readFileSync(new URL('../src/render/weapons/recipes.js', import.meta.url), 'utf8');
  const trails = readFileSync(new URL('../src/render/vfxProfiles.js', import.meta.url), 'utf8');
  const factory = readFileSync(new URL('../src/render/visualFactory.js', import.meta.url), 'utf8');
  assert.match(recipes, /boltHueFor/, 'recipes.js flight colours read the rule');
  assert.match(trails, /boltHueFor/, 'vfxProfiles.js trail colours read the rule');
  assert.match(factory, /boltHueFor/, 'visualFactory.js projectile mesh colours read the rule');

  const bolts = readFileSync(new URL('../src/render/weapons/energyBoltPool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(bolts, /vec3\(1\.0, 0\.62, 0\.22\)/, 'kinetic tail no longer hardcodes amber');
  assert.doesNotMatch(bolts, /vec3\(\.75, \.48, \.20\)/, 'rail stock no longer hardcodes warm bronze');
  assert.doesNotMatch(bolts, /vec3\(0\.75, 0\.88, 1\.0\)/, 'EMP no longer hardcodes cool blue');
  assert.doesNotMatch(bolts, /vec3\(1\.0, 0\.8, 0\.45\)/, 'concussion no longer hardcodes warm sand');
  assert.doesNotMatch(bolts, /vec3\(1\.0, 0\.9, 0\.6\)/, 'flak no longer hardcodes warm cream');
  assert.doesNotMatch(bolts, /vec3\(0\.92, 0\.98, 1\.0\)/, 'pulse lip crest is neutral white, not cool blue');
  assert.doesNotMatch(bolts, /vec3\(\.95,\.98,1\.0\)/, 'hot fold crest is neutral white, not cool blue');

  const ribbons = readFileSync(new URL('../src/render/weapons/ribbonPool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ribbons, /vec3\(0\.7,0\.85,1\.0\)/, 'special wake crest is neutral white, not cool blue');
  assert.doesNotMatch(ribbons, /vec3\(\.45,\.18,\.05\)/, 'sheet wake crest takes the faction hue');
  assert.doesNotMatch(ribbons, /vec3\(1\.0, 0\.97, 0\.92\)/, 'cord/filament crest is neutral white, not warm cream');
});

test.after(() => invalidateVisualFactoryCaches());
