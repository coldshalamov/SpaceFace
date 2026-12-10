import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { PAINTED_RING_URL, PAINTED_RING_URL_2 } from '../src/render/paintedPlanets.js';

test('Helios sector entry admits the painted planet under its authored sun after decode', async (t) => {
  const decodes = new Map();
  const loading = Promise.withResolvers();
  t.mock.method(KTX2Loader.prototype, 'load', (url, onLoad) => {
    decodes.set(url, onLoad);
    if (url === `${PAINTED_RING_URL_2}.ktx2`) loading.resolve();
  });
  const originalDocument = globalThis.document;
  globalThis.document = { createElementNS() {} };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });
  class TestBackground extends SpaceBackground {
    _bakeFlareAtlas() { return null; }
    _bakePlanetTarget() { return new THREE.WebGLRenderTarget(1, 1); }
    bakeAll() {}
    _createStars() {}
    _createFlares() {}
    _createComet() {}
    _spawnStructureCard() {}
    _requestSkyPlate() {}
    _publishOpeningSubmissionPackage() {}
  }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(0, 120, -90);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const sky = new TestBackground(new THREE.Scene(), { meta: { seed: 4242 }, mode: 'loading', render: {} },
    { camera });
  t.after(() => sky.dispose());

  const sector = { id: 'sector_helios_prime' };
  const profile = resolveSectorVisualProfile(sector);
  sky.onSectorEnter(sector, profile);

  assert.equal(sky.planets.length, 1);
  const { sprite, spec } = sky.planets[0];
  assert.equal(sprite.material.map.userData.paintedPlanet, undefined, 'the sky has a procedural body while decoding');
  const queued = [];
  sky.renderer = { userData: { spacefaceQueuePipelineAdmission: (subject) => queued.push(subject) } };
  await loading.promise;
  const ringUrl = (spec.seed & 2) === 0 ? PAINTED_RING_URL : PAINTED_RING_URL_2;
  decodes.get(`${ringUrl}.ktx2`)(new THREE.Texture());

  const { mat } = sky.planets[0];
  assert.equal(sky.planets[0].sprite, sprite, 'the same landmark is retained when its painting arrives');
  assert.deepEqual(queued, [sprite], 'the renderer admits the changed sprite through its existing lane');
  assert.match(mat.customProgramCacheKey(), /background-far-depth/);
  assert.equal(sprite.material, mat);
  const { frac, lightAngle } = profile.background.composition.signatureHero;
  const style = mat.userData.sfPlanetStyle;
  assert.equal(mat.map.userData.paintedPlanet, true);
  assert.deepEqual(style.uPLightDir.value.toArray(), [Math.cos(lightAngle), Math.sin(lightAngle)]);
  assert.ok(style.uPRingShape.value.x > 0, 'the painted ring gives the shader its opening ratio');
  const diameter = sprite.scale.x * mat.map.userData.paintedPlanetDiameter;
  const oldDiameter = 0.28 * sky.H * Math.max(1.15, sky.heroSizeK) * 0.58;
  assert.equal(frac, 0.378);
  assert.ok(Math.abs(diameter / oldDiameter - 1.35) < 1e-9);
});

test('the painted sprite defines one disc shading helper and retains planet parallax', () => {
  const source = readFileSync(new URL('../src/render/spaceBackground.js', import.meta.url), 'utf8');
  assert.equal([...source.matchAll(/\bvec3\s+shadePaintedPlanetDisc\s*\(/g)].length, 1);
  const parallax = source.match(/\bconst PLANET_PAR = ([\d.]+)/);
  assert.ok(Number(parallax?.[1]) >= 0.055);
});
