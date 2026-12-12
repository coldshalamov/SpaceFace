import test from 'node:test';
import assert from 'node:assert/strict';
import { createInertFrameTruth } from '../src/core/frameTruth.js';
import { ensureHitchRecorder } from '../src/core/hitchRecorder.js';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { formatHitchReadout } from '../src/ui/diagnosticsReport.js';
import { installDom } from './helpers/mini-dom.mjs';

test('F3 reads the release flight ledger without pausing, polling GPU timers or displacing Footprint', () => {
  const dom = installDom();
  const oldWindow = globalThis.window;
  const keys = [];
  const screens = [];
  const bus = createBus();
  const state = { mode: 'flight', ui: {}, settings: {}, player: {}, input: {}, entities: new Map(), render: {} };
  document.addEventListener = (type, fn, capture) => { if (type === 'keydown' && !capture) keys.push(fn); };
  document.removeEventListener = () => {};
  globalThis.window = { document, addEventListener() {}, removeEventListener() {} };
  const recorder = ensureHitchRecorder(state, { frameTruth: createInertFrameTruth(), bus, devTooling: false });
  const panel = () => document.getElementById('sf-frame-truth');
  const press = (shiftKey = false, repeat = false) => keys.forEach(fn => fn({
    target: document.body, key: 'F3', code: 'F3', shiftKey, repeat, preventDefault() {}, stopPropagation() {},
  }));
  let input;
  try {
    input = createUiInput({ state, bus }, { isOpen: () => false, pushScreen: id => screens.push(id) });
    assert.equal(panel(), null);
    assert.match(formatHitchReadout(recorder.readHitches()), /No hitches recorded/);
    for (let i = 0; i < 13; i++) {
      recorder.observeFrame({ tick: i, rawFrameDtMs: 30 + i, compileMs: i === 12 ? 34 : 0, simStepP99Ms: 6.2 });
    }
    recorder.observeFrame({ tick: 13, rawFrameDtMs: 16.4 });
    state.render.gpuTimers = { poll() { assert.fail('F3 must not request a full trace'); } };
    press();
    press(false, true);
    assert.deepEqual(screens, []);
    const lines = panel().textContent.split('\n');
    assert.match(lines[1], /Frame 16\.4 ms.*Sim step p99 6\.2 ms/);
    assert.equal(lines.slice(3).length, 10);
    assert.match(lines[3], /42\.0 ms.*t12.*Shader compile/);
    assert.match(lines.at(-1), /33\.0 ms.*t3/);
    delete state.render.gpuTimers;
    recorder.observeFrame({ tick: 14, rawFrameDtMs: 65.2, stallMs: 62 });
    input.tick(.51);
    assert.match(panel().textContent, /65\.2 ms.*t14.*Worker stall/);
    press();
    assert.equal(panel(), null);
    press(true);
    assert.deepEqual(screens, ['footprint']);
    assert.equal(panel(), null);
    press();
    input.dispose();
    input = null;
    assert.equal(panel(), null);
  } finally {
    delete state.render.gpuTimers;
    input?.dispose();
    recorder.destroy?.();
    dom.restore();
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
