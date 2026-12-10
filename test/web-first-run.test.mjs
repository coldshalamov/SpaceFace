// WEB-FIRST-RUN-1: the web's first impression is one quality choice, one sound-unlock path and
// one boot-capability panel. These are the facts a browser check would otherwise have to
// rediscover: the runtime host and the one boot-capability gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { isWebRuntimeHost } from '../src/core/videoSettingsDefaults.js';

const ROOT = new URL('../', import.meta.url);
const HTML = readFileSync(new URL('index.html', ROOT), 'utf8');
const BOOT_ENTRY = readFileSync(new URL('src/ui/bootEntry.js', ROOT), 'utf8');

test('the desktop shell is not the web policy', () => {
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140' } }), true);
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140 Electron/38.0.0' } }), false);
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0' }, spacefaceShell: {} }), false);
  assert.equal(isWebRuntimeHost({}), true, 'a host with no Electron fact is a browser tab');
});

test('the web boots into the one boot-capability panel instead of a second refusal page', () => {
  assert.ok(!HTML.includes('This browser cannot draw the game with graphics.'),
    'the old second refusal page is gone; missing WebGL2 shows the one boot panel');
  assert.ok(!HTML.includes('Try anyway'), 'no bypass link can send a broken browser into the game');
  assert.ok(!HTML.includes('__SF_REFUSAL__') && !BOOT_ENTRY.includes('__SF_REFUSAL__'),
    'no early refusal flag short-circuits the boot gate');
  assert.ok(!HTML.includes('PHONE_PLAYABLE'), 'no phone refusal switch remains (rule changed 12-05)');
  assert.doesNotMatch(HTML, /crossOriginIsolated === false\) kind/,
    'isolation is judged by the boot capability gate, not by a second page');
  const presenter = readFileSync(new URL('src/ui/runtimeFailurePresenter.js', ROOT), 'utf8');
  assert.ok(presenter.includes("code: 'BOOT_CANNOT_START'"), 'the one panel names the cannot-start state');
});
