// A BatchedMesh keeps its compiled program between frames. The vendored renderer once read
// `object.colorTexture`, which BatchedMesh never defines (it stores `_colorsTexture`), so every
// uncoloured batch re-selected its program on every draw in every pass. Guard the field name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const renderer = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('../vendor/three.core.js', import.meta.url), 'utf8');

test('the program-change check reads the colour texture field BatchedMesh actually has', () => {
  assert.ok(core.includes('this._colorsTexture = null'), 'BatchedMesh stores its colours in _colorsTexture');
  const checks = renderer.match(/materialProperties\.batchingColor === (?:true|false) && object\.\w+ [!=]== null/g) || [];
  assert.equal(checks.length, 2, 'both batching-colour program checks are present');
  for (const line of checks) assert.ok(line.includes('object._colorsTexture'), `reads _colorsTexture: ${line}`);
  assert.ok(!/object\.colorTexture\b/.test(renderer), 'no read of the undefined object.colorTexture remains');
});
