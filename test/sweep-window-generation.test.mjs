import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderLivedVignettes } from '../scripts/build-lived-vignettes.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('pure emitter exactly preserves the specialized Sweep Window module', () => {
  const output = renderLivedVignettes();
  assert.equal(output.get('922-scene-sweep-window.js'), read('src/data/encounters/922-scene-sweep-window.js'));
});

test('Sweep Window emission keeps its earned receipt and runtime binding', () => {
  const source = renderLivedVignettes().get('922-scene-sweep-window.js');
  assert.match(source, /import \{ createSweepWindowRuntime \} from '\.\.\/\.\.\/systems\/sweepWindowRuntime\.js';/);
  assert.match(source, /export const runtime = createSweepWindowRuntime\(spec\);/);
  assert.equal(source.split('The runner reached the far marker on your count. Crossing filed.').length - 1, 2);
  assert.ok(!source.includes('The sweep read an empty lane.'));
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
