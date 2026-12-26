// The title's tag and plate: ONE spray smiley — the frame's own createBrandMark('title') tag, sprayed
// on the hangar wall — and under it one small line that names the live boot stage after Launch. No
// second smiley, no star drift (no infinite animation on the title: fh2-x-title-and-run-over).
//
// Proof goes through the live producers, not hand-set fields: the plate DOM is mounted by the real
// injectTitleDoorsLayouts (the call mainMenu makes on the title route), and the stage line is driven
// by the real bootLedger singleton the loading presenter reads — begin a stage and the line shows
// that stage's plain label; end it and the line clears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TITLE_DOORS_LAYOUT_CSS, injectTitleDoorsLayouts, mountTitlePlate,
} from '../src/ui/orrery/titleDoorsLayouts.js';
import * as titleDoorsLayouts from '../src/ui/orrery/titleDoorsLayouts.js';
import { bootLedger } from '../src/core/loadSession.js';
import { wireTitlePlateStageLabel } from '../src/ui/titleEntry.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- a small fake DOM (this repo has no jsdom) -------------------------------------------------
class El {
  constructor(tag) {
    this.tag = tag; this.children = []; this.parentNode = null;
    this.attrs = {}; this.dataset = {}; this.style = {}; this.hidden = false;
    this._text = ''; this._class = ''; this.id = '';
  }
  get className() { return this._class; }
  set className(v) { this._class = String(v); this.attrs.class = this._class; }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
  appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  matches(sel) {
    if (sel.startsWith('.')) return (this.attrs.class || '').split(/\s+/).includes(sel.slice(1));
    const m = sel.match(/^\[([a-z-]+)(?:="([^"]*)")?\]$/);
    if (m) {
      const name = m[1];
      const value = name.startsWith('data-')
        ? (this.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] ?? this.attrs[name])
        : this.attrs[name];
      return m[2] === undefined ? value !== undefined : value === m[2];
    }
    return this.tag === sel;
  }
  querySelector(sel) {
    for (const n of this.walk()) if (n.matches(sel)) return n;
    return null;
  }
  querySelectorAll(sel) { return [...this.walk()].filter((n) => n.matches(sel)); }
}

function makeDoc() {
  const head = new El('head');
  const body = new El('body');
  const doc = {
    head, body, documentElement: new El('html'),
    createElement: (tag) => new El(tag),
    getElementById: (id) => {
      for (const n of [head, ...head.walk(), body, ...body.walk()]) if (n.id === id) return n;
      return null;
    },
    querySelector: (sel) => {
      for (const n of [head, ...head.walk(), body, ...body.walk()]) if (n.matches(sel)) return n;
      return null;
    },
  };
  return doc;
}

function titleRoot(doc) {
  const root = doc.createElement('div');
  root.className = 'of-title dp-frame dp-frame--screen';
  root.dataset.screen = 'mainMenu';
  doc.body.appendChild(root);
  return root;
}

