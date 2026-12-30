// C4 — the bore rig uses the same printed control as the flight HUD.
// One lamp accent on the controls. No default browser button as the primary.
// The words name the key the player actually bound.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { helpDrawerRows } from '../src/ui/asteroid/asteroidScreen.js';
import { resolveDrillControlMap } from '../src/ui/screens/drill.js';

const liveSource = readFileSync(new URL('../src/ui/asteroid/asteroidScreen.js', import.meta.url), 'utf8');
const liveStyle = readFileSync(new URL('../styles/asteroid-ops.css', import.meta.url), 'utf8');

test('pulse survey shows the live key on the live asteroid works', () => {
  const map = resolveDrillControlMap({ settings: {} });
  assert.deepEqual(map.scan, ['KeyC']);
  assert.equal(map.scanLabel, 'C');
  const survey = bindings => helpDrawerRows(resolveDrillControlMap({ settings: { controls: { bindings } } }), 'kbm')
    .find(row => row.label === 'Survey pulse').keys;
  assert.equal(survey({}), 'C');
  assert.equal(survey({ scanPulse: ['KeyH'] }), 'H');
  assert.equal(survey({ scanPulse: [] }), 'UNBOUND', 'a pilot who unbinds survey keeps it unbound');
  assert.equal(survey({ forward: ['KeyC'] }), 'F', 'driving on C moves survey to a free key');
});

test('the survey fallback respects remapping, unbinding, and rover movement', () => {
  const resolve = bindings => resolveDrillControlMap({ settings: { controls: { bindings } } });
  assert.deepEqual(resolve({ scanPulse: ['KeyH'] }).scan, ['KeyH']);
  assert.deepEqual(resolve({ scanPulse: [] }).scan, []);
  assert.deepEqual(resolve({ forward: ['KeyC'] }).scan, []);
});

test('the live asteroid works report is a kit key, not the old browser button', () => {
  assert.match(liveSource, /closeBtn\.className = 'fh-key fh-key--primary'/);
  assert.match(liveSource, /closeBtn\.textContent = hauled \? 'Close extraction report' : 'Back to the ship'/);
  assert.match(liveSource, /e\.stopPropagation\(\)/);
  assert.match(liveStyle, /\.ast-summary-box \.fh-key:focus-visible \{ outline: 2px solid var\(--dp-lamp\) !important/);
  assert.match(liveStyle, /\.ast-summary-box \.fh-key:is\(:hover, :focus-visible, :active\) \{[^}]*color: #1a1206/);
  assert.doesNotMatch(liveSource, /sf-btn/);
});

test('control focus uses the flight lamp, not a second accent', () => {
  assert.match(liveStyle, /translate: none/);
  assert.doesNotMatch(liveStyle, /--accent\s*:/);
});
