// Float textures must sample correctly on every WebGL2 device, iPhone included.
//
// 32-bit float textures (RGBA32F) are only filterable where OES_texture_float_linear exists, and
// iPhone GPUs do not filter them (WebKit bugs 252359 and 282111). Three only warns and still sets
// LINEAR, which leaves the texture incomplete: every lookup returns zero. On iPhone that blacked
// out the environment light on every metal hull, collapsed the contrail wake and dropped the
// plasma jet's spine onto the render origin. The rule, with no device or extension branch:
//
//   - a texture that is linearly filtered is half float (RGBA16F) or 8-bit, never FloatType;
//   - a FloatType texture is NEAREST-filtered, and its shader reads exact texel centres (blending
//     neighbours itself where it needs a fractional position).
//
// test/foundry-environment.test.mjs pins the IBL side (RGBA16F on every load path).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';

import { createCanonicalShaderWarmupGroup } from '../src/render/canonicalMaterials.js';
import { PLAYER_PLASMA_STREAM_RECIPE } from '../src/render/thruster/recipes/plasmaStreamRecipe.js';
import { PlasmaRibbonPlume } from '../src/render/thruster/ribbon/plasmaRibbons.js';
import { ContrailTrail } from '../src/render/thruster/ribbon/contrailTrail.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const NEAREST_FILTERS = new Set([THREE.NearestFilter, THREE.NearestMipmapNearestFilter]);

function assertFilterableEverywhere(texture, label) {
  assert.ok(texture && texture.isTexture, `${label}: no texture`);
  if (texture.type === THREE.FloatType) {
    assert.ok(NEAREST_FILTERS.has(texture.magFilter) && NEAREST_FILTERS.has(texture.minFilter),
      `${label}: a FloatType texture must be NEAREST-filtered — RGBA32F does not filter on iPhone, `
      + 'and a LINEAR-filtered float texture there samples zero');
  }
}

test('contrail path and state rings stay Float32 but are NEAREST-filtered', () => {
  const trail = new ContrailTrail(THREE, {});
  for (const [label, texture] of [['contrail path', trail._pathTex], ['contrail state', trail._stateTex]]) {
    assert.equal(texture.type, THREE.FloatType,
      `${label}: positions and birth times need full float precision (half float would jitter and step)`);
    assert.ok(texture.image.data instanceof Float32Array);
    assert.equal(texture.magFilter, THREE.NearestFilter, `${label}: magFilter must be NEAREST`);
    assert.equal(texture.minFilter, THREE.NearestFilter, `${label}: minFilter must be NEAREST`);
    assert.equal(texture.generateMipmaps, false);
    assertFilterableEverywhere(texture, label);
  }
  // NEAREST is exact only because every read lands on a texel centre with an integer ring slot.
  assert.match(trail.material.vertexShader,
    /float ring = mod\(uHead \+ idx, uSampleCount\);\s*float u = \(ring \+ 0\.5\) \/ uSampleCount;/,
    'samplePath must read exact texel centres');
  trail.dispose?.();
});

test('plasma spine stays Float32, NEAREST-filtered, and the ribbon shader blends stations itself', () => {
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  const texture = stream._centerTex;
  assert.equal(texture.type, THREE.FloatType, 'the spine is render-frame positions: full float precision');
  assert.ok(texture.image.data instanceof Float32Array);
  assert.equal(texture.magFilter, THREE.NearestFilter, 'plasma spine magFilter must be NEAREST');
  assert.equal(texture.minFilter, THREE.NearestFilter, 'plasma spine minFilter must be NEAREST');
  assert.equal(texture.generateMipmaps, false);
  assertFilterableEverywhere(texture, 'plasma spine');

  // The vertex shader samples the spine at fractional stations, so it must do the linear blend
  // itself: two taps at exact texel centres, mixed by the fractional station.
  const plume = new PlasmaRibbonPlume(THREE, {});
  const shader = plume.material.vertexShader;
  const body = shader.slice(shader.indexOf('vec3 lagCenter(float station)'));
  assert.ok(body.length > 0, 'lagCenter is missing from the ribbon vertex shader');
  const fn = body.slice(0, body.indexOf('\n  }') + 4);
  assert.match(fn, /float i0 = floor\(s\);/);
  assert.match(fn, /float i1 = min\(i0 \+ 1\.0, uCenterCount - 1\.0\);/);
  assert.match(fn, /texture2D\(uCenterTex, vec2\(\(i0 \+ 0\.5\) \/ uCenterCount, 0\.5\)\)/);
  assert.match(fn, /texture2D\(uCenterTex, vec2\(\(i1 \+ 0\.5\) \/ uCenterCount, 0\.5\)\)/);
  assert.match(fn, /return mix\(a, b, s - i0\);/,
    'lagCenter must interpolate between stations in the shader, not rely on a float LINEAR filter');
  plume.dispose?.();
  stream.dispose?.();
});

test('the canonical warmup textures that are float stay NEAREST-filtered', () => {
  const group = createCanonicalShaderWarmupGroup();
  const seen = new Set();
  group.traverse((object) => {
    for (const material of [].concat(object.material || [])) {
      for (const key of Object.keys(material)) {
        const value = material[key];
        if (value && value.isTexture && !seen.has(value)) {
          seen.add(value);
          assertFilterableEverywhere(value, `canonical warmup ${key}`);
        }
      }
    }
  });
  assert.ok([...seen].some((texture) => texture.type === THREE.FloatType),
    'expected the canonical float flat-normal texture to be checked');
});

// Every runtime file that names FloatType has been audited against the rule above. A new site must
// be checked the same way (NEAREST + texel-centre reads, or HalfFloatType when it is filtered) and
// then added here with its reason.
const AUDITED_FLOAT_TYPE_FILES = new Map([
  ['src/render/residencyManager.js', 'byte-size accounting table only; creates no texture'],
  ['src/render/canonicalMaterials.js', 'flat-normal warmup texture, NEAREST (checked above)'],
  ['src/render/programCanon.js', 'flat-normal neutral texture, NEAREST'],
  ['src/render/foundryEnvironment.js', 'HDR decode to Float32 only; the texture it returns is RGBA16F'],
  ['src/render/thruster/ribbon/contrailTrail.js', 'path/state rings, NEAREST (checked above)'],
  ['src/render/thruster/systems/plasmaStream.js', 'plasma spine, NEAREST (checked above)'],
]);

function* runtimeSources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* runtimeSources(path);
    else if (/\.m?js$/.test(entry.name)) yield path;
  }
}

const FLOAT_TYPE_BYTES = Buffer.from('FloatType');

test('every runtime file that creates float textures has been audited for iPhone filtering', () => {
  const found = [];
  for (const root of ['src/render', 'src/ui']) {
    for (const path of runtimeSources(resolve(REPO, root))) {
      const bytes = readFileSync(path);
      // Byte search first; decode only the few files that mention FloatType at all.
      if (bytes.indexOf(FLOAT_TYPE_BYTES) < 0) continue;
      if (/(?<!Half)FloatType\b/.test(bytes.toString('latin1'))) {
        found.push(relative(REPO, path).replace(/\\/g, '/'));
      }
    }
  }
  const unaudited = found.filter((path) => !AUDITED_FLOAT_TYPE_FILES.has(path));
  assert.deepEqual(unaudited, [],
    'new FloatType use: keep it NEAREST with texel-centre reads, or use HalfFloatType if it is '
    + 'linearly filtered (RGBA32F does not filter on iPhone), then list the file in this test');
});
