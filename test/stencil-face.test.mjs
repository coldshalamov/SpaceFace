// fh2 stencil face: the derived woff2 ships under the size cap and is wired
// into fonts.css, the deckplate token layer and the boot preload list, so a
// title can set text in "SpaceFace Stencil" on the default launch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const FONT = new URL('styles/fonts/spaceface-stencil.woff2', ROOT);
const FONTS_CSS = readFileSync(new URL('styles/fonts.css', ROOT), 'utf8');
const TOKENS = readFileSync(new URL('src/ui/deckplate/tokens.js', ROOT), 'utf8');
const INDEX_HTML = readFileSync(new URL('index.html', ROOT), 'utf8');
const VENDOR_SCRIPT = readFileSync(new URL('styles/fonts/vendor-stencil-face.py', ROOT), 'utf8');

test('the stencil woff2 exists, is a real woff2 and stays under 30 KB', () => {
  assert.ok(existsSync(FONT), 'styles/fonts/spaceface-stencil.woff2 is vendored');
  const bytes = readFileSync(FONT);
  assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', 'file is WOFF2');
  assert.ok(bytes.length > 0, 'file is not empty');
  assert.ok(statSync(FONT).size < 30 * 1024, `under 30 KB (is ${bytes.length} bytes)`);
});

test('fonts.css declares SpaceFace Stencil at weight 800 with font-display:block', () => {
  assert.match(FONTS_CSS, /font-family\s*:\s*"SpaceFace Stencil"/, 'family declared');
  assert.match(FONTS_CSS, /url\(["']?\/styles\/fonts\/spaceface-stencil\.woff2["']?\)\s*format\("woff2"\)/,
    'declared face points at the vendored file');
  const face = FONTS_CSS.match(/@font-face\s*\{[^}]*SpaceFace Stencil[^}]*\}/);
  assert.ok(face, 'a single @font-face block declares the family');
  assert.match(face[0], /font-weight\s*:\s*800/, 'weight 800');
  assert.match(face[0], /font-display\s*:\s*block/, 'block, so titles wait for the real face');
});

test('the deckplate token layer exposes --dp-face-stencil with the display fallback', () => {
  assert.match(TOKENS, /--dp-face-stencil\s*:\s*"SpaceFace Stencil",\s*"Archivo"/,
    'token leads with the stencil face and falls back to the display faces');
});

test('index.html preloads the stencil face beside the other boot faces', () => {
  assert.match(INDEX_HTML,
    /<link\b[^>]*\bas="font"[^>]*href="\.\/styles\/fonts\/spaceface-stencil\.woff2"[^>]*>/,
    'preload link for spaceface-stencil.woff2');
});

test('the vendor script derives the face from Archivo with the documented fallback', () => {
  assert.match(VENDOR_SCRIPT, /archivo-var-latin-standard-normal\.woff2/, 'source is the vendored Archivo');
  assert.match(VENDOR_SCRIPT, /instantiateVariableFont/, 'instanced, not hand-drawn');
  assert.match(VENDOR_SCRIPT, /BRIDGES\s*=/, 'bridge table is committed in the script');
  assert.match(VENDOR_SCRIPT, /skia-pathops|pathops/, 'cuts via skia-pathops when available');
  assert.match(VENDOR_SCRIPT, /\.sf-stencil/, 'fallback branch is documented in the script');
});
