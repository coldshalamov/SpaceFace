import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as THREE from 'three';
import { resolveBackgroundComposition, resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { buildSignatureHeroAnchor, SpaceBackground } from '../src/render/spaceBackground.js';

import {
  PAINTED_PLANET_URL,
  PAINTED_PLANET_URL_2,
  PAINTED_RING_URL,
  PAINTED_RING_URL_2,
  PaintedPlanets,
} from '../src/render/paintedPlanets.js';

function makeLibrary(options) {
  const loads = [];
  const loader = {
    load(url, onLoad, _progress, onError) {
      const texture = new THREE.Texture();
      loads.push({ url, onLoad, onError, texture });
      return texture;
    },
  };
  return { library: new PaintedPlanets(loader, options), loads, loader };
}

test('the second atlas and ring ship beside the first', () => {
  for (const url of [PAINTED_PLANET_URL, PAINTED_PLANET_URL_2, PAINTED_RING_URL, PAINTED_RING_URL_2]) {
    assert.equal(existsSync(fileURLToPath(new URL(`..${url}`, import.meta.url))), true, `${url} is missing`);
  }
});

test('the first pair still loads first, so the original sky never waits on the second atlas', () => {
  const { loads } = makeLibrary();
  assert.deepEqual(loads.map((load) => load.url), [PAINTED_PLANET_URL, PAINTED_RING_URL, PAINTED_PLANET_URL_2, PAINTED_RING_URL_2]);
});

test('fixed v17 Helios packet sky only admits its original ring atlas through camera changes', (t) => {
  class HeldSky extends SpaceBackground {
    _measureGeometry() { this.heroDist = 400; this.heroSizeK = 4; this.quadSize = 800; }
    _bakeFlareAtlas() { return null; }
    bakeAll() {}
    _createStars() {}
    _createFlares() {}
    _createComet() {}
    _spawnStructureCard() {}
    _requestSkyPlate() {}
    _publishOpeningSubmissionPackage() {}
  }
  const { library, loads, loader } = makeLibrary({ fixedRingedPlanet: true });
  const sector = { id: 'sector_helios_prime' };
  const profile = resolveSectorVisualProfile(sector);
  const composition = resolveBackgroundComposition(profile);
  const seed = 4242;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(0, 120, 90);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const sky = new HeldSky(new THREE.Scene(), { meta: { seed }, mode: 'loading', render: {} },
    { camera, textureLoader: loader, fixedRingedPlanet: true });
  try {
    assert.equal(loads.length, 0, 'provisional heroes must not acquire an atlas');
    const spec = buildSignatureHeroAnchor(composition, null, null, seed, sector.id);
    const admitted = sky.paintedPlanets.get(spec);
    assert.equal(sky.paintedPlanets.ready, false);
    assert.equal(composition.planetChance, 0);
    assert.deepEqual(loads.map(({ url }) => url), [PAINTED_RING_URL]);
    const eager = makeLibrary();
    assert.deepEqual(admitted.userData, eager.library.get(spec).userData);
    assert.equal(admitted.colorSpace, eager.library.get(spec).colorSpace);
    eager.library.dispose();
    loads[0].onLoad();
    assert.equal(sky.paintedPlanets.ready, true);
    sky.onSectorEnter(sector, profile);
    for (const [zoom, pan] of [[0.65, 30000], [2.1, -30000], [1, 0]]) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      sky.camX = pan;
      sky.camZ = pan;
      sky._refreshHeroes(true);
      assert.equal(sky.paintedPlanets.get(sky._signatureHeroAnchor), admitted);
    }
    assert.deepEqual(sky.paintedPlanets.contextLossResources(), [admitted]);
    assert.equal(loads.length, 1);
    let retired = 0;
    admitted.addEventListener('dispose', () => retired++);
    sky.paintedPlanets.dispose();
    assert.equal(retired, 1);

    const unused = makeLibrary({ fixedRingedPlanet: true });
    unused.library.get(spec);
    t.mock.method(console, 'error', () => {});
    unused.loads[0].onError(new Error('fixture decode failure'));
    assert.equal(unused.library.failed, true);
    assert.equal(unused.library.ready, false);
    assert.equal(unused.library.get(spec), null);
    assert.equal(unused.loads.length, 1);
    unused.library.dispose();
  } finally {
    library.dispose();
  }
});

