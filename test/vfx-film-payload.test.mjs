// The smoke and gas films are downloaded after the code. Losing them must cost only the smoke.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { loadModelTruthCensus } from '../src/data/modelTruth.js';
import { createFilmPayload } from '../src/render/combat/filmPayload.js';

const quietErrors = (t) => t.mock.method(console, 'error', () => {});

test('a film that loads on a later try is ready', async () => {
  let tries = 0;
  const film = createFilmPayload('test', {
    a: async () => { if (++tries < 3) throw new Error('offline'); return { default: 'bytes' }; },
  }, null, [0, 0]);
  assert.equal(film.available(), false);
  assert.throws(() => film.read('a'), /before it arrived/);
  assert.equal(await film.ready, true);
  assert.equal(film.available(), true);
  assert.equal(film.read('a'), 'bytes');
});

test('a film that never loads resolves false after its retries and says so once', async (t) => {
  const errors = quietErrors(t);
  let tries = 0;
  const film = createFilmPayload('test', {
    a: async () => { tries++; throw new Error('offline'); },
    b: async () => ({ default: 'bytes' }),
  }, null, [0, 0]);
  assert.equal(await film.ready, false);
  assert.equal(tries, 3);
  assert.equal(film.available(), false);
  assert.equal(errors.mock.callCount(), 1);
});

test('with both film downloads lost, every other effect still exists and draws', async (t) => {
  const errors = quietErrors(t);
  // A plain browser: a window, no require(), and a server that drops the film files.
  const readBuiltin = process.getBuiltinModule;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (/VolumeData\/(rle|density|motion)\.js$/.test(specifier)) throw new Error('dropped download');
      return next(specifier, context);
    },
  });
  process.getBuiltinModule = undefined;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 };
  t.after(() => { hooks.deregister(); process.getBuiltinModule = readBuiltin; delete globalThis.window; });

  const { vfx, createVfxPrecompileSalvo } = await import('../src/render/vfx.js');
  const { DENSITY_VOLUME_PAYLOAD_READY } = await import('../src/render/combat/densityVolumeData.js');
  const { GAS_VOLUME_PAYLOAD_READY } = await import('../src/render/combat/gas/gasVolumeData.js');
  const texture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = {
    fire: texture(), smoke: texture(), ring: texture(), spark: texture(), rupture: texture(), motion: texture(),
  };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, hull: 100, hullMax: 100,
  };
  const state = {
    playerId: 1, tick: 1, simTime: 1, mode: 'flight', player: {},
    entities: new Map([[1, player]]), entityList: [player],
    settings: { video: {}, accessibility: {} }, render: { scene: new THREE.Scene() },
  };
  const effects = Object.create(vfx);
  const vfxTextures = { flipbookTextures, owns: () => true };
  effects.init({ state, bus: createBus(), helpers: { player: () => player }, vfxTextures });
  t.after(() => effects.destroy());

  const working = () => {
    for (const owner of ['_weaponPresenter', '_combatBeams', '_tetherCable', '_leanEffects', '_spriteBatches',
      '_explosionRupture', '_arcadeStructural']) assert.ok(effects[owner], `${owner} exists`);
    assert.equal(effects._gas, null);
  };
  working(); // while the downloads are still in flight
  assert.equal(await DENSITY_VOLUME_PAYLOAD_READY, false);
  assert.equal(await GAS_VOLUME_PAYLOAD_READY, false);
  working();
  assert.equal(errors.mock.callCount(), 2, 'each lost film is reported once');

  await loadModelTruthCensus(); // main.js has the hull measurements before it starts any effect
  effects.update(1 / 60);
  assert.ok(effects._spawnSprite(0, 5, 0, 5, 1, 1, 2, 1, 0, '#ffffff', 0, 0), 'sprites spawn');
  effects.update(1 / 60);
  assert.equal(errors.mock.callCount(), 2, 'the frame runs without a fault');
  assert.ok(createVfxPrecompileSalvo({ vfxTextures }), 'the loading warm-up runs without the gas sample');
});
