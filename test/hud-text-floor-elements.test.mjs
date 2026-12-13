import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { VISOR_HUD_CSS } from '../src/ui/orrery/visorHudSkin.js';
import { HUD_TEXT_FLOOR_PX, HUD_TEXT_TIERS, hudTextVarsCssFor, hudCanvasTextPx, RADAR_NAMES_MIN_BOX_PX } from '../src/ui/hudSize.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the threat tell words read a HUD text tier, not a private size', () => {
  assert.match(VISOR_HUD_CSS, /#hud \.sf-tell :is\(\.sf-tell__icon, \.sf-tell__kind, \.sf-tell__hint\) \{ font-size:var\(--sf-hud-fs-small\); \}/);
  assert.match(VISOR_HUD_CSS, /#hud \.sf-tell \{[^}]*font-size:var\(--sf-hud-fs-small\)/);
});

test('the minimap objective readout reads a HUD text tier on phone, and is spoken-only on the desktop glass', () => {
  // Desktop: the flight minimap keeps the objective key as a screen-reader line, never painted
  // text (the round radar's orrery plate that printed it is gone), so it carries no visible size.
  assert.match(VISOR_HUD_CSS, /\.sf-radar-wrap--chart \.sf-radar-objective-key \{\s*clip-path:inset\(50%\)/);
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

test('the minimap canvas draws no literal word size: one helper sizes every word to the floor at its shown scale', () => {
  for (const file of ['src/ui/chart/chartMinimap.js']) {
    const src = read(file);
    assert.doesNotMatch(src, /canvasFont\([^,()]+,\s*\d+(\.\d+)?\s*,/, `${file} has a literal canvas font size`);
    assert.doesNotMatch(src, /\.font\s*=\s*['"`]/, `${file} sets a literal font string`);
  }
  assert.match(read('src/ui/chart/chartMinimap.js'), /hudCanvasTextPx/);
  // the old private threat-tell size is gone from hud.js; the skin's tier variable is the only size
  assert.doesNotMatch(read('src/ui/hud.js'), /\.sf-tell__(kind|hint) \{[^}]*font-size/);
});

test('the canvas word size renders at the floor or more in the phone box and the 1600x900 chart', () => {
  // phone: 96 px box showing a 96 px canvas (scale 1) and the old stretched case (96 px of 249 logical)
  for (const scale of [96 / 96, 96 / 249, 396.8 / 397, 1.28, 0.5]) {
    assert.ok(hudCanvasTextPx(scale) * scale >= HUD_TEXT_FLOOR_PX - 1e-9, `scale ${scale}`);
  }
  assert.equal(hudCanvasTextPx(NaN), HUD_TEXT_FLOOR_PX);
  assert.equal(hudCanvasTextPx(0), HUD_TEXT_FLOOR_PX);
});

test('phone mode draws no contact names: a radar box under the width gate shows icons and rings only', () => {
  assert.ok(RADAR_NAMES_MIN_BOX_PX >= 150 && RADAR_NAMES_MIN_BOX_PX <= 200);
  assert.ok(96 < RADAR_NAMES_MIN_BOX_PX, 'the phone radar box is under the gate');
  assert.ok(396 >= RADAR_NAMES_MIN_BOX_PX, 'the 1600x900 chart box keeps its names');
  const src = read('src/ui/chart/chartMinimap.js');
  assert.match(src, /showNames = !measured \|\| rect\.width >= RADAR_NAMES_MIN_BOX_PX/);
  assert.match(src, /if \(showNames && objectiveAnchor && objectiveText\)/);
  assert.match(src, /const focusContact = showNames \?/);
});
