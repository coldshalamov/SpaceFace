// The title must not mount until the shipped faces settle (capped), so its first
// frame is already in the game's type. The real bootEntry source runs here with
// its static imports stubbed and a fake document.fonts on the live start() path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bootEntryHarness } from './helpers/bootEntryHarness.mjs';

const ROOT = new URL('../', import.meta.url);
const INDEX_HTML = readFileSync(new URL('index.html', ROOT), 'utf8');
const FONTS_CSS = readFileSync(new URL('styles/fonts.css', ROOT), 'utf8');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function declaredFamilies(css) {
  return [...new Set([...css.matchAll(/font-family\s*:\s*["']?([^;"']+?)["']?\s*;/g)].map((m) => m[1].trim()))];
}

// The title's first frame is drawn in these families, so boot warms them and index.html preloads
// their files. Everything else fonts.css declares is lazy on purpose — the italic cuts, the
// symbol face (a unicode-range file, fetched when one of its marks is on screen) and the Readable
// font face (a setting) — and is neither preloaded nor warmed, so none of it competes with the
// title for the first connections. A new family is classified in one list or the other here.
const BOOT_FAMILIES = ['Instrument Sans', 'Spline Sans Mono', 'Archivo', 'Bricolage Grotesque', 'SpaceFace Stencil'];
const LAZY_FILES = [
  'styles/fonts/instrument-sans-var-italic.woff2',
  'styles/fonts/archivo-var-latin-standard-italic.woff2',
  'styles/fonts/archivo-var-latin-ext-standard-italic.woff2',
  'styles/fonts/spaceface-symbols-var.woff2',
  'styles/fonts/spaceface-symbols-extra.woff2',
  'styles/fonts/spaceface-symbols-stations.woff2',
  'styles/fonts/spaceface-symbols-math.woff2',
  'styles/fonts/atkinson-hyperlegible-next-var.woff2',
  'styles/fonts/atkinson-hyperlegible-next-var-italic.woff2',
];
const LAZY_FAMILIES = ['SpaceFace Symbols', 'Atkinson Hyperlegible Next'];

test('live boot: the title mounts only after every title family loads', async () => {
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
  assert.deepEqual([...declaredFamilies(FONTS_CSS)].sort(), [...BOOT_FAMILIES, ...LAZY_FAMILIES].sort(),
    'every declared family is either warmed at boot or lazy');
  assert.equal(loadCalls.length, BOOT_FAMILIES.length, 'one load per title family; the lazy faces are not warmed');
  for (const family of BOOT_FAMILIES) {
    assert.ok(loadCalls.some((spec) => spec.includes(family)), `loads ${family}`);
  }
  for (const family of LAZY_FAMILIES) {
    assert.ok(!loadCalls.some((spec) => spec.includes(family)), `${family} waits for its first use`);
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

// Instrument Sans and Archivo are drawn by the kit's own faces in the game: styles/kit.css imports
// the kit sheet after styles/fonts.css, so its faces for those two are the later ones and win
// (measured in the bench: they load, the fonts.css copies never do). Their preloads follow.
const KIT_COPY = {
  'styles/fonts/instrument-sans-var.woff2': 'assets/ui/kit/kit/fonts/instrument-sans-var.woff2',
  'styles/fonts/archivo-var-latin-standard-normal.woff2': 'assets/ui/kit/kit/fonts/archivo-var-latin-standard-normal.woff2',
};

test('the preloaded font files are the title faces minus latin-ext, Instrument Sans and Archivo from the kit copies that draw them', () => {
  const normalise = (p) => p.trim().replace(/^\.\//, '').replace(/^\//, '');
  // The sheet names its files from its own folder.
  const declared = [...FONTS_CSS.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => normalise('styles/' + m[1]));
  const bootFiles = declared.filter((p) => !LAZY_FILES.includes(p));
  assert.equal(bootFiles.length, 6, 'six title files are declared (five text faces plus SpaceFace Stencil), latin-ext included');
  assert.equal(declared.length, 6 + LAZY_FILES.length, 'every declared file is a title file or a listed lazy one');
  const expected = bootFiles.filter((p) => !p.includes('latin-ext')).map((p) => KIT_COPY[p] || p).sort();
  const preloaded = [...INDEX_HTML.matchAll(/<link\b[^>]*\bas="font"[^>]*>/g)]
    .map((tag) => normalise(tag[0].match(/href="([^"]+)"/)[1]))
    .sort();
  assert.deepEqual(preloaded, expected, 'preload list matches the title faces minus latin-ext');
  for (const file of Object.values(KIT_COPY)) {
    assert.ok(existsSync(new URL(file, ROOT)), `${file} is shipped: the face that draws it needs it`);
  }
});

test('the kit faces that win in the game keep swap and the Latin range of fonts.css', () => {
  // A second @font-face for a family with the same descriptors beats the earlier one, so the kit
  // sheet's policy is the one house text is drawn under: block would hold it back on a cold load,
  // and an unlimited range would send a Latin-Extended glyph to a Latin-only file.
  const kitCss = readFileSync(new URL('assets/ui/kit/kit/fh.css', ROOT), 'utf8');
  const kitFaces = [...kitCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(kitFaces.length, 2, 'the kit ships the two house faces');
  for (const face of kitFaces) {
    assert.match(face, /font-display\s*:\s*swap/, 'a cold load never holds house text back');
    assert.ok(existsSync(new URL(`assets/ui/kit/kit/${face.match(/url\(['"]?([^'")]+)['"]?\)/)[1]}`, ROOT)),
      'the kit face points at a file it ships');
  }
  const latinRange = FONTS_CSS.match(/@font-face\s*\{[^}]*archivo-var-latin-standard-normal\.woff2[^}]*unicode-range\s*:\s*([^;]+);/)[1];
  const kitArchivo = kitFaces.find((face) => /font-family\s*:\s*['"]Archivo['"]/.test(face));
  assert.equal(kitArchivo.match(/unicode-range\s*:\s*([^;]+);/)?.[1], latinRange,
    'a Latin-Extended glyph falls to the Extended file, as it does in fonts.css');
});

test('every declared text face keeps font-display:swap so text shows even if a file is missing', () => {
  // fh2 exception: SpaceFace Stencil is font-display:block on purpose — round
  // titles wait on document.fonts.load('800 28px "SpaceFace Stencil"') rather
  // than flashing a fallback wordmark. Every other face, lazy ones included, stays swap.
  const faces = FONTS_CSS.match(/@font-face/g) ?? [];
  const swaps = FONTS_CSS.match(/font-display\s*:\s*swap/g) ?? [];
  const blocks = FONTS_CSS.match(/font-display\s*:\s*block/g) ?? [];
  assert.equal(faces.length, 6 + LAZY_FILES.length);
  assert.equal(swaps.length, faces.length - 1);
  assert.equal(blocks.length, 1, 'only the stencil display face blocks');
});
