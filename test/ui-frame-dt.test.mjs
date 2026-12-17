// FND-TIME-20: every active UI screen/component advances from the one host UI delta
// (uiFrameClock.js). The first frame of a subscription and the first frame after a hidden or
// suspended gap discard that delta, so re-entry never catches up hidden time and only one
// subscription exists per active owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pumpUiFrame, resetUiFrameClockForTests, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';
import { createSpring } from '../src/ui/orrery/motion.js';
import { createDriftField } from '../src/ui/orrery/settingsLayouts.js';
import { createStageHull } from '../src/ui/screens/stageHull.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { installDom } from './helpers/mini-dom.mjs';
import { rangeScreen } from '../src/ui/screens/range.js';

test('orrery springs read the host UI delta, reset on re-entry and discard hidden time', () => {
  const savedRaf = globalThis.requestAnimationFrame;
  const savedDoc = globalThis.document;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.document = { documentElement: { classList: { contains: () => false } } };
  try {
    resetUiFrameClockForTests();
    const updates = [];
    const spring = createSpring({ value: 0, onUpdate: (v) => updates.push(v) });
    spring.set(100);
    assert.equal(uiFrameClockBusy(), true, 'a moving spring subscribes to the shared UI clock');
    spring.set(100); // same target while moving is not a second subscribe
    pumpUiFrame(100); // first frame of the subscription: delta reset
    assert.equal(spring.value, 0, 'the pre-subscribe delta is not consumed');
    assert.equal(updates.length, 1, 'one update callback for one host frame');

    pumpUiFrame(116);
    const afterOne = spring.value;
    assert.ok(afterOne > 0 && afterOne < 100, 'the spring advances by the host UI delta');
    assert.equal(updates.length, 2, 'still one update per host frame');

    pumpUiFrame(5116); // hidden/suspended gap: host uiDt is clamped to 0.1 s, we discard it
    assert.equal(spring.value, afterOne, 'no catch-up jump after a hidden gap');
    assert.equal(updates.length, 3);

    pumpUiFrame(5132);
    assert.ok(spring.value > afterOne, 'normal UI motion continues after restore');
    assert.ok(spring.value - afterOne < 15, 'restored motion is one normal step, not hidden time');

    const beforeStop = updates.length;
    const atStop = spring.value;
    spring.stop();
    assert.equal(uiFrameClockBusy(), false, 'stopping a spring releases its subscription');
    pumpUiFrame(5200);
    assert.equal(updates.length, beforeStop, 'no update callback survives stop');

    // Re-entry resets the delta again and never creates a second subscription.
    spring.set(0);
    assert.equal(uiFrameClockBusy(), true);
    pumpUiFrame(6000);
    assert.ok(Math.abs(spring.value - atStop) < 1e-9, 're-entry discards the elapsed pre-entry time');
    pumpUiFrame(6016);
    assert.ok(Math.abs(spring.value - atStop) > 1e-6, 're-entry resumes normal UI motion');
    assert.equal(updates.length, beforeStop + 2);
    spring.stop();
    assert.equal(uiFrameClockBusy(), false);

    // Disabled motion / instant retry commit the value immediately, before any trailing frame.
    const reduced = [];
    globalThis.document.documentElement.classList.contains = (name) => name === 'sf-reduce-motion';
    const snap = createSpring({ value: 0, onUpdate: (v) => reduced.push(v) });
    snap.set(42);
    assert.equal(snap.value, 42, 'reduced motion displays the committed value at once');
    assert.deepEqual(reduced, [42]);
    assert.equal(uiFrameClockBusy(), false, 'disabled motion leaves no trailing subscription');
  } finally {
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = savedRaf;
    if (savedDoc === undefined) delete globalThis.document; else globalThis.document = savedDoc;
  }
});

