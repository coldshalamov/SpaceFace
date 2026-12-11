import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSettingsShape, settingsShapeProblem } from '../scripts/generate-settings-schema.mjs';
import { readProfileSettings, PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';

const recorded = JSON.parse(readFileSync(new URL('../design/program/engine/settings-shape.json', import.meta.url), 'utf8'));
test('the live profile shape is locked to its version and migration', () => {
  const live = buildSettingsShape();
  assert.deepEqual(live, recorded, 'regenerate settings-shape.json after a version bump and migration');
  const changed = { ...live, keys: [...live.keys, 'settings.extra: number'].sort() };
  assert.match(settingsShapeProblem(recorded, changed), /version bump and migration/);
});
test('boot loads a versionless profile without losing its settings', () => {
  const old = { uiScale: 1.25, audio: { master: 0.3 }, controls: { custom: { fire: 'KeyF' } }, custom: 'kept' };
  const storage = { getItem(key) { return key === PROFILE_SETTINGS_KEY ? JSON.stringify({ settings: old }) : null; } };
  const result = readProfileSettings(storage);
  assert.equal(result.version, 1);
  for (const key of Object.keys(old)) assert.deepEqual(result[key], old[key]);
});
