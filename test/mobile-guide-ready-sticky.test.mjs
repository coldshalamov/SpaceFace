// The first phone modal can be taller than a landscape viewport. Its only exit must stay at the
// foot of the scrolling dialog so it is always the visible way out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/systems/mobile/mobileCssSource.js', import.meta.url), 'utf8');

test('the touch guide Ready action sticks to the foot of the scrolling dialog', () => {
  const rule = css.match(/\.sf-mobile-guide \.mg-ready \{([^}]*)\}/);
  assert.ok(rule, 'the .mg-ready rule exists');
  assert.match(rule[1], /position:\s*sticky/, 'the action is sticky');
  assert.match(rule[1], /bottom:\s*0/, 'it pins to the scrollport foot');
});

test('the touch guide itself stays bounded and scrollable', () => {
  const rule = css.match(/\.sf-mobile-guide \{([^}]*)\}/);
  assert.ok(rule, 'the guide rule exists');
  assert.match(rule[1], /max-height:\s*calc\(100dvh - 36px\)/, 'bounded to the viewport');
  assert.match(rule[1], /overflow:\s*auto/, 'scrolls when content is taller');
});
