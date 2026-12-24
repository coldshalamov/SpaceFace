import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the initial paint has the title hangar and one progress track before JavaScript runs', () => {
  const page = read('index.html');
  const shell = page.slice(page.indexOf('<div id="boot-overlay"'), page.indexOf('// Whole document parsed'));
  assert.equal(shell.match(/data-loading-progress/g)?.length, 1);
  assert.match(shell, /data-loading-scene-line[^>]*>[^<]+</);
  assert.doesNotMatch(shell, /<video|<canvas|data-loading-bytes|\d+%/);
  const plate = read('src/ui/views/menuFrames.js').match(/TITLE_PLATE_SRC = runtimeAssetUrl\('([^']+)'/)[1];
  assert.ok(page.includes('href="./' + plate + '"'));
  const css = read('styles/intro.css');
  assert.ok(css.includes("url('../" + plate + "'), var(--hangar-preview)"));
  const preview = Buffer.from(css.match(/data:image\/webp;base64,([^"]+)/)[1], 'base64');
  assert.equal(preview.toString('ascii', 8, 12), 'WEBP');
  assert.ok(preview.length < 8192);
});
