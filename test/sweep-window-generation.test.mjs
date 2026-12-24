import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENCOUNTER_MODULES } from '../src/data/encounters/index.generated.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Sweep Window keeps its authored order and runtime in the production catalog', async () => {
  const scene = await import('../src/data/encounters/922-scene-sweep-window.js');
  const entry = ENCOUNTER_MODULES.filter(row => row.encounterOrder === 922);
  assert.equal(entry.length, 1);
  assert.equal(entry[0].default === scene.default, true);
  assert.equal(entry[0].runtime === scene.runtime, true);
});

test('Sweep Window keeps its earned receipt and runtime binding', async () => {
  const source = read('src/data/encounters/922-scene-sweep-window.js');
  assert.match(source, /import \{ createSweepWindowRuntime \} from '\.\.\/\.\.\/systems\/sweepWindowRuntime\.js';/);
  assert.match(source, /export const runtime = createSweepWindowRuntime\(spec\);/);
  const scene = await import('../src/data/encounters/922-scene-sweep-window.js');
  const earned = 'The runner reached the far marker on your count. Crossing filed.';
  assert.equal(scene.default.receipts.a, earned);
  assert.equal(scene.spec.phases.find(row => row.id === 'say_a').line, earned);
});

test('sweepWindowRuntime stays executable behind the lazy full-registry boot boundary', async () => {
  const encounter = await import('../src/data/encounters/922-scene-sweep-window.js');
  assert.equal(typeof encounter.runtime.fire, 'function', 'emitted encounter exposes its dedicated runtime');
  assert.equal(typeof encounter.runtime.tick, 'function');
  assert.equal(typeof encounter.runtime.choose, 'function');
  assert.equal(Object.isFrozen(encounter.runtime), true, 'the encounter runtime contract is immutable');

  const { buildEncounterCatalog } = await import('../src/data/encounters/catalog.js');
  assert.equal(buildEncounterCatalog([encounter])[encounter.default.id], encounter.default,
    'the actual authored module is accepted by the production catalog');

  const html = read('index.html');
  const links = [...html.matchAll(/<link\s+[^>]*rel="modulepreload"[^>]*>/g)].map(match => match[0]);
  assert.equal(links.filter(link => link.includes('href="./src/systems/sweepWindowRuntime.js"')).length, 0,
    'lazy world runtime is not manually promoted into the eager preload block');
  assert.equal(links.some(link => link.includes('href="./src/runtime/nodeSystemFactoryTable.js"')), false,
    'the full simulation registry remains outside the eager presentation boot wave');
});
