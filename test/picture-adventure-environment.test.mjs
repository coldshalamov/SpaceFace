import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FogExp2, PCFShadowMap, PerspectiveCamera, Scene } from 'three';
import { createPictureAdventureEnvironment } from '../src/render/worker/pictureAdventureEnvironment.js';

function fixture({ lost = false } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const signal = new AbortController();
  const initialFog = new FogExp2(0x234567, 0.001);
  scene.fog = initialFog;
  const renderer = {
    shadowMap: { enabled: false, type: 0 },
    getContext: () => ({ isContextLost: () => lost }),
  };
  const environment = createPictureAdventureEnvironment({
    scene, camera, renderer, settings: { video: { shadows: true } }, signal: signal.signal,
  });
  return { scene, renderer, initialFog, signal, environment };
}

test('Adventure environment rejects an unknown or incomplete sector identity', async () => {
  const { environment } = fixture();
  try {
    assert.equal(await environment.prepare({ sectorId: 'invented-sector', enterSerial: 1, seed: 7 }), false);
    assert.equal(await environment.prepare({ sectorId: 'sector_helios_prime', seed: 7 }), false);
    assert.equal(await environment.prepare({ sectorId: 'sector_helios_prime', enterSerial: -1, seed: 7 }), false);
    assert.equal(await environment.prepare({ sectorId: 'sector_helios_prime', enterSerial: 1, seed: NaN }), false);
    assert.equal(environment.failureReason, 'Invalid Adventure sector identity');
    assert.equal(environment.update(0, 0, { x: 0, z: 0 }), false);
  } finally {
    environment.dispose();
  }
});

test('A lost or retired worker environment cannot admit an Adventure sector', async () => {
  const { scene, renderer, initialFog, signal, environment } = fixture({ lost: true });
  const sector = { sectorId: 'sector_helios_prime', enterSerial: 1, seed: 7 };
  assert.equal(scene.children.length, 5);
  assert.equal(renderer.shadowMap.type, PCFShadowMap);
  assert.equal(await environment.prepare(sector), false);

  signal.abort();
  environment.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(scene.fog, initialFog);
  assert.deepEqual(renderer.shadowMap, { enabled: false, type: 0 });
  assert.equal(await environment.prepare(sector), false);
});
