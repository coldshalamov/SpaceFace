// The Line Class numeral at the ratchet's hub is never the loudest type in the flight HUD (advisor
// call 3, UI ruling 4), and on the visor it is never smaller than the HUD's 14 px floor: the visor
// zooms the ratchet down by --visor-dial-scale, so the numeral is sized in on-screen pixels
// (token / scale). The hub labels keep the same floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VISOR_INSTRUMENTS_CSS } from '../src/ui/orrery/visorInstruments.js';

function rule(src, selector) {
  const i = src.indexOf(`${selector} {`);
  assert.ok(i >= 0, `missing rule ${selector}`);
  return src.slice(i, src.indexOf('}', i));
}
const prop = (css, name) => new RegExp(`${name}:\\s*([^;}]+)`).exec(css)[1].trim();

// Evaluate the small CSS math the rules use: var(--dp-fs-read), var(--visor-type), var(--visor-dial-scale, 1), calc.
function evalPx(expr, { read, type = 14, scale }) {
  const js = expr
    .replace(/var\(--dp-fs-read\)/g, String(read))
    .replace(/var\(--visor-type\)/g, String(type))
    .replace(/var\(--visor-dial-scale(?:,\s*1)?\)/g, String(scale))
    .replace(/calc\(/g, '(').replace(/max\(/g, 'Math.max(').replace(/(\d+(?:\.\d+)?)px/g, '$1');
  assert.match(js, /^[\d\s.+\-*/(),Math.max]+$/, `unparsed size: ${expr}`);
  return Function(`return (${js})`)();
}

const WIDTHS = [ // [viewport, --dp-fs-read px on screen, --visor-dial-scale]
  [1920, 20, 0.795], [1536, 20 * 0.8, 0.66], [1280, 20 * 0.75, 0.66], [1100, 20 * 0.75, 0.49], [700, 15, 0.365],
];
const hullPx = 18; // visor hull and energy readouts

test('the visor Line Class numeral is at least 14 px on screen, whatever the ratchet zoom, and no louder than hull', () => {
  const size = prop(rule(VISOR_INSTRUMENTS_CSS, '.orr-visor__readouts .orr-ratchet__numeral'), 'font-size');
  assert.match(size, /var\(--visor-dial-scale/, 'the numeral must compensate the ratchet zoom');
  for (const [w, read, scale] of WIDTHS) {
    const onScreen = evalPx(size, { read, scale }) * scale;
    assert.ok(onScreen >= 14 - 0.01, `${w}: numeral ${onScreen}px under the 14 px floor`);
    assert.ok(onScreen <= Math.max(hullPx, read) + 0.01, `${w}: numeral ${onScreen}px louder than hull`);
  }
});

test('the hub labels keep the 14 px floor through the zoom', () => {
  const lab = prop(rule(VISOR_INSTRUMENTS_CSS, '.orr-visor__readouts .orr-ratchet'), '--orr-lab');
  for (const [w, , scale] of WIDTHS) {
    const onScreen = evalPx(lab, { read: 20, type: 14, scale }) * scale;
    assert.ok(onScreen >= 14 - 0.01, `${w}: hub label ${onScreen}px under the 14 px floor`);
  }
});
