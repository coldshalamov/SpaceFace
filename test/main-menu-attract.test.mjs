import assert from 'node:assert/strict';
import test from 'node:test';

import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';

// The title attract is event-driven (FRAME-LOOP-1): input re-arms one idle timeout and nothing runs
// per frame, so the fixture drives it with mocked timers instead of an animation-frame pump.
function installAttractHost(t) {
  const previous = { window: globalThis.window, document: globalThis.document };
  const windowListeners = new Map();
  const documentListeners = new Map();
  const add = (map, name, fn) => {
    const set = map.get(name) || new Set();
    set.add(fn);
    map.set(name, set);
  };
  const remove = (map, name, fn) => map.get(name)?.delete(fn);
  globalThis.window = {
    addEventListener: (name, fn) => add(windowListeners, name, fn),
    removeEventListener: (name, fn) => remove(windowListeners, name, fn),
  };
  globalThis.document = {
    hidden: false,
    addEventListener: (name, fn) => add(documentListeners, name, fn),
    removeEventListener: (name, fn) => remove(documentListeners, name, fn),
  };
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  return {
    advance(ms) { t.mock.timers.tick(ms); },
    emitWindow(name) {
      for (const fn of windowListeners.get(name) || []) fn({ type: name });
    },
    listenerCount() {
      let n = 0;
      for (const set of windowListeners.values()) n += set.size;
      return n;
    },
    restore() {
      mainMenuScreen._stopIdleAttract();
      t.mock.timers.reset();
      globalThis.window = previous.window;
      globalThis.document = previous.document;
    },
  };
}

function makeFixture({ reducedMotion = false } = {}) {
  // The attract breathes the authored still, not a camera: `data-attract` on the screen root arms
  // the kit plate-drift animation. The fixture observes that DOM seam directly.
  const rootEl = { dataset: {} };
  return {
    rootEl,
    state: { settings: { video: { motionReduce: reducedMotion } } },
    drifting: () => rootEl.dataset.attract === '1',
  };
}

test('title attract arms after the idle window, resets on input, and tears down its own drift', (t) => {
  const host = installAttractHost(t);
  const fixture = makeFixture();
  try {
    mainMenuScreen._startIdleAttract({ state: fixture.state, rootEl: fixture.rootEl });
    host.advance(5_999);
    assert.equal(fixture.drifting(), false, '5.999 idle seconds must remain still');
    host.advance(1);
    assert.equal(fixture.drifting(), true, '6 idle seconds must start the attract drift');

    host.emitWindow('keydown');
    assert.equal(fixture.drifting(), false, 'player input must stop the attract drift immediately');
    host.advance(5_999);
    assert.equal(fixture.drifting(), false, 'the input reset starts a fresh idle window');
    host.advance(1);
    assert.equal(fixture.drifting(), true);

    mainMenuScreen._stopIdleAttract();
    assert.equal(fixture.drifting(), false, 'screen teardown must clear the drift it armed');
    assert.equal(host.listenerCount(), 0, 'teardown removes the input listeners');
    host.advance(60_000);
    assert.equal(fixture.drifting(), false, 'a stopped title never re-arms from a stale timer');
  } finally {
    host.restore();
  }
});

test('title attract remains still when reduced motion is active', (t) => {
  const host = installAttractHost(t);
  const fixture = makeFixture({ reducedMotion: true });
  try {
    mainMenuScreen._startIdleAttract({ state: fixture.state, rootEl: fixture.rootEl });
    host.advance(22_000);
    assert.equal(fixture.drifting(), false, 'reduced-motion title route must never start the drift');
    fixture.state.settings.video.motionReduce = false;
    host.advance(6_000);
    assert.equal(fixture.drifting(), true, 'turning reduced motion off lets the next idle window arm');
  } finally {
    host.restore();
  }
});
