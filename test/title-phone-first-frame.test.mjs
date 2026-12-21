// The title is the first screen a phone player sees, and it mounts BEFORE the game: nothing has stamped
// data-sf-mobile, loaded the touch deck's sheet or chosen the phone class. So the phone composition has to come
// with the title's own mount and depend on nothing but the window and a touch screen. A version keyed on the
// flag painted the desk doors over the name, then restyled under the player's thumb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { injectOrreryScreens } from '../src/ui/orrery/screenLayouts.js';
import { injectTitleDoorsLayouts } from '../src/ui/orrery/titleDoorsLayouts.js';
import { PHONE_TITLE_MEDIA } from '../src/ui/orrery/mobileScreenLayouts.js';
import { shouldEnable } from '../src/systems/mobile/model.js';

/** The sheets the title's mount puts in the page, collected synchronously (no load event, no promise). */
function mountedSheets() {
  const sheets = [];
  const doc = {
    head: { appendChild: (node) => { sheets.push(node); return node; } },
    getElementById: (id) => sheets.find((node) => node.id === id) || null,
    createElement: () => ({ id: '', textContent: '' }),
  };
  injectOrreryScreens(doc);
  injectTitleDoorsLayouts(doc);
  return sheets.map((node) => node.textContent).join('\n');
}

/** Every `@media <query> { … }` block for exactly this query, brace matched. */
function mediaBlocks(css, query) {
  const out = [];
  const head = `@media ${query} {`;
  for (let at = css.indexOf(head); at >= 0; at = css.indexOf(head, at + 1)) {
    let depth = 0;
    let end = at + head.length - 1;
    do {
      if (css[end] === '{') depth += 1;
      else if (css[end] === '}') depth -= 1;
      end += 1;
    } while (depth > 0 && end < css.length);
    out.push(css.slice(at + head.length, end - 1));
  }
  return out;
}

/** The only media features the title query uses. `coarse` is the PRIMARY pointer. An unknown one fails loudly. */
function matches(query, { w, h, coarse }) {
  return query.split(',').some((part) => [...part.matchAll(/\(([a-z-]+):\s*([a-z0-9]+)\)/g)].every(([, name, value]) => {
    if (name === 'orientation') return value === (w > h ? 'landscape' : 'portrait');
    if (name === 'max-height') return h <= parseInt(value, 10);
    if (name === 'max-width') return w <= parseInt(value, 10);
    if (name === 'pointer') return value === 'coarse' && coarse;
    throw new Error(`unread media feature ${name}`);
  }));
}

const PHONES = [[750, 340], [915, 412], [844, 390], [932, 430], [667, 375], [568, 320], [960, 540], [390, 844], [360, 740]];
const NOT_PHONES = [
  { w: 1920, h: 1080, coarse: false }, { w: 1280, h: 720, coarse: false },
  { w: 1280, h: 500, coarse: false }, { w: 500, h: 900, coarse: false },
  // a touch laptop: it has a touch screen, but its main pointer is the trackpad
  { w: 1280, h: 580, coarse: false }, { w: 1366, h: 768, coarse: false },
  // tablets
  { w: 1024, h: 768, coarse: true }, { w: 768, h: 1024, coarse: true },
];

test('the title mount alone carries the phone composition, with no flag or phone class to wait for', () => {
  const blocks = mediaBlocks(mountedSheets(), PHONE_TITLE_MEDIA);
  assert.equal(blocks.length, 1, 'one phone title composition, injected at mount');
  const css = blocks[0].replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.of-title\.orr-title--doors\[data-screen="mainMenu"\]/);
  assert.doesNotMatch(css, /data-sf-mobile|data-sf-phone|orr-title--phone/,
    'a selector the deck stamps later would miss the first frame and move the doors afterwards');
  // The footer strip lies beside the doors and never takes a tap itself; its words do.
  assert.match(css, /> \.dp-frame__foot \{[^}]*transform:none !important; pointer-events:none !important;/);
  assert.match(css, /\.dp-menu__item--fine \{[^}]*pointer-events:auto !important;/);
});

test('it matches every phone the touch deck would take, and no desk, tablet or touch laptop', () => {
  for (const [w, h] of PHONES) {
    assert.equal(matches(PHONE_TITLE_MEDIA, { w, h, coarse: true }), true, `${w}x${h} is a phone`);
    assert.equal(shouldEnable({}, w, h, true, 5), true, `${w}x${h} gets the touch deck too`);
  }
  for (const screen of NOT_PHONES) {
    assert.equal(matches(PHONE_TITLE_MEDIA, screen), false, `${screen.w}x${screen.h} keeps the desk doors`);
  }
});


test('the same percentage masks arrive with the phone sheet before any deck flags', () => {
  const css = mountedSheets();
  const masks = css.split('}').filter(rule => /of-hangar-light|of-door__air/.test(rule));
  assert.ok(masks.some(rule => rule.includes('aspect-ratio:968/686')));
  assert.ok(masks.some(rule => rule.includes('aspect-ratio:1920/1080')));
  for (const rule of masks) assert.doesNotMatch(rule, /data-sf-mobile|data-sf-phone/);
});
