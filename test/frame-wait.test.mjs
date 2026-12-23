// Trial 1 of design/bible/engine-target.md section 4: the decision table as written, and the page
// states putting back exactly what they changed. The run itself needs a quiet machine and a boot.
import assert from 'node:assert/strict';
import test from 'node:test';

import { WAIT_ROUND, pageWaitInstall, readFrameWait } from '../scripts/lib/frameCostDiag.mjs';

/** Four rounds; `draw` gives each state's page draw time, the two ordinary blocks 1% apart. */
function blocks(draw) {
  const out = [];
  for (let round = 1; round <= 4; round++) {
    let ordinary = 0;
    for (const state of WAIT_ROUND) {
      const renderMs = state === 'A' ? 10 + 0.1 * (ordinary++) : draw[state](round);
      out.push({ round, state, renderMs });
    }
  }
  return out;
}

test('the table reads each result the way the doc writes it', () => {
  const read = (b, c, d) => readFrameWait(blocks({ B: () => b, C: () => c, D: () => d })).verdict;
  assert.equal(read(6, 6.5, 10.05), 'pixels');
  assert.equal(read(6, 9.8, 10.05), 'number of calls');
  assert.equal(read(9, 9.8, 10.05), 'our own code');
  assert.equal(read(7.5, 9.8, 13), 'threads fight for the chip');
  const between = readFrameWait(blocks({ B: () => 7.5, C: () => 7.5, D: () => 10.05 }));
  assert.equal(between.verdict, 'pixels', 'the default');
  assert.equal(between.unclear, true);
});

test('a change that flips sign between rounds, or sits inside the ordinary gap, does not count', () => {
  const result = readFrameWait(blocks({ B: (round) => (round % 2 ? 6 : 10.4), C: () => 10.02, D: () => 10.05 }));
  assert.equal(result.B.counts, false);
  assert.equal(result.C.counts, false);
  assert.equal(result.unclear, true);
});

test('the page states swallow the draws, pin 360 lines, burn a thread, and put everything back', (t) => {
  let applied = 0, terminated = 0, started = 0;
  const drawn = [];
  class GL { drawArrays() { drawn.push('arrays'); } drawElements() { drawn.push('elements'); } }
  const gl = new GL();
  const multi = { multiDrawArraysWEBGL() { drawn.push('multi'); } };
  gl.getExtension = () => multi;
  const state = { mode: 'flight', run: { phase: 'active' }, render: { dynResScale: 1, worldSubmittedFrames: 0 },
    perfRuntime: { readFrameSample: (out) => out } };
  const owner = { renderer: { getContext: () => gl }, _frameExtent: { scale: 2 / 3, bufferHeight: 1080 },
    _applySize() { applied++; } };
  const kept = { window: globalThis.window, raf: globalThis.requestAnimationFrame, Worker: globalThis.Worker };
  globalThis.window = { SF: { state, registry: { get: () => owner }, simLaneDiag: () => null } };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.Worker = class { constructor() { started++; } terminate() { terminated++; } };
  t.after(() => {
    globalThis.window?.__fcWait?.stop();
    globalThis.window = kept.window; globalThis.requestAnimationFrame = kept.raf; globalThis.Worker = kept.Worker;
  });

  assert.equal(pageWaitInstall().ok, true);
  const wait = globalThis.window.__fcWait;
  const draw = () => { drawn.length = 0; gl.drawArrays(); gl.drawElements(); multi.multiDrawArraysWEBGL(); return drawn.length; };
  wait.set('B');
  assert.equal(draw(), 0);
  wait.set('C');
  assert.equal(draw(), 3);
  assert.equal(Math.round(1080 * (2 / 3) * state.render.dynResScale), 360);
  state.render.dynResScale = 1; // the frame governor cannot move it during the trial
  assert.equal(state.render.dynResScale, 0.5);
  wait.set('D');
  assert.equal(state.render.dynResScale, 1);
  assert.equal(started, 1);
  wait.set('A');
  assert.equal(terminated, 1);
  wait.set('B');
  wait.stop();
  assert.equal(draw(), 3);
  assert.equal(Object.prototype.hasOwnProperty.call(gl, 'drawArrays'), false, 'the context is as it was found');
  assert.deepEqual(Object.getOwnPropertyDescriptor(state.render, 'dynResScale').value, 1);
  assert.equal(globalThis.window.__fcWait, undefined);
  assert.ok(applied >= 6);
});
