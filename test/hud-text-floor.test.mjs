import test from 'node:test';
import assert from 'node:assert/strict';

import { VISOR_HUD_CSS, VISOR_TOKENS } from '../src/ui/orrery/visorHudSkin.js';
import { MOBILE_FLIGHT_LAYOUT_CSS } from '../src/ui/orrery/mobileFlightLayouts.js';
import { SWARM_HUD_LAYER_CSS } from '../src/ui/swarmHudLayer.js';
import { HUD_TEXT_FLOOR_PX, HUD_TEXT_TIERS, HUD_TEXT_VARS_CSS } from '../src/ui/hudSize.js';

// Every px size that sits in a font declaration (font-size, or the size slot of the font shorthand).
function fontPxSizes(css) {
  const out = [];
  for (const m of css.matchAll(/font-size:\s*([^;}]+)/g)) out.push(m[1]);
  for (const m of css.matchAll(/(?:^|[;{\s])font:\s*(?:\d+\s+)?([^;}/]+)\//g)) out.push(m[1]);
  return out;
}

test('the flight HUD skin pins no font size below the couch floor: every size reads the one HUD size owner', () => {
  const sizes = fontPxSizes(VISOR_HUD_CSS);
  assert.ok(sizes.length > 30, 'the scan found the skin\'s font declarations');
  for (const value of sizes) {
    for (const px of value.matchAll(/(\d+(?:\.\d+)?)px/g)) {
      assert.ok(Number(px[1]) >= HUD_TEXT_FLOOR_PX, `font size "${value.trim()}" has a ${px[1]}px term under ${HUD_TEXT_FLOOR_PX}`);
    }
  }
  assert.doesNotMatch(VISOR_HUD_CSS, /font:\s*\d+\s+\d+px\//, 'no fixed px in the font shorthand');
  assert.doesNotMatch(VISOR_HUD_CSS, /font-size:\s*\d+px/, 'no fixed px font-size');
  assert.match(VISOR_HUD_CSS, /font-size:var\(--sf-hud-fs-label\)/);
});

test('the Swarm HUD and the phone flight HUD hold the same floor', () => {
  for (const [sheet, css] of [['Swarm', SWARM_HUD_LAYER_CSS], ['phone flight', MOBILE_FLIGHT_LAYOUT_CSS]]) {
    const sizes = fontPxSizes(css).filter((value) => value.trim() !== '0');   // 0 hides a glyph, it prints nothing
    assert.ok(sizes.length > 10, `the scan found the ${sheet} sheet's font declarations`);
    for (const value of sizes) {
      for (const px of value.matchAll(/(\d+(?:\.\d+)?)px/g)) {
        assert.ok(Number(px[1]) >= HUD_TEXT_FLOOR_PX, `${sheet}: font size "${value.trim()}" has a ${px[1]}px term under ${HUD_TEXT_FLOOR_PX}`);
      }
      for (const tier of value.matchAll(/var\(--sf-hud-fs-([a-z]+)/g)) assert.ok(tier[1] in HUD_TEXT_TIERS, `${tier[1]} is a published tier`);
    }
  }
  // the line that tells the player what to do reads at body size
  for (const line of ['cast-line', 'cast-answer', 'boss-inst']) {
    assert.match(SWARM_HUD_LAYER_CSS, new RegExp(`\\.sf-swhud__${line} \\{[^}]*font-size: var\\(--sf-hud-fs-body,`), line);
  }
});

test('hudSize publishes a variable for every text tier, the default tiers clear the floor, and Text scale reaches them', () => {
  assert.ok(HUD_TEXT_TIERS.body >= HUD_TEXT_FLOOR_PX && HUD_TEXT_TIERS.label >= HUD_TEXT_FLOOR_PX && HUD_TEXT_TIERS.small >= HUD_TEXT_FLOOR_PX);
  assert.equal(HUD_TEXT_FLOOR_PX, 14);
  for (const tier of Object.keys(HUD_TEXT_TIERS)) {
    assert.match(HUD_TEXT_VARS_CSS, new RegExp(`--sf-hud-fs-${tier}:max\\(14px, calc\\(${HUD_TEXT_TIERS[tier]}px \\* var\\(--sf-text-scale, 1\\)\\)\\);`));
    assert.ok(VISOR_TOKENS.includes(`--sf-hud-fs-${tier}:`), `the visor tokens carry ${tier}`);
  }
  // every variable the skin reads is one hudSize publishes
  const used = new Set([...VISOR_HUD_CSS.matchAll(/var\(--sf-hud-fs-([a-z]+)\)/g)].map((m) => m[1]));
  assert.ok(used.size >= 3);
  for (const tier of used) assert.ok(tier in HUD_TEXT_TIERS, `${tier} is a published tier`);
});
