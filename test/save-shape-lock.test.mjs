// A change to saved data without a migration fails here the same minute it is made.
// The recorded shape lives in design/program/engine/save-shape.json (types only, no values).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLiveSaveShape, diffSaveShape } from '../scripts/generate-save-schema.mjs';

const recorded = JSON.parse(readFileSync(new URL('../design/program/engine/save-shape.json', import.meta.url), 'utf8'));

test('a fresh game saves exactly the recorded shape, section by section', () => {
  const live = buildLiveSaveShape();
  const { shapeProblems, versionsMoved } = diffSaveShape(recorded, live);
  assert.deepEqual(shapeProblems.map((p) => `${p}: add a migration in src/save/migrations.js and bump the section version, then regenerate with \`npm run generate:save-schema\``), [],
    'saved shape changed without a migration');
  assert.equal(versionsMoved, false,
    'a save version moved: regenerate save-shape.json with `npm run generate:save-schema`');
});

test('the recorded file holds shapes, never values', () => {
  for (const [key, rows] of Object.entries(recorded.sections)) {
    for (const row of rows) assert.match(row, /^[^:]+: (null|array|object|string|number|boolean)$/, `${key}: ${row}`);
  }
});

test('regeneration refuses a shape change when no version moved', () => {
  const live = JSON.parse(JSON.stringify(recorded));
  const first = Object.keys(live.sections)[0];
  live.sections[first].push(`${first}.brandNewKey: number`);
  const verdict = diffSaveShape(recorded, live);
  assert.equal(verdict.shapeProblems.length, 1);
  assert.equal(verdict.versionsMoved, false);
  live.saveVersion += 1;
  assert.equal(diffSaveShape(recorded, live).versionsMoved, true);
});
