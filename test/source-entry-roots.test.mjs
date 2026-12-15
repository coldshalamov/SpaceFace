import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSourceGraph, sourceGraph } from '../scripts/lib/sourceGraph.mjs';
import { auditSourceReachability } from '../scripts/check-src-reachability.mjs';
import { cssGenerator } from '../scripts/generated.mjs';

const live = sourceGraph();

test('index and bundle entries reach the game by real imports', () => {
  assert.ok(live.roots.index.includes('src/ui/bootEntry.js'));
  assert.ok(live.roots.bundle.includes('src/ui/loadingTerminalArt.js'));
  assert.ok(live.roots.bundle.includes('src/ui/introSignalRemixBoot.js'));
  assert.ok(live.closures.index.has('src/main.js'));
});

test('the URL worker registry reaches the save entry independently of the page', () => {
  const entry = 'src/save/saveWorkerEntry.js';
  assert.ok(live.closures['worker:save'].has(entry));
  assert.ok(live.closures.worker.has(entry));
  assert.ok(!live.closures.player.has(entry));
});

test('the CSS sidecar builder reaches Deckplate tokens through the stylesheet composition', () => {
  assert.ok(live.closures.style.has('src/ui/deckplate/tokens.js'));
  assert.ok(!live.closures.player.has('src/ui/deckplate/tokens.js'));
});

test('the audio tape loads the worklet by URL in a separate realm', () => {
  assert.ok(live.closures.worklet.has('src/audio/replayAudioWorklet.js'));
  assert.ok(!live.closures.player.has('src/audio/replayAudioWorklet.js'));
});

test('lab pages, tools and tests have consumers independent of the shipping closures', () => {
  assert.ok(live.closures.authoring.has('src/ui/kit/lab.js'));
  assert.ok(live.closures.tool.has('src/render/thruster/textures/encodePng.js'));
  assert.ok(live.closures.test.has('src/testing/bots/harness.js'));
  assert.deepEqual(live.leaks, []);
});

// Exercise the same producers and lexer as the CLI, changing source rather than graph fields.
function fixture(changes, declarations = {}) {
  const files = {
    'index.html': '<link rel="modulepreload" href="src/unused.js"><script type="module" src="src/ui/bootEntry.js"></script>',
    'scripts/build-bundle.mjs': "const entryPoints = { main: join(SRC, 'ui/bootEntry.js') };",
    [cssGenerator]: "import '../../src/css.js';",
    'src/core/runtimeWorkerUrls.js': "export const RUNTIME_WORKERS = [{id:'simLane', source:'src/sim.js'}];",
    'src/audio/replayAudioTape.js': "audioWorklet.addModule(new URL('./worklet.js', import.meta.url));",
    'src/audio/worklet.js': '',
    'src/css.js': '',
    'src/ui/bootEntry.js': "import '../core/runtimeWorkerUrls.js'; import('../audio/replayAudioTape.js');",
    'src/sim.js': '',
    ...changes,
  };
  return buildSourceGraph(Object.entries(files), declarations);
}

test('a bundle entry cannot mask a missing script in the page', () => {
  const graph = fixture({ 'index.html': '<script type="module" src="src/css.js"></script>' });
  assert.deepEqual(auditSourceReachability(graph).issues, ['Missing index.html module script: src/ui/bootEntry.js']);
});

test('a preload, comment, quoted import and outbound re-export cannot make an unused barrel live', () => {
  const files = {
    'src/sim.js': "// import './unused.js'\nconst example = \"import('./unused.js')\";",
    'src/unused.js': "export * from './sim.js';",
  };
  const graph = fixture(files);
  assert.deepEqual(graph.orphans, ['src/unused.js']);
  assert.deepEqual(auditSourceReachability(graph).issues, ['orphan: src/unused.js']);
  const baseline = { knownOrphans: { 'src/unused.js': 'Unused barrel' } };
  assert.ok(auditSourceReachability(graph, baseline).ok);
  const wired = fixture({ ...files, 'src/sim.js': "import('./unused.js?fresh');" });
  assert.deepEqual(auditSourceReachability(wired, baseline).issues, ['Stale orphan: src/unused.js']);
});

test('a literal dynamic import through a re-export exposes a DOM dependency in a worker helper', () => {
  const graph = fixture({
    'src/sim.js': "import('./barrel.js');",
    'src/barrel.js': "export { panel } from './panel.js';",
    'src/panel.js': "export const panel = document.createElement('div');",
  });
  assert.deepEqual(auditSourceReachability(graph).issues, ['sim worker DOM edge: src/barrel.js -> src/panel.js']);
});

test('the worker rejects a page import and a bare dependency even without a DOM global', () => {
  const graph = fixture({
    'src/sim.js': "import './ui/page.js'; function run(window) { return window.length; }",
    'src/ui/page.js': "import 'three'; import './second.js';",
    'src/ui/second.js': '',
  });
  assert.deepEqual(auditSourceReachability(graph).issues, [
    'sim worker page edge: src/sim.js -> src/ui/page.js',
    'sim worker page edge: src/ui/page.js -> src/ui/second.js',
    'Bare sim worker import: src/ui/page.js -> three',
  ]);
});

test('computed imports require exact declarations, follow their targets and go stale', () => {
  const files = { 'src/sim.js': 'import(`./${name}.js`); import(path);', 'src/model.js': '' };
  const template = 'src/sim.js :: `./${name}.js`';
  const variable = 'src/sim.js :: path';
  assert.deepEqual(fixture(files).unknown, [template, variable]);
  const baseline = { computedImports: { [template]: ['src/model.js'], [variable]: [] } };
  const declared = fixture(files, baseline);
  assert.ok(declared.closures.worker.has('src/model.js'));
  assert.ok(auditSourceReachability(declared).ok);
  assert.equal(auditSourceReachability(fixture({}, baseline)).ok, false);
});

test('a debug import cannot hide an ordinary import of the same test or a transitive tool dependency', () => {
  const graph = fixture({
    'src/ui/bootEntry.js': "SF_DEBUG_ONLY: import('../testing/lab.js'); import '../testing/lab.js'; import '../core/runtimeWorkerUrls.js'; import '../audio/replayAudioTape.js';",
    'src/testing/lab.js': "import '../../tools/inspect.mjs';",
    'tools/inspect.mjs': '',
  });
  assert.deepEqual(graph.leaks, ['src/testing/lab.js', 'tools/inspect.mjs']);
  assert.equal(auditSourceReachability(graph).ok, false);
});
