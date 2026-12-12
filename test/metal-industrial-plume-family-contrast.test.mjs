// Industrial main plume must read smokier/wider/slower than fighter ion drives,
// through the live producers: registry pack -> throttle sampler -> sampled plume,
// plus the vfxProfiles engine record the retro/legacy lanes read.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveThrusterRecipes,
  listThrusterRecipePacks,
} from '../src/render/thruster/recipes/registry.js';
import { sampleThrottleInto } from '../src/render/thruster/systems/throttleResponse.js';
import {
  ENGINE_PROFILES,
  getEngineProfileBase,
  resolveEngineProfileId,
} from '../src/render/vfxProfiles.js';

const scratch = () => ({
  throttle: 0, length: 0, width: 0, turbulence: 0, coreSheathBalance: 0,
  dissipation: 0, flowSpeed: 0, effectiveDrive: 0, mode: 'accel',
});
function sample(recipe, throttle, flags) {
  return sampleThrottleInto(recipe, throttle, flags, scratch());
}
const layer = (recipe, role) => recipe.layers.find((l) => l.role === role);
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

const industrial = resolveThrusterRecipes('engine_industrial').main;
const fighter = resolveThrusterRecipes('engine_ion_small').main; // Kestrel/Hitch ion
const vector = resolveThrusterRecipes('engine_vector').main; // interceptor needle

test('registry wires industrial/hull fallback through the live pack', () => {
  const pack = resolveThrusterRecipes('engine_industrial');
  assert.equal(pack.profileId, 'engine_industrial');
  assert.equal(pack.main, industrial);
  assert.equal(pack.continuum, industrial.continuum);
  assert.ok(listThrusterRecipePacks().some((p) => p.profileId === 'engine_industrial'));

  // No industrial profile -> prior fighter (ion_small) plume, no extra scans needed.
  for (const bad of [null, undefined, '', 'engine_nope']) {
    const fallback = resolveThrusterRecipes(bad);
    assert.equal(fallback.profileId, 'engine_ion_small');
    assert.equal(fallback.main, fighter);
  }
  assert.equal(resolveEngineProfileId({ defId: 'ship_mule' }), 'engine_industrial');
  assert.equal(resolveEngineProfileId({ defId: 'ship_kestrel' }), 'engine_ion_small');
  assert.equal(resolveEngineProfileId(null), 'engine_ion_small');
  assert.equal(getEngineProfileBase('engine_industrial').id, 'engine_industrial');
});

test('industrial plume is wider, more turbulent and slower-flowing than fighter drives', () => {
  for (const mode of ['accel', 'cruise', 'boost']) {
    const ind = sample(industrial, 0.7, { mode });
    const ion = sample(fighter, 0.7, { mode });
    const vec = sample(vector, 0.7, { mode });
    const indWidth = ind.width * industrial.geometry.baseWidth;
    const ionWidth = ion.width * fighter.geometry.baseWidth;
    const vecWidth = vec.width * vector.geometry.baseWidth;
    assert.ok(indWidth > ionWidth * 1.7, `${mode}: industrial ${indWidth.toFixed(2)} vs ion ${ionWidth.toFixed(2)}`);
    assert.ok(indWidth > vecWidth * 2.5, `${mode}: industrial ${indWidth.toFixed(2)} vs vector ${vecWidth.toFixed(2)}`);
    assert.ok(ind.turbulence > ion.turbulence * 1.4, `${mode}: turbulence ${ind.turbulence} vs ${ion.turbulence}`);
    assert.ok(ind.flowSpeed < ion.flowSpeed * 0.6, `${mode}: labouring flow ${ind.flowSpeed} vs ${ion.flowSpeed}`);
  }

  // The smoky widening is structural continuum, not only base geometry.
  const c = industrial.continuum;
  assert.ok(c.accel.widthMul >= 1.18 && c.cruise.widthMul >= 1.28 && c.boost.widthMul >= 1.5);
  assert.ok(c.cruise.turbulenceMul > 1.2 && c.boost.turbulenceMul > 1.5);
  assert.ok(c.cruise.flowMul < 1 && c.cruise.coreBias < 0, 'cruise: slow, sheath-led, not core-led');
  assert.ok(c.idle.widthMul > 1.1, 'idle hauler still shows a wide sooty bell');

  // Reduced motion still bites on the live sampler path (base turbulence is capped
  // before the continuum multiplier, and flow is scaled down hard).
  const full = sample(industrial, 0.7, { mode: 'cruise' });
  const rm = sample(industrial, 0.7, { mode: 'cruise', reducedMotion: true });
  assert.ok(rm.turbulence < full.turbulence * 0.65, `reducedMotion turbulence ${rm.turbulence} vs full ${full.turbulence}`);
  assert.ok(rm.flowSpeed < full.flowSpeed * 0.3, `reducedMotion flow ${rm.flowSpeed} vs full ${full.flowSpeed}`);
});

test('industrial colours are sooty amber, darker than the fighter sheath/vapor', () => {
  const indSheath = layer(industrial, 'sheath').colorHex;
  const indVapor = layer(industrial, 'vapor').colorHex;
  const indInner = rgb(layer(industrial, 'inner').colorHex);
  assert.ok(indInner.r > indInner.g && indInner.g > indInner.b, 'inner layer is burnt orange');
  assert.ok(luminance(indSheath) < luminance(layer(fighter, 'sheath').colorHex) * 0.6);
  assert.ok(luminance(indVapor) < luminance(layer(fighter, 'vapor').colorHex) * 0.6);
  assert.ok(luminance(indVapor) < 40, `vapor is near-soot, got ${indVapor}`);
  // Smoke body: broader and more opaque than the fighter vapor.
  assert.ok(layer(industrial, 'vapor').widthScale > layer(fighter, 'vapor').widthScale);
  assert.ok(layer(industrial, 'vapor').opacity > layer(fighter, 'vapor').opacity);
  assert.ok(layer(industrial, 'sheath').widthScale > layer(fighter, 'sheath').widthScale);
});

test('same geometry topology, layers and textures — no new shader programs', () => {
  assert.deepEqual({ ...industrial.geometry }, {
    axis: 'socketForward', baseLength: 13.2, baseWidth: 3.85,
    segmentCount: 7, aspect: 'stream', taper: 0.58, billboard: 'axial',
  });
  assert.deepEqual(industrial.layers.map((l) => l.role), fighter.layers.map((l) => l.role));
  assert.deepEqual(
    industrial.layers.map((l) => l.texture.id),
    fighter.layers.map((l) => l.texture.id),
  );
  assert.deepEqual(
    industrial.layers.map((l) => l.blend),
    fighter.layers.map((l) => l.blend),
  );
});

test('vfxProfiles industrial record mirrors the recipe (retro/legacy lanes)', () => {
  const prof = ENGINE_PROFILES.engine_industrial;
  assert.equal(prof.plumeCore, layer(industrial, 'inner').colorHex);
  assert.equal(prof.plumeHalo, layer(industrial, 'vapor').colorHex);
  assert.ok(prof.plumeWidthMul > ENGINE_PROFILES.engine_ion_small.plumeWidthMul);
  assert.ok(prof.plumeWidthMul > ENGINE_PROFILES.engine_vector.plumeWidthMul);
  assert.ok(luminance(prof.tailColor) < 40, 'tail stays near-soot');
  assert.ok(prof.coreIntensity < ENGINE_PROFILES.engine_ion_small.coreIntensity + 0);
  assert.ok(prof.flowSpeed < ENGINE_PROFILES.engine_ion_small.flowSpeed);
});
