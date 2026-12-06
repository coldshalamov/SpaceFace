// W2-TITLE-DWELL-1: a plume made before the warm still gets the same bytes, through the one sync path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { acquirePlumeNoiseVolume, inspectPlumeNoiseVolume } from '../src/render/thruster/volume/plumeNoiseVolume.js';

test('sync acquire drains the same generator, counts syncBakes, and matches the old bytes', () => {
  const tex = acquirePlumeNoiseVolume();
  const d = tex.image.data;
  const h = createHash('sha256').update(Buffer.from(d.buffer, d.byteOffset, d.byteLength)).digest('hex');
  assert.equal(h, 'f453ea1136838a359948cca622c28941ddd944b4e10f96fa14ada507013f2e80');
  assert.equal(inspectPlumeNoiseVolume().syncBakes, 1);
});
