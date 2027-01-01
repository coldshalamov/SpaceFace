// A perfect release paints no pressure ring over the thing that was thrown.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createExplosionPresentationMethods } from '../src/render/vfx/explosionPresentationVfx.js';

const SPR = { SPR_COMBUSTION: 4, SPR_FLASH: 0, SPR_PUFF: 2, SPR_PRESSURE: 5 };

function rig() {
  const seen = { sprites: [], particles: 0, lights: 0 };
  const color = () => ({ set() { return this; }, multiplyScalar() { return this; } });
  const owner = Object.assign(createExplosionPresentationMethods(SPR), {
    _scene: {},
    state: { settings: { video: { arcadeEffects: 'full' } } },
    _tableVfxCulled: () => false,
    _spawnSprite: (kind) => { seen.sprites.push(kind); return { admissionSerial: 7 }; },
    _spawnParticle: () => { seen.particles++; },
    _eventLight: () => { seen.lights++; },
    _flashSize: (size) => size,
    _toLocalXZ: (x, z) => ({ x, z }),
    _c0: color(),
    _c1: color(),
  });
  return { owner, seen };
}

const beat = (cause) => ({ cause, pos: { x: 10, z: 5 }, massClass: 'heavy' });

test('a razor release paints nothing', () => {
  const { owner, seen } = rig();
  owner._emitHeroPressure(beat('razorRelease'));
  assert.deepEqual(seen.sprites, []);
  assert.equal(seen.particles, 0);
  assert.equal(seen.lights, 0);
});

test('a crushing kill still paints its pressure front first', () => {
  const { owner, seen } = rig();
  owner._emitHeroPressure(beat('throwKillHeavy'));
  assert.equal(seen.sprites[0], SPR.SPR_PRESSURE);
  assert.ok(seen.particles > 0);
});

test('a haul burst still paints its pressure front first', () => {
  const { owner, seen } = rig();
  owner._emitHeroPressure(beat('haulBurst'));
  assert.equal(seen.sprites[0], SPR.SPR_PRESSURE);
  assert.ok(seen.particles > 0);
});
