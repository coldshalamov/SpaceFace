// WEB-FIRST-RUN-1: the web's first impression is one quality choice, one plain refusal page and
// one sound-unlock path. These are the facts a browser check would otherwise have to rediscover:
// the mapping, the exact refusal copy, and the fact that the game graph never starts behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  autoWebQualityPresetForGpu,
  isWebRuntimeHost,
} from '../src/core/videoSettingsDefaults.js';

const ROOT = new URL('../', import.meta.url);
const HTML = readFileSync(new URL('index.html', ROOT), 'utf8');
const BOOT_ENTRY = readFileSync(new URL('src/ui/bootEntry.js', ROOT), 'utf8');

test('the web chooses Low for integrated or software, Medium for unknown, High for discrete', () => {
  assert.equal(autoWebQualityPresetForGpu({ tier: 'integrated' }), 'low');
  assert.equal(autoWebQualityPresetForGpu({ tier: 'integrated', software: false }), 'low');
  assert.equal(autoWebQualityPresetForGpu({ tier: 'software' }), 'low');
  assert.equal(autoWebQualityPresetForGpu({ tier: 'software', software: true }), 'low');
  assert.equal(autoWebQualityPresetForGpu({ tier: 'unknown', renderer: 'WebKit WebGL' }), 'medium');
  assert.equal(autoWebQualityPresetForGpu({ tier: 'discrete' }), 'high');
  assert.equal(autoWebQualityPresetForGpu(null), 'medium', 'an unreadable GPU keeps Balanced');
});

test('the desktop shell is not the web policy', () => {
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140' } }), true);
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140 Electron/38.0.0' } }), false);
  assert.equal(isWebRuntimeHost({ navigator: { userAgent: 'Mozilla/5.0' }, spacefaceShell: {} }), false);
  assert.equal(isWebRuntimeHost({}), true, 'a host with no Electron fact is a browser tab');
});

test('the refusal page carries the exact plain words and a Try anyway link on graphics', () => {
  assert.ok(HTML.includes('This browser cannot draw the game with graphics. Try an up-to-date Safari, Chrome, Edge or Firefox, or update your graphics drivers, then open the page again.'));
  assert.ok(!HTML.includes('needs a keyboard and mouse'), 'phones play (rule changed 12-05: the touch deck and phone preset ship)');
  assert.ok(HTML.includes("retry.textContent = 'Try anyway'"));
  assert.ok(HTML.includes("retry.href = '?tryAnyway=1'"));
  assert.ok(!HTML.includes('PHONE_PLAYABLE'), 'no phone refusal switch remains (rule changed 12-05)');
  assert.doesNotMatch(HTML, /crossOriginIsolated === false\) kind/,
    'a page without isolation boots on the transfer channel instead of refusing (rule changed 12-05)');
  assert.match(HTML, /canvas\.getContext\('webgl2'\)/, 'a browser without WebGL2 refuses');
});

test('a refused page never fetches the game graph', () => {
  assert.match(BOOT_ENTRY, /if \(typeof window !== 'undefined' && window\.__SF_REFUSAL__\) return;/,
    'bootEntry returns before its dynamic import of the title chunk');
  assert.ok(BOOT_ENTRY.indexOf('window.__SF_REFUSAL__') < BOOT_ENTRY.indexOf("import('./titleEntry.js')"),
    'the refusal check runs before the title chunk import');
  // The boot film is 11 MB; a refused page must not fetch it either.
  assert.match(HTML, /if \(window\.__SF_REFUSAL__ \|\| !video \|\| reduced\) return;/);
});
