import assert from 'node:assert/strict';
import test from 'node:test';

import { updateSessionSectorCookForGameNew } from '../src/render/renderer.js';
import { createBus } from '../src/core/eventBus.js';
import { ensureLoadSession, getLoadSession, replaceLoadSession } from '../src/core/loadSession.js';
import { AGAIN_PREROLL, createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function owner() {
  const o = {
    _sessionLiveSectorCookedId: 'sector_swarm_foundry',
    // I3: the presenter's key check is strict both-sides — the live route
    // always names its sector and context epoch beside a requirement.
    state: {
      world: { currentSectorId: 'sector_swarm_foundry' }, contextRestoreSeq: 0,
      render: { sessionLiveSectorCookedId: 'sector_swarm_foundry' },
    },
  };
  // The keep-GPU decision lives on the LoadSession, not on a renderer field.
  ensureLoadSession(o, o.state).keepGpu = true;
  return o;
}

test('a Swarm Again launch keeps the same-sector GPU recook receipt', () => {
  const o = owner();
  const kept = updateSessionSectorCookForGameNew(o, { crucibleLaunch: true });
  assert.equal(kept, true);
  assert.equal(o._sessionLiveSectorCookedId, 'sector_swarm_foundry');
  assert.equal(getLoadSession(o).keepGpu, true);
  assert.equal(o.state.render.sessionLiveSectorCookedId, 'sector_swarm_foundry');
});

test('ordinary new games still invalidate the prior entity graph cook receipt', () => {
  for (const opts of [{}, { seed: 47 }, { crucibleLaunch: false }]) {
    const o = owner();
    const kept = updateSessionSectorCookForGameNew(o, opts);
    assert.equal(kept, false);
    assert.equal(o._sessionLiveSectorCookedId, null);
    assert.equal(getLoadSession(o).keepGpu, false);
    assert.equal(o.state.render.sessionLiveSectorCookedId, null);
  }
});

test('a pending Again stays covered, and a ready one reveals on the short pre-roll without a recook', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const document = fakeDom();
  const createElement = document.createElement;
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.removeChild = (child) => {
      node.children = node.children.filter((item) => item !== child);
      child.parentNode = null;
      return child;
    };
    return node;
  };
  document.defaultView = { requestAnimationFrame() { throw new Error('loading must use the host clock'); } };
  document.querySelector = () => null;
  const overlay = document.createElement('div');
  overlay.id = 'boot-overlay';
  overlay.style.display = 'none';
  overlay.classList.add('hidden');
  document.head.appendChild(overlay);
  let clock = 0;
  const pump = (frames) => { for (let i = 0; i < frames; i++) { clock += 16; pumpUiFrame(clock); } };

  const o = owner();
  const { state } = o;
  const plan = { complete: true };
  getLoadSession(o).picture.plan = plan;
  Object.assign(state.render, { renderer: { info: { render: { frame: 10 } } }, admissionRunGeneration: 1, worldSubmittedFrames: 1 });
  state.mode = 'flight';
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    // Run Over, then Again: the press covers the arena, and the loading edge opens the next session.
    const opts = { crucibleLaunch: true };
    bus.emit('run:ended', {});
    bus.emit('game:new', opts);
    const keepGpu = updateSessionSectorCookForGameNew(o, opts);
    state.render.admissionRunGeneration = 2;
    const next = replaceLoadSession(o, state, { generation: 2, keepGpu });
    state.mode = 'loading';
    bus.emit('mode:changed', { mode: 'loading' });
    // The session's own real requirement (LOAD-16 one surface): pending until its units,
    // attachment and GPU receipts complete and a matching frame is submitted.
    const requirement = next.beginRequirement({ generation: 2, arrival: 'sector_swarm_foundry',
      contextEpoch: 0, stage: 'openingGpuResidency', units: [{ id: 'leaf:carried' }] });
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    state.render.renderer.info.render.frame += 1;
    next.paint.firstPlayableFrameAt = 1;
    pump(60);
    assert.equal(overlay.classList.contains('hidden'), false, 'resident resources alone do not answer for the new run');

    // Prepared + attached + receipted, but no matching submitted frame yet: still covered.
    requirement.completeUnit('leaf:carried', { contextEpoch: 0 });
    requirement.markAttached({ contextEpoch: 0 });
    requirement.noteGpuReceipt({ contextEpoch: 0 });
    pump(AGAIN_PREROLL.frames + 1);
    assert.equal(overlay.classList.contains('hidden'), false, 'prepared work still waits for its submitted frame');
    assert.equal(requirement.noteSubmittedFrame({ generation: 2, arrival: 'sector_swarm_foundry', contextEpoch: 0 }), true);
    pump(AGAIN_PREROLL.frames + 1);
    assert.equal(overlay.classList.contains('hidden'), true, 'a ready Again lifts on its short pre-roll');
    assert.equal(next.picture.plan, plan, 'the cooked picture carried over');
    assert.equal(o._sessionLiveSectorCookedId, 'sector_swarm_foundry', 'nothing asked for a recook');
    assert.equal(getLoadSession(o).keepGpu, true);
  } finally { presenter.destroy(); }
});

