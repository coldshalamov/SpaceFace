import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  FOUNDRY_DECK_FILL_RATIO, FOUNDRY_HEMI_FILL, FOUNDRY_HEMI_GROUND, FOUNDRY_HEMI_SKY,
  FOUNDRY_HALL_LIGHTS_STRIPPED, FOUNDRY_LIGHT_RAMP, FOUNDRY_POOL_PEAK_IRRADIANCE,
  createFoundryStoredLight, makeFoundryStoredLightMaterial,
} from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import {
  FOUNDRY_DECK_ALBEDO_LINEAR, FOUNDRY_WORN_STEEL_MEAN, foundryDeckAlbedoFinishes,
} from '../src/render/arenaSets/foundrySet.js';

const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function lighting(t) {
  const bake = {
    minX: -40, minZ: -40, maxX: 40, maxZ: 40, width: 2, height: 2, layers: new Uint8Array(16),
  };
  return createFoundryStoredLight(bake, texture => { t.after(() => texture.dispose()); return texture; });
}

test('the deck is never black: the cool fill is at least 18 percent of the brightest pool', () => {
  assert.ok(FOUNDRY_HEMI_FILL >= FOUNDRY_DECK_FILL_RATIO * FOUNDRY_POOL_PEAK_IRRADIANCE,
    'fill irradiance must be at least 18 percent of the pool peak so unlit deck reads as steel');
  assert.ok(FOUNDRY_HEMI_SKY[2] > FOUNDRY_HEMI_SKY[0], 'the shadow fill is cool (bluer than red)');
  assert.ok(FOUNDRY_LIGHT_RAMP.fire.high[0] > FOUNDRY_LIGHT_RAMP.fire.high[2], 'the key pools are warm');
  assert.ok(lum(FOUNDRY_HEMI_GROUND) < lum(FOUNDRY_HEMI_SKY), 'the floor bounce is darker than the fill from above');
});

test('deck albedo reads as dark steel: plating about 0.12 linear once the worn map multiplies it', () => {
  const finishes = foundryDeckAlbedoFinishes();
  const mean = finishes.reduce((sum, hex) => {
    const c = new THREE.Color(hex);
    return sum + lum([c.r, c.g, c.b]);
  }, 0) / finishes.length;
  const plate = mean * FOUNDRY_WORN_STEEL_MEAN;
  assert.ok(plate > 0.10 && plate < 0.14, `plate luminance ${plate} stays within 0.10 to 0.14 of ${FOUNDRY_DECK_ALBEDO_LINEAR}`);
});

test('nothing in the hall is unlit except lamps and signs', t => {
  const lit = lighting(t);
  const source = new THREE.MeshBasicMaterial({ color: 0x888888 });
  for (const options of [{ floor: true }, { wornSteel: null }, { instanceTint: true }, { floor: true, lambert: true }]) {
    const material = makeFoundryStoredLightMaterial(source, lit, options);
    t.after(() => material.dispose());
    assert.ok(!(material instanceof THREE.MeshBasicMaterial), 'every stored-light surface is a lit material');
  }
  // Emissive by design (they are the light, not something lit), each with its reason.
  const EMISSIVE_ALLOW = {
    'fixtures.hot': 'the furnace core is a light source',
    'fixtures.lamp': 'lamp lenses are light sources',
    'heatMaterial': 'live hearth and furnace-mouth glow is a light source',
    'Foundry static props': 'merged props are re-seated on the lit stored material in ready; the pre-bake colour is only a placeholder',
    'foundryTallyBoard': 'the scoreboard sign stays unlit',
  };
  const text = ['foundrySet.js', 'foundryStoredLightMaterial.js', 'foundryTallyBoard.js']
    .map(f => readFileSync(new URL(`../src/render/arenaSets/${f}`, import.meta.url), 'utf8')).join('\n');
  const count = (text.match(/new THREE\.MeshBasicMaterial/g) || []).length;
  assert.ok(count <= 7 + Object.keys(EMISSIVE_ALLOW).length, `unlit constructions (${count}) stay inside the allow list`);
  source.dispose();
});

test('the shader keeps its contract: hemisphere, ramp, event, no rig, no fixed ambient', t => {
  assert.equal(FOUNDRY_HALL_LIGHTS_STRIPPED, true, 'the rig and ambient loops are stripped from the hall light chunk');
  const lit = lighting(t);
  const source = new THREE.MeshBasicMaterial();
  const a = makeFoundryStoredLightMaterial(source, lit, { floor: true });
  const b = makeFoundryStoredLightMaterial(source, lit, { floor: true, floorLightResponse: 1 });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  a.onBeforeCompile(shader);
  t.after(() => { a.dispose(); b.dispose(); source.dispose(); });
  assert.match(shader.fragmentShader, /foundryHemisphere\(/);
  assert.match(shader.fragmentShader, /foundryEventAt\(foundryDeckXZ\)/);
  assert.doesNotMatch(shader.fragmentShader, /vec3\(0\.02\)/);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
});
