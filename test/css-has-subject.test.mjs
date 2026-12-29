// A :has() on <body> or #hud makes the browser restyle everything inside it whenever any matching
// descendant changes: one hit label in a fight cost 16 ms a picture (28 Dec trace). The code that
// opens the thing sets a class or attribute instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFiles } from '../scripts/check-style-lint.mjs';

test('no stylesheet hangs a :has() rule on the body or the HUD root', () => {
  const found = [];
  for (const [path, text] of Object.entries(collectFiles())) {
    text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').forEach((line) => {
      if (!/^\s*\/\//.test(line) && /(?<![\w.-])(?:body|#hud)(?:\[[^\]]*\]|\.[\w-]+)*:has\(/.test(line)) found.push(`${path}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
});
