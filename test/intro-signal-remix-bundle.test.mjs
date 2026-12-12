import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBundledHtml } from '../scripts/build-bundle.mjs';
const source = readFileSync(new URL('../scripts/build-bundle.mjs', import.meta.url), 'utf8');
const devHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const uiStyles = readFileSync(new URL('../styles/ui.css', import.meta.url), 'utf8');
const entry = readFileSync(new URL('../src/ui/bootEntry.js', import.meta.url), 'utf8');
// A title wave shares the core with the worker. The station remains lazy.
const edge = (path, kind = 'import-statement') => ({ path, kind });
const chunk = (paths, ...imports) => ({ inputs: Object.fromEntries(paths.map(p => [p, {}])), imports });
const graph = { outputs: {
  'main.js': chunk(['src/ui/bootEntry.js']),
  'title-HASH.js': chunk(['src/ui/titleEntry.js', 'src/ui/gameGraphWaves.js'], edge('wave.js', 'dynamic-import')),
  'wave.js': chunk(['src/runtime/presentationRegistry.js'], edge('core.js'), edge('station.js', 'dynamic-import')),
  'core.js': chunk(['src/core/gameState.js']),
  'station.js': chunk(['src/ui/screens/station.js']),
} };
const rewriteHtml = read => buildBundledHtml(graph, read);

test('retail preserves the media shell and rewrites the actual lightweight entry', async () => {
  assert(source.includes("join(SRC, 'ui/introSignalRemixBoot.js')"));
  assert(source.includes("join(SRC, 'ui/bootEntry.js')"));
  const html = await rewriteHtml(async () => devHtml);
  assert(html.includes('<script type="module" src="./main.js"></script>'));
  assert(!html.includes('./src/'));
  const hints = [...html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)];
  assert.deepEqual(hints.map(m => m[1]), ['./title-HASH.js']);
  assert.deepEqual(JSON.parse(html.match(/id="sf-game-preloads">([^<]+)/)[1]), ['./wave.js', './core.js']);
  assert.match(html, /<link\b[^>]*rel="stylesheet"[^>]*href="\.\/styles\/ui\.css"/);
  assert.match(uiStyles, /^\s*@import\s+["']\.\/hud\.css["'];/m,
    'retail HUD styles must remain reachable through the render-blocking stylesheet');
  assert(!/importmap/i.test(html));
  assert(html.includes('styles/boot-visualizer.css'));
  assert(html.includes('data-boot-native="true"'));
  assert(html.includes('assets/cinematics/boot-visualizer.mp4'));
  // The optional import is now in the compiled entry, NOT a second inline HTML launcher.
  assert(entry.includes("import('./introSignalRemixBoot.js')"));
  assert(entry.includes('.catch(() => { /* Decoration cannot block boot. */ });'));
});
test('a drifted lightweight entry fails instead of shipping an unrewritten source path', async () => {
  const drift = devHtml.replace('src="./src/ui/bootEntry.js"', 'src="./src/ui/missingEntry.js"');
  await assert.rejects(() => rewriteHtml(async () => drift), /no bundled entry reference/);
});

test('retail removes development worker prefetches while retaining style hints', async () => {
  const fixture = devHtml.replace('</head>', [
    '<link href="./src/render/devOnlyWorkerPrefetch.js" rel="prefetch" />',
    "<link rel='preload' as='worker' href='./src/render/glbPrepassWorker.js' />",
    '<link rel="prefetch" as="style" href="./styles/station.css" />',
    '</head>',
  ].join('\n'));
  const html = await rewriteHtml(async () => fixture);
  assert(!html.includes('./src/'));
  assert(html.includes('href="./styles/station.css"'));
  assert(html.includes('<script type="module" src="./main.js"></script>'));
});
