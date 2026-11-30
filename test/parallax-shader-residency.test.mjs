import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../src/render/parallaxLayers.js', import.meta.url), 'utf8');

test('parallax rock texture arrival never re-keys a live shader', () => {
  assert.match(SOURCE, /neutralChipSurfaceMaps\(\)/,
    'bare first-boot bands keep neutral texture objects in every map slot');
  assert.match(SOURCE, /const surfaceMaps = maps \|\| neutralChipSurfaceMaps\(\)/,
    'the material is compiled with the same textured program family before the real decode arrives');
  const seat = SOURCE.slice(SOURCE.indexOf('_seatRockSurfaceMaps(maps)'), SOURCE.indexOf('_syncQuality()'));
  assert.doesNotMatch(seat, /material\.needsUpdate\s*=\s*true/,
    'late texture seating swaps texture objects inside the existing program instead of recompiling on glass');
});
