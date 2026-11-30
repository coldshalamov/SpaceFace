import assert from 'node:assert/strict';
import test from 'node:test';

import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';

function phase() {
  const calls = [];
  return {
    calls,
    render: {
      prepareFrame() {
        calls.push('prepare');
        return true;
      },
      drawPreparedFrame() {
        calls.push('draw');
      },
    },
    vfx: {
      update() {
        calls.push('vfx');
      },
    },
    feel: {
      frame() {
        calls.push('feel');
      },
    },
    ui: {
      frame() {
        calls.push('ui');
      },
    },
    state: { ui: { docked: false } },
  };
}

test('a VFX throw still paints feel and HUD and accepts the presentation frame', (t) => {
  t.mock.method(console, 'error', () => {});
  const ctx = phase();
  ctx.vfx.update = () => {
    ctx.calls.push('vfx');
    throw new Error('snap particle owner invalid');
  };

  const accepted = runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
  });

  assert.equal(accepted, true);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
});

test('a prepare-frame throw still paints HUD, skips draw, then rethrows the world error', () => {
  const ctx = phase();
  const worldError = new Error('prepare failed');
  ctx.render.prepareFrame = () => {
    ctx.calls.push('prepare');
    throw worldError;
  };

  assert.throws(() => runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
  }), worldError);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'feel', 'ui']);
});

test('a feel throw still paints HUD, then rethrows', () => {
  const ctx = phase();
  const feelError = new Error('feel failed');
  ctx.feel.frame = () => {
    ctx.calls.push('feel');
    throw feelError;
  };

  assert.throws(() => runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
  }), feelError);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
});

test('docked presentation skips the world pass and still paints HUD', () => {
  const ctx = phase();
  ctx.state.ui.docked = true;

  const accepted = runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
  });

  assert.equal(accepted, false);
  assert.deepEqual(ctx.calls, ['feel', 'ui']);
});

test('the title film gives the compositor the frame until dismissal', () => {
  const ctx = phase();
  ctx.state.mode = 'menu';
  let cinematic = true;
  ctx.ui.isTitleCinematicActive = () => cinematic;
  const frame = { worldSubmitted: null };
  ctx.render.drawPreparedFrame = () => { ctx.calls.push('draw'); return true; };
  const paint = () => runRenderUpdatePhase({ ...ctx, frameDt: 1 / 60, presentationFrame: frame });

  assert.equal(paint(), false);
  assert.equal(frame.worldSubmitted, false);
  assert.deepEqual(ctx.calls, ['feel', 'ui']);

  cinematic = false;
  ctx.calls.length = 0;
  assert.equal(paint(), true);
  assert.equal(frame.worldSubmitted, true);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
});

test('map, station, and pause menus freeze 3D submit without tearing the scene down', () => {
  for (const screen of ['galaxyMap', 'localmap', 'station', 'pause']) {
    const ctx = phase();
    ctx.state.ui.screenStack = [screen];
    const accepted = runRenderUpdatePhase({
      ...ctx,
      alpha: 1,
      frameDt: 1 / 60,
    });
    assert.equal(accepted, false, screen);
    assert.deepEqual(ctx.calls, ['feel', 'ui'], screen);
  }
});

test('empty screen stack keeps submitting the resident flight scene', () => {
  const ctx = phase();
  ctx.state.ui.screenStack = [];
  const accepted = runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
  });
  assert.equal(accepted, true);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
});

test('a refused world draw still consumes the journal without reporting a submitted picture', () => {
  const ctx = phase();
  const frame = { worldSubmitted: null };
  ctx.render.drawPreparedFrame = () => false;
  assert.equal(runRenderUpdatePhase({ ...ctx, presentationFrame: frame }), true);
  assert.equal(frame.worldSubmitted, false);
  ctx.render.drawPreparedFrame = () => true;
  assert.equal(runRenderUpdatePhase({ ...ctx, presentationFrame: frame }), true);
  assert.equal(frame.worldSubmitted, true);
});

