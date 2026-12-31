// The fight cuts straight to Run Over. Before any word or the room's own copy of the painting has
// arrived, the picture the sheet paints on its root has to be what the pilot sees, not a black room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/mini-dom.mjs';
import { mountPlace } from '../src/ui/placeBackdrop.js';
import { RUN_OVER_CSS, RUN_OVER_LIFT_SRC } from '../src/ui/orrery/crucibleResultsLayouts.js';

const ms = value => parseFloat(value) * (value.endsWith('ms') ? 1 : 1000);
// What the first rule whose selector ends this way, and which sets this property, sets it to.
const setting = (css, tail, property) => {
  for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const value = selector.trim().endsWith(tail) && body.match(new RegExp('(?:^|[;\\s])' + property + ':([^;]+)'));
    if (value) return value[1].trim();
  }
  return null;
};

test('the lift shows on the first frame of Run Over, before its room has decoded or a word has landed', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = globalThis.document;
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const place = mountPlace(host, 'service-lift', { drift: false });
  t.after(() => place.dispose());
  const room = doc.getElementById('sf-place-style').textContent;

  assert.ok(setting(RUN_OVER_CSS, '.sf-runover.sf-runover.sf-runover.sf-runover', 'background').includes(RUN_OVER_LIFT_SRC), 'the root paints the lift');
  // The room stands in front of that root. Its own copy starts at opacity 0.
  const backing = setting(RUN_OVER_CSS, '> .sf-place', 'background') ?? setting(room, '.sf-place', 'background');
  const [, duration] = setting(room, '.is-striking > .sf-place__dark', 'animation').match(/^sf-place-strike (\S+) steps\(1, end\)/);
  const delay = setting(RUN_OVER_CSS, '> .sf-place__dark', 'animation-delay') ?? '0ms';
  const at = -ms(delay) / ms(duration) * 100;
  const steps = [...room.match(/@keyframes sf-place-strike \{(.*)\}/)[1].matchAll(/([\d.]+)% \{ opacity:([\d.]+)/g)];
  const dark = Number(steps.filter(([, from]) => Number(from) <= at).at(-1)[2]);

  const through = /^(none|transparent)$/.test(backing) ? 1 - dark : 0;
  assert.ok(through >= 0.5, `only ${Math.round(through * 100)}% of the lift reaches the first frame`);

  // A narrow sheet dims the copy. The original has to open at the same level, not brighter.
  const narrow = RUN_OVER_CSS.match(/@media \(max-width:760px\) \{ [^{}]*> \.sf-place \{ background:rgb\(0 0 0 \/ ([.\d]+)\)/);
  const dimmed = RUN_OVER_CSS.match(/> \.sf-place \{ filter:brightness\(([.\d]+)\)/);
  assert.ok(Math.abs(1 - Number(narrow?.[1]) - Number(dimmed?.[1])) < 0.01, 'a narrow sheet opens at the level it settles to');
});
