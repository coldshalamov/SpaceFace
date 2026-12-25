import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import {
  beginScreenRegistrationCycle,
  invalidateDockedStationPresentation,
  reconcileDockedStationPresentation,
  releaseFailedDock,
  ui,
} from '../src/ui/uiRoot.js';

// A dock whose station screen never opens must roll back through the ordinary committed undock.
function makeDockedOwner({ mountOk }) {
  let top = null;
  const manager = {
    pushScreen(id) { if (!mountOk) return false; top = id; return true; },
    top() { return top; },
    syncVisibility() {},
    destroy() {},
  };
  const owner = Object.create(ui);
  owner.bus = createBus();
  owner.screenManager = manager;
  owner._registeredScreens = new Set(['station']);
  owner._survivalRunLive = () => false;
  owner.state = { mode: 'flight', ui: { docked: true, dockedStationId: 's1' } };
  owner._screenRegistrationCycle = beginScreenRegistrationCycle(owner, manager);
  owner._dockedStationPresentationToken = 7;
  owner._dockPresentationIntent = { token: 7, stationId: 's1', ready: true };
  const undocks = [];
  const toasts = [];
  owner.bus.on('dock:undocked', (p) => undocks.push(p));
  owner.bus.on('toast', (p) => toasts.push(p));
  return { owner, undocks, toasts };
}

function quiet(fn) {
  const err = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = err; }
}

test('a station push that settles false releases the dock once, with a plain toast', () => {
  const { owner, undocks, toasts } = makeDockedOwner({ mountOk: false });
  quiet(() => reconcileDockedStationPresentation(owner));
  assert.equal(undocks.length, 1);
  assert.equal(undocks[0].source, 'station-open-failed');
  assert.equal(undocks[0].committed, true);
  assert.equal(toasts.length, 1);
  // 61c9892236 ("offer Try again") replaced the "Dock again to retry" wording.
  assert.match(toasts[0].text, /The station did not open\. Try again\./);
});

test('a station that opens releases nothing', () => {
  const { owner, undocks } = makeDockedOwner({ mountOk: true });
  reconcileDockedStationPresentation(owner);
  assert.equal(undocks.length, 0);
});

test('a stale presentation token never releases a newer dock', () => {
  const { owner, undocks } = makeDockedOwner({ mountOk: false });
  assert.equal(releaseFailedDock(owner, 6, 's1'), false, 'old token');
  invalidateDockedStationPresentation(owner);
  assert.equal(releaseFailedDock(owner, 7, 's1'), false, 'invalidated token');
  assert.equal(undocks.length, 0);
});

test('a cancelled push (superseded by a newer request) does not release the dock', () => {
  const { owner, undocks } = makeDockedOwner({ mountOk: false });
  owner._registeredScreens = new Set();
  reconcileDockedStationPresentation(owner);
  owner._cancelPendingScreenRetry();
  assert.equal(undocks.length, 0);
});
