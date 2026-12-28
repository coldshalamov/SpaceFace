import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { arenaPosterLayers } from '../src/ui/swarmArenaArt.js';
import { SWARM_DOOR_THUMBS, setDoorThumbnail } from '../src/ui/swarmDoorThumbnails.js';

test('door thumbnails match the delivered widths, crop and aspect ratio of their full-size candidates', async () => {
  for (const [file, path] of Object.entries(SWARM_DOOR_THUMBS)) {
    const source = file.startsWith('ship_') ? 'renders/hulls' : 'kit/assets/tiles';
    const src = `assets/ui/${source}/${file}`;
    const full = await sharp(src).metadata();
    const small = await sharp(path).metadata();
    const img = {};
    setDoorThumbnail(img, src);
    assert.equal(img.loading, 'lazy');
    assert.equal(img.src, src);
    assert.ok(img.srcset.endsWith(`${path} ${small.width}w, ${src} ${full.width}w`), file);
    assert.equal(small.width * full.height, small.height * full.width, file);
    if (file.startsWith('ship_')) assert.ok(small.hasAlpha, file);
    assert.ok(small.width < full.width, file);
  }
});

test('fitting a different gun retires the stock thumbnail', () => {
  const img = { removeAttribute(name) { delete this[name]; } };
  setDoorThumbnail(img, 'ship_kestrel.hero.webp');
  assert.ok(img.srcset);
  setDoorThumbnail(img, 'rig/ship_kestrel.other-gun.webp');
  assert.equal(img.srcset, undefined);
  assert.equal(img.src, 'rig/ship_kestrel.other-gun.webp');
});

test('cold arena changes hold the old image, discard stale decodes and release both layers on exit', async () => {
  const pending = [];
  const layers = [0, 1].map(() => ({
    classList: new Set(), removeAttribute(name) { delete this[name]; },
    decode() { return new Promise(resolve => pending.push(resolve)); },
  }));
  for (const { classList } of layers) classList.remove = classList.delete;
  const art = arenaPosterLayers(layers);
  const shown = () => layers.filter(img => img.classList.has('is-on')).map(img => img.src);
  assert.equal(pending.length, 0);
  art.show('foundry');
  art.show('foundry');
  assert.equal(pending.length, 1);
  pending.shift()(); await Promise.resolve();
  assert.deepEqual(shown(), ['foundry']);
  art.show('lagrange');
  art.show('cryo');
  pending.shift()(); await Promise.resolve();
  assert.deepEqual(shown(), ['foundry']);
  pending.shift()(); await Promise.resolve();
  assert.deepEqual(shown(), ['cryo']);
  art.show('lagrange');
  art.show('cryo');
  pending.shift()(); await Promise.resolve();
  assert.deepEqual(shown(), ['cryo']);
  art.show('foundry');
  art.release();
  pending.shift()(); await Promise.resolve();
  assert.deepEqual(shown(), []);
  assert.ok(layers.every(layer => !layer.src));
});
