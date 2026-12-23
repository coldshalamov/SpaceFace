// One anisotropy number for every world texture. three.js clamps texture.anisotropy to the
// device maximum at upload, so a literal per call site only drifts: it cannot raise quality past
// the clamp and it silently lowers it on every capable device.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MESSAGE = 'set anisotropy through ANISOTROPY_MAX in canvasTextureStore.js, one number for every world texture';
const STORE = 'src/render/canvasTextureStore.js';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('canvasTextureStore exports ANISOTROPY_MAX = 8', async () => {
  assert.match(read(STORE), /export const ANISOTROPY_MAX = 8;/, MESSAGE);
  let imported;
  try {
    imported = (await import('../src/render/canvasTextureStore.js')).ANISOTROPY_MAX;
  } catch {
    imported = undefined; // plain node without a DOM: the text check above still pins the number
  }
  if (imported !== undefined) assert.equal(imported, 8, MESSAGE);
});
