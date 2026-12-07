// The Swarm front: the first Enter launches round 1. Launch takes focus on arrival and whenever
// More returns; the ship and each selector keep their native Enter, and Up still reaches them.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSwarmPlayFront } from '../src/ui/orrery/cruciblePreparation.js';
import { installDom } from './helpers/mini-dom.mjs';

function mount(t) {
  const dom = installDom(); t.after(() => dom.restore());
  const doc = dom.document;
  // the stand-in DOM has no replaceChildren: add the one call the front makes
  const make = doc.createElement;
  doc.createElement = (tag) => {
    const n = make(tag);
    n.replaceChildren = (...kids) => { while (n.firstChild) n.removeChild(n.firstChild); for (const k of kids) n.appendChild(k); };
    return n;
  };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  const calls = { play: 0, picked: [] };
  let gun = 'a';
  const front = createSwarmPlayFront({
    root, pitch: 'Pitch',
    picks: [{ id: 'gun', label: 'Starting gun', value: () => gun,
      options: () => [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
      choose: (v) => { gun = v; calls.picked.push(v); } }],
    onPlay: () => { calls.play += 1; },
  });
  return { doc, front, calls };
}

test('Launch takes focus on arrival, so the first Enter launches round 1 and re-picks nothing', (t) => {
  const { doc, front, calls } = mount(t);
  assert.ok(front, 'the front builds');
  front.focus();
  assert.equal(doc.activeElement, front.play, 'Launch round 1 holds focus on arrival');
  // A native Enter on a button is its click; Enter on Launch is the launch.
  front.play.click();
  assert.equal(calls.play, 1);
  assert.deepEqual(calls.picked, [], 'no selector changed');
});

test('focus returns to Launch after More, and selectors still own their native Enter', (t) => {
  const { doc, front } = mount(t);
  front.focus();
  const sel = front.el.querySelector('.sf-play-pick__opts button');
  if (sel) sel.focus();
  assert.notEqual(doc.activeElement, front.play, 'a selector can hold focus');
  assert.equal(front.ownsEnter(doc.activeElement), !!sel, 'its Enter stays native, not a launch');
  front.focus();
  assert.equal(doc.activeElement, front.play, 'coming back from More lands on Launch again');
});

test('nothing can cover Launch: the picture and room tag take no clicks, the panel is drawn after the art', async () => {
  const { CRUCIBLE_DOOR_LAYOUT_CSS: css } = await import('../src/ui/orrery/crucible-doorLayouts.js');
  assert.match(css, /.sf-play__art {[^}]*pointer-events:none/, 'the art layer takes no clicks');
  assert.match(css, /.sf-play__room {[^}]*pointer-events:none/, 'the room tag takes no clicks');
  assert.doesNotMatch(css, /.sf-play__(?:art|img|shade|room) {[^}]*z-index/, 'no look layer is lifted above the panel');
  const src = (await import('node:fs')).readFileSync(new URL('../src/ui/orrery/cruciblePreparation.js', import.meta.url), 'utf8');
  assert.ok(src.indexOf("make('div', 'sf-play__art')") < src.indexOf("make('div', 'sf-play__panel')"), 'panel follows art in draw order');
});
