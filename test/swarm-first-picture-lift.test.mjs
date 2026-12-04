import test from 'node:test';
import assert from 'node:assert/strict';
import { swarmFirstPictureLiftEnabled } from '../src/render/runtime/residencyAdmissionQueries.js';

function withSearch(search, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const previous = globalThis.location;
  Object.defineProperty(globalThis, 'location', { value: { search }, configurable: true, writable: true });
  try { fn(); } finally {
    if (had) Object.defineProperty(globalThis, 'location', { value: previous, configurable: true, writable: true });
    else delete globalThis.location;
  }
}

test('Swarm first-picture lift defaults on, with explicit force-off preserved', () => {
  withSearch('', () => {
    assert.equal(swarmFirstPictureLiftEnabled({ render: {} }), true);
    assert.equal(swarmFirstPictureLiftEnabled({ render: { swarmFirstPictureLift: false } }), false);
  });
  withSearch('?swarmFirstPicture=0', () => {
    assert.equal(swarmFirstPictureLiftEnabled({ render: {} }), false);
  });
  withSearch('?swarmFirstPicture=1', () => {
    assert.equal(swarmFirstPictureLiftEnabled({ render: {} }), true);
  });
});


test('Swarm first-picture lift keeps the mobile broad cook behind the shell unless forced on', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: 'iPhone', maxTouchPoints: 1 },
  });
  try {
    withSearch('', () => {
      assert.equal(swarmFirstPictureLiftEnabled({ render: {} }), false);
    });
    withSearch('?swarmFirstPicture=1', () => {
      assert.equal(swarmFirstPictureLiftEnabled({ render: {} }), true);
    });
  } finally {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  }
});
