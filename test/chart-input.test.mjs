import test from 'node:test';
import assert from 'node:assert/strict';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';
import { createMapCamera } from '../src/ui/chart/chartInput.js';

function screen() {
  const s = Object.create(galaxyMapScreen);
  Object.assign(s, {
    _camera: createMapCamera(), _visible: false, _reduceMotion: true,
    _canvas: { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), setPointerCapture() {} },
    _clickTargets: [{ id: 'one', kind: 'station', sx: 200, sy: 200 }],
    _ctx: {}, _hub: null, _draw() {}, _wake() {}, refresh() {}, _syncLegacyFromCamera() {},
    _cameraViewport: (w, h) => ({ width: w, height: h }),
    _clearField: (w, h) => ({ x: 0, y: 0, width: w, height: h }),
    _nowMs: () => 1000,
  });
  return s;
}
const key = k => ({ key: k, preventDefault() {}, target: null });
const touch = (id, x, y) => ({ pointerId: id, clientX: x, clientY: y, preventDefault() {} });
const pad = () => ({ axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) });

test('keyboard, mouse and controller drive the live chart camera and select a mark', () => {
  const s = screen();
  let x = s._camera.focusGlobal.x;
  s.onKey(key('ArrowRight'), s._ctx);
  assert.notEqual(s._camera.focusGlobal.x, x);
  let span = s._camera.spanWU;
  s.onKey(key('+'), s._ctx);
  assert.ok(s._camera.spanWU < span);
  s.onKey(key(']'), s._ctx); s.onKey(key('Enter'), s._ctx);
  assert.equal(s._selectedTarget.id, 'one');
  span = s._camera.spanWU;
  s._onWheel({ preventDefault() {}, clientX: 400, clientY: 300, deltaY: -100 });
  assert.ok(s._camera.spanWU < span);
  x = s._camera.focusGlobal.x;
  s._onMouseDown({ button: 0, clientX: 300, clientY: 300 });
  s._onMouseMove({ clientX: 330, clientY: 300 });
  s._onMouseUp();
  assert.notEqual(s._camera.focusGlobal.x, x);
  s._onCanvasClick({ clientX: 200, clientY: 200 });
  assert.equal(s._selectedTarget.id, 'one');
  const gp = pad(); gp.axes[0] = 1; gp.buttons[7].value = 1; gp.buttons[15].pressed = true; gp.buttons[0].pressed = true;
  x = s._camera.focusGlobal.x; span = s._camera.spanWU; s._selectedTarget = null;
  s.onChartPad(gp, 0.1, s._ctx);
  assert.notEqual(s._camera.focusGlobal.x, x); assert.ok(s._camera.spanWU < span);
  assert.equal(s._selectedTarget.id, 'one');
});

test('touch tap, drag and pinch use the live chart camera and 44px marks', () => {
  const s = screen();
  s._chartTouch(touch(1, 220, 200), 'down'); s._chartTouch(touch(1, 220, 200), 'up');
  assert.equal(s._selectedTarget.id, 'one');
  let x = s._camera.focusGlobal.x;
  s._chartTouch(touch(1, 300, 300), 'down'); s._chartTouch(touch(1, 330, 300), 'move'); s._chartTouch(touch(1, 330, 300), 'up');
  assert.notEqual(s._camera.focusGlobal.x, x);
  const span = s._camera.spanWU;
  s._chartTouch(touch(1, 300, 300), 'down'); s._chartTouch(touch(2, 400, 300), 'down');
  s._chartTouch(touch(2, 450, 300), 'move');
  assert.ok(s._camera.spanWU < span);
});


test('Tab and focused control activation remain native; brackets traverse marks', () => {
  const s = screen();
  for (const shiftKey of [false, true]) {
    let prevented = false;
    assert.equal(s.onKey({ key: 'Tab', shiftKey, target: null, preventDefault() { prevented = true; } }, s._ctx), false);
    assert.equal(prevented, false);
  }
  let prevented = false;
  const button = { closest: () => button };
  assert.equal(s.onKey({ key: 'Enter', target: button, preventDefault() { prevented = true; } }, s._ctx), false);
  assert.equal(prevented, false);
  s.onKey(key(']'), s._ctx);
  assert.equal(s._chartFocusedTarget.id, 'one');
  s.onKey(key('['), s._ctx);
  assert.equal(s._chartFocusedTarget.id, 'one');
});

test('pad selects marks, enters controls, defers focused navigation, and fits', () => {
  const s = screen(); let focused = 0, fits = 0;
  s._root = { querySelector: () => ({ focus() { focused++; } }) };
  s._hubTool = action => { if (action === 'fit') fits++; };
  const gp = pad();
  gp.buttons[15].pressed = true;
  assert.equal(s.onChartPad(gp, 0.1, s._ctx, false), true);
  assert.equal(s._chartFocusedTarget.id, 'one');
  gp.buttons[15].pressed = false; gp.buttons[2].pressed = true;
  s.onChartPad(gp, 0.1, s._ctx, false);
  assert.equal(focused, 1);
  gp.buttons[2].pressed = false; gp.buttons[0].pressed = true; gp.buttons[15].pressed = true; gp.buttons[3].pressed = true;
  s._selectedTarget = null;
  assert.equal(s.onChartPad(gp, 0.1, s._ctx, true), false);
  assert.equal(s._selectedTarget, null);
  assert.equal(fits, 1);
});

test('touch from ship and double-click on mark commit the real course; empty double-click fits', () => {
  const s = screen(); const events = []; let fits = 0;
  s._ctx = { state: { world: {}, nav: {} }, bus: { emit(name, payload) { events.push({ name, payload }); } } };
  s._youScreen = { x: 100, y: 100 };
  s._clickTargets = [{ id: 'fix', kind: 'station', sx: 200, sy: 200, x: 300, z: 400, name: 'Fix' }];
  s._hubTool = action => { if (action === 'fit') fits++; };
  const t = (x, y) => ({ ...touch(1, x, y), button: 0, isPrimary: true });
  s._chartTouch(t(100, 100), 'down');
  s._chartTouch(t(200, 200), 'move');
  s._chartTouch(t(200, 200), 'up');
  assert.ok(events.some(e => e.name === 'ui:setCourse'));
  events.length = 0;
  s._onCanvasDblClick({ clientX: 200, clientY: 200 });
  assert.ok(events.some(e => e.name === 'ui:setCourse'));
  s._onCanvasDblClick({ clientX: 500, clientY: 500 });
  assert.equal(fits, 1);
});

test('selected claim retains Enter and Space primary action', () => {
  for (const k of ['Enter', ' ']) {
    const s = screen(); let activated = 0;
    s._selectedTarget = { kind: 'claim' };
    s._activateSelectedCourse = () => { activated++; };
    assert.equal(s.onKey(key(k), s._ctx), true);
    assert.equal(activated, 1);
  }
});
