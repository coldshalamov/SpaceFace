// W2-TITLE-DWELL-1: the plume noise volume bakes in small slabs (no ~150 ms frame), byte-identical to the
// old single-call bake, and is kept for the session so a re-entry never re-bakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  acquirePlumeNoiseVolume, releasePlumeNoiseVolume, ensurePlumeNoiseVolume, inspectPlumeNoiseVolume,
} from '../src/render/thruster/volume/plumeNoiseVolume.js';

// SHA-256 of the 64^3 RGBA8 bytes produced by the pre-slab bakeVolumeTexture on HEAD 6e9ec0ae437.
const HEAD_BYTES_SHA256 = 'f453ea1136838a359948cca622c28941ddd944b4e10f96fa14ada507013f2e80';
const sha = (d) => createHash('sha256').update(Buffer.from(d.buffer, d.byteOffset, d.byteLength)).digest('hex');

test('sliced bake is byte-identical to the old single-call bake, never runs a slice far over budget, and is kept', async () => {
  // Fake clock: every read advances 0.5 ms, so a 2 ms slice allows ~4 slabs.
  let t = 0;
  const now = () => (t += 0.5);
  let yields = 0;
  let maxRun = 0;
  let runStart = now();
  const yieldToMain = async () => {
    yields++;
    maxRun = Math.max(maxRun, t - runStart);
    runStart = t;
  };
  assert.equal(inspectPlumeNoiseVolume().baked, false);
  const tex = await ensurePlumeNoiseVolume({ now, yieldToMain, sliceMs: 2 });
  maxRun = Math.max(maxRun, t - runStart);
  assert.equal(sha(tex.image.data), HEAD_BYTES_SHA256, 'bytes must match the old bake exactly');
  assert.ok(yields > 20, `bake must be cut into many slices (got ${yields} yields)`);
  assert.ok(maxRun <= 2 + 4, `a slice ran ${maxRun} fake ms, over budget plus one slab`);

  const info = inspectPlumeNoiseVolume();
  assert.equal(info.baked, true);
  assert.equal(info.syncBakes, 0);

  const bakesBefore = info.bakes;
  const got = acquirePlumeNoiseVolume();
  assert.equal(got, tex);
  assert.equal(inspectPlumeNoiseVolume().syncBakes, 0, 'acquire after ensure must not bake');
  releasePlumeNoiseVolume();
  const again = acquirePlumeNoiseVolume();
  assert.equal(again, tex, 'refcount 0 then acquire must reuse the texture');
  releasePlumeNoiseVolume();
  const end = inspectPlumeNoiseVolume();
  assert.equal(end.bakes, bakesBefore);
  assert.equal(end.syncBakes, 0);
});
