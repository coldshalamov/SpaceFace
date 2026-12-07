import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  FOUNDRY_EVENT_CAP,
  createFoundryEventLight,
  foundryGroundEventSpec,
} from '../src/render/arenaSets/foundryEventLight.js';

function sourceFor(spec, x = 0, z = 0, priority = 3) {
  return { ground: spec, priority, intensity: 1, position: { x, z } };
}

function registry(sources) {
  return { sources };
}

function centrePixel(field) {
  const width = 96;
  const offset = (39 * width + 48) * 4;
  return [...field.texture.image.data.slice(offset, offset + 3)].map(THREE.DataUtils.fromHalfFloat);
}

test('Foundry event splats warm the deck immediately and fade out', () => {
  const field = createFoundryEventLight();
  const spec = foundryGroundEventSpec('explosion', null, { distance: 100 });
  const sources = [sourceFor(spec)];
  const camera = { position: { x: 0, z: 0 } };

  const first = field.update(0, registry(sources), camera, null);
  assert.equal(first.active, 1);
  assert.equal(first.uploaded, true);
  const [r, g, b] = centrePixel(field);
  assert.ok(Math.abs(r - 1.2) < 0.01 && Math.abs(g - 1.2 * 210 / 255) < 0.01 && Math.abs(b - 1.2 * 160 / 255) < 0.01,
    `the splat map is half float and does not clip: one 1.2 blast reads 1.2 times its colour, got ${[r, g, b]}`);

  field.update(spec.ttl * 0.5, registry(sources), camera, null);
  const halfway = centrePixel(field);
  assert.ok(halfway[0] < 0.6, `the kill splat fades inside its ttl, got ${halfway[0]}`);

  field.update(spec.ttl, registry(sources), camera, null);
  assert.deepEqual(centrePixel(field), [0, 0, 0]);
  const quiet = field.update(1 / 60, registry([]), camera, null);
  assert.equal(quiet.uploaded, false, 'a quiet field does not upload every frame');
  field.dispose();
});

test('Foundry event admission excludes decorative and sustained light kinds', () => {
  assert.equal(foundryGroundEventSpec('thrust', null, { distance: 140 }), null);
  assert.equal(foundryGroundEventSpec('cue', null, { distance: 120 }), null);
  assert.equal(foundryGroundEventSpec('collision', null, { distance: 120 }), null,
    'ordinary collisions stay out; the crush severity names the deck event');
  const crush = foundryGroundEventSpec('collision', 'crush', { distance: 160 });
  assert.equal(crush.colorHex, 0xffb070);
  assert.equal(crush.radius, 80);
  assert.equal(crush.intensity, 1.4);
  assert.equal(crush.ttl, 0.2);
  assert.equal(foundryGroundEventSpec('explosion', 'beat', { distance: 130, groundSize: 'small-kill' }).radius, 55);
  assert.equal(foundryGroundEventSpec('explosion', 'beat-rupture', { distance: 180, groundSize: 'large-kill' }).radius, 110);
  assert.equal(foundryGroundEventSpec('explosion', 'beat', { distance: 130, groundSize: 'small-kill', intensityScale: 0.5 }).intensity, 0.6);
});

test('Foundry event splats cap at the weakest-evicted bound', () => {
  const field = createFoundryEventLight();
  const sources = [];
  for (let i = 0; i < FOUNDRY_EVENT_CAP + 1; i++) {
    sources.push(sourceFor(foundryGroundEventSpec('explosion', null, { distance: 100 }), i * 4, 0));
  }
  const result = field.update(0, registry(sources), { position: { x: 0, z: 0 } }, null);
  assert.equal(result.active, FOUNDRY_EVENT_CAP);
  field.dispose();
});

test('a kill flashes the deck once, not again every ttl while its light slot decays', () => {
  const field = createFoundryEventLight();
  const spec = foundryGroundEventSpec('explosion', null, { distance: 100 });
  const sources = [sourceFor(spec)];
  const camera = { position: { x: 0, z: 0 } };
  let wentDark = false;
  for (let frame = 0; frame < 40; frame++) {
    field.update(1 / 60, registry(sources), camera, null);
    const red = centrePixel(field)[0];
    if (wentDark) assert.equal(red, 0, `frame ${frame} re-lit the deck after the splat faded`);
    if (red === 0) wentDark = true;
  }
  assert.ok(wentDark, 'the splat fades out inside 40 frames');
  field.dispose();
});

test('the splat map is half float and does not clip: eight overlapping hot blasts exceed the old 2.0 ceiling', () => {
  const field = createFoundryEventLight();
  assert.equal(field.texture.type, THREE.HalfFloatType, 'the splat map is RGBA16F');
  const big = { colorHex: 0xffffff, intensity: 1.6, ttl: 1, radius: 60 };
  const sources = Array.from({ length: 8 }, () => sourceFor({ ...big }));
  field.update(0, registry(sources), { position: { x: 0, z: 0 } }, null);
  const [r] = centrePixel(field);
  assert.ok(r > 10, `eight 1.6 blasts stack to about 12.8 at the centre instead of clipping at 2.0, got ${r}`);
  field.dispose();
});
