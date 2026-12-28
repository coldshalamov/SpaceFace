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
import { ContrailTrail } from '../src/render/thruster/ribbon/contrailTrail.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { HullScorchPool } from '../src/render/weapons/contactMarks.js';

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

test('contrail history reads exact full-precision samples without texture filtering or reallocation', () => {
  const trail = new ContrailTrail(THREE, {});
  const group = trail.material.uniformsGroups[0];
  assert.ok(group.sfPackedData instanceof Float32Array);
  assert.equal(group.sfPackedData.byteLength, 384 * 8 * 4);
  assert.equal(group.sfPackedData.buffer, trail._path.buffer);
  assert.equal(group.sfPackedData.buffer, trail._state.buffer);
  assert.equal(trail._state.byteOffset, 16);
  assert.equal(trail._sampleStride, 8);
  assert.match(trail.material.vertexShader, /layout\(std140\) uniform DriveHistory/);
  assert.doesNotMatch(trail.material.vertexShader, /sampler2D/);
  trail.dispose();
});

test('plasma streams full-precision spine positions through vertex uniforms and blends neighbouring stations', t => {
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  t.after(() => stream.dispose());
  stream.attach(new THREE.Scene());
  const plume = stream._ribbons;
  plume.update(1/60, { x: 2, y: 0, z: 3, aftX: 1, aftZ: 0 },
    { drive: 1, centerCount: stream._centerCount, centerData: stream._centerData });
  assert.ok(stream._centerData instanceof Float32Array);
  assert.equal(plume.material.uniforms.uCenters.value, stream._centerData);
  assert.equal(plume.material.defines.SF_SPINE_STATIONS * 4, stream._centerData.length);
  assert.equal(plume.material.uniforms.uUseLag.value, 1);

  // Fly two separated bells so an unwritten or cross-fed station is observable.
  const bells = [-3, 3].map(z => ({ x: 0, y: 0, z, ax: 1, ay: 0, az: 0 }));
  const owner = { id: 'twin', radius: 9 };
  const drive = { drive: 1, throttle: 1, boost: 0, speed: 120, speedDrive: 0.6 };
  for (let frame = 0; frame < 30; frame++) {
    for (const bell of bells) bell.x = frame * 2;
    stream.update(1 / 60, bells, drive, {}, owner, frame / 60);
  }
  const stations = Math.floor(stream._centerCount / bells.length);
  assert.equal(plume.mesh.count, bells.length);
  assert.equal(plume.material.uniforms.uUseLag.value, 2);
  assert.equal(plume.material.uniforms.uCenterCount.value, stations);
  assert.equal(plume.material.uniforms.uCenters.value, stream._centerData);
  for (const [i, bell] of bells.entries()) {
    const first = i * stations * 4;
    for (let j = 0; j < stations; j++) {
      const k = first + j * 4;
      assert.equal(stream._centerData[k + 2], bell.z, 'every station follows its own bell');
      if (j) assert.ok(stream._centerData[k] < stream._centerData[k - 4], 'spine runs aft');
    }
  }

  // The vertex shader shares four reads for position and tangent. Clamp in
  // local station space before adding the offset, including at both ends.
  assertFilterableEverywhere(plume.material.uniforms.uFissures.value, 'player jet fissure map');
  const shader = plume.material.vertexShader.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ');
  assert.match(shader, /uniform highp vec4 uCenters\[SF_SPINE_STATIONS\]/);
  assert.doesNotMatch(shader, /\bsampler\w*|\btexture\w*\s*\(|\btexelFetch\s*\(/);
  const fn = shader.match(/vec3 lagCenter\(float station, out vec3 direction\) \{([^}]+)\}/)?.[1];
  assert.ok(fn, 'the ribbon shader must sample the lagged spine');
  assert.match(fn, /int last = int\(uCenterCount\) - 1; int first = 0;/);
  assert.match(fn, /if \(uUseLag > 1\.5\) first = gl_InstanceID \* int\(uCenterCount\);/);
  assert.match(fn, /float s = clamp\(station, 0\.0, float\(last\)\); int i = int\(s\); float along = s - float\(i\);/);
  assert.match(fn, /prev = uCenters\[first \+ max\(i - 1, 0\)\]\.xyz;/);
  assert.match(fn, /a = uCenters\[first \+ i\]\.xyz;/);
  assert.match(fn, /b = uCenters\[first \+ min\(i \+ 1, last\)\]\.xyz;/);
  assert.match(fn, /next = uCenters\[first \+ min\(i \+ 2, last\)\]\.xyz;/);
  assert.match(fn, /direction = mix\(b, next, along\) - mix\(prev, a, along\);/);
  assert.match(fn, /return mix\(a, b, along\);/);
  assert.match(shader, /float stationF = s \* \(uCenterCount - 1\.0\);/);
  assert.match(shader, /vec3 spine = lagCenter\(stationF, delta\);/);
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
  ['src/render/dynamicBufferRanges.js', 'FloatType is only compared against a buffer type in createRowPublisher; creates no texture'],
  ['src/render/instanceLayer/instanceLayer.js', 'BatchedMesh finish palette DataTexture: DataTexture defaults are NEAREST/NEAREST (pinned below)'],
  ['src/render/weapons/contactMarks.js', 'receiverFaces DataTexture read with texelFetch in the vertex shader; NEAREST by DataTexture default (checked below)'],
]);

test('audited FloatType DataTextures stay NEAREST (contact-marks faces texture)', () => {
  const pool = new HullScorchPool(new THREE.Scene(), { capacity: 2 });
  assert.equal(pool.faces.type, THREE.FloatType, 'expected the float faces texture to be checked');
  assertFilterableEverywhere(pool.faces, 'contact-marks receiverFaces');
  assert.match(pool.material.vertexShader, /texelFetch\(receiverFaces/,
    'receiverFaces must be read by texelFetch, never a filtered lookup');
  // The instance-layer palette relies on the same DataTexture defaults.
  const palette = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  assertFilterableEverywhere(palette, 'DataTexture float default');
});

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
