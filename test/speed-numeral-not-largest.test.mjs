// The speed number is never the loudest type in the flight HUD (advisor call 3, UI ruling 4), and
// on the visor it is never smaller than the HUD's 14 px floor: the visor zooms the dial down by
// --visor-dial-scale, so the numeral is sized in on-screen pixels (token / scale).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const dial = read('src/ui/orrery/speedDial.js');
const visor = read('src/ui/orrery/visorInstruments.js');

function rule(src, selector) {
  const i = src.indexOf(`${selector} {`);
  assert.ok(i >= 0, `missing rule ${selector}`);
  return src.slice(i, src.indexOf('}', i));
}
const sizeOf = (css) => /font-size:\s*([^;}]+(?:\([^;}]*\))?[^;}]*)/.exec(css)[1].trim();

// Evaluate the small CSS math the rules use: var(--dp-fs-read), var(--visor-dial-scale, 1), calc, max.
function evalPx(expr, { read, scale }) {
  const js = expr
    .replace(/var\(--dp-fs-read\)/g, String(read))
    .replace(/var\(--visor-dial-scale,\s*1\)/g, String(scale))
    .replace(/calc\(/g, '(').replace(/max\(/g, 'Math.max(').replace(/(\d+(?:\.\d+)?)px/g, '$1');
  assert.match(js, /^[\d\s.+\-*/(),Math.max]+$/, `unparsed numeral size: ${expr}`);
  return Function(`return (${js})`)();
}

const WIDTHS = [ // [viewport, --dp-fs-read px on screen, --visor-dial-scale]
  [1920, 20, 0.795], [1536, 20 * 0.8, 0.66], [1280, 20 * 0.75, 0.66],
];
const hullPx = 18; // visor hull and energy readouts

test('visor speed numeral is at least 14 px on screen, whatever the dial zoom, and no louder than hull/energy', () => {
  const base = sizeOf(rule(visor, '.orr-visor__readouts .orr-speeddial .orr-numeral'));
  assert.match(base, /var\(--visor-dial-scale/, 'numeral must compensate the dial zoom');
  for (const [w, read, scale] of WIDTHS) {
    const onScreen = evalPx(base, { read, scale }) * scale;
    assert.ok(onScreen >= 14, `${w}: speed numeral ${onScreen}px under the 14 px floor`);
    assert.ok(onScreen <= 20.01, `${w}: speed numeral ${onScreen}px louder than the readouts`);
    assert.ok(onScreen <= Math.max(hullPx, read) + 0.01 || read <= hullPx, `${w}: louder than hull`);
  }
});

test('four and five digits never step up past the base figure', () => {
  for (const [src, sel, zoom] of [[visor, '.orr-visor__readouts .orr-speeddial .orr-numeral', true], [dial, '.orr-speeddial .orr-numeral', false]]) {
    const base = sizeOf(rule(src, sel));
    for (const cls of ['is-l4', 'is-l5']) {
      const v = sizeOf(rule(src, `${sel}.${cls}`));
      for (const [w, read, scale] of WIDTHS) {
        const s = zoom ? scale : 1;
        const b = evalPx(base, { read, scale: s });
        const d = evalPx(v, { read, scale: s });
        assert.ok(d <= b + 0.01, `${w} ${cls}: ${d}px is larger than the base ${b}px`);
        assert.ok(d * s >= 14 - 0.01, `${w} ${cls}: ${d * s}px on screen is under the 14 px floor`);
      }
    }
  }
});
