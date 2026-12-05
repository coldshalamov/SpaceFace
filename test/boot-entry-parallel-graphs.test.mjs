// BOOT-PARALLEL-1: the boot entry requests the presentation registry graph in the same turn as the
// game graph, instead of leaving it for boot() to request after the game graph has downloaded and
// evaluated and the opening data has arrived (three network phases in series on a phone link).
// The real bootEntry source runs here with its static imports stubbed and every import() recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const BOOT_ENTRY_URL = new URL('src/ui/bootEntry.js', ROOT);
const MAIN_URL = new URL('src/main.js', ROOT);
const REGISTRY_URL = new URL('src/runtime/presentationRegistry.js', ROOT);
const BOOT_ENTRY = readFileSync(BOOT_ENTRY_URL, 'utf8');
const MAIN = readFileSync(MAIN_URL, 'utf8');
const CORE_REGISTRY = readFileSync(new URL('src/core/registry.js', ROOT), 'utf8');

const GAME_GRAPH = '../main.js';
const REGISTRY_GRAPH = '../runtime/presentationRegistry.js';
const INTRO_REMIX = './introSignalRemixBoot.js';

function compileBootEntry() {
  const names = [];
  let body = BOOT_ENTRY.replace(/^import\s*\{([^}]*)\}\s*from\s*'[^']+';[ \t]*\r?\n/gm, (_, list) => {
    for (const name of list.split(',')) if (name.trim()) names.push(name.trim());
    return '';
  });
  assert.doesNotMatch(body, /^import\s/m, 'every static import of bootEntry is stubbed by this harness');
  assert.match(body, /\nvoid start\(\);\s*$/, 'bootEntry still ends by starting itself');
  body = body.replace(/\bimport\(/g, '__import(').replace(/\nvoid start\(\);\s*$/, '\nreturn start;\n');
  // eslint-disable-next-line no-new-func
  const factory = new Function('__stubs', '__import', 'window', 'document',
    `const { ${names.join(', ')} } = __stubs;\n${body}`);
  return { factory, names };
}

function bootEntryHarness({ refused = false, registryImport = null } = {}) {
  const events = [];
  const imports = [];
  const stubs = {
    bootMark: (name) => events.push(`mark:${name}`),
    getSharedLoadingDriver: () => ({
      report() {}, start() { events.push('ring-start'); }, stop() {}, ready: Promise.resolve(),
    }),
    yieldForBootPaint: async () => { events.push('yield'); },
    getBootVisualizer: () => ({ start() {}, stop() {}, playbackReady: Promise.resolve({ status: 'playing' }) }),
    annotateStartupFailure() {},
    clearStartupRetry: () => events.push('game-graph-loaded'),
    findBrokenModules: async () => [],
    presentStartupFailure: () => { events.push('startup-failure'); return 'failed'; },
    startupProbeHrefs: () => [],
    summarizeStartupError: () => '',
  };
  const { factory, names } = compileBootEntry();
  for (const name of names) assert.ok(name in stubs, `harness stubs bootEntry's import of ${name}`);
  const importModule = (specifier) => {
    imports.push(specifier);
    events.push(`import:${specifier}`);
    if (specifier === REGISTRY_GRAPH && registryImport) return registryImport();
    if (specifier === INTRO_REMIX) return Promise.resolve({ installIntroSignalRemix() {} });
    return Promise.resolve({});
  };
  const window = {
    __SF_REFUSAL__: refused ? { kind: 'graphics' } : undefined,
    sessionStorage: null,
    location: { reload() { events.push('reload'); } },
  };
  const document = { getElementById: () => null, querySelector: () => null, body: null };
  const start = factory(stubs, importModule, window, document);
  return { start, events, imports };
}

test('the presentation registry graph is requested in the same turn as the game graph', async () => {
  const entry = bootEntryHarness();
  const running = entry.start();
  // Nothing has been awaited yet: both downloads are already in flight.
  assert.deepEqual(entry.imports, [GAME_GRAPH, REGISTRY_GRAPH],
    'the registry graph starts beside the game graph, not after boot() reaches it');
  const at = (event) => entry.events.indexOf(event);
  assert.ok(at(`import:${GAME_GRAPH}`) < at(`import:${REGISTRY_GRAPH}`), 'the game graph is requested first');
  assert.ok(at(`import:${REGISTRY_GRAPH}`) < at('yield'), 'both are requested before the entry yields to paint');
  await running;
  assert.deepEqual(entry.imports, [GAME_GRAPH, REGISTRY_GRAPH, INTRO_REMIX],
    'the entry requests the registry once; main.js joins that load through the module map');
  assert.ok(entry.events.includes('game-graph-loaded'));
});

test('a refused page requests neither graph', async () => {
  const entry = bootEntryHarness({ refused: true });
  await entry.start();
  assert.deepEqual(entry.imports, [], 'the refusal page downloads no game code at all');
  assert.ok(!entry.events.includes('ring-start'));
});

test('a failed early registry load stays quiet and leaves the game graph to boot and report it', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const entry = bootEntryHarness({ registryImport: () => Promise.reject(new Error('registry chunk 404')) });
    await entry.start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [], 'the early request handles its own rejection');
    assert.ok(entry.events.includes('game-graph-loaded'), 'the game graph still loads and boot() runs');
    assert.ok(!entry.events.includes('startup-failure'),
      "the entry does not show the startup dead end for it: boot()'s own import reports it in the recovery pane");
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('main.js joins the same module record, and every lane needs the graph', () => {
  assert.ok(BOOT_ENTRY.includes(`import('${REGISTRY_GRAPH}')`),
    'a literal specifier, so the retail bundler points both import sites at one chunk');
  const fromEntry = new URL(REGISTRY_GRAPH, BOOT_ENTRY_URL).href;
  const fromMain = new URL('./runtime/presentationRegistry.js', MAIN_URL).href;
  assert.equal(fromEntry, fromMain, 'one URL, so one module map entry and one download');
  assert.equal(fromEntry, REGISTRY_URL.href);
  assert.ok(existsSync(REGISTRY_URL));
  assert.ok(MAIN.includes("await import('./runtime/presentationRegistry.js')"),
    'the worker lane still awaits the registry inside boot(), where a failed load reaches showBootError');
  assert.match(CORE_REGISTRY,
    /^import \{[^}]*\bcreatePresentationRegistry\b[^}]*\} from '\.\.\/runtime\/presentationRegistry\.js';/m,
    'the in-process lane imports the same graph statically, so the early request is never wasted');
});
