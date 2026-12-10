// The title must not mount until the shipped faces settle (capped), so its first
// frame is already in the game's type. The real bootEntry source runs here with
// its static imports stubbed and a fake document.fonts on the live start() path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const BOOT_ENTRY = readFileSync(new URL('src/ui/bootEntry.js', ROOT), 'utf8');
const INDEX_HTML = readFileSync(new URL('index.html', ROOT), 'utf8');
const FONTS_CSS = readFileSync(new URL('styles/fonts.css', ROOT), 'utf8');

const TITLE_CHUNK = './titleEntry.js';
const INTRO_REMIX = './introSignalRemixBoot.js';
const tick = () => new Promise((resolve) => setImmediate(resolve));

function compileBootEntry() {
  const names = [];
  let body = BOOT_ENTRY.replace(/^import\s*\{([^}]*)\}\s*from\s*'[^']+';[ \t]*\r?\n/gm, (_, list) => {
    for (const name of list.split(',')) if (name.trim()) names.push(name.trim());
    return '';
  });
  assert.doesNotMatch(body, /^import\s/m, 'every static import of bootEntry is stubbed by this harness');
  assert.match(body, /\nvoid start\(\);\s*$/, 'bootEntry still ends by starting itself');
  body = body.replace(/\bimport\(/g, '__import(').replace(/\nvoid start\(\);\s*$/, '\nreturn { start, awaitBootFonts };\n');
  // eslint-disable-next-line no-new-func
  const factory = new Function('__stubs', '__import', 'window', 'document',
    `const { ${names.join(', ')} } = __stubs;\n${body}`);
  return { factory, names };
}

function bootEntryHarness({ fonts } = {}) {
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
    if (specifier === TITLE_CHUNK) return Promise.resolve({ mountTitle: async () => { events.push('title-mounted'); return { gameReady: Promise.resolve(true) }; } });
    if (specifier === INTRO_REMIX) return Promise.resolve({ installIntroSignalRemix() {} });
    return Promise.resolve({});
  };
  const window = { sessionStorage: null, location: { reload() { events.push('reload'); } } };
  const document = { getElementById: () => null, querySelector: () => null, body: null, fonts };
  const { start, awaitBootFonts } = factory(stubs, importModule, window, document);
  return { start, awaitBootFonts, events, imports, document };
}

function declaredFamilies(css) {
  return [...new Set([...css.matchAll(/font-family\s*:\s*["']?([^;"']+?)["']?\s*;/g)].map((m) => m[1].trim()))];
}

test('live boot: the title mounts only after every shipped family loads', async () => {
  const loadCalls = [];
  let releaseFonts;
  const gate = new Promise((resolve) => { releaseFonts = resolve; });
  const fonts = {
    load(spec) { loadCalls.push(spec); return gate; },
  };
  const entry = bootEntryHarness({ fonts });
  const running = entry.start();
  await tick();
  await tick();
  assert.equal(loadCalls.length, declaredFamilies(FONTS_CSS).length,
    'one load per declared family');
  for (const family of declaredFamilies(FONTS_CSS)) {
    assert.ok(loadCalls.some((spec) => spec.includes(family)), `loads ${family}`);
  }
  assert.ok(!entry.events.includes('title-mounted'), 'title waits while the fonts are pending');

  releaseFonts([]);
  await running;
  const fontMark = entry.events.indexOf('mark:boot-fonts-settled');
  const titleAt = entry.events.indexOf('title-mounted');
  assert.ok(fontMark >= 0 && fontMark < titleAt, 'fonts settle before the title mounts');
  assert.ok(!entry.events.includes('startup-failure'));
});

test('live boot: rejected font loads still mount the title', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const fonts = { load: () => Promise.reject(new Error('font file missing')) };
    const entry = bootEntryHarness({ fonts });
    await entry.start();
    await tick();
    assert.ok(entry.events.includes('title-mounted'), 'a missing font never blocks the title');
    assert.ok(!entry.events.includes('startup-failure'));
    assert.deepEqual(unhandled, [], 'font rejections are handled, not leaked');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('awaitBootFonts caps a hung load at the timeout and resolves either way', async () => {
  const entry = bootEntryHarness({ fonts: { load: () => new Promise(() => {}) } });
  await entry.awaitBootFonts({ doc: entry.document, timeoutMs: 20 });
  await entry.awaitBootFonts({ doc: { fonts: undefined }, timeoutMs: 20 });
  await entry.awaitBootFonts({ doc: null, timeoutMs: 20 });
  await entry.awaitBootFonts();
  await entry.awaitBootFonts({
    doc: { fonts: { load() { throw new Error('sync font failure'); } } },
    timeoutMs: 20,
  });
});

test('live boot: hung fonts add at most the cap, then the title mounts', async () => {
  const fonts = { load: () => new Promise(() => {}) };
  const entry = bootEntryHarness({ fonts });
  const startedAt = Date.now();
  await entry.start();
  const elapsed = Date.now() - startedAt;
  assert.ok(entry.events.includes('title-mounted'), 'the title mounts after the font cap');
  assert.ok(!entry.events.includes('startup-failure'));
  assert.ok(elapsed >= 1000 && elapsed < 10000, `hung fonts released boot near the cap (${elapsed}ms)`);
});

test('the preloaded font files are exactly the declared faces minus latin-ext', () => {
  const normalise = (p) => p.trim().replace(/^\.\//, '').replace(/^\//, '');
  const declared = [...FONTS_CSS.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => normalise(m[1]));
  assert.equal(declared.length, 6, 'six shipped files are declared (five text faces plus SpaceFace Stencil)');
  const expected = declared.filter((p) => !p.includes('latin-ext')).sort();
  const preloaded = [...INDEX_HTML.matchAll(/<link\b[^>]*\bas="font"[^>]*>/g)]
    .map((tag) => normalise(tag[0].match(/href="([^"]+)"/)[1]))
    .sort();
  assert.deepEqual(preloaded, expected, 'preload list matches fonts.css src files minus latin-ext');
});

test('every declared text face keeps font-display:swap so text shows even if a file is missing', () => {
  // fh2 exception: SpaceFace Stencil is font-display:block on purpose — round
  // titles wait on document.fonts.load('800 28px "SpaceFace Stencil"') rather
  // than flashing a fallback wordmark. The five text faces stay swap.
  const faces = FONTS_CSS.match(/@font-face/g) ?? [];
  const swaps = FONTS_CSS.match(/font-display\s*:\s*swap/g) ?? [];
  const blocks = FONTS_CSS.match(/font-display\s*:\s*block/g) ?? [];
  assert.equal(faces.length, 6);
  assert.equal(swaps.length, 5);
  assert.equal(blocks.length, 1, 'only the stencil display face blocks');
});
