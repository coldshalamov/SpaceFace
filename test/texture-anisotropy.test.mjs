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

const JOB_FILES = [
  'src/render/canvasTextureStore.js',
  'src/render/canvasTextures.js',
  'src/render/arenaSets/foundrySet.js',
  'src/render/arenaSets/foundryTallyBoard.js',
  'src/render/arenaSets/spaceArenaKit.js',
  'src/render/asteroidInteriorPreview.js',
  'src/render/creatureSkinLibrary.js',
  'src/render/rockFamilyLibrary.js',
  'src/render/planetSiteVisual.js',
  'src/render/illustratedStencils.js',
  'src/render/livingHullPresentation.js',
  'src/render/planetDetailLibrary.js',
  'src/render/rockSurfaceLibrary.js',
  'src/render/rockTriplanar.js',
  'src/render/floorMarks.js',
];

// Deliberate exceptions: small billboards stay at 2; only these rows may set a literal.
const ALLOW = {
  'src/render/combat/flipbookSprites.js': [2, /anisotropy\s*=\s*2\b/],
};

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

test('every world texture sets anisotropy through ANISOTROPY_MAX', () => {
  for (const rel of JOB_FILES) {
    const source = read(rel);
    assert.doesNotMatch(source, /anisotropy\s*=\s*\d/, `${rel}: ${MESSAGE}`);
    assert.match(source, /ANISOTROPY_MAX/, `${rel}: ${MESSAGE}`);
  }
});

test('small billboards keep their deliberate anisotropy of 2', () => {
  for (const [rel, [value, pattern]] of Object.entries(ALLOW)) {
    assert.match(read(rel), pattern, `${rel}: ${MESSAGE} (allowed value ${value})`);
  }
});
