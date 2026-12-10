// In-memory fixtures for scripts/engine/check-arch.mjs. No real src file is read.
import test from 'node:test';
import assert from 'node:assert/strict';

import { scanFile, evaluateRatchets } from '../scripts/engine/check-arch.mjs';

test('a sim file importing three fails the empty allowlist', () => {
  const source = [
    "import * as THREE from 'three';",
    "import { Scene } from 'three/examples/scene.js';",
    'const hidden = document.hidden;',
  ].join('\n');
  const scan = scanFile('src/core/test.js', source);
  assert.ok(scan.threeDomHits.length >= 2);
  const result = evaluateRatchets(
    { threeDomHits: { 'src/core/test.js': scan.threeDomHits } },
    { threeDomAllowlist: [] },
  );
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('src/core/test.js:1')));
  assert.ok(result.failures.some((f) => f.includes('src/core/test.js:2')));
});

test('a comment mentioning Math.random passes', () => {
  const source = [
    '// Never call Math.random here; use state.rng and state.simTime.',
    '/* Also avoid Date.now and performance.now; window and document are banned. */',
    "const note = 'Math.random in a string is not a clock read';",
    'const template = `window in a template is not the DOM`;',
    'const x = 1;',
  ].join('\n');
  const scan = scanFile('src/core/test.js', source);
  assert.equal(scan.rawClockCount, 0);
  assert.equal(scan.threeDomHits.length, 0);
  const result = evaluateRatchets(
    { threeDomHits: {}, rawClockPerFile: {} },
    { threeDomAllowlist: [], rawClockPerFile: {}, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, true);
});

test('a ratchet number that rises fails', () => {
  const result = evaluateRatchets(
    {
      threeDomHits: {},
      rawClockPerFile: { 'src/core/a.js': 4 },
      rawClockHits: { 'src/core/a.js': [{ line: 3, pattern: 'Math.random' }] },
    },
    { threeDomAllowlist: [], rawClockPerFile: { 'src/core/a.js': 2 }, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes('src/core/a.js')));
  assert.ok(result.failures.some((f) => f.includes('src/core/a.js:3')));
});

test('a number that falls passes and reports the new value', () => {
  const result = evaluateRatchets(
    { threeDomHits: {}, rawClockPerFile: { 'src/core/a.js': 3 } },
    { threeDomAllowlist: [], rawClockPerFile: { 'src/core/a.js': 5 }, largeFiles: [], coreCycles: [] },
  );
  assert.equal(result.ok, true);
  const text = result.suggestions.join('\n');
  assert.ok(text.includes('src/core/a.js'));
  assert.ok(text.includes('3'));
});
