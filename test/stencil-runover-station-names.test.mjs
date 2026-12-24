// fh2 stencil run-over + station names: the Run Over headline and each station's name
// plate are cut in SpaceFace Stencil; body text, buttons and figures keep their faces.
// Producer-side: reads the exact CSS strings the live injectors mount
// (injectRunOverLayouts / injectStationStandard).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { STATION_STANDARD_CSS } from '../src/ui/orrery/stationStandard.js';

const STENCIL_STACK = /var\(--dp-face-stencil,\s*"SpaceFace Stencil",\s*"Archivo"/;

test('the verdict fits the sheet in stencil with the spray edge', () => {
  const title = RUN_OVER_CSS.match(/\.sf-runover__title \{[^}]+\}/);
  assert.ok(title, 'run-over title rule exists');
  assert.match(title[0], /--ro-em[^;]+var\(--dp-face-stencil\) !important/);
  assert.match(title[0], /white-space:nowrap/);
  assert.match(title[0], /text-shadow:0 2px 2px rgb\(9 9 10 \/ \.35\)/, '2px spray edge in the plate colour at 35 percent');
  const quote = RUN_OVER_CSS.match(/\.sf-runover__quote \{[^}]+\}/);
  assert.match(quote[0], /--dp-face-read/, 'the death line keeps the read face');
});

test('the station name plates are stencil with a 1px dark inset', () => {
  const berth = STATION_STANDARD_CSS.match(/\.sxb-berth__name \{[^}]+\}/);
  assert.ok(berth, 'berth name rule exists');
  assert.match(berth[0], STENCIL_STACK, 'berth name plate is stencil');
  assert.match(berth[0], /font-weight:800 !important/, 'berth name at the cut weight');
  const dock = STATION_STANDARD_CSS.match(/\.sx-dh__station \{[^}]+\}/);
  assert.ok(dock, 'dock-header station name rule exists');
  assert.match(dock[0], STENCIL_STACK, 'dock-header station name is stencil');
  assert.match(dock[0], /font-weight:800;/, 'dock-header name at the cut weight');
  const hero = STATION_STANDARD_CSS.match(/\.sx-cc__name \{[^}]+\}/);
  assert.ok(hero, 'concourse hero name rule exists');
  assert.match(hero[0], STENCIL_STACK, 'concourse hero station name is stencil');
  assert.match(hero[0], /font-weight:800;/, 'hero name at the cut weight');
  assert.equal((STATION_STANDARD_CSS.match(/"SpaceFace Stencil"/g) || []).length, 3,
    'stencil is set on the three station-name plates only');

  assert.match(STATION_STANDARD_CSS, /:is\(\.sxb-berth__name, \.sx-dh__station, \.sx-cc__name\) \{ text-shadow:0 1px 0 rgb\(0 0 0 \/ \.55\) !important/,
    'station names carry the 1px dark inset on the steel plate');
});

test('forced-colors players get flat stencil titles: every spray/inset shadow is dropped at matched reach', () => {
  const hcRun = RUN_OVER_CSS.match(/@media \(forced-colors:active\) \{[^@]*\.sf-runover__title \{ text-shadow:none !important; \}/);
  assert.ok(hcRun, 'Run Over sheet carries the forced-colors shadow removal for the title');
  const hcStart = STATION_STANDARD_CSS.indexOf('@media (forced-colors:active)');
  assert.ok(hcStart >= 0, 'station sheet carries a forced-colors block');
  const hcEnd = STATION_STANDARD_CSS.indexOf('\n', hcStart);
  const hcBlock = STATION_STANDARD_CSS.slice(hcStart, hcEnd);
  assert.match(hcBlock, /\.sxb-berth__name\{text-shadow:none !important\}/,
    'berth spray is dropped under forced colours (deckplate HC removal parity)');
  assert.match(hcBlock, /:is\(\.sx-cc__name,\.sx-dh__station\)\{text-shadow:none !important\}/,
    'hero and dock-header names drop their shadows under forced colours');
  assert.equal(hcBlock.split(':is(.sxb-berth__name,.sx-dh__station,.sx-cc__name){text-shadow:none !important}').length - 1, 1,
    'the 1px inset drops under forced colours');
});
