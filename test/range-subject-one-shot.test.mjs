// range-subject-one-shot.test.mjs
//
// "Take the ship to the range" from Shipworks hands the previewed hull to the Range through
// state.ui.rangeSubject (shipworks.js writes it from the ui:ship:range payload). That hand-off
// is one shot: the visit it staged reads the preview, and the next Range open (F4 in flight)
// tests the ship the player actually flies, with Return hidden again.
//
// The hand-off is written the way shipworks.js:1345 writes it (the Shipworks screen does not
// mount headless here); the Range itself is the real screen, mounted over the shared mini page.

import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/mini-dom.mjs';
import { rangeScreen } from '../src/ui/screens/range.js';

const PREVIEW_HULL = 'ship_pelican';
const ACTIVE_HULL = 'ship_kestrel';

function canvasContext() {
  return new Proxy({}, {
    get: (_target, key) => {
      if (key === 'measureText') return () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop() {} });
      if (key === 'canvas') return { width: 800, height: 600 };
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set: () => true,
  });
}

function installRangeDom() {
  const dom = installDom();
  const doc = dom.document;
  // The Range and its kit helpers reach for a handful of standard Element methods the mini
  // page has not needed yet. They append/replace children and read class-named nodes.
  const original = doc.createElement.bind(doc);
  const augment = (node) => {
    if (!node || node.__augmented) return node;
    node.__augmented = true;
    node.replaceChildren = (...kids) => {
      for (const kid of [...node.childNodes]) node.removeChild(kid);
      for (const kid of kids) node.appendChild(kid);
    };
    node.prepend = (...kids) => { for (const kid of kids.reverse()) node.insertBefore(kid, node.childNodes[0] || null); };
    node.getElementsByClassName = (name) => node.querySelectorAll('.' + name);
    return node;
  };
  doc.createElement = (tag) => {
    const node = augment(original(tag));
    if (String(tag).toLowerCase() === 'canvas') node.getContext = () => canvasContext();
    return node;
  };
  const saved = { window: globalThis.window };
  globalThis.window = {
    addEventListener() {}, removeEventListener() {},
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  return {
    doc,
    restore() {
      dom.restore();
      if (saved.window === undefined) delete globalThis.window;
      else globalThis.window = saved.window;
    },
  };
}

function makeState() {
  return {
    meta: { seed: 4242 },
    simTime: 12,
    mode: 'flight',
    player: {
      // The player flies the Hitch; Shipworks was previewing the Pelican.
      ownedShips: [
        { defId: ACTIVE_HULL, fittings: [] },
        { defId: PREVIEW_HULL, fittings: [] },
      ],
      activeShipIndex: 0,
      hints: {},
    },
    ui: {},
    settings: { video: {}, gameplay: {}, controls: {} },
    input: { actions: {} },
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(),
    entityList: [],
    missions: { active: [] },
    nav: {},
  };
}

test('the Shipworks hand-off stages one Range visit, then the range tests the flown ship', () => {
  const dom = installRangeDom();
  const state = makeState();
  const bus = { emit() {}, on() { return () => {}; }, off() {} };
  const ctx = { state, bus, screenManager: { pushScreen() {} }, registry: { get: () => null } };
  const root = dom.doc.createElement('div');
  dom.doc.body.appendChild(root);
  try {
    rangeScreen.mount(root, ctx);

    // Exactly what shipworks.js:1345 writes when the stage emits ui:ship:range.
    state.ui.rangeSubject = { shipId: PREVIEW_HULL, fittings: [] };

    rangeScreen.onShow(ctx);
    const returnButton = rangeScreen._els.actionButtons.find((b) => b.getAttribute('data-range-action') === 'return');
    assert.ok(returnButton, 'the Range carries its Return verb');
    assert.equal(rangeScreen._subject.shipId, PREVIEW_HULL, 'the first visit tests the previewed hull');
    assert.equal(rangeScreen._subject.fromShip, true);
    assert.equal(returnButton.hidden, false, 'Return to the ship shows for a Shipworks visit');
    assert.equal(state.ui.rangeSubject, null, 'the hand-off is consumed by the visit that read it');

    rangeScreen.onHide();
    // No new hand-off is written: the next open is the ordinary F4 Range.
    rangeScreen.onShow(ctx);
    assert.equal(rangeScreen._subject.shipId, ACTIVE_HULL, 'the later open tests the ship the player flies');
    assert.equal(rangeScreen._subject.fromShip, false);
    assert.equal(returnButton.hidden, true, 'Return to the ship is hidden on an ordinary open');
  } finally {
    try { rangeScreen.onHide(); } catch (_) { /* nothing mounted */ }
    dom.restore();
  }
});
