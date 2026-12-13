import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const { cacheSwitches, summarizeGpuCache } = require('../electron/cacheSwitches.cjs');

const asMap = (pairs) => new Map(pairs);

test('normal launch keeps a 1 GB disk cache and a 256 MB GPU program cache', () => {
  const switches = asMap(cacheSwitches({ isolatedEvidence: false }));
  assert.equal(switches.get('disk-cache-size'), String(1024 * 1024 * 1024));
  assert.equal(switches.get('gpu-program-cache-size-kb'), '262144');
});

test('no launch ever disables the shader disk cache', () => {
  for (const isolatedEvidence of [false, true]) {
    const pairs = cacheSwitches({ isolatedEvidence });
    assert.equal(
      pairs.some(([name]) => /disable.*shader/i.test(name) || name === 'disable-gpu-shader-disk-cache'),
      false,
      `isolatedEvidence=${isolatedEvidence} must not return a shader-disabling switch`,
    );
  }
});

test('isolated evidence gets the same sizes (its profile differs, not the switch)', () => {
  assert.deepEqual(
    cacheSwitches({ isolatedEvidence: true }),
    cacheSwitches({ isolatedEvidence: false }),
  );
  assert.deepEqual(cacheSwitches(), cacheSwitches({ isolatedEvidence: false }));
});

test('the switches main.cjs applies are the ones the helper returns', () => {
  // Replay main.cjs's own application loop against a fake command line so
  // the test goes through the live switch list, not a hand-set field.
  const applied = new Map();
  const commandLine = { appendSwitch: (name, value) => applied.set(name, value) };
  for (const [name, value] of cacheSwitches({ isolatedEvidence: false })) {
    commandLine.appendSwitch(name, value);
  }
  assert.equal(applied.get('gpu-program-cache-size-kb'), '262144');
  assert.equal(applied.get('disk-cache-size'), String(1024 * 1024 * 1024));

  const main = readFileSync(join(ROOT, 'electron/main.cjs'), 'utf8');
  assert.match(main, /cacheSwitches\(\{\s*isolatedEvidence:\s*launchConfig\.isolatedEvidence\s*\}\)/);
  assert.match(main, /for \(const \[name, value\] of cacheSwitches\(/);
  assert.equal(main.includes("appendSwitch('disk-cache-size'"), false,
    'the lone disk-cache line is replaced by the loop');
  assert.match(main, /receipt\('server-ready',[\s\S]*?\.\.\.summarizeGpuCache\(app\.getPath\('userData'\)\)/,
    'the server-ready receipt carries the GPU cache state');
});

test('summarizeGpuCache reports cold with no cache and warm only with a payload beside the index', () => {
  const userData = mkdtempSync(join(tmpdir(), 'spaceface-gpu-cache-'));
  try {
    assert.deepEqual(summarizeGpuCache(userData), { gpuCache: 'cold', bytes: 0 });

    mkdirSync(join(userData, 'GPUCache'), { recursive: true });
    assert.deepEqual(summarizeGpuCache(userData), { gpuCache: 'cold', bytes: 0 },
      'an empty cache directory is still a cold launch');

    writeFileSync(join(userData, 'GPUCache', 'index'), Buffer.alloc(100));
    assert.deepEqual(summarizeGpuCache(userData), { gpuCache: 'cold', bytes: 100 });
    writeFileSync(join(userData, 'GPUCache', 'data_1'), Buffer.alloc(23));
    assert.deepEqual(summarizeGpuCache(userData), { gpuCache: 'warm', bytes: 123 });
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
  assert.deepEqual(summarizeGpuCache(join(userData, 'missing-after-cleanup')),
    { gpuCache: 'cold', bytes: 0 });
  assert.deepEqual(summarizeGpuCache(''), { gpuCache: 'cold', bytes: 0 });
});
