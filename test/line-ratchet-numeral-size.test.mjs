// The drive arc scales independently of its live labels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VISOR_INSTRUMENTS_CSS } from '../src/ui/orrery/visorInstruments.js';

function rule(src, selector) {
  const i = src.indexOf(`${selector} {`);
  assert.ok(i >= 0, `missing rule ${selector}`);
  return src.slice(i, src.indexOf('}', i));
}
const prop = (css, name) => new RegExp(`${name}:\\s*([^;}]+)`).exec(css)[1].trim();

test('the hub scales the artwork alone, keeping the class and label on the HUD text tier', () => {
  const hub = rule(VISOR_INSTRUMENTS_CSS, '.orr-visor__readouts .orr-ratchet');
  assert.doesNotMatch(hub, /zoom:|transform:/);
  assert.equal(prop(hub, 'width'), 'var(--visor-dial-size)');
  assert.equal(prop(hub, '--orr-lab'), 'var(--visor-type)');
  const numeral = rule(VISOR_INSTRUMENTS_CSS, '.orr-visor__readouts .orr-ratchet__numeral');
  assert.equal(prop(numeral, 'font-size'), 'var(--visor-type)');
});