test('context-loss provider publishes both atlas textures and every UV view wrapper', () => {
  const { library } = makeLibrary();
  const resources = library.contextLossResources();
  assert.deepEqual(resources, [
    library.texture,
    library.extraTexture,
    library.ringTexture,
    library.ringTexture2,
    ...library.views,
    ...library.extraViews,
  ]);
});

test('four more painted looks share the second image, laid out like the first atlas', () => {
  const { library, loads } = makeLibrary();
  const second = loads[2].texture;
  assert.equal(library.extraViews.length, 4);
  library.extraViews.forEach((view, i) => {
    assert.equal(view.source, second.source, 'extra views share the second atlas storage');
    assert.deepEqual(view.repeat.toArray(), [0.5, 0.5]);
    assert.deepEqual(view.offset.toArray(), [(i % 2) * 0.5, i < 2 ? 0.5 : 0]);
    assert.equal(view.userData.paintedPlanet, true);
  });
  const version = library.extraViews[0].version;
  loads[2].onLoad();
  assert.ok(library.extraViews[0].version > version, 'a decoded second atlas uploads its views');
  assert.equal(library.ready, false, '`ready` still means the first pair only');
});

test('each planet type reaches both atlases and every one of the eight looks across seeds', () => {
  const { library } = makeLibrary();
  const looks = new Set();
  const byType = { gas: new Set(), ice: new Set(), rocky: new Set() };
  for (let seed = 0; seed < 64; seed += 1) {
    for (const type of Object.keys(byType)) {
      const view = library.get({ type, seed });
      assert.ok(view, `${type} seed ${seed} must resolve`);
      byType[type].add(view);
      looks.add(view);
    }
  }
  assert.equal(byType.gas.size, 2, 'gas giants: the original and the cyan ice giant');
  assert.equal(byType.ice.size, 2, 'ice worlds: the original and the frozen rift world');
  assert.equal(byType.rocky.size, 4, 'rocky worlds: both originals plus the ember and dune worlds');
  assert.equal(looks.size, 8);
  // Selection is deterministic: a sector keeps its planets.
  assert.equal(library.get({ type: 'rocky', seed: 12345 }), library.get({ type: 'rocky', seed: 12345 }));
  // The original mapping is preserved for the seeds that already existed.
  assert.equal(library.get({ type: 'gas', seed: 1 }), library.views[1]);
});

test('the two ringed giants are chosen by seed', () => {
  const { library } = makeLibrary();
  assert.equal(library.get({ type: 'gas', ring: true, seed: 0 }), library.ringTexture);
  assert.equal(library.get({ type: 'gas', ring: true, seed: 2 }), library.ringTexture2);
  assert.ok(library.ringTexture2.userData.paintedPlanetDiameter > 0.4 && library.ringTexture2.userData.paintedPlanetDiameter < 0.55);
});

test('a failed second atlas uses the same reported fallback, so no planet is ever left blank', () => {
  const { library, loads } = makeLibrary();
  const error = console.error;
  console.error = () => {};
  try { loads[2].onError(new Error('404')); } finally { console.error = error; }
  assert.equal(library.failed, true);
  assert.equal(library.get({ type: 'rocky', seed: 4 }), null);
});

test('dispose frees the second atlas and ring and ignores late callbacks', () => {
  const { library, loads } = makeLibrary();
  library.dispose();
  loads[2].onLoad();
  loads[3].onError?.(new Error('late'));
  assert.equal(library.get({ type: 'gas', seed: 3 }), null);
});