test('context loss keeps overlay clocks running until the restored renderer can draw', () => {
  const ctx = phase();
  ctx.state.mode = 'flight';
  ctx.state.render = { contextLost: false };
  ctx.render._contextLost = true;
  ctx.render.drawPreparedFrame = () => { ctx.calls.push('draw'); return true; };
  const frame = { presentElapsedS: 0.03 };
  ctx.feel.frame = (dt) => { assert.equal(dt, frame.presentElapsedS); ctx.calls.push('feel'); };
  ctx.ui.frame = (dt) => { assert.equal(dt, frame.presentElapsedS); ctx.calls.push('ui'); };
  const paint = () => runRenderUpdatePhase({ ...ctx, presentationFrame: frame, frameDt: 1 / 60 });
  assert.equal(paint(), false);
  assert.equal(frame.worldSubmitted, false);
  assert.deepEqual(ctx.calls.splice(0), ['feel', 'ui']);
  ctx.state.render.contextLost = true;
  assert.equal(paint(), false);
  assert.deepEqual(ctx.calls.splice(0), ['feel', 'ui']);
  ctx.state.render.contextLost = false;
  ctx.render._contextLost = false;
  assert.equal(paint(), true);
  assert.equal(frame.worldSubmitted, true);
  assert.deepEqual(ctx.calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
});

test('context loss during prepare skips subsequent GPU-facing updates', () => {
  const ctx = phase();
  ctx.render.prepareFrame = () => {
    ctx.calls.push('prepare');
    ctx.render._contextLost = true;
    return true;
  };
  const frame = {};
  assert.equal(runRenderUpdatePhase({ ...ctx, frameDt: 1 / 60, presentationFrame: frame }), true);
  assert.equal(frame.worldSubmitted, false);
  assert.deepEqual(ctx.calls, ['prepare', 'feel', 'ui']);
});

test('vfx and feel advance by the presented world-frame delta, not the wall present delta', () => {
  const ctx = phase();
  const seen = { vfx: [], feel: [], ui: [] };
  ctx.vfx.update = (dt) => { seen.vfx.push(dt); ctx.calls.push('vfx'); };
  ctx.feel.frame = (dt) => { seen.feel.push(dt); ctx.calls.push('feel'); };
  ctx.ui.frame = (dt) => { seen.ui.push(dt); ctx.calls.push('ui'); };
  beginWorldFrame({ wallDt: 1 / 60, presentedS: 5, leadS: 5, jumped: true });
  ctx.render.prepareFrame = () => {
    beginWorldFrame({ wallDt: 0.1, presentedS: 5.02, leadS: 5.02 });
    ctx.calls.push('prepare');
    return true;
  };

  runRenderUpdatePhase({ ...ctx, alpha: 1, frameDt: 0.1, presentationFrame: { presentElapsedS: 0.1 } });

  assert.equal(seen.vfx.length, 1); assert.ok(Math.abs(seen.vfx[0] - 0.02) < 1e-9, 'vfx integrates the presented world step');
  assert.equal(seen.feel.length, 1); assert.ok(Math.abs(seen.feel[0] - 0.02) < 1e-9, 'feel integrates the presented world step');
  assert.deepEqual(seen.ui, [0.1], 'ui remains wall-clocked');

  ctx.render.prepareFrame = () => {
    beginWorldFrame({ wallDt: 0.1, presentedS: 5.02, leadS: 5.02 });
    ctx.calls.push('prepare');
    return true;
  };
  runRenderUpdatePhase({ ...ctx, alpha: 1, frameDt: 0.1, presentationFrame: { presentElapsedS: 0.1 } });
  assert.equal(seen.vfx[1], 0, 'a held presented clock gives vfx zero dt');
  assert.equal(seen.feel[1], 0, 'a held presented clock gives feel zero dt');
  assert.deepEqual(seen.ui, [0.1, 0.1], 'ui still advances on the wall clock');
});
