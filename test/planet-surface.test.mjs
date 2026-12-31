import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import sharp from 'sharp';
import * as THREE from 'three';
import { createPlanetFactory } from '../src/render/planetFactory.js';
import { PLANET_SITE } from '../src/data/planets.js';
import {
  PLANET_DETAIL_ASSETS, preparedPlanetSurfaceUrl, preloadPlanetDetailLibrary,
} from '../src/render/planetDetailLibrary.js';
import { buildPlanetSiteVisual, paintPlanetSurface } from '../src/render/planetSiteVisual.js';

const site = { ...PLANET_SITE, siteId: PLANET_SITE.id };

function build(admission) {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }),
    }),
  };
  try {
    return buildPlanetSiteVisual({ data: { planetSite: site } }, { detailAdmission: admission });
  } finally {
    globalThis.document = previous;
  }
}

test('Anvil map matches the released sector seed, palette, weather and texture budget', async () => {
  const url = preparedPlanetSurfaceUrl(site);
  assert.ok(url);
  assert.equal(preparedPlanetSurfaceUrl({ ...site, seed: site.seed + 1 }), null);
  assert.equal(preparedPlanetSurfaceUrl({ ...site, planetType: 'ice' }), null);
  assert.equal(preparedPlanetSurfaceUrl({ ...site, siteId: 'other' }), null);
  const file = fileURLToPath(new URL('..' + url, import.meta.url));
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [1024, 512]);
  const source = new Uint8ClampedArray(data.length);
  paintPlanetSurface(source, info.width, site.planetType, site.seed);
  let error = 0;
  for (let i = 0; i < data.length; i++) error += Math.abs(data[i] - source[i]);
  assert.ok(error / (3 * info.width * info.height) < 1.2, 'regenerate with node scripts/bake-anvil-map.mjs');
});

test('both flight caps share continuous UVs and only the equator changes charts', () => {
  const group = build({ prepare: async () => ({ ok: true }) });
  const { position, uv } = group.children[0].geometry.attributes;
  assert.equal(position.count, 720 * 3);
  const seen = new Map();
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    assert.ok(u > 0 && u < 1 && v > 0 && v < 1);
    const y = position.getY(i);
    if (Math.abs(y) <= 0.108) continue;
    const key = [position.getX(i), y, position.getZ(i)].join(',');
    if (seen.has(key)) assert.deepEqual([u, v], seen.get(key));
    else seen.set(key, [u, v]);
  }
  assert.deepEqual(seen.get('0,1,0'), [0.25, 0.5]);
  assert.deepEqual(seen.get('0,-1,0'), [0.75, 0.5]);
  group.userData.planetVisual.bodyMat.dispose();
});

test('a retired or stale Anvil cannot publish the decoded map over the current preview', async () => {
  const requests = [];
  await preloadPlanetDetailLibrary(null, {
    onDemand: true,
    loadTexture: async url => {
      requests.push(url);
      return new THREE.Texture({ url });
    },
  });
  assert.equal(requests.length, 0);
  let generation = 0, release, start;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { start = resolve; });
  const admission = {
    generation: () => generation,
    async prepare(texture, options) {
      if (texture.image.url === preparedPlanetSurfaceUrl(site)) {
        start();
        await gate;
      }
      return { ok: options.isActive() };
    },
  };
  const retired = build(admission).userData.planetVisual;
  const { bodyMat, albedo, detail } = build(admission).userData.planetVisual;
  const preview = bodyMat.uniforms.uMap.value;
  assert.equal(preview.isCanvasTexture, true);
  assert.ok(preview.image.width <= 256);
  let released = 0;
  preview.addEventListener('dispose', () => released++);
  await started;
  await detail.ready;
  assert.equal(bodyMat.uniforms.uDetail.value.image.url, PLANET_DETAIL_ASSETS.cloud);
  assert.equal(bodyMat.uniforms.uMap.value, preview);
  assert.deepEqual(requests, [preparedPlanetSurfaceUrl(site), PLANET_DETAIL_ASSETS.cloud]);
  retired.bodyMat.dispose();
  const stale = albedo.ready;
  generation++;
  bodyMat.onBeforeRender();
  assert.notEqual(albedo.ready, stale);
  release();
  await Promise.all([stale, albedo.ready, retired.albedo.ready]);
  assert.equal(retired.albedo.status, 'cancelled');
  assert.equal(retired.bodyMat.uniforms.uMap.value.isCanvasTexture, true);
  assert.equal(albedo.status, 'ready');
  assert.equal(released, 1);
  assert.equal(bodyMat.uniforms.uMap.value.image.url, preparedPlanetSurfaceUrl(site));
  assert.equal(bodyMat.uniforms.uMap.value.colorSpace, THREE.SRGBColorSpace);
  bodyMat.dispose();
});

test('preview and flight keep a six percent limb around planets at every scale', () => {
  const factory = createPlanetFactory();
  const group = build({ prepare: async () => ({ ok: true }) });
  const [flight, halo] = group.children;
  function check(body, shell) {
    const radius = body.getWorldScale(new THREE.Vector3()).x;
    const outer = shell.getWorldScale(new THREE.Vector3()).x;
    assert.ok(Math.abs(outer / radius - 1.06) < 1e-6);
    assert.equal(shell.material.fragmentShader, halo.material.fragmentShader);
    assert.equal(shell.material.side, THREE.BackSide);
    assert.equal(shell.material.depthWrite, false);
  }
  check(flight, halo);
  for (const radius of [0.25, 18, 450]) {
    const body = factory.buildPlanetMesh('rocky', radius, 5);
    check(body, body.children[0]);
    factory.disposeBodies([{ mesh: body }]);
  }
  flight.material.dispose();
  halo.material.dispose();
});
