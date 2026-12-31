// The boost gauge is the only thing that says how much boost is left, so its picture has to be the truth: one notch
// for each kick in the tank, bright only when a press would be a whole kick.
import { installDom } from './helpers/hud-fake-dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLineRatchet } from '../src/ui/orrery/lineRatchet.js';
import { HULL_FEEL } from '../src/data/hullFeel.js';

const has = (el, name) => String(el.getAttribute?.('class') ?? el.className).split(' ').includes(name) || el.classList?.contains(name);
function gauge() {
  const { el, update } = createLineRatchet();
  const all = (node, name, out = []) => { for (const child of node.children || []) { if (has(child, name)) out.push(child); all(child, name, out); } return out; };
  return { el, show: (d) => {
    update(d);
    const fills = all(el, 'orr-ratchet__boost'), lit = fills.filter((fill) => fill.getAttribute('d'));
    const dim = lit.filter((fill) => has(fill, 'is-part')).length;
    return { notches: all(el, 'orr-ratchet__notch').length, bright: lit.length - dim, dim, shapes: fills.map((fill) => fill.getAttribute('d')) };
  }, burner: () => all(el, 'orr-ratchet__burner').map((arc) => arc.getAttribute('hidden') === null ? arc.getAttribute('stroke-dasharray') ?? 'whole' : 'hidden') };
}

test('a notch per kick on every hull: whole kicks bright, the one still filling dim, never full until it is', () => {
  const dom = installDom?.();
  try {
    for (const [hull, card] of Object.entries(HULL_FEEL)) {
      const { kicks } = card ?? {};
      if (!kicks) continue;
      const g = gauge(), full = g.show({ boost: 1, kicks });
      assert.deepEqual([full.notches, full.bright, full.dim], [kicks, kicks, 0], hull);
      const less = g.show({ boost: 0.995, kicks });
      assert.deepEqual([less.bright, less.dim], [kicks - 1, 1], `${hull}: a hair short of a kick is not a whole one`);
      assert.notEqual(less.shapes.at(-1), full.shapes.at(-1), `${hull}: and does not look like one`);
      const one = g.show({ boost: 1 / kicks, kicks });
      assert.deepEqual([one.bright, one.dim], [1, 0], hull);
      const dry = g.show({ boost: 0, kicks });
      assert.deepEqual([dry.notches, dry.bright, dry.dim], [kicks, 0, 0], hull);
    }
  } finally { dom?.restore?.(); }
});

test('a burner has its own arc, and a hull without one has none', () => {
  const dom = installDom?.();
  try {
    const g = gauge();
    g.show({ boost: 1, kicks: 3 });
    assert.deepEqual(g.burner(), ['hidden', 'hidden']);
    assert.equal(g.show({ boost: 1, kicks: 3, burner: 0.5 }).bright, 3, 'the tank is still the tank');
    assert.deepEqual(g.burner(), ['whole', '50 200']);
  } finally { dom?.restore?.(); }
});