test('menu drift field advances on the host UI delta and stops when hidden', () => {
  const savedDoc = globalThis.document;
  const savedRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  const draws = { clear: 0 };
  const ctx = new Proxy({
    setTransform() {}, clearRect() { draws.clear += 1; }, beginPath() {}, arc() {}, fill() {},
  }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const canvas = { style: {}, width: 0, height: 0, className: '', setAttribute() {}, getContext: () => ctx };
  const host = {
    offsetWidth: 320, offsetHeight: 180,
    ownerDocument: { createElement: () => canvas, documentElement: { classList: { contains: () => false } } },
  };
  globalThis.document = { documentElement: { classList: { contains: () => false } } };
  try {
    resetUiFrameClockForTests();
    const drift = createDriftField(host);
    assert.ok(drift, 'drift field mounts on a canvas host');
    drift.start();
    const initialDraws = draws.clear;
    assert.equal(uiFrameClockBusy(), true, 'the visible menu drift field subscribes');
    pumpUiFrame(100); // subscription start: no delta, no catch-up
    assert.equal(draws.clear, initialDraws, 'no motion on the reset first frame');
    pumpUiFrame(116);
    pumpUiFrame(132);
    pumpUiFrame(148);
    pumpUiFrame(164);
    assert.equal(draws.clear, initialDraws + 1, 'the field draws one 20 Hz step from host deltas');

    const beforeGap = draws.clear;
    pumpUiFrame(5200); // hidden gap: first frame after a suspended gap is discarded
    assert.equal(draws.clear, beforeGap, 'no catch-up draw burst after a hidden gap');
    pumpUiFrame(5216);
    pumpUiFrame(5232);
    pumpUiFrame(5248);
    pumpUiFrame(5264);
    assert.equal(draws.clear, beforeGap + 1, 'normal drift cadence resumes with one step');

    drift.stop();
    assert.equal(uiFrameClockBusy(), false, 'hiding the menu screen stops the field subscription');
    const stoppedAt = draws.clear;
    pumpUiFrame(9000);
    assert.equal(draws.clear, stoppedAt, 'no hidden subscriber keeps drawing');

    drift.start(); // toggle back mid-transition: exactly one subscription again
    const restartedDraws = draws.clear;
    pumpUiFrame(12000);
    pumpUiFrame(12016);
    pumpUiFrame(12032);
    pumpUiFrame(12048);
    pumpUiFrame(12064);
    assert.equal(draws.clear, restartedDraws + 1, 'one subscription survives the return, no duplicate draw');
    drift.stop();
    assert.equal(uiFrameClockBusy(), false);

    globalThis.document.documentElement.classList.contains = (name) => name === 'sf-reduce-motion';
    drift.start();
    assert.equal(uiFrameClockBusy(), false, 'reduced motion keeps the field still and unsubscribed');
    drift.dispose();
  } finally {
    if (savedDoc === undefined) delete globalThis.document; else globalThis.document = savedDoc;
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = savedRaf;
  }
});

test('stage hull drift reads the host UI delta, resets on activate and drops hidden time', () => {
  const savedDoc = globalThis.document;
  const savedRaf = globalThis.requestAnimationFrame;
  function fakeElement(tag) {
    return {
      tagName: String(tag).toUpperCase(), className: '', attributes: {}, dataset: {}, children: [],
      parentNode: null, isConnected: true, clientWidth: 640, clientHeight: 360, hidden: false,
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      getAttribute(name) { return this.attributes[name] ?? null; },
      removeAttribute(name) { delete this.attributes[name]; },
      prepend(child) { child.parentNode = this; this.children.unshift(child); },
      remove() { if (!this.parentNode) return; const s = this.parentNode.children; s.splice(s.indexOf(this), 1); this.parentNode = null; },
      addEventListener() {}, removeEventListener() {},
    };
  }
  globalThis.document = {
    createElement: fakeElement,
    documentElement: { classList: { contains: () => false } },
  };
  globalThis.requestAnimationFrame = () => 1;
  try {
    resetUiFrameClockForTests();
    const rotations = [];
    const mount = {
      show() {}, setZoom() {}, frame() {}, setActive() {}, dispose() {},
      getAssetState: () => 'authored',
      rotateBy(rad) { rotations.push(rad); },
    };
    const hull = createStageHull(fakeElement('div'), {
      rootEl: fakeElement('section'), mountFactory: () => mount,
    });
    hull.show('ship_kestrel');
    const ctx = { state: { settings: { video: { motionReduce: false } } } };
    hull.activate(ctx);
    assert.equal(uiFrameClockBusy(), true, 'an active stage hull subscribes once');
    pumpUiFrame(100); // first frame resets the delta; the initial 0-rad draw still runs
    assert.equal(rotations.length, 1);
    assert.equal(rotations[0], 0, 'the first frame does not consume pre-entry time');
    pumpUiFrame(116);
    pumpUiFrame(133);
    pumpUiFrame(150);
    assert.equal(rotations.length, 2, 'the drift draws at its 30 Hz UI cadence');
    const drawnRad = rotations.at(-1);
    assert.ok(drawnRad > 0.002 && drawnRad < 0.004, 'rotation integrates the host UI delta at the authored rate');

    pumpUiFrame(5150); // hidden gap discards the clamped delta and catches up nothing
    assert.equal(rotations.length, 2, 'no rotation jump after a hidden gap');
    pumpUiFrame(5166);
    pumpUiFrame(5182);
    pumpUiFrame(5198);
    assert.equal(rotations.length, 3, 'drawing resumes once at the normal cadence');
    assert.ok(rotations.at(-1) < 0.004, 'restored rotation is one normal step, not hidden time');

    hull.deactivate();
    assert.equal(uiFrameClockBusy(), false, 'leaving the screen stops the hull drift');
    const hiddenRotations = rotations.length;
    pumpUiFrame(9000);
    assert.equal(rotations.length, hiddenRotations, 'no hidden hull callback survives');

    hull.activate(ctx);
    assert.equal(uiFrameClockBusy(), true, 're-entry subscribes once');
    pumpUiFrame(12000);
    pumpUiFrame(12016);
    pumpUiFrame(12033);
    pumpUiFrame(12050);
    assert.equal(rotations.length, hiddenRotations + 2, 're-entry starts a fresh single drift');
    assert.equal(rotations[hiddenRotations], 0, 're-entry resets the delta before animating');
    hull.dispose();
    assert.equal(uiFrameClockBusy(), false);
  } finally {
    if (savedDoc === undefined) delete globalThis.document; else globalThis.document = savedDoc;
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = savedRaf;
  }
});

test('chart animation reads the host UI delta, sleeps hidden and resumes without catch-up', () => {
  resetUiFrameClockForTests();
  const savedRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  const saved = {
    visible: chartScreen._visible, reduce: chartScreen._reduceMotion, zoom: chartScreen._zoom,
    target: chartScreen._targetZoom, rings: chartScreen._scanRings, line: chartScreen._line,
    hold: chartScreen._hold, lock: chartScreen._lock, iris: chartScreen._iris, drawPending: chartScreen._drawPending,
    inspectorPending: chartScreen._inspectorPending, labelFading: chartScreen._labelFading, wheel: chartScreen._wheelZoom,
    ctx: chartScreen._ctx, animT: chartScreen._animT, animFrame: chartScreen._animFrame,
    draw: chartScreen._draw, updateInspector: chartScreen._updateInspector, refreshDom: chartScreen._refreshDomPanels,
  };
  let draws = 0;
  try {
    chartScreen._visible = true;
    chartScreen._reduceMotion = true;
    chartScreen._zoom = 1;
    chartScreen._targetZoom = 1;
    chartScreen._scanRings = [];
    chartScreen._line = {};
    chartScreen._hold = null;
    chartScreen._lock = null;
    chartScreen._iris = null;
    chartScreen._drawPending = false;
    chartScreen._inspectorPending = false;
    chartScreen._labelFading = false;
    chartScreen._wheelZoom = null;
    chartScreen._ctx = null;
    chartScreen._animT = 0;
    chartScreen._animFrame = null;
    chartScreen._draw = () => { draws += 1; };
    chartScreen._updateInspector = () => {};
    chartScreen._refreshDomPanels = () => {};

    chartScreen._wake();
    assert.equal(uiFrameClockBusy(), true, 'the active chart holds one UI frame subscription');
    chartScreen._wake();
    pumpUiFrame(100); // first frame of the subscription resets the delta
    assert.equal(chartScreen._animT, 0, 'opening does not consume pre-subscription time');
    assert.equal(draws, 1, 'one update callback per host frame');
    pumpUiFrame(116);
    assert.ok(Math.abs(chartScreen._animT - 0.016) < 1e-9, 'animation integrates the host UI delta');
    assert.equal(draws, 2, 'still one update callback per host frame');
    chartScreen._wake(); // waking an already scheduled loop never adds a second callback
    pumpUiFrame(132);
    assert.ok(Math.abs(chartScreen._animT - 0.032) < 1e-9);
    assert.equal(draws, 3, 'no second update callback was scheduled');

    pumpUiFrame(5132); // hidden gap: host uiDt would be 0.1 s; discard it
    assert.ok(Math.abs(chartScreen._animT - 0.032) < 1e-9, 'hidden time is not caught up on restore');
    assert.equal(draws, 4);
    pumpUiFrame(5148);
    assert.ok(Math.abs(chartScreen._animT - 0.048) < 1e-9, 'normal motion resumes after the gap');

    // Toggle away mid-transition and return: the hidden chart sleeps; return resets its delta.
    chartScreen._visible = false;
    pumpUiFrame(5164);
    assert.equal(uiFrameClockBusy(), false, 'the hidden chart leaves no subscription running');
    const hiddenAt = chartScreen._animT;
    const hiddenDraws = draws;
    pumpUiFrame(7000);
    assert.equal(draws, hiddenDraws, 'no chart update callback runs while hidden');
    chartScreen._visible = true;
    chartScreen._wake();
    assert.equal(uiFrameClockBusy(), true, 'returning reinstates one subscription');
    pumpUiFrame(7016);
    assert.equal(chartScreen._animT, hiddenAt, 're-entry discards the elapsed hidden time');
    assert.equal(draws, hiddenDraws + 1);
    pumpUiFrame(7032);
    assert.ok(Math.abs(chartScreen._animT - (hiddenAt + 0.016)) < 1e-9);
    assert.equal(draws, hiddenDraws + 2);
    chartScreen._visible = false;
    pumpUiFrame(7048);
    assert.equal(uiFrameClockBusy(), false);
  } finally {
    Object.assign(chartScreen, {
      _visible: saved.visible, _reduceMotion: saved.reduce, _zoom: saved.zoom, _targetZoom: saved.target,
      _scanRings: saved.rings, _line: saved.line, _hold: saved.hold, _lock: saved.lock, _iris: saved.iris,
      _drawPending: saved.drawPending, _inspectorPending: saved.inspectorPending, _labelFading: saved.labelFading,
      _wheelZoom: saved.wheel, _ctx: saved.ctx, _animT: saved.animT, _animFrame: saved.animFrame,
      _draw: saved.draw, _updateInspector: saved.updateInspector, _refreshDomPanels: saved.refreshDom,
    });
    chartScreen._visible = false;
    if (chartScreen._animFrame != null) { pumpUiFrame(9000); }
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = savedRaf;
  }
});

test('range screen uses the host UI delta for its run, sleeps hidden and resets on return', () => {
  const dom = installDom();
  const savedWindow = globalThis.window;
  const doc = dom.document;
  const originalCreate = doc.createElement.bind(doc);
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
  const canvasContext = () => new Proxy({}, {
    get: (_target, key) => {
      if (key === 'measureText') return () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop() {} });
      if (key === 'canvas') return { width: 800, height: 600 };
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set: () => true,
  });
  doc.createElement = (tag) => {
    const node = augment(originalCreate(tag));
    if (String(tag).toLowerCase() === 'canvas') node.getContext = () => canvasContext();
    return node;
  };
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  const state = {
    meta: { seed: 4242 }, simTime: 12, mode: 'flight',
    player: {
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
      activeShipIndex: 0, hints: {},
    },
    ui: {}, settings: { video: {}, gameplay: {}, controls: {} },
    input: { actions: {} }, world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(), entityList: [], missions: { active: [] }, nav: {},
  };
  const bus = { emit() {}, on() { return () => {}; }, off() {} };
  const ctx = { state, bus, screenManager: { pushScreen() {}, popScreen() {} }, registry: { get: () => null } };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  try {
    resetUiFrameClockForTests();
    rangeScreen.mount(root, ctx);
    rangeScreen.onShow(ctx);
    assert.equal(uiFrameClockBusy(), true, 'the active range subscribes once');
    pumpUiFrame(100); // first frame discards the pre-subscription delta
    assert.equal(rangeScreen._sim.timeS, 0, 'first frame does not advance the rung');
    pumpUiFrame(116);
    pumpUiFrame(133);
    assert.ok(rangeScreen._sim.timeS > 0 && rangeScreen._sim.timeS <= 1 / 60 + 1e-9,
      'the rung advances from the host UI delta');
    const beforeGap = rangeScreen._sim.timeS;
    pumpUiFrame(5133); // hidden gap: clamped host delta is discarded
    assert.equal(rangeScreen._sim.timeS, beforeGap, 'hidden time is not caught up in the run');
    pumpUiFrame(5149);
    assert.ok(rangeScreen._sim.timeS - beforeGap <= 1 / 60 + 1e-9, 'restored run advances one normal step');

    // Toggle away mid-run and return.
    rangeScreen.onHide();
    assert.equal(uiFrameClockBusy(), false, 'the hidden range cancels its frame subscription');
    const hiddenTime = rangeScreen._sim.timeS;
    const hiddenLesson = rangeScreen._sim;
    pumpUiFrame(9000);
    assert.equal(rangeScreen._sim.timeS, hiddenTime, 'no range callback runs while hidden');
    rangeScreen.onShow(ctx);
    assert.equal(uiFrameClockBusy(), true, 'returning subscribes once');
    pumpUiFrame(9016);
    assert.notStrictEqual(rangeScreen._sim, hiddenLesson, 'onShow rebuilds the rung');
    assert.equal(rangeScreen._sim.timeS, 0, 're-entry resets the rung delta before animating');
    pumpUiFrame(9033);
    pumpUiFrame(9050);
    assert.ok(rangeScreen._sim.timeS > 0, 'normal UI motion resumes after re-entry');
    rangeScreen.onHide();
    assert.equal(uiFrameClockBusy(), false);
  } finally {
    try { rangeScreen.onHide(); } catch (_) { /* already hidden */ }
    if (savedWindow === undefined) delete globalThis.window; else globalThis.window = savedWindow;
    dom.restore();
  }
});
