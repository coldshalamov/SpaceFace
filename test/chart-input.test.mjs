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
  s.onKey(key('Tab'), s._ctx); s.onKey(key('Enter'), s._ctx);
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
