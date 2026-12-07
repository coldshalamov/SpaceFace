import test from 'node:test';
import assert from 'node:assert/strict';
import { TITLE_DOORS_LAYOUT_CSS } from '../src/ui/orrery/titleDoorsLayouts.js';

// 12-07: the title's "no flight HUD here" rule matched the title element's bare presence in #screens.
// The screen manager keeps a hidden title mounted (aria-hidden="true", inert) for the whole session,
// so every flight after the title ran with #hud display:none: no objective, vitals, radar or bar.
test('the title hides the flight HUD only while the title is the shown screen', () => {
  const rules = TITLE_DOORS_LAYOUT_CSS.split('}').filter(rule => /#hud/.test(rule) && /display:\s*none/.test(rule));
  assert.ok(rules.length >= 1, 'the title still hides the flight HUD while it is up');
  for (const rule of rules) {
    const hasSelectors = rule.match(/:has\(([^)]*\([^)]*\)[^)]*|[^)]*)\)/g) || [];
    for (const sel of hasSelectors) {
      if (!/of-title/.test(sel)) continue;
      assert.match(sel, /:not\(\[aria-hidden="true"\]\)/,
        `a :has() on the title must skip a hidden, still-mounted title, or the HUD vanishes in flight: ${sel}`);
    }
  }
});
