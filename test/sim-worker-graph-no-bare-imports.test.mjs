// The simulation worker is served as raw modules on source routes (the player route included), and
// a module worker has no import map: one bare specifier anywhere in its static graph ('three',
// 'three-mesh-bvh', ...) and the worker fails to load, so Swarm never launches. On 12-07 a moved
// four-line helper pulled render code (and 'three') into the worker this way. This walks the
// worker's static import graph and names the import chain to any bare specifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { init, parse } from 'es-module-lexer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = resolve(ROOT, 'src/core/wholeSimBrowserWorker.js');

function rel(file) {
  return relative(ROOT, file).split(sep).join('/');
}

function isPresentation(file) {
  return /^src\/(ui|render)\//.test(rel(file));
}

async function walk() {
  await init;
  const parent = new Map([[ENTRY, null]]);
  const queue = [ENTRY];
  const bare = [];
  const crossings = new Set();
  while (queue.length) {
    const file = queue.shift();
    const [imports] = parse(readFileSync(file, 'utf8'), rel(file));
    for (const entry of imports) {
      // Static imports and dynamic imports of a literal string; import.meta has no specifier.
      const spec = entry.specifier;
      if (typeof spec !== 'string') continue;
      if (!spec.startsWith('.') && !spec.startsWith('/')) {
        bare.push({ file, spec });
        continue;
      }
      const target = resolve(dirname(file), spec);
      if (!existsSync(target)) continue;
      if (isPresentation(target) && !isPresentation(file)) crossings.add(`${rel(file)} -> ${rel(target)}`);
      if (!parent.has(target)) {
        parent.set(target, file);
        queue.push(target);
      }
    }
  }
  const chain = (file) => {
    const out = [];
    for (let at = file; at; at = parent.get(at)) out.push(rel(at));
    return out.reverse().join(' -> ');
  };
  return { files: parent.size, crossings: [...crossings], bare: bare.map(({ file, spec }) => `'${spec}' via ${chain(file)}`) };
}

// The simulation never imports UI or render code (INVARIANTS I1, AGENTS.md). On 12-07 the worker
// still crossed into src/ui and src/render through 111 import edges (245 modules behind them), 33 of
// them DOM HUDs registered as sim systems in nodeSystemFactoryTable.js. uiflight.mw-registry-move and
// engine.schedule-partition-trim move them out. The ratchet counts boundary edges, not modules, so
// splitting a UI file does not trip it; it only ever goes down. Lower it in the change that cuts edges.
const CROSSING_CEILING = 111;

test('the simulation worker graph has no bare import specifiers', async () => {
  const { files, bare } = await walk();
  assert.ok(files > 100, `walked only ${files} files from the worker entry`);
  assert.deepEqual(bare, [], `a source-served module worker cannot resolve these:\n${bare.slice(0, 8).join('\n')}`);
});

test('the simulation worker crosses into UI and render code no more often than the ratchet allows', async () => {
  const { crossings } = await walk();
  assert.ok(
    crossings.length <= CROSSING_CEILING,
    `the sim worker now crosses into src/ui or src/render through ${crossings.length} import edges (ceiling ${CROSSING_CEILING}); a new import pulled presentation code into the simulation:\n${crossings.join('\n')}`,
  );
});
