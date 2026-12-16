// Pause fit is exercised in Chromium by ovh-04b-run-pause-menu.test.mjs.
// The Ship camera words must stay clear of the acquiring rail while the optics resolve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const STATION_CSS = readFileSync(new URL('../styles/station.css', import.meta.url), 'utf8');

test('shipworks: camera words and drag cue yield while the optics resolve', () => {
  // The acquiring rail owns the stage until the hull resolves; the nameplate and
  // slotfield already yield (visibility:hidden). The camera words and drag cue
  // describe a preview that is not there yet — the preview-blocked rule hides
  // them for exactly that reason, and acquiring is the same condition, earlier.
  const hiding = STATION_CSS.match(
    /\.sx-sw__stage\.is-acquiring\s+[^{]*{([^}]*)}/g,
  );
  assert.ok(hiding && hiding.length > 0, 'station.css carries .is-acquiring rules');
  const joined = hiding.join('\n');
  assert.match(joined, /\.sx-sw__camera/, 'camera words yield while acquiring');
  assert.match(joined, /\.sx-sw__dragcue/, 'drag cue yields while acquiring');
  assert.match(joined, /visibility:\s*hidden/, 'yielding keeps layout (visibility, not display)');
});
