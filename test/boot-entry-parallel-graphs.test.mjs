// TITLE-FIRST (engine.boot-chunk-split): the boot entry imports ONLY the title chunk (titleEntry.js). The
// game graph and the presentation registry graph are no longer requested here: they stream in behind the
// title (gameGraphWaves.js) and main.js boots under it. A refused page imports nothing at all.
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

const TITLE_CHUNK = './titleEntry.js';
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

function bootEntryHarness({ refused = false, gameReady = Promise.resolve(true) } = {}) {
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
    if (specifier === TITLE_CHUNK) return Promise.resolve({ mountTitle: async () => { events.push('title-mounted'); return { gameReady }; } });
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

test('the page waits for the title chunk only: no game graph and no registry graph at boot', async () => {
  const entry = bootEntryHarness();
  const running = entry.start();
  // Nothing has been awaited yet: the title chunk is the only download in flight.
  assert.deepEqual(entry.imports, [TITLE_CHUNK], 'the entry requests the title chunk and nothing else');
  const at = (event) => entry.events.indexOf(event);
  assert.ok(at(`import:${TITLE_CHUNK}`) < at('yield'), 'the title chunk is requested before the entry yields to paint');
  await running;
  assert.deepEqual(entry.imports, [TITLE_CHUNK, INTRO_REMIX], 'the title optics are the only other import');
  assert.ok(entry.events.includes('title-mounted'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(entry.events.includes('game-graph-loaded'), 'the retry guard clears once the game has booted under the title');
  assert.ok(!BOOT_ENTRY.includes(GAME_GRAPH) && !BOOT_ENTRY.includes(REGISTRY_GRAPH), 'bootEntry names neither graph');
});

test('a refused page requests no module at all', async () => {
  const entry = bootEntryHarness({ refused: true });
  await entry.start();
  assert.deepEqual(entry.imports, [], 'the refusal page downloads no game code at all');
  assert.ok(!entry.events.includes('ring-start'));
});

test('a game graph that fails after the title is up stays quiet in the entry', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const entry = bootEntryHarness({ gameReady: Promise.reject(new Error('wave 404')) });
    await entry.start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [], 'the entry handles the rejection itself');
    assert.ok(!entry.events.includes('game-graph-loaded'), 'a failed game never clears the retry guard');
    assert.ok(!entry.events.includes('startup-failure'),
      "the entry does not show the startup dead end for it: the title's own failure pane reports it with Retry");
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('the title chunk imports main.js by literal specifier, and the registry graph is still one module record', () => {
  const TITLE = readFileSync(new URL('src/ui/titleEntry.js', ROOT), 'utf8');
  assert.ok(TITLE.includes("import('../main.js')"), 'a literal specifier, so the retail bundler points at one chunk');
  const fromTitle = new URL(GAME_GRAPH, new URL('src/ui/titleEntry.js', ROOT)).href;
  assert.equal(fromTitle, MAIN_URL.href);
  assert.ok(existsSync(REGISTRY_URL));
  assert.ok(MAIN.includes("await import('./runtime/presentationRegistry.js')"),
    'the worker lane still awaits the registry inside boot(), where a failed load reaches showBootError');
  assert.match(CORE_REGISTRY,
    /^import \{[^}]*\bcreatePresentationRegistry\b[^}]*\} from '\.\.\/runtime\/presentationRegistry\.js';/m,
    'the in-process lane imports the same graph statically');
});
