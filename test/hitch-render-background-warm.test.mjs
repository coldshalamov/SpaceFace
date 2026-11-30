import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the illustrated planet sprite variant has a live hidden warm subject before the veil', () => {
  const source = readFileSync(new URL('../src/render/spaceBackground.js', import.meta.url), 'utf8');
  assert.match(source, /_planetSpriteWarm = new THREE\.Sprite\(this\._getPlanetSpriteMaterial/);
  assert.match(source, /_planetSpriteWarm\.name = 'L5_planet_GPU_warm'/);
  assert.match(source, /_planetSpriteWarm\.visible = false/);
  assert.match(source, /group\.add\(this\._planetSpriteWarm\)/);
});
