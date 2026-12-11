// Spawn definitions outside the content census still name real entity types.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const UNCOVERED_SPAWNS = Object.freeze({
  charge: 'src/systems/impulseCharges.js',
  bomb: 'src/systems/bombs.js',
  massSeed: 'src/systems/massSeed.js',
  masslineSnareAnchor: 'src/systems/masslineSnares.js',
});

test('the four spawn types no census covers are real spawn definitions', () => {
  for (const [type, file] of Object.entries(UNCOVERED_SPAWNS)) {
    let text = '';
    try { text = read(file); } catch (_) { text = ''; }
    assert.ok(text.includes(`'${type}'`), `${type}: no spawn definition found in ${file}`);
  }
});
