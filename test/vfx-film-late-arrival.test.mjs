// The effects start before the smoke and gas films are here; each layer joins when its film lands.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';

test('films that arrive after a dropped first try are attached to the running effects', async (t) => {
  const readBuiltin = process.getBuiltinModule;
  const dropped = new Set();
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (/VolumeData\/(rle|density|motion)\.js$/.test(specifier) && !dropped.has(specifier)) {
        dropped.add(specifier);
        throw new Error('dropped download');
      }
      return next(specifier, context);
    },
  });
  process.getBuiltinModule = undefined;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 };
  t.after(() => { hooks.deregister(); process.getBuiltinModule = readBuiltin; delete globalThis.window; });

  const { vfx } = await import('../src/render/vfx.js');
  const { DENSITY_FILM, DENSITY_VOLUME_PAYLOAD_READY } = await import('../src/render/combat/densityVolumeData.js');
  const { GAS_VOLUME_PAYLOAD_READY } = await import('../src/render/combat/gas/gasVolumeData.js');
  const texture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = {
    fire: texture(), smoke: texture(), ring: texture(), spark: texture(), rupture: texture(), motion: texture(),
  };
  const state = {
    playerId: 1, tick: 1, simTime: 1, mode: 'flight', player: {}, entities: new Map(), entityList: [],
    settings: { video: {}, accessibility: {} }, render: { scene: new THREE.Scene() },
  };
  const effects = Object.create(vfx);
  effects.init({ state, bus: createBus(), helpers: { player: () => null },
    vfxTextures: { flipbookTextures, owns: () => true } });
  t.after(() => effects.destroy());
  const density = effects._spriteBatches.smoke.texture;
  assert.equal(effects._gas, null);
  assert.equal(density.image.width, 1, 'one empty voxel until the film lands');
  let released = 0;
  density.addEventListener('dispose', () => { released++; });

  assert.deepEqual(await Promise.all([DENSITY_VOLUME_PAYLOAD_READY, GAS_VOLUME_PAYLOAD_READY]), [true, true]);
  assert.equal(dropped.size, 3);
  assert.equal(density.image.width, DENSITY_FILM.grid * 2);
  assert.equal(density.image.data.length, DENSITY_FILM.grid ** 3 * DENSITY_FILM.frames * 2);
  assert.equal(released, 1, 'the one-voxel storage is released so the full film can be allocated');
  assert.equal(effects._gas.mesh.parent, state.render.scene);
  assert.equal(effects._gas.emitFractureDust({ x: 0, y: 0, z: 0, heading: 0, severity: 1, scale: 4 }), true);
});
