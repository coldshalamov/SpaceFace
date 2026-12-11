import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';
import { SETTINGS_VERSION, SETTINGS_MIGRATIONS } from '../src/save/settingsMigrations.js';

const shapeFile = new URL('../design/program/engine/settings-shape.json', import.meta.url);
export function buildSettingsShape() {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: (k) => values.delete(k), key: (i) => [...values.keys()][i], get length() { return values.size; } };
  try {
    const bus = createBus();
    save.init({ state: createGameState(47), bus, helpers: {}, registry: { get: () => null } });
    bus.emit('settings:changed', { section: 'gameplay' });
    const settings = JSON.parse(values.get(PROFILE_SETTINGS_KEY)).settings;
    const keys = [];
    function walk(path, value) {
      keys.push(`${path}: ${value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value}`);
      if (value && typeof value === 'object' && !Array.isArray(value)) for (const key of Object.keys(value)) walk(`${path}.${key}`, value[key]);
    }
    walk('settings', settings);
    return { version: SETTINGS_VERSION, keys: keys.sort() };
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
}
export function settingsShapeProblem(recorded, live) {
  if (JSON.stringify(recorded.keys) === JSON.stringify(live.keys)) return null;
  const chain = SETTINGS_MIGRATIONS.find((step) => step.from === recorded.version && step.to === live.version && typeof step.fn === 'function');
  return live.version > recorded.version && chain ? null : 'Settings shape changed without a version bump and migration';
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const live = buildSettingsShape();
  let recorded;
  try { recorded = JSON.parse(readFileSync(shapeFile, 'utf8')); } catch {}
  const problem = recorded && settingsShapeProblem(recorded, live);
  if (problem) throw new Error(problem);
  writeFileSync(shapeFile, JSON.stringify(live, null, 2) + '\n');
}
