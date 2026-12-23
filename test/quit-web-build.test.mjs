// The web build has no shell to quit, and window.close() is ignored for a tab the player opened, so
// Quit there was a dead red button. Quit is offered only where the desktop shell can act on it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { canQuit } from '../src/ui/quitGame.js';

test('quit: no desktop shell, no Quit', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prev = globalThis.window;
  try {
    globalThis.window = { close() {} };
    assert.equal(canQuit(), false, 'a browser tab cannot quit');
    globalThis.window = { close() {}, spacefaceShell: { quit() {} } };
    assert.equal(canQuit(), true, 'the desktop shell can');
  } finally {
    if (had) globalThis.window = prev; else delete globalThis.window;
  }
});
