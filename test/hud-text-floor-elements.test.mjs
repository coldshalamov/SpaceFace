import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { VISOR_HUD_CSS } from '../src/ui/orrery/visorHudSkin.js';
import { HUD_TEXT_FLOOR_PX, HUD_TEXT_TIERS, hudTextVarsCssFor } from '../src/ui/hudSize.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the threat tell words read a HUD text tier, not a private size', () => {
  assert.match(VISOR_HUD_CSS, /#hud \.sf-tell :is\(\.sf-tell__icon, \.sf-tell__kind, \.sf-tell__hint\) \{ font-size:var\(--sf-hud-fs-small\); \}/);
  assert.match(VISOR_HUD_CSS, /#hud \.sf-tell \{[^}]*font-size:var\(--sf-hud-fs-small\)/);
});

test('the radar objective readout (set in the key plate) reads a HUD text tier on desktop and phone', () => {
  const skin = read('src/ui/orrery/hudSkin.js');
  assert.match(skin, /\.sf-radar-objective-key \{[^}]*font-size:var\(--sf-hud-fs-small, 14px\)/);
  const phone = read('src/ui/orrery/mobileFlightLayouts.js');
  assert.match(phone, /\.sf-radar-objective-key \{[^}]*font-size:var\(--sf-hud-fs-small, 14px\)!important/);
});

test('the window fit scale cannot push a tier below the floor: the sized HUD re-issues every tier divided by the scale', () => {
  const css = hudTextVarsCssFor('var(--sf-hud-size, 1)');
  for (const tier of Object.keys(HUD_TEXT_TIERS)) {
    assert.ok(css.includes(`--sf-hud-fs-${tier}:max(${HUD_TEXT_FLOOR_PX}px, calc(${HUD_TEXT_FLOOR_PX}px / var(--sf-hud-size, 1)),`), `tier ${tier} carries floor / scale`);
  }
  assert.match(VISOR_HUD_CSS, /data-sf-hud-sized="1"\][^{]*#hud \{ --sf-hud-fs-body:max\(14px, calc\(14px \/ var\(--sf-hud-size, 1\)\)/);
  // phone: the left context strip is drawn at the edge-fit scale and sizes its words by floor / that scale
  assert.match(read('src/ui/orrery/hudSkin.js'), /sf-leftcontext :is\(\.sf-mt-title, \.sf-mt-obj, \.sf-mt-time\) \{ font-size:max\(var\(--sf-hud-fs-small, 14px\), calc\(14px \/ var\(--sf-hud-edge-fit, 1\)\)\)/);
});

test('the marker canvas never draws a word under the HUD text floor', () => {
  const src = read('src/ui/markerCanvas.js');
  assert.match(src, /import \{ HUD_TEXT_FLOOR_PX \} from '\.\/hudSize\.js'/);
  assert.match(src, /Math\.max\(HUD_TEXT_FLOOR_PX, size\)/);
  assert.doesNotMatch(src, /dataSize \|\| 12\b/);
});
