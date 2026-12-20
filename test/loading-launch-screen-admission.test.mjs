import test from 'node:test';
import assert from 'node:assert/strict';
import { beginWorldFrame } from '../src/render/worldFrame.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { shouldFreezeFlightSubmit, shouldSkipFullTickSystems, canvasIsProtectedDuringFreeze } from '../src/core/presentationFreeze.js';
import { getLoadSession } from '../src/core/loadSession.js';

test('loading cooks real opening actors while its public launcher stays modal', () => {
  const state = { mode: 'loading', ui: { screenStack: ['physicsVenues'] }, render: {} };
  const calls = [];
  const accepted = runRenderUpdatePhase({ state, presentationFrame: { worldFrame: beginWorldFrame({ wallDt: 1 / 60, free: true }) },
    render: { prepareFrame() { calls.push('admit-opening-actors'); return true; },
      drawPreparedFrame() { calls.push('cook-opening-pipelines'); } },
    ui: { frame() { calls.push('paint-loading-ui'); } } });
  assert.equal(accepted, true, 'opening presentation journal must be consumed');
  assert.deepEqual(calls, ['admit-opening-actors', 'cook-opening-pipelines', 'paint-loading-ui']);
  assert.equal(shouldSkipFullTickSystems(state), true, 'the launcher still freezes physics, combat and clock');
  assert.equal(canvasIsProtectedDuringFreeze(state), true, 'UI stages cannot overwrite loading admission');
});

test('ordinary modal flight and sector-shell cooking retain their existing freeze', () => {
  const state = { mode: 'flight', ui: { screenStack: ['physicsVenues'] }, render: {} };
  assert.equal(shouldFreezeFlightSubmit(state), true);
  assert.equal(shouldSkipFullTickSystems(state), true);
  state.mode = 'loading'; getLoadSession(state.render).holds.sectorShellAdmission = true;
  assert.equal(shouldFreezeFlightSubmit(state), true, 'sector-shell cook owns its working set');
  assert.equal(shouldSkipFullTickSystems(state), true);
});


test('a superseded ready draw cannot uncover its replacement or release its controls', async () => {
  const { createLoadingPresenter } = await import('../src/ui/loadingPresenter.js');
  const { pumpUiFrame } = await import('../src/ui/uiFrameClock.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const bus = createBus();
  const classes = new Set();
  const overlay = { style: {}, dataset: {}, setAttribute() {},
    classList: { contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c) } };
  const document = { defaultView: { requestAnimationFrame() { assert.fail('private frame'); } },
    getElementById: () => overlay, querySelector: () => null };
  const state = { mode: 'loading', render: { admissionRunGeneration: 1,
    renderer: { info: { render: { frame: 1 } } }, worldSubmittedFrames: 1 } };
  const load = getLoadSession(state.render);
  const key = { generation: 1, arrival: null, contextEpoch: null };
  const old = load.beginRequirement({ ...key, units: [{ id: 'pilot' }] });
  old.completeUnit('pilot', key);
  old.markAttached(key);
  old.noteGpuReceipt(key);
  old.noteSubmittedFrame(key);
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    presenter.show({ id: 'entering-flight' });
    load.paint.tracked = true;
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight' });
    state.render.renderer.info.render.frame++;
    load.serviceFrame(state, { submitOpeningPicture: () => true });
    load.paint.firstPlayableFrameAt = 1;
    for (let i = 0; i < 6; i++) pumpUiFrame(i * 16);
    const stale = load.veil.reveal;
    assert.equal(typeof stale, 'function');
    const replacement = load.beginRequirement({ ...key, units: [{ id: 'pilot' }] });
    stale();
    assert.equal(overlay.style.display, 'flex');
    assert.equal(load.veil.holdsSim, true);
    assert.equal(replacement.verdict().kind, 'pending');
    assert.equal(old.noteSubmittedFrame(key), false);
  } finally { presenter.destroy(); }
});
