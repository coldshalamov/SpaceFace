import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENCOUNTER_MODULES } from '../src/data/encounters/index.generated.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Struck Bell keeps its authored order and runtime in the production catalog', async () => {
  const scene = await import('../src/data/encounters/925-scene-struck-bell.js');
  const entry = ENCOUNTER_MODULES.filter(row => row.encounterOrder === 925);
  assert.equal(entry.length, 1);
  assert.equal(entry[0].default === scene.default, true);
  assert.equal(entry[0].runtime === scene.runtime, true);
});

test('Struck Bell binds the dedicated runtime rather than free choice settlement', () => {
  const source = read('src/data/encounters/925-scene-struck-bell.js');
  assert.match(source, /import \{ createStruckBellRuntime \} from '\.\.\/\.\.\/systems\/struckBellRuntime\.js';/);
  assert.match(source, /export const runtime = createStruckBellRuntime\(spec\);/);
  assert.ok(!source.includes('compileVignette'));
});

test('struckBellRuntime stays executable behind the lazy full-registry boot boundary', async () => {
  const encounter = await import('../src/data/encounters/925-scene-struck-bell.js');
  assert.equal(typeof encounter.runtime.fire, 'function', 'emitted encounter exposes its dedicated runtime');
  assert.equal(typeof encounter.runtime.tick, 'function');
  assert.equal(typeof encounter.runtime.choose, 'function');
  assert.equal(Object.isFrozen(encounter.runtime), true, 'the encounter runtime contract is immutable');

  const { buildEncounterCatalog } = await import('../src/data/encounters/catalog.js');
  assert.equal(buildEncounterCatalog([encounter])[encounter.default.id], encounter.default,
    'the actual authored module is accepted by the production catalog');

  const html = read('index.html');
  const links = [...html.matchAll(/<link\s+[^>]*rel="modulepreload"[^>]*>/g)].map(match => match[0]);
  assert.equal(links.filter(link => link.includes('href="./src/systems/struckBellRuntime.js"')).length, 0,
    'lazy world runtime is not manually promoted into the eager preload block');
  assert.equal(links.some(link => link.includes('href="./src/runtime/nodeSystemFactoryTable.js"')), false,
    'the full simulation registry remains outside the eager presentation boot wave');
});
