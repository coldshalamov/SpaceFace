// The live hull instrument (src/ui/views/hullIntegrity.js) paints its full readout with the
// authored 40 x 64 figure glyphs and the compact ORRERY visor prints words instead. These tests
// drive that live producer, not the retired speed-dial view.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEED_FIGURES,
  integrityPercent,
  shipConditionMarkup,
  updateShipCondition,
} from '../src/ui/views/hullIntegrity.js';

const sample = (hull = 100, shield = 100, id = 'ship_kestrel') =>
  ({ id: 'player', hull, hullMax: 100, shield, shieldMax: 100, data: { defId: id } });

function instrument() {
  const node = () => {
    const attrs = new Map();
    let content = '', html = '';
    return {
      style: {},
      classList: { toggle() {} },
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      get textContent() { return content; },
      set textContent(v) { content = String(v); },
      get innerHTML() { return html; },
      set innerHTML(v) { html = String(v); },
    };
  };
  const host = node(), nodes = {}, groups = {};
  host.classList = { add() {} };
  for (const k of ['art', 'geometry', 'identity', 'hull-readout', 'shield-readout', 'hull-state',
    'shield-state', 'shield-value', 'rail-fill', 'impact', 'repair']) nodes['.sf-integrity__' + k] = node();
  for (const [k, n] of [['lamina', 16], ['loss', 16], ['envelope', 2], ['envelope-echo', 2], ['figures path', 3]]) {
    groups['.sf-integrity__' + k] = Array.from({ length: n }, node);
  }
  const art = nodes['.sf-integrity__art'];
  art.setAttribute('data-integrity-prefix', 'mock');
  art.setAttribute('data-integrity-hull', 'ship_kestrel');
  host.querySelector = (k) => nodes[k] ?? null;
  host.querySelectorAll = (k) => groups[k] || [];
  return { host, glyphs: groups['.sf-integrity__figures path'] };
}

const visiblePaths = (i) => i.glyphs
  .filter((g) => g.getAttribute('display') !== 'none')
  .map((g) => g.getAttribute('d'));

test('every value the hull percentage can print has an authored glyph', () => {
  for (const fraction of [0, 0.0001, 0.18, 0.434, 0.9999, 1, 2, -1, NaN]) {
    const label = integrityPercent(fraction);
    assert.ok(label.length > 0);
    for (const char of label) assert.ok(SPEED_FIGURES[char], `Missing glyph ${char}`);
  }
  for (const char of '—0123456789') assert.ok(SPEED_FIGURES[char], `Missing glyph ${char}`);
});

test('full hull markup starts on the em-dash glyph in a bounded three-slot figure row', () => {
  const html = shipConditionMarkup('ship_kestrel', 'figures');
  assert.ok(html.includes(`d="${SPEED_FIGURES['—']}"`));
  assert.match(html, /class="sf-integrity__figures"[^>]*>[\s\S]*?<path[^>]*\/><path[^>]*display="none"\/><path[^>]*display="none"\/><\/svg>/);
});

test('live updates paint the hull percent with the authored figure paths and hide surplus slots', () => {
  const i = instrument();
  updateShipCondition(i.host, sample(86, 78), 0);
  assert.deepEqual(visiblePaths(i), [...'86'].map((c) => SPEED_FIGURES[c]));
  updateShipCondition(i.host, sample(100, 50), 0);
  assert.deepEqual(visiblePaths(i), [...'100'].map((c) => SPEED_FIGURES[c]));
  assert.equal(i.glyphs[0].getAttribute('transform'), 'translate(0 0)');
  assert.equal(i.glyphs[1].getAttribute('transform'), 'translate(48 0)');
  updateShipCondition(i.host, sample(NaN, 50), 0);
  assert.deepEqual(visiblePaths(i), [SPEED_FIGURES['—']]);
});

test('the compact ORRERY visor instrument prints words and bars, not the figure row', () => {
  const compact = shipConditionMarkup('ship_kestrel', undefined, { compact: true });
  assert.match(compact, /sf-integrity__compact-readouts/);
  assert.doesNotMatch(compact, /sf-integrity__figures/);
});
