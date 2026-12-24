// TITLE-FIRST (engine.boot-chunk-split): the boot entry imports ONLY the title chunk (titleEntry.js). The
// game graph and the presentation registry graph are no longer requested here: they stream in behind the
// title (gameGraphWaves.js) and main.js boots under it.
// The real bootEntry source runs here with its static imports stubbed and every import() recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BOOT_ENTRY, TITLE_CHUNK, bootEntryHarness } from './helpers/bootEntryHarness.mjs';

const ROOT = new URL('../', import.meta.url);
const MAIN_URL = new URL('src/main.js', ROOT);
const REGISTRY_URL = new URL('src/runtime/presentationRegistry.js', ROOT);
const MAIN = readFileSync(MAIN_URL, 'utf8');

const GAME_GRAPH = '../main.js';
const REGISTRY_GRAPH = '../runtime/presentationRegistry.js';

test('the page waits for the title chunk only: no game graph and no registry graph at boot', async () => {
  const entry = bootEntryHarness();
  const running = entry.start();
  // Nothing has been awaited yet: the title chunk is the only download in flight.
  assert.deepEqual(entry.imports, [TITLE_CHUNK], 'the entry requests the title chunk and nothing else');
  const at = (event) => entry.events.indexOf(event);
  assert.ok(at(`import:${TITLE_CHUNK}`) < at('yield'), 'the title chunk is requested before the entry yields to paint');
  await running;
  assert.deepEqual(entry.imports, [TITLE_CHUNK], 'no extra imports after mounting the title');
  assert.ok(entry.events.includes('title-mounted'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(entry.events.includes('game-graph-loaded'), 'the retry guard clears once the game has booted under the title');
  assert.ok(!BOOT_ENTRY.includes(GAME_GRAPH) && !BOOT_ENTRY.includes(REGISTRY_GRAPH), 'bootEntry names neither graph');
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
  assert.match(MAIN, /const registry = createPresentationRegistry\(ctx\)/);
});

test('only the start picture sheets hold the first paint, and the title waits for the rest', async () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sheets = [...html.matchAll(/<link rel="stylesheet"[^>]*>/g)].map(([tag]) => tag);
  const holding = sheets.filter((tag) => !tag.includes('media="print"')).map((tag) => /styles\/([\w.-]+)"/.exec(tag)[1]);
  assert.deepEqual(holding.sort(), ['brand-mark.css', 'fonts.css', 'intro.css']);
  for (const tag of sheets.filter((t) => t.includes('media="print"'))) {
    assert.match(tag, /onload="this\.media='all'" onerror="this\.media='all'"/, tag);
  }

  const parked = new EventTarget();
  const boot = bootEntryHarness();
  boot.document.querySelectorAll = () => [parked];
  const done = boot.start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(!boot.events.includes('title-mounted'), 'the title must not be built without its styles');
  parked.dispatchEvent(new Event('error'));
  await done;
  assert.ok(boot.events.includes('title-mounted'), 'a sheet that fails does not strand the start');
});