// ---- one smiley: the frame's tag; the plate is only the stage line, out of the menu's way ------------
test('the title has one spray smiley (the frame tag) and no second plate art or star drift', () => {
  const frames = read('src/ui/views/menuFrames.js');
  assert.match(frames, /createBrandMark\(root\.ownerDocument \|\| document, 'title'\)/, 'the frame sprays the one tag');
  assert.doesNotMatch(TITLE_DOORS_LAYOUT_CSS, /punk-smiley-spray-white|sf-title-plate__art|sf-title-plate__stars/, 'no second smiley, no star layer');
  assert.doesNotMatch(TITLE_DOORS_LAYOUT_CSS, /sf-mark--title[^{]*\{[^}]*display:none/, 'the frame tag is never hidden in favour of another');
  assert.doesNotMatch(TITLE_DOORS_LAYOUT_CSS, /animation:[^;]*infinite/, 'nothing on the title loops forever');
  assert.equal(titleDoorsLayouts.TITLE_PLATE_IMG_HREF, undefined, 'the plate-art href is gone with its path');
  const plateRule = TITLE_DOORS_LAYOUT_CSS.split('}').find((r) => /\.sf-title-plate\s*\{/.test(r));
  assert.ok(plateRule, 'the plate layer has a rule');
  assert.match(plateRule, /pointer-events:none/, 'the layer can never stall or steal a menu press');
  assert.match(TITLE_DOORS_LAYOUT_CSS, /\.sf-title-plate__stage\[hidden\] \{ display:none/, 'an idle stage line takes no space');
  const markCss = read('styles/brand-mark.css');
  assert.match(markCss, /\.sf-mark--title\s*\{/, 'the tag has its title placement');
});

// ---- the live mount: mainMenu's own inject call stands the plate up, once -----------------------
test('injectTitleDoorsLayouts mounts the plate into the title root once, stage line empty and hidden', () => {
  const doc = makeDoc();
  const root = titleRoot(doc);
  injectTitleDoorsLayouts(doc);
  const plate = root.querySelector('.sf-title-plate');
  assert.ok(plate, 'the plate stands in the title root');
  assert.equal(plate.querySelector('.sf-title-plate__art'), null, 'no second smiley on the plate');
  assert.equal(plate.querySelector('.sf-title-plate__stars'), null, 'no star drift layer');
  const stage = plate.querySelector('[data-title-plate-stage]');
  assert.ok(stage, 'the stage line span is there');
  assert.equal(stage.hidden, true, 'no stage is running, so the line starts hidden');
  assert.equal(stage.textContent, '', 'and empty');
  const style = doc.getElementById('sf-orrery-title-doors-layouts');
  assert.ok(style && style.textContent.includes('.sf-title-plate'), 'the sheet itself injected');

  injectTitleDoorsLayouts(doc);
  assert.equal(root.querySelectorAll('.sf-title-plate').length, 1, 'a second inject never duplicates the plate');
  assert.equal(mountTitlePlate(doc), plate, 'mountTitlePlate returns the standing plate');
});

test('without a title root there is no plate and no throw: decoration never stalls the boot', () => {
  const doc = makeDoc();
  assert.equal(mountTitlePlate(doc), null);
});

// ---- the live label: the real ledger drives the line titleEntry wired --------------------------
test('the stage line mirrors the live boot ledger: a running stage names itself, an ended one clears', () => {
  const doc = makeDoc();
  const root = titleRoot(doc);
  injectTitleDoorsLayouts(doc);
  const stage = root.querySelector('[data-title-plate-stage]');
  const off = wireTitlePlateStageLabel(doc, bootLedger);
  try {
    assert.equal(bootLedger.label(), null, 'the ledger starts idle in this process');
    assert.deepEqual([stage.hidden, stage.textContent], [true, ''], 'idle ledger: the line is hidden and empty');

    const token = bootLedger.begin('bodies');
    assert.equal(bootLedger.label(), 'Loading ships', 'the real ledger names the running stage');
    assert.equal(stage.hidden, false, 'the line shows while the stage runs');
    assert.equal(stage.textContent, 'Loading ships', 'and carries the ledger words, not hand-set copy');

    bootLedger.end('bodies', undefined, true, token);
    assert.equal(bootLedger.label(), null);
    assert.deepEqual([stage.hidden, stage.textContent], [true, ''], 'stage ended: the line clears and hides again');
  } finally {
    off();
  }
  const token = bootLedger.begin('save');
  try {
    assert.equal(stage.hidden, true, 'after unsubscribe the line no longer follows the ledger');
  } finally {
    bootLedger.end('save', undefined, true, token);
  }
});

// ---- the title route really wires it ------------------------------------------------------------
test('mountTitle wires the plate stage label after the menu is pushed, from the title entry', () => {
  const title = read('src/ui/titleEntry.js');
  assert.match(title, /wireTitlePlateStageLabel\(doc\)/, 'the live label wiring runs on the title route');
  assert.ok(
    title.indexOf("pushScreen('mainMenu')") < title.indexOf('wireTitlePlateStageLabel(doc)'),
    'the plate (mounted with the menu) exists before the wiring reads it',
  );
  assert.match(read('src/ui/orrery/titleDoorsLayouts.js'), /mountTitlePlate\(doc\)/, 'the layouts inject stands the plate up');
});


test('lamp masks share the right-centred plate and each fitted door painting', () => {
  const css = TITLE_DOORS_LAYOUT_CSS;
  assert.match(css, /\.of-hangar-light \{[^}]*right:0; top:50%;[^}]*aspect-ratio:1920\/1080/);
  assert.match(css, /of-hangar-light::before \{ left:73\.8%; top:6\.5%/);
  assert.match(css, /of-hangar-light::after \{ left:78\.7%; top:2\.6%/);
  assert.match(css, /\.of-door__air \{[^}]*width:max\(100cqw, 141\.10787cqh\); aspect-ratio:968\/686;[^}]*transform-origin:50% 50%/);
  assert.match(css, /at 33\.5% 74%[^}]*at 66\.5% 74%/);
  assert.match(css, /at 25\.5% 60\.8%/);
  assert.match(css, /at 70\.8% 63\.2%[^}]*at 83\.7% 57\.6%/);
  assert.match(css, /\[data-door="adventure"\] > \.of-door__art::before,[^{}]*\.of-door__air \{[^}]*aspect-ratio:968\/686/);
  assert.match(css, /\[data-door="swarm"\]\[data-awake\][^{]*\{ animation:sf-seat/);
  assert.match(css, /\[data-door="adventure"\]\[data-awake\][^{]*\{ animation:sf-approach/);
  assert.match(css, /k-world--plate \{ animation-iteration-count:1; animation-fill-mode:forwards/);
  for (const block of css.matchAll(/@keyframes sf-[\w-]+\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
    for (const [, name] of block[1].matchAll(/([\w-]+):/g)) assert.ok(['transform', 'opacity'].includes(name));
  }
});

test('static poses disable travel and reduced flash suppresses both lamp strips', () => {
  const css = TITLE_DOORS_LAYOUT_CSS;
  assert.match(css, /:not\(\[data-title-lit="motion"\]\)[^{]*\.of-door__air \{\s*transform:none !important; transition:none !important/);
  assert.match(css, /:not\(\[data-title-lit="motion"\]\) \.of-door__air::after \{ animation:none !important/);
  for (const side of ['before', 'after']) {
    assert.ok(css.split('}').some(rule => rule.includes('html.sf-reduce-flash')
      && rule.includes(':is(.of-hangar-light,.of-door__air)::' + side) && rule.includes('animation:none !important')));
  }
});