test('Swarm Victory debrief Again uses AGAIN_PREROLL, and deep continue clears it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const document = fakeDom();
  const createElement = document.createElement;
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.removeChild = (child) => {
      node.children = node.children.filter((item) => item !== child);
      child.parentNode = null;
      return child;
    };
    return node;
  };
  document.defaultView = { requestAnimationFrame() { throw new Error('loading must use the host clock'); } };
  document.querySelector = () => null;
  const overlay = document.createElement('div');
  overlay.id = 'boot-overlay';
  overlay.style.display = 'none';
  overlay.classList.add('hidden');
  document.head.appendChild(overlay);
  let clock = 0;
  const pump = (frames) => { for (let i = 0; i < frames; i++) { clock += 16; pumpUiFrame(clock); } };
  const o = owner();
  const { state } = o;
  Object.assign(state.render, { renderer: { info: { render: { frame: 10 } } }, admissionRunGeneration: 1, worldSubmittedFrames: 1 });
  state.mode = 'flight';
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus, state });
  const launchReady = (gen) => {
    bus.emit('game:new', { crucibleLaunch: true });
    state.render.admissionRunGeneration = gen;
    const next = replaceLoadSession(o, state, { generation: gen, keepGpu: true });
    state.mode = 'loading';
    bus.emit('mode:changed', { mode: 'loading' });
    const req = next.beginRequirement({ generation: gen, arrival: 'sector_swarm_foundry',
      contextEpoch: 0, stage: 'openingGpuResidency', units: [{ id: 'leaf:carried' }] });
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    state.render.renderer.info.render.frame += 1;
    next.paint.firstPlayableFrameAt = gen;
    req.completeUnit('leaf:carried', { contextEpoch: 0 });
    req.markAttached({ contextEpoch: 0 });
    req.noteGpuReceipt({ contextEpoch: 0 });
    req.noteSubmittedFrame({ generation: gen, arrival: 'sector_swarm_foundry', contextEpoch: 0 });
    return next;
  };
  try {
    bus.emit('run:transitioned', { phase: 'victory' });
    const wonAgain = launchReady(2);
    pump(AGAIN_PREROLL.frames + 1);
    assert.equal(overlay.classList.contains('hidden'), true, 'Victory -> Again lifts on AGAIN_PREROLL');
    assert.equal(wonAgain.veil.preroll.smoothRun, AGAIN_PREROLL.frames);
    bus.emit('run:transitioned', { phase: 'victory' });
    bus.emit('run:swarmDeepContinued', { wave: 30, tick: 100 });
    const deepLaunch = launchReady(3);
    pump(AGAIN_PREROLL.frames + 1);
    assert.equal(overlay.classList.contains('hidden'), false, 'deep continue clears endedRunWaiting');
    pump(3);
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(deepLaunch.veil.preroll.smoothRun, 4);
  } finally { presenter.destroy(); }
});
